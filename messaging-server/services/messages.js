const { randomUUID } = require('node:crypto');
const { query } = require('../config/db');
const { isValidUuid, userBelongsToGroup, getAuthorizedRoom } = require('./membership');

const MAX_MESSAGE_LENGTH = 4000;
const ALLOWED_MESSAGE_TYPES = new Set(['text', 'file', 'system']);

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function listGroupRoomsOrCreateDefault({ appUserId, groupId }) {
  if (!isValidUuid(groupId)) {
    throw createHttpError(400, 'Invalid groupId UUID');
  }

  const authorized = await userBelongsToGroup(appUserId, groupId);
  if (!authorized) {
    throw createHttpError(403, 'You do not belong to this group');
  }

  const existing = await query(
    `SELECT id, room_type, group_id, owner_id, name, created_by_id, created_at
     FROM chat_room
     WHERE room_type = 'group_channel' AND group_id = $1::uuid
     ORDER BY created_at ASC`,
    [groupId]
  );

  if (existing.rows.length > 0) {
    return existing.rows;
  }

  // Auto-create default #general channel idempotently if group has no rooms yet
  await query(
    `INSERT INTO chat_room (id, room_type, group_id, owner_id, name, created_by_id)
     VALUES ($1::uuid, 'group_channel', $2::uuid, NULL, 'general', $3)
     ON CONFLICT (group_id, LOWER(name)) WHERE room_type = 'group_channel' DO NOTHING`,
    [randomUUID(), groupId, Number(appUserId)]
  );

  const reloaded = await query(
    `SELECT id, room_type, group_id, owner_id, name, created_by_id, created_at
     FROM chat_room
     WHERE room_type = 'group_channel' AND group_id = $1::uuid
     ORDER BY created_at ASC`,
    [groupId]
  );
  return reloaded.rows;
}

async function getOrCreatePersonalRoom({ appUserId, username }) {
  const roomName = `${username || 'personal'}-vault`.slice(0, 120);
  await query(
    `INSERT INTO chat_room (id, room_type, group_id, owner_id, name, created_by_id)
     VALUES ($1::uuid, 'personal_storage', NULL, $2, $3, $2)
     ON CONFLICT (owner_id) WHERE room_type = 'personal_storage' DO NOTHING`,
    [randomUUID(), Number(appUserId), roomName]
  );

  const { rows } = await query(
    `SELECT id, room_type, group_id, owner_id, name, created_by_id, created_at
     FROM chat_room
     WHERE room_type = 'personal_storage' AND owner_id = $1
     LIMIT 1`,
    [Number(appUserId)]
  );

  return rows[0];
}

async function createGroupRoom({ appUserId, groupId, name }) {
  if (!isValidUuid(groupId)) {
    throw createHttpError(400, 'Invalid groupId UUID');
  }

  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName || cleanName.length > 120) {
    throw createHttpError(400, 'Room name must be between 1 and 120 characters');
  }

  const authorized = await userBelongsToGroup(appUserId, groupId);
  if (!authorized) {
    throw createHttpError(403, 'You do not belong to this group');
  }

  try {
    const { rows } = await query(
      `INSERT INTO chat_room (id, room_type, group_id, owner_id, name, created_by_id)
       VALUES ($1::uuid, 'group_channel', $2::uuid, NULL, $3, $4)
       RETURNING id, room_type, group_id, owner_id, name, created_by_id, created_at`,
      [randomUUID(), groupId, cleanName, Number(appUserId)]
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') {
      throw createHttpError(409, `Channel '${cleanName}' already exists in this group`);
    }
    throw err;
  }
}

