from rest_framework.permissions import BasePermission
from core.models import AppUser
from group.models import GroupMember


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
