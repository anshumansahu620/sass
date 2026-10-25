"""
view2.py  --  DEMONSTRATION FILE (do NOT wire to production urls.py yet)
============================================================================
This file shows exactly how Django will:
  1. Publish group membership changes to Redis (Pub/Sub + SET)
  2. Expose a verification endpoint so you can inspect what Redis holds

REDIS KEY DESIGN
-----------------
  Key   : group:{group_uuid}:members
  Type  : Redis SET
  Values: Django auth.User.id  (integer, stored as string)

WHY User.id (not AppUser.id)?
-------------------------------
  SimpleJWT payload = { "user_id": <auth.User.id>, ... }
  AppUser.user_id   = <auth.User.id>   (OneToOneField FK column)

  So  AppUser.user_id == auth.User.id  == JWT's user_id

  Storing User.id means Node.js can compare directly with the JWT
  payload without any extra Redis lookup.

PUB/SUB CHANNEL DESIGN
------------------------
  Channel : group_membership_changes
  Message : JSON  { "event": "added"|"removed", "group_id": "...", "user_id": ... }

  The SET is the authoritative gate; Pub/Sub is the notification layer.
"""

import json
import redis as redis_lib
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from core.models import AppUser
from .models import Group, GroupMember

User = get_user_model()

# ============================================================================
# Redis Client Factory
# ============================================================================

# We use DB 0 for real-time membership so it stays separate from
# Django's cache which lives on DB 1 (REDIS_URL=redis://redis:6379/1).
#
# Add this to .env:  REDIS_URL_WS=redis://redis:6379/0
# Add to settings.py: REDIS_URL_WS = os.getenv("REDIS_URL_WS", "redis://127.0.0.1:6379/0")
REDIS_WS_URL = getattr(settings, 'REDIS_URL_WS', 'redis://127.0.0.1:6379/0')


def get_redis() -> redis_lib.Redis:
    """
    Returns a Redis client connected to DB 0 (the real-time membership DB).
    redis-py is thread-safe so this can be called per-request.
    """
    return redis_lib.from_url(REDIS_WS_URL, decode_responses=True)


# ============================================================================
# Redis Publisher Helpers
# ============================================================================

def _membership_key(group_id: str) -> str:
    """Canonical Redis key for a group's member set."""
    return f"group:{group_id}:members"


PUBSUB_CHANNEL = "group_membership_changes"


def publish_member_added(group_id: str, django_user_id: int) -> bool:
    """
    Called after a GroupMember row is CREATED in Postgres.

    Operations:
      1. SADD   -- add user to the group's Redis SET   (O(1), idempotent)
      2. PUBLISH -- broadcast the event on the pub/sub channel
    """
    r = get_redis()
    key = _membership_key(group_id)

    # 1) Add to the SET
    added = r.sadd(key, str(django_user_id))

    # 2) Broadcast on the channel
    r.publish(PUBSUB_CHANNEL, json.dumps({
        "event": "added",
        "group_id": group_id,
        "user_id": django_user_id,
    }))

    return bool(added)   # True = newly added, False = was already in SET


def publish_member_removed(group_id: str, django_user_id: int) -> bool:
    """
    Called after a GroupMember row is DELETED from Postgres.

    Operations:
      1. SREM    -- remove user from the Redis SET   (O(1), safe if missing)
      2. PUBLISH -- broadcast kick event so Node.js can disconnect the socket
    """
    r = get_redis()
    key = _membership_key(group_id)

    # 1) Remove from SET
    removed = r.srem(key, str(django_user_id))

    # 2) Broadcast kick event
    r.publish(PUBSUB_CHANNEL, json.dumps({
        "event": "removed",
        "group_id": group_id,
        "user_id": django_user_id,
    }))

    return bool(removed)   # True = was a member and removed


def sync_group_to_redis(group_id: str, django_user_ids: list) -> None:
    """Full re-sync: deletes the key and rebuilds from scratch."""
    r = get_redis()
    key = _membership_key(group_id)
    r.delete(key)
    if django_user_ids:
        r.sadd(key, *[str(uid) for uid in django_user_ids])


# ============================================================================
# DEMO VIEW 1 -- Add a member AND publish to Redis
# ============================================================================

