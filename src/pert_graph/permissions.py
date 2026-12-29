from rest_framework import permissions
from core.models import AppUser
from group.models import Group, GroupMember
from .models import Objective, Node, Edge, is_user_in_group


def get_app_user(request):
    if not request.user or not request.user.is_authenticated:
        return None
    app_user, _ = AppUser.objects.get_or_create(user=request.user)
    return app_user


def is_group_admin(group: Group, app_user: AppUser) -> bool:
    if not group or not app_user:
        return False
    return (
        GroupMember.objects.filter(
            group=group,
            user=app_user,
            role=GroupMember.Role.ADMIN,
        ).exists()
        or group.group_admin_id == app_user.id
        or group.organisation.owner_id == app_user.id
    )


def resolve_group_from_obj(obj):
    if isinstance(obj, Group):
        return obj
    if isinstance(obj, Objective):
        return obj.group
    if isinstance(obj, (Node, Edge)):
        return obj.objective.group
    return None


class IsPertGroupMember(permissions.BasePermission):
    """Allow access only to users belonging to the target object's Group."""

    message = "You do not belong to this group."

    def has_object_permission(self, request, view, obj):
        app_user = get_app_user(request)
        group = resolve_group_from_obj(obj)
        return is_user_in_group(group, app_user)


class IsCreatorOrGroupAdmin(permissions.BasePermission):
    """
    Requires group membership for all actions; mutations require being
    the object's creator or a group/org admin.
    """

    message = "You must be a member of this group and the creator or group admin to modify this resource."

    def has_object_permission(self, request, view, obj):
        app_user = get_app_user(request)
        group = resolve_group_from_obj(obj)
        if not is_user_in_group(group, app_user):
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        if is_group_admin(group, app_user):
            return True
        if hasattr(obj, "creator_id") and obj.creator_id == app_user.id:
            return True
        if isinstance(obj, Edge) and obj.objective.creator_id == app_user.id:
            return True
        return False
