import logging
import os
import threading
import uuid
import requests as http_requests
from django.shortcuts import render
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.parsers import JSONParser, FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from drf_yasg.utils import swagger_auto_schema
from drf_yasg import openapi

from core.models import AppUser
from .models import Organisation, Group, GroupMember
from .utils import IsOwner, IsGroupAdmin, user_belongs_to_group, user_belongs_to_organisation
from .serializers import (
    RegisterOrganisationSerializer,
    OrganisationDetailsSerializer,
    CreateGroupSerializer,
    GroupDetailsSerializer,
    GroupMemberSerializer,
    GroupMemberDetailSerializer,
    GroupDetails,
    AddGroupMembersSerializer,
)

User = get_user_model()


# ============================================================================
# Swagger / OpenAPI Schema Definitions
# ============================================================================

ORGANISATION_REGISTER_BODY = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    required=['org_name'],
    properties={
        'org_name': openapi.Schema(
            type=openapi.TYPE_STRING,
            description='Name of the organisation',
            example='Acme Technologies',
        ),
        'bio': openapi.Schema(
            type=openapi.TYPE_STRING,
            description='Short description / biography of the organisation',
            example='Building enterprise-grade cloud solutions.',
        ),
        'logo': openapi.Schema(
            type=openapi.TYPE_STRING,
            description='Organisation logo image (URL or uploaded file)',
            example='https://example.com/media/logos/acme.png',
        ),
    },
)

GROUP_CREATE_BODY = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    required=['organisation', 'group_name'],
    properties={
        'organisation': openapi.Schema(
            type=openapi.TYPE_STRING,
            format=openapi.FORMAT_UUID,
            description='UUID of the parent organisation',
            example='c7a0d4c8-3e54-4f51-b847-fcf81db6028a',
        ),
        'group_name': openapi.Schema(
            type=openapi.TYPE_STRING,
            description='Name of the group',
            example='Backend Engineering',
        ),
        'group_logo': openapi.Schema(
            type=openapi.TYPE_STRING,
            description='Group icon / logo image (URL or uploaded file)',
            example='https://example.com/media/group/icons/backend.png',
        ),
    },
)

ADD_MEMBER_BODY = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    properties={
        'role': openapi.Schema(
            type=openapi.TYPE_STRING,
            enum=['admin', 'member'],
            default='member',
            description='Role of the member in the group (choices: admin, member)',
            example='member',
        ),
    },
)

# Standard Response Schemas
SCHEMA_ERROR_400 = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    description='Validation Error / Bad Request',
    properties={
        'detail': openapi.Schema(type=openapi.TYPE_STRING, example='Invalid input provided.'),
        'error': openapi.Schema(type=openapi.TYPE_STRING, example='User is already a member of this group.'),
    },
)

SCHEMA_ERROR_401 = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    description='Unauthorized Error',
    properties={
        'detail': openapi.Schema(type=openapi.TYPE_STRING, example='Authentication credentials were not provided.'),
    },
)

SCHEMA_ERROR_403 = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    description='Forbidden Error',
    properties={
        'detail': openapi.Schema(type=openapi.TYPE_STRING, example='You do not have permission to perform this action.'),
    },
)

SCHEMA_ERROR_404 = openapi.Schema(
    type=openapi.TYPE_OBJECT,
    description='Not Found Error',
    properties={
        'error': openapi.Schema(type=openapi.TYPE_STRING, example='Resource not found'),
    },
)

# Path Parameters
PARAM_ORG_ID = openapi.Parameter(
    name='params',
    in_=openapi.IN_PATH,
    type=openapi.TYPE_STRING,
    format=openapi.FORMAT_UUID,
    required=True,
    description='Organisation ID (UUID)',
    example='c7a0d4c8-3e54-4f51-b847-fcf81db6028a',
)