@api_view(["POST"])
@permission_classes([IsAuthenticated])
def demo_add_member(request, group_id, username):
    """
    POST /group/demo/<group_id>/add/<username>/

    Adds username to group_id and publishes the change to Redis.
    Returns the full Redis state AFTER the operation for verification.
    """
    group = Group.objects.filter(id=group_id).first()
    if not group:
        return Response({"error": "Group not found"}, status=status.HTTP_404_NOT_FOUND)

    target_user = User.objects.filter(username=username).first()
    if not target_user:
        return Response({"error": "User not found"}, status=status.HTTP_404_NOT_FOUND)

    target_app_user = AppUser.objects.filter(user=target_user).first()
    if not target_app_user:
        return Response({"error": "AppUser profile not found"}, status=status.HTTP_404_NOT_FOUND)

    caller_app_user = AppUser.objects.filter(user=request.user).first()
    is_admin = (
        GroupMember.objects.filter(group=group, user=caller_app_user, role=GroupMember.Role.ADMIN).exists()
        or group.group_admin == caller_app_user
    )
    if not is_admin:
        return Response({"error": "Only group admins can add members"}, status=status.HTTP_403_FORBIDDEN)

    if GroupMember.objects.filter(group=group, user=target_app_user).exists():
        return Response({"error": "User is already a member"}, status=status.HTTP_400_BAD_REQUEST)

    # Write to Postgres first
    GroupMember.objects.create(group=group, user=target_app_user, role=GroupMember.Role.MEMBER)

    # Then publish to Redis
    # NOTE: target_user.id == AppUser.user_id == JWT payload user_id
    newly_added = publish_member_added(str(group.id), target_user.id)

    # Read back from Redis so caller can verify immediately
    r = get_redis()
    redis_members = sorted(list(r.smembers(_membership_key(str(group.id)))))

    return Response({
        "status": "ok",
        "added_user": username,
        "django_user_id_stored": target_user.id,     # Stored in Redis SET
        "app_user_id_not_stored": target_app_user.id, # Different PK -- NOT in Redis
        "redis_key": _membership_key(str(group.id)),
        "sadd_result": newly_added,                   # True = freshly added to SET
        "redis_members_now": redis_members,           # Entire SET after operation
        "pubsub_channel": PUBSUB_CHANNEL,
        "note": "django_user_id_stored == JWT payload user_id -- Node.js can compare directly"
    }, status=status.HTTP_201_CREATED)


# ============================================================================
# DEMO VIEW 2 -- Remove a member AND publish to Redis
# ============================================================================

@api_view(["DELETE", "POST"])
@permission_classes([IsAuthenticated])
def demo_remove_member(request, group_id, username):
    """
    DELETE /group/demo/<group_id>/remove/<username>/

    Removes username from group, fires SREM, publishes kick event.
    Returns the Redis state AFTER so you can confirm the member is gone.
    """
    group = Group.objects.filter(id=group_id).first()
    if not group:
        return Response({"error": "Group not found"}, status=status.HTTP_404_NOT_FOUND)

    target_user = User.objects.filter(username=username).first()
    if not target_user:
        return Response({"error": "User not found"}, status=status.HTTP_404_NOT_FOUND)

    target_app_user = AppUser.objects.filter(user=target_user).first()
    if not target_app_user:
        return Response({"error": "AppUser profile not found"}, status=status.HTTP_404_NOT_FOUND)

    caller_app_user = AppUser.objects.filter(user=request.user).first()
    is_admin = (
        GroupMember.objects.filter(group=group, user=caller_app_user, role=GroupMember.Role.ADMIN).exists()
        or group.group_admin == caller_app_user
    )
    if not is_admin:
        return Response({"error": "Only group admins can remove members"}, status=status.HTTP_403_FORBIDDEN)

    membership = GroupMember.objects.filter(group=group, user=target_app_user).first()
    if not membership:
        return Response({"error": "User is not a member of this group"}, status=status.HTTP_404_NOT_FOUND)

    # Delete from Postgres first
    membership.delete()

    # Then publish to Redis (SREM + kick event)
    was_removed = publish_member_removed(str(group.id), target_user.id)

    # Read back from Redis to confirm
    r = get_redis()
    redis_members = sorted(list(r.smembers(_membership_key(str(group.id)))))

    return Response({
        "status": "ok",
        "removed_user": username,
        "django_user_id": target_user.id,
        "redis_key": _membership_key(str(group.id)),
        "srem_result": was_removed,            # True = was present and removed
        "redis_members_now": redis_members,    # Confirm user ID is absent
        "pubsub_channel": PUBSUB_CHANNEL,
        "note": "Node.js subscribed to group_membership_changes will receive the removed event"
    }, status=status.HTTP_200_OK)