async function getRoomMessages({ appUserId, roomId, before = null, limit = 50 }) {
  const room = await getAuthorizedRoom(appUserId, roomId);
  if (!room) {
    throw createHttpError(403, 'Room not found or access denied');
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const params = [room.id, safeLimit];
  let beforeClause = '';

  if (before) {
    const parsedDate = new Date(before);
    if (Number.isNaN(parsedDate.getTime())) {
      throw createHttpError(400, 'Invalid before cursor timestamp');
    }
    params.push(parsedDate.toISOString());
    beforeClause = `AND m.created_at < $3::timestamptz`;
  }

  const { rows } = await query(
    `SELECT * FROM (
       SELECT
         m.id,
         m.room_id,
         m.group_id,
         m.sender_id,
         u.id AS sender_user_id,
         u.username AS sender_username,
         au.avatar AS sender_avatar,
         m.content,
         m.message_type,
         m.metadata,
         m.created_at,
         m.edited_at,
         COALESCE(
           json_agg(
             json_build_object(
               'id', a.id,
               'file_name', a.file_name,
               'mime_type', a.mime_type,
               'size_bytes', a.size_bytes,
               'sha256', a.sha256,
               'created_at', a.created_at
             )
           ) FILTER (WHERE a.id IS NOT NULL),
           '[]'::json
         ) AS attachments
       FROM chat_message m
       JOIN core_appuser au ON au.id = m.sender_id
       JOIN auth_user u ON u.id = au.user_id
       LEFT JOIN chat_attachment a ON a.message_id = m.id
       WHERE m.room_id = $1::uuid
         AND m.deleted_at IS NULL
         ${beforeClause}
       GROUP BY m.id, u.id, u.username, au.avatar
       ORDER BY m.created_at DESC
       LIMIT $2
     ) sub
     ORDER BY sub.created_at ASC`,
    params
  );

  return rows;
}

/**
 * Verifies membership/ownership and inserts chat_message (and optionally links an attachment)
 * in a single atomic SQL round-trip against Neon PostgreSQL.
 */
async function sendMessageAtomic({
  appUserId,
  roomId,
  content,
  messageType = 'text',
  attachmentId = null,
}) {
  if (!isValidUuid(roomId)) {
    throw createHttpError(400, 'Invalid roomId UUID');
  }

  const cleanContent = typeof content === 'string' ? content.trim() : '';
  if (!cleanContent || cleanContent.length > MAX_MESSAGE_LENGTH) {
    throw createHttpError(400, `Message content must be between 1 and ${MAX_MESSAGE_LENGTH} characters`);
  }

  const cleanType = ALLOWED_MESSAGE_TYPES.has(messageType) ? messageType : 'text';
  if (attachmentId !== null && attachmentId !== undefined && !isValidUuid(String(attachmentId))) {
    throw createHttpError(400, 'Invalid attachmentId UUID');
  }

  const messageId = randomUUID();
  const validAttachmentUuid = attachmentId ? String(attachmentId).trim() : null;

  const { rows } = await query(
    `WITH authorized_room AS (
       SELECT r.id, r.group_id
       FROM chat_room r
       LEFT JOIN group_group g ON g.id = r.group_id
       LEFT JOIN group_organisation o ON o.id = g.organisation_id
       WHERE r.id = $2::uuid
         AND (
           (r.room_type = 'personal_storage' AND r.owner_id = $3)
           OR (
             r.room_type = 'group_channel'
             AND r.group_id IS NOT NULL
             AND (
               g.group_admin_id = $3
               OR o.owner_id = $3
               OR EXISTS (
                 SELECT 1 FROM group_groupmember gm
                 WHERE gm.group_id = g.id AND gm.user_id = $3
               )
             )
           )
         )
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO chat_message (id, room_id, group_id, sender_id, content, message_type, metadata)
       SELECT $1::uuid, ar.id, ar.group_id, $3, $4, $5, '{}'::jsonb
       FROM authorized_room ar
       RETURNING id, room_id, group_id, sender_id, content, message_type, metadata, created_at, edited_at
     ),
     linked_attachment AS (
       UPDATE chat_attachment a
       SET message_id = ins.id
       FROM inserted ins
       WHERE $6::uuid IS NOT NULL
         AND a.id = $6::uuid
         AND a.room_id = ins.room_id
         AND a.uploader_id = $3
         AND a.message_id IS NULL
       RETURNING a.id, a.file_name, a.mime_type, a.size_bytes, a.sha256, a.created_at
     )
     SELECT
       ins.id,
       ins.room_id,
       ins.group_id,
       ins.sender_id,
       u.id AS sender_user_id,
       u.username AS sender_username,
       au.avatar AS sender_avatar,
       ins.content,
       ins.message_type,
       ins.metadata,
       ins.created_at,
       ins.edited_at,
       COALESCE(
         (SELECT json_agg(
           json_build_object(
             'id', la.id,
             'file_name', la.file_name,
             'mime_type', la.mime_type,
             'size_bytes', la.size_bytes,
             'sha256', la.sha256,
             'created_at', la.created_at
           )
         ) FROM linked_attachment la),
         '[]'::json
       ) AS attachments
     FROM inserted ins
     JOIN core_appuser au ON au.id = ins.sender_id
     JOIN auth_user u ON u.id = au.user_id`,
    [messageId, roomId.trim(), Number(appUserId), cleanContent, cleanType, validAttachmentUuid]
  );

  if (rows.length === 0) {
    throw createHttpError(403, 'Membership revoked or unauthorized for this room');
  }

  return rows[0];
}

module.exports = {
  MAX_MESSAGE_LENGTH,
  listGroupRoomsOrCreateDefault,
  getOrCreatePersonalRoom,
  createGroupRoom,
  getRoomMessages,
  sendMessageAtomic,
};
