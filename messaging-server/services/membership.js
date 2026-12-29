const { query } = require('../config/db');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Mirrors src/pert_graph/models.py:is_user_in_group
 * Authorized if appUserId is in group_groupmember, is group_admin, or is org owner.
 */
async function userBelongsToGroup(appUserId, groupId) {
  if (!isValidUuid(groupId)) return false;

  const { rows } = await query(
    `SELECT 1
     FROM group_group g
     JOIN group_organisation o ON o.id = g.organisation_id
     WHERE g.id = $1::uuid
       AND (
         g.group_admin_id = $2
         OR o.owner_id = $2
         OR EXISTS (
           SELECT 1
           FROM group_groupmember gm
           WHERE gm.group_id = g.id AND gm.user_id = $2
         )
       )
     LIMIT 1`,
    [groupId.trim(), Number(appUserId)]
  );

  return rows.length > 0;
}

/**
 * Resolves a room and verifies whether appUserId is authorized to access it.
 * - group_channel: must pass userBelongsToGroup(appUserId, room.group_id)
 * - personal_storage: room.owner_id must equal appUserId
 */
async function getAuthorizedRoom(appUserId, roomId) {
  if (!isValidUuid(roomId)) return null;

  const { rows } = await query(
    `SELECT r.id, r.room_type, r.group_id, r.owner_id, r.name, r.created_by_id, r.created_at
     FROM chat_room r
     LEFT JOIN group_group g ON g.id = r.group_id
     LEFT JOIN group_organisation o ON o.id = g.organisation_id
     WHERE r.id = $1::uuid
       AND (
         (
           r.room_type = 'personal_storage'
           AND r.owner_id = $2
         )
         OR (
           r.room_type = 'group_channel'
           AND r.group_id IS NOT NULL
           AND (
             g.group_admin_id = $2
             OR o.owner_id = $2
             OR EXISTS (
               SELECT 1
               FROM group_groupmember gm
               WHERE gm.group_id = g.id AND gm.user_id = $2
             )
           )
         )
       )
     LIMIT 1`,
    [roomId.trim(), Number(appUserId)]
  );

  return rows[0] || null;
}

async function listRoomIdsForGroup(groupId) {
  if (!isValidUuid(groupId)) return [];
  const { rows } = await query(
    `SELECT id FROM chat_room WHERE room_type = 'group_channel' AND group_id = $1::uuid`,
    [groupId.trim()]
  );
  return rows.map((r) => String(r.id));
}

module.exports = {
  isValidUuid,
  userBelongsToGroup,
  getAuthorizedRoom,
  listRoomIdsForGroup,
};