# ============================================================================
# VERIFICATION VIEW -- Inspect Redis directly from the API
# ============================================================================

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def redis_inspect_group(request, group_id):
    """
    GET /group/demo/<group_id>/redis-inspect/

    Cross-references Redis vs Postgres so you can catch drift.
    Use this after add/remove calls to confirm Redis is correct.

    Key fields in the response:
      is_in_sync           -- True if Redis and Postgres agree exactly
      in_redis_not_postgres -- Orphaned entries in Redis (should be empty)
      in_postgres_not_redis -- Members missing from Redis (run backfill cmd)
    """
    group = Group.objects.filter(id=group_id).first()
    if not group:
        return Response({"error": "Group not found"}, status=status.HTTP_404_NOT_FOUND)

    r = get_redis()
    key = _membership_key(group_id)

    # Redis state
    redis_ids = sorted(list(r.smembers(key)))   # e.g. ["3", "7", "12"]
    ttl = r.ttl(key)                             # -1 = persistent, -2 = key missing

    # Postgres state -- use user.id (== JWT user_id) for a fair comparison
    memberships = GroupMember.objects.filter(group=group).select_related('user__user')
    postgres_ids = sorted([str(m.user.user_id) for m in memberships])

    in_redis_not_postgres = sorted(set(redis_ids) - set(postgres_ids))
    in_postgres_not_redis = sorted(set(postgres_ids) - set(redis_ids))
    is_in_sync = (redis_ids == postgres_ids)

    return Response({
        "group_id": str(group.id),
        "group_name": group.group_name,
        "redis_key": key,
        "ttl_seconds": ttl,                          # -1 = no expiry (correct)
        "members_count_in_redis": len(redis_ids),
        "members_count_in_postgres": len(postgres_ids),
        "user_ids_in_redis": redis_ids,              # These == JWT payload user_id
        "user_ids_in_postgres": postgres_ids,
        "is_in_sync": is_in_sync,                   # Should be True
        "drift": {
            "in_redis_not_postgres": in_redis_not_postgres,
            "in_postgres_not_redis": in_postgres_not_redis,
        },
        "fix_hint": "If is_in_sync is False, run: python manage.py sync_groups_to_redis",
        "redis_cli_commands": {
            "see_all_group_keys":  "KEYS group:*",
            "see_this_groups_set": f"SMEMBERS {key}",
            "check_one_user":      f"SISMEMBER {key} <user_id>",
            "count_members":       f"SCARD {key}",
            "watch_pubsub":        f"SUBSCRIBE {PUBSUB_CHANNEL}",
        }
    }, status=status.HTTP_200_OK)


# ============================================================================
# HOW TO WIRE THESE DEMO ROUTES (temporary, for testing only)
# ============================================================================
#
# In src/group/urls.py, temporarily add:
#
#   from . import view2
#
#   urlpatterns += [
#       path('demo/<str:group_id>/add/<str:username>/',    view2.demo_add_member,      name='demo-add'),
#       path('demo/<str:group_id>/remove/<str:username>/', view2.demo_remove_member,   name='demo-remove'),
#       path('demo/<str:group_id>/redis-inspect/',         view2.redis_inspect_group,  name='redis-inspect'),
#   ]
#
# ============================================================================
# HOW TO VERIFY IN REDIS-CLI
# ============================================================================
#
#   docker compose exec redis redis-cli
#   SELECT 0
#   KEYS group:*
#   SMEMBERS group:<group-uuid>:members
#   SISMEMBER group:<group-uuid>:members <user_id>   -- 1=yes, 0=no
#   SCARD group:<group-uuid>:members                 -- count
#   SUBSCRIBE group_membership_changes               -- watch live events
#
# ============================================================================
