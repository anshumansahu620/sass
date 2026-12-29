const { pool } = require('./db');

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS chat_room (
  id UUID PRIMARY KEY,
  room_type TEXT NOT NULL CHECK (room_type IN ('group_channel', 'personal_storage')),
  group_id UUID REFERENCES group_group(id) ON DELETE CASCADE,
  owner_id BIGINT REFERENCES core_appuser(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  created_by_id BIGINT REFERENCES core_appuser(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_room_type_ownership_chk CHECK (
    (room_type = 'group_channel' AND group_id IS NOT NULL)
    OR
    (room_type = 'personal_storage' AND owner_id IS NOT NULL AND group_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_room_personal_owner
  ON chat_room (owner_id)
  WHERE room_type = 'personal_storage';

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_room_group_channel_name
  ON chat_room (group_id, LOWER(name))
  WHERE room_type = 'group_channel';

CREATE INDEX IF NOT EXISTS idx_chat_room_group_id
  ON chat_room (group_id)
  WHERE group_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_message (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
  group_id UUID REFERENCES group_group(id) ON DELETE CASCADE,
  sender_id BIGINT NOT NULL REFERENCES core_appuser(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'file', 'system')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_chat_message_room_created
  ON chat_message (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_message_sender_created
  ON chat_message (sender_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_attachment (
  id UUID PRIMARY KEY,
  message_id UUID REFERENCES chat_message(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
  uploader_id BIGINT NOT NULL REFERENCES core_appuser(id) ON DELETE CASCADE,
  object_key TEXT UNIQUE NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(127) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 CHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_attachment_room_id
  ON chat_attachment (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_attachment_message_id
  ON chat_attachment (message_id)
  WHERE message_id IS NOT NULL;
`;

async function initSchema() {
  await pool.query(SCHEMA_SQL);
  console.log('[Schema] chat_room, chat_message, and chat_attachment verified.');
}

module.exports = {
  initSchema,
};
