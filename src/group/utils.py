from rest_framework.permissions import BasePermission
from core.models import AppUser
from group.models import GroupMember


def user_belongs_to_group(group, app_user) -> bool:
    """Return True if app_user is a member, group_admin, or parent org owner."""
    if not group or not app_user:
        return False
    return (
        group.group_admin_id == app_user.id
        or group.organisation.owner_id == app_user.id
        or GroupMember.objects.filter(group=group, user=app_user).exists()
    )


def user_belongs_to_organisation(organisation, app_user) -> bool:
    """Return True if app_user owns the org or belongs to any group within it."""
    if not organisation or not app_user:
        return False
    if organisation.owner_id == app_user.id:
        return True
    return (
        organisation.groups.filter(group_admin=app_user).exists()
        or GroupMember.objects.filter(group__organisation=organisation, user=app_user).exists()
    )


class IsOwner(BasePermission):
    def has_object_permission(self, request, view, obj):
        return obj.owner is not None and obj.owner.user == request.user


class IsGroupAdmin(BasePermission):
    def has_object_permission(self, request, view, obj):
        if not request.user or not request.user.is_authenticated:
            return False
        app_user = AppUser.objects.filter(user=request.user).first()
        if not app_user:
            return False
        if obj.group_admin and obj.group_admin.id == app_user.id:
            return True
        return GroupMember.objects.filter(
            group=obj, user=app_user, role=GroupMember.Role.ADMIN
        ).exists()