PARAM_GROUP_ID = openapi.Parameter(
    name='params',
    in_=openapi.IN_PATH,
    type=openapi.TYPE_STRING,
    format=openapi.FORMAT_UUID,
    required=True,
    description='Group ID (UUID)',
    example='e2b1f8c3-4d76-4f82-a931-1e9bf4380123',
)

PARAM_USERNAME = openapi.Parameter(
    name='username',
    in_=openapi.IN_PATH,
    type=openapi.TYPE_STRING,
    required=True,
    description='Username of the registered user to add as member',
    example='john_doe',
)


# Helper function
def get_or_create_app_user(user):
    """Retrieve or create the corresponding AppUser record for a django User."""
    app_user = AppUser.objects.filter(user=user).first()
    if not app_user:
        app_user, _ = AppUser.objects.get_or_create(user=user)
    return app_user


# ============================================================================
# Organisation Endpoints
# ============================================================================

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_organisations(request):
    app_user = get_or_create_app_user(request.user)
    orgs = (
        Organisation.objects.filter(
            Q(owner=app_user)
            | Q(groups__group_admin=app_user)
            | Q(groups__memberships__user=app_user)
        )
        .select_related('owner__user')
        .distinct()
        .order_by('org_name')
    )
    return Response(OrganisationDetailsSerializer(orgs, many=True).data, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_groups(request):
    app_user = get_or_create_app_user(request.user)
    groups = (
        Group.objects.filter(
            Q(group_admin=app_user)
            | Q(organisation__owner=app_user)
            | Q(memberships__user=app_user)
        )
        .select_related('organisation', 'group_admin__user')
        .distinct()
        .order_by('-created_at')
    )
    return Response(GroupDetailsSerializer(groups, many=True).data, status=status.HTTP_200_OK)


@swagger_auto_schema(
    method='get',
    operation_summary='Search employees across caller organisations or a specific org/group',
    operation_description=(
        'Search employees by username, email, or name. Strictly scoped to organisations and groups '
        'the authenticated user belongs to (403 Forbidden if targeting an unauthorised org or group).'
    ),
    tags=['Organisations'],
    security=[{'Bearer': []}],
    manual_parameters=[
        openapi.Parameter('q', openapi.IN_QUERY, type=openapi.TYPE_STRING, description='Search query (username, email, first/last name)'),
        openapi.Parameter('organisation_id', openapi.IN_QUERY, type=openapi.TYPE_STRING, format=openapi.FORMAT_UUID),
        openapi.Parameter('group_id', openapi.IN_QUERY, type=openapi.TYPE_STRING, format=openapi.FORMAT_UUID),
        openapi.Parameter('role', openapi.IN_QUERY, type=openapi.TYPE_STRING, enum=['admin', 'member']),
        openapi.Parameter('include_self', openapi.IN_QUERY, type=openapi.TYPE_BOOLEAN, default=True),
        openapi.Parameter('limit', openapi.IN_QUERY, type=openapi.TYPE_INTEGER, default=25),
    ],
    produces=['application/json'],
    responses={
        200: 'Matching employees',
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        403: openapi.Response('Forbidden', SCHEMA_ERROR_403),
        404: openapi.Response('Organisation or Group not found', SCHEMA_ERROR_404),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def search_employees(request):
    request_app_user = get_or_create_app_user(request.user)
    search_q = (request.query_params.get("q") or "").strip().lower()
    org_id_raw = (request.query_params.get("organisation_id") or "").strip()
    group_id_raw = (request.query_params.get("group_id") or "").strip()
    role_filter = (request.query_params.get("role") or "").strip().lower()
    include_self = (request.query_params.get("include_self") or "true").strip().lower() != "false"

    try:
        limit = min(max(int(request.query_params.get("limit") or 25), 1), 100)
    except ValueError:
        return Response({"error": "Invalid limit parameter"}, status=status.HTTP_400_BAD_REQUEST)

    if role_filter and role_filter not in {GroupMember.Role.ADMIN, GroupMember.Role.MEMBER}:
        return Response({"error": "role must be 'admin' or 'member'"}, status=status.HTTP_400_BAD_REQUEST)

    allowed_orgs = Organisation.objects.filter(
        Q(owner=request_app_user)
        | Q(groups__group_admin=request_app_user)
        | Q(groups__memberships__user=request_app_user)
    ).distinct()

    if org_id_raw:
        try:
            org_uuid = uuid.UUID(org_id_raw)
        except ValueError:
            return Response({"error": "Invalid organisation_id UUID"}, status=status.HTTP_400_BAD_REQUEST)
        org = Organisation.objects.filter(id=org_uuid).first()
        if not org:
            return Response({"error": "Organisation not found"}, status=status.HTTP_404_NOT_FOUND)
        if not user_belongs_to_organisation(org, request_app_user):
            return Response(
                {"detail": "You do not have permission to search employees in this organisation."},
                status=status.HTTP_403_FORBIDDEN,
            )
        allowed_orgs = Organisation.objects.filter(id=org.id)

    scoped_group = None
    if group_id_raw:
        try:
            group_uuid = uuid.UUID(group_id_raw)
        except ValueError:
            return Response({"error": "Invalid group_id UUID"}, status=status.HTTP_400_BAD_REQUEST)
        scoped_group = Group.objects.select_related('organisation').filter(id=group_uuid).first()
        if not scoped_group:
            return Response({"error": "Group not found"}, status=status.HTTP_404_NOT_FOUND)
        if not user_belongs_to_group(scoped_group, request_app_user):
            return Response(
                {"detail": "You do not have permission to search employees in this group."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if org_id_raw and str(scoped_group.organisation_id) != str(org_uuid):
            return Response(
                {"error": "Group does not belong to the specified organisation."},
                status=status.HTTP_404_NOT_FOUND,
            )

    org_ids = list(allowed_orgs.values_list('id', flat=True))
    if not org_ids:
        return Response({"count": 0, "results": []}, status=status.HTTP_200_OK)

    employees_map = {}

    def _ensure_emp(app_u):
        if app_u.id not in employees_map:
            employees_map[app_u.id] = {
                "app_user_id": app_u.id,
                "user_id": app_u.user_id,
                "username": app_u.user.username,
                "email": app_u.user.email,
                "first_name": app_u.user.first_name,
                "last_name": app_u.user.last_name,
                "avatar": app_u.avatar,
                "organisations": [],
                "groups": [],
                "_seen_orgs": set(),
                "_seen_groups": set(),
            }
        return employees_map[app_u.id]

    def _add_org(entry, org_obj):
        oid = str(org_obj.id)
        if oid not in entry["_seen_orgs"]:
            entry["_seen_orgs"].add(oid)
            entry["organisations"].append({"id": oid, "org_name": org_obj.org_name})

    def _add_group(entry, grp_obj, role_val):
        gid = str(grp_obj.id)
        if gid not in entry["_seen_groups"]:
            entry["_seen_groups"].add(gid)
            entry["groups"].append({"id": gid, "group_name": grp_obj.group_name, "role": role_val})

    if not scoped_group and not role_filter:
        for org_obj in Organisation.objects.filter(id__in=org_ids).select_related('owner__user'):
            if org_obj.owner_id:
                entry = _ensure_emp(org_obj.owner)
                _add_org(entry, org_obj)

    memberships_qs = GroupMember.objects.filter(group__organisation_id__in=org_ids).select_related(
        'user__user', 'group__organisation'
    )
    if scoped_group:
        memberships_qs = memberships_qs.filter(group_id=scoped_group.id)
    if role_filter:
        memberships_qs = memberships_qs.filter(role=role_filter)

    for gm in memberships_qs:
        entry = _ensure_emp(gm.user)
        _add_org(entry, gm.group.organisation)
        _add_group(entry, gm.group, gm.role)

    groups_qs = Group.objects.filter(organisation_id__in=org_ids).select_related(
        'group_admin__user', 'organisation'
    )
    if scoped_group:
        groups_qs = groups_qs.filter(id=scoped_group.id)
    if not role_filter or role_filter == GroupMember.Role.ADMIN:
        for grp_obj in groups_qs:
            if grp_obj.group_admin_id:
                entry = _ensure_emp(grp_obj.group_admin)
                _add_org(entry, grp_obj.organisation)
                _add_group(entry, grp_obj, GroupMember.Role.ADMIN)

    results = []
    for entry in employees_map.values():
        entry.pop("_seen_orgs", None)
        entry.pop("_seen_groups", None)
        if not include_self and entry["app_user_id"] == request_app_user.id:
            continue
        if search_q:
            full_name = f"{entry['first_name']} {entry['last_name']}".strip().lower()
            haystack = (
                entry["username"].lower(),
                (entry["email"] or "").lower(),
                entry["first_name"].lower(),
                entry["last_name"].lower(),
                full_name,
            )
            if not any(search_q in field for field in haystack if field):
                continue
        results.append(entry)

    results.sort(key=lambda item: item["username"].lower())
    results = results[:limit]

    return Response({"count": len(results), "results": results}, status=status.HTTP_200_OK)


@swagger_auto_schema(
    method='post',
    operation_summary='Register a new organisation',
    operation_description=(
        'Create a new organisation. Requires JWT authentication.\n\n'
        'The authenticated user is automatically set as the owner of this organisation.'
    ),
    tags=['Organisations'],
    security=[{'Bearer': []}],
    request_body=ORGANISATION_REGISTER_BODY,
    consumes=['application/json'],
    produces=['application/json'],
    responses={
        201: openapi.Response('Organisation created successfully', RegisterOrganisationSerializer),
        400: openapi.Response('Validation error', SCHEMA_ERROR_400),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def RegisterOrganisationView(request):
    app_user = get_or_create_app_user(request.user)
    serializer = RegisterOrganisationSerializer(data=request.data)
    if serializer.is_valid():
        serializer.save(owner=app_user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@swagger_auto_schema(
    method='get',
    operation_summary='Get organisation details',
    operation_description='Retrieve details of an organisation by its UUID. Requires JWT authentication.',
    tags=['Organisations'],
    security=[{'Bearer': []}],
    manual_parameters=[PARAM_ORG_ID],
    produces=['application/json'],
    responses={
        200: openapi.Response('Organisation details', OrganisationDetailsSerializer),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        404: openapi.Response('Organisation not found', SCHEMA_ERROR_404),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def organisation_details(request, params):
    try:
        org_uuid = uuid.UUID(str(params))
    except ValueError:
        return Response({"error": "Invalid organisation UUID"}, status=status.HTTP_400_BAD_REQUEST)

    organisation = Organisation.objects.select_related('owner__user').filter(id=org_uuid).first()
    if not organisation:
        return Response(
            {"error": "Organisation not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    app_user = get_or_create_app_user(request.user)
    if not user_belongs_to_organisation(organisation, app_user):
        return Response(
            {"detail": "You do not belong to this organisation."},
            status=status.HTTP_403_FORBIDDEN,
        )

    serializer = OrganisationDetailsSerializer(organisation)
    return Response(serializer.data, status=status.HTTP_200_OK)


@swagger_auto_schema(
    method='get',
    operation_summary='Find people in the same organisation',
    operation_description=(
        'List or search distinct users belonging to an organisation (owner, group admins, and group members). '
        'Caller must belong to the organisation.'
    ),
    tags=['Organisations'],
    security=[{'Bearer': []}],
    manual_parameters=[
        PARAM_ORG_ID,
        openapi.Parameter('q', openapi.IN_QUERY, type=openapi.TYPE_STRING, description='Filter by username or email'),
        openapi.Parameter('group_id', openapi.IN_QUERY, type=openapi.TYPE_STRING, format=openapi.FORMAT_UUID, description='Optional group UUID filter within this organisation'),
    ],
    produces=['application/json'],
    responses={
        200: 'List of people in the organisation',
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        403: openapi.Response('Forbidden - User does not belong to this organisation', SCHEMA_ERROR_403),
        404: openapi.Response('Organisation not found', SCHEMA_ERROR_404),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def organisation_people(request, params):
    try:
        org_uuid = uuid.UUID(str(params))
    except ValueError:
        return Response({"error": "Invalid organisation UUID"}, status=status.HTTP_400_BAD_REQUEST)

    organisation = Organisation.objects.select_related('owner__user').filter(id=org_uuid).first()
    if not organisation:
        return Response({"error": "Organisation not found"}, status=status.HTTP_404_NOT_FOUND)

    request_app_user = get_or_create_app_user(request.user)
    if not user_belongs_to_organisation(organisation, request_app_user):
        return Response(
            {"detail": "You do not have permission to view people in this organisation."},
            status=status.HTTP_403_FORBIDDEN,
        )

    search_q = (request.query_params.get("q") or "").strip().lower()
    group_filter_raw = (request.query_params.get("group_id") or "").strip()
    group_filter_uuid = None
    if group_filter_raw:
        try:
            group_filter_uuid = uuid.UUID(group_filter_raw)
        except ValueError:
            return Response({"error": "Invalid group_id UUID"}, status=status.HTTP_400_BAD_REQUEST)
        if not Group.objects.filter(id=group_filter_uuid, organisation=organisation).exists():
            return Response({"error": "Group does not belong to this organisation"}, status=status.HTTP_404_NOT_FOUND)

    people_map = {}

    def _ensure_person(app_u):
        if app_u.id not in people_map:
            people_map[app_u.id] = {
                "app_user_id": app_u.id,
                "user_id": app_u.user_id,
                "username": app_u.user.username,
                "email": app_u.user.email,
                "avatar": app_u.avatar,
                "is_org_owner": organisation.owner_id == app_u.id,
                "groups": [],
                "_seen_groups": set(),
            }
        return people_map[app_u.id]

    if organisation.owner_id and not group_filter_uuid:
        _ensure_person(organisation.owner)

    memberships_qs = (
        GroupMember.objects.filter(group__organisation=organisation)
        .select_related('user__user', 'group')
        .order_by('group__group_name', 'user__user__username')
    )
    if group_filter_uuid:
        memberships_qs = memberships_qs.filter(group_id=group_filter_uuid)

    for gm in memberships_qs:
        entry = _ensure_person(gm.user)
        gid_str = str(gm.group_id)
        if gid_str not in entry["_seen_groups"]:
            entry["_seen_groups"].add(gid_str)
            entry["groups"].append({
                "id": gid_str,
                "group_name": gm.group.group_name,
                "role": gm.role,
            })

    groups_qs = Group.objects.filter(organisation=organisation).select_related('group_admin__user')
    if group_filter_uuid:
        groups_qs = groups_qs.filter(id=group_filter_uuid)
    for grp in groups_qs:
        if grp.group_admin_id:
            entry = _ensure_person(grp.group_admin)
            gid_str = str(grp.id)
            if gid_str not in entry["_seen_groups"]:
                entry["_seen_groups"].add(gid_str)
                entry["groups"].append({
                    "id": gid_str,
                    "group_name": grp.group_name,
                    "role": GroupMember.Role.ADMIN,
                })

    results = []
    for entry in people_map.values():
        entry.pop("_seen_groups", None)
        if search_q:
            if search_q not in entry["username"].lower() and search_q not in (entry["email"] or "").lower():
                continue
        results.append(entry)

    results.sort(key=lambda item: (not item["is_org_owner"], item["username"].lower()))

    return Response(
        {
            "organisation_id": str(organisation.id),
            "organisation_name": organisation.org_name,
            "count": len(results),
            "people": results,
        },
        status=status.HTTP_200_OK,
    )


# ============================================================================
# Group Endpoints
# ============================================================================

@swagger_auto_schema(
    method='post',
    operation_summary='Create a new group',
    operation_description=(
        'Create a new group within an organisation. Requires JWT authentication.\n\n'
        '**Rules:**\n'
        '- The authenticated user must be the **owner** of the specified organisation.\n'
        '- The creator is automatically added as an **ADMIN** member of the group.'
    ),
    tags=['Groups'],
    security=[{'Bearer': []}],
    request_body=GROUP_CREATE_BODY,
    consumes=['application/json'],
    produces=['application/json'],
    responses={
        201: openapi.Response('Group created successfully', GroupDetailsSerializer),
        400: openapi.Response('Validation error', SCHEMA_ERROR_400),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        403: openapi.Response('Forbidden - User does not own this organisation', SCHEMA_ERROR_403),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def CreateGroup(request):
    serializer = CreateGroupSerializer(data=request.data)
    if serializer.is_valid():
        organisation = serializer.validated_data["organisation"]
        app_user = get_or_create_app_user(request.user)

        if organisation.owner != app_user:
            return Response(
                {"detail": "You do not own this organisation."},
                status=status.HTTP_403_FORBIDDEN,
            )

        group = serializer.save(group_admin=app_user)
        GroupMember.objects.get_or_create(
            group=group,
            user=app_user,
            defaults={'role': GroupMember.Role.ADMIN},
        )

        return Response(
            GroupDetailsSerializer(group).data,
            status=status.HTTP_201_CREATED,
        )

    return Response(
        serializer.errors,
        status=status.HTTP_400_BAD_REQUEST,
    )


@swagger_auto_schema(
    method='get',
    operation_summary='Get group details',
    operation_description='Retrieve details of a group by its UUID. Requires JWT authentication.',
    tags=['Groups'],
    security=[{'Bearer': []}],
    manual_parameters=[PARAM_GROUP_ID],
    produces=['application/json'],
    responses={
        200: openapi.Response('Group details', GroupDetailsSerializer),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        404: openapi.Response('Group not found', SCHEMA_ERROR_404),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def group_details(request, params):
    try:
        group_uuid = uuid.UUID(str(params))
    except ValueError:
        return Response({"error": "Invalid group UUID"}, status=status.HTTP_400_BAD_REQUEST)

    group = Group.objects.select_related('organisation', 'group_admin__user').filter(id=group_uuid).first()
    if not group:
        return Response(
            {"error": "Group not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    app_user = get_or_create_app_user(request.user)
    if not user_belongs_to_group(group, app_user):
        return Response(
            {"detail": "You do not belong to this group."},
            status=status.HTTP_403_FORBIDDEN,
        )

    serializer = GroupDetailsSerializer(group)
    return Response(serializer.data, status=status.HTTP_200_OK)


# ============================================================================
# Group Members Endpoints
# ============================================================================

@swagger_auto_schema(
    method='get',
    operation_summary='List group members',
    operation_description='Retrieve all members belonging to the specified group. Requires JWT authentication.',
    tags=['Group Members'],
    security=[{'Bearer': []}],
    manual_parameters=[PARAM_GROUP_ID],
    produces=['application/json'],
    responses={
        200: openapi.Response('List of group members', GroupMemberSerializer(many=True)),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        404: openapi.Response('Group not found', SCHEMA_ERROR_404),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def show_members(request, params):
    try:
        group_uuid = uuid.UUID(str(params))
    except ValueError:
        return Response({"error": "Invalid group UUID"}, status=status.HTTP_400_BAD_REQUEST)

    group = Group.objects.select_related('organisation').filter(id=group_uuid).first()
    if not group:
        return Response(
            {"error": "Group not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    request_app_user = get_or_create_app_user(request.user)
    if not user_belongs_to_group(group, request_app_user):
        return Response(
            {"detail": "You do not have permission to view members of this group."},
            status=status.HTTP_403_FORBIDDEN,
        )

    members = GroupMember.objects.filter(group=group).select_related('user__user')
    serializer = GroupMemberSerializer(members, many=True)
    return Response(serializer.data, status=status.HTTP_200_OK)


@swagger_auto_schema(
    method='get',
    operation_summary='Get specific group member details',
    operation_description=(
        'Retrieve detailed profile and role info for a specific member inside a group. '
        'Caller must belong to the group (member, group admin, or organisation owner).'
    ),
    tags=['Group Members'],
    security=[{'Bearer': []}],
    manual_parameters=[PARAM_GROUP_ID, PARAM_USERNAME],
    produces=['application/json'],
    responses={
        200: openapi.Response('Group member details', GroupMemberDetailSerializer),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        403: openapi.Response('Forbidden - Caller does not belong to this group', SCHEMA_ERROR_403),
        404: openapi.Response('Group or Member not found', SCHEMA_ERROR_404),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def group_member_detail(request, params, username):
    try:
        group_uuid = uuid.UUID(str(params))
    except ValueError:
        return Response({"error": "Invalid group UUID"}, status=status.HTTP_400_BAD_REQUEST)

    group = Group.objects.select_related('organisation').filter(id=group_uuid).first()
    if not group:
        return Response({"error": "Group not found"}, status=status.HTTP_404_NOT_FOUND)

    request_app_user = get_or_create_app_user(request.user)
    if not user_belongs_to_group(group, request_app_user):
        return Response(
            {"detail": "You do not have permission to view members of this group."},
            status=status.HTTP_403_FORBIDDEN,
        )

    target_user = User.objects.filter(username=username).first()
    if not target_user:
        return Response({"error": "User not found"}, status=status.HTTP_404_NOT_FOUND)

    target_app_user = AppUser.objects.filter(user=target_user).first()
    if not target_app_user:
        return Response({"detail": "User is not a member of this group."}, status=status.HTTP_404_NOT_FOUND)

    membership = (
        GroupMember.objects.filter(group=group, user=target_app_user)
        .select_related('group__organisation', 'user__user')
        .first()
    )
    if membership:
        return Response(GroupMemberDetailSerializer(membership).data, status=status.HTTP_200_OK)

    if group.group_admin_id == target_app_user.id:
        return Response(
            {
                "id": None,
                "group": str(group.id),
                "group_name": group.group_name,
                "organisation": str(group.organisation_id),
                "organisation_name": group.organisation.org_name,
                "user": target_app_user.id,
                "user_id": target_user.id,
                "username": target_user.username,
                "email": target_user.email,
                "avatar": target_app_user.avatar,
                "role": GroupMember.Role.ADMIN,
                "is_group_admin": True,
                "is_org_owner": group.organisation.owner_id == target_app_user.id,
                "joined_at": group.created_at,
            },
            status=status.HTTP_200_OK,
        )

    return Response(
        {"detail": "User is not a member of this group."},
        status=status.HTTP_404_NOT_FOUND,
    )


@swagger_auto_schema(
    method='post',
    operation_summary='Add member to group',
    operation_description=(
        'Add a registered user to a group by username. Requires JWT authentication.\n\n'
        '**Rules:**\n'
        '- Only a group **ADMIN** can add new members.\n'
        '- The target username must exist in the system.\n'
        '- The user cannot already be a member of the group.\n'
        '- Optional body parameter `role` can be `"member"` (default) or `"admin"`.'
    ),
    tags=['Group Members'],
    security=[{'Bearer': []}],
    manual_parameters=[PARAM_GROUP_ID, PARAM_USERNAME],
    request_body=ADD_MEMBER_BODY,
    consumes=['application/json'],
    produces=['application/json'],
    responses={
        201: openapi.Response('Member added successfully', GroupMemberSerializer),
        400: openapi.Response('User already in group / Validation error', SCHEMA_ERROR_400),
        401: openapi.Response('Unauthorized', SCHEMA_ERROR_401),
        403: openapi.Response('Forbidden - Only group admins can add members', SCHEMA_ERROR_403),
        404: openapi.Response('User or Group not found', SCHEMA_ERROR_404),
    },
)
@api_view(['POST'])
@permission_classes([IsAuthenticated])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def add_member_group(request, params, username):
    # Check whether the new member exists
    new_user = User.objects.filter(username=username).first()
    if not new_user:
        return Response({"error": "No User Found"}, status=status.HTTP_404_NOT_FOUND)

    new_app_user = get_or_create_app_user(new_user)

    # Check whether the group exists
    group = Group.objects.filter(id=params).first()
    if not group:
        return Response(
            {"error": "Group not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    # Verify the requesting user's role in this group
    request_app_user = get_or_create_app_user(request.user)
    is_admin = (
        GroupMember.objects.filter(
            group=group,
            user=request_app_user,
            role=GroupMember.Role.ADMIN,
        ).exists()
        or (group.group_admin == request_app_user)
        or (group.organisation.owner == request_app_user)
    )

    if is_admin:
        if GroupMember.objects.filter(group=group, user=new_app_user).exists():
            return Response(
                {"detail": "User is already a member of this group."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        role = request.data.get('role', GroupMember.Role.MEMBER)
        if role not in GroupMember.Role.values:
            role = GroupMember.Role.MEMBER

        member = GroupMember.objects.create(
            group=group,
            user=new_app_user,
            role=role,
        )

        serializer = GroupMemberSerializer(member)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    return Response(
        {"detail": "You do not have permission to add members to this group."},
        status=status.HTTP_403_FORBIDDEN,
    )





@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def remove_group_member(request, params, username):
    # Find the target user
    new_user = User.objects.filter(username=username).first()

    if not new_user:
        return Response(
            {"error": "User not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    new_app_user = get_or_create_app_user(new_user)

    # Find the group by its ID
    group = Group.objects.filter(id=params).first()

    if not group:
        return Response(
            {"error": "Group not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    request_app_user = get_or_create_app_user(request.user)

    # Check admin permissions
    is_admin = (
        GroupMember.objects.filter(
            group=group,
            user=request_app_user,
            role=GroupMember.Role.ADMIN,
        ).exists()
        or group.group_admin == request_app_user
        or group.organisation.owner == request_app_user
    )

    if not is_admin:
        return Response(
            {"detail": "You do not have permission to remove members from this group."},
            status=status.HTTP_403_FORBIDDEN,
        )

    # Find the target membership
    group_member = GroupMember.objects.filter(
        group=group,
        user=new_app_user,
    )

    if not group_member.exists():
        return Response(
            {"detail": "User is not a member of this group."},
            status=status.HTTP_404_NOT_FOUND,
        )

    target_user_id = new_user.id
    target_group_id = str(group.id)
    group_member.delete()

    messaging_url = os.environ.get("MESSAGING_SERVER_URL", "").strip().rstrip("/")
    internal_secret = os.environ.get("MESSAGING_INTERNAL_SECRET", "")
    if messaging_url:
        def _notify_revocation():
            def _send():
                try:
                    http_requests.post(
                        f"{messaging_url}/internal/membership-revoked",
                        json={"groupId": target_group_id, "userId": target_user_id},
                        headers={"X-Internal-Secret": internal_secret},
                        timeout=2,
                    )
                except Exception as exc:
                    logging.getLogger(__name__).warning(
                        "Failed to notify messaging server of membership revocation: %s", exc
                    )

            threading.Thread(target=_send, daemon=True).start()

        transaction.on_commit(_notify_revocation)

    return Response(
        {
            "detail": (
                f"User {username} has been removed "
                f"from {group.group_name}."
            )
        },
        status=status.HTTP_200_OK,
    )



