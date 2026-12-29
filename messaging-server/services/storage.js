const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { query } = require('../config/db');
const { isValidUuid, getAuthorizedRoom } = require('./membership');

const MAX_ATTACHMENT_BYTES = Number(process.env.MAX_ATTACHMENT_BYTES || 25 * 1024 * 1024); // 25 MB
const PRESIGNED_EXPIRES_SECONDS = 60;

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

let s3Client = null;

function isStorageConfigured() {
  return Boolean(
    process.env.S3_BUCKET &&
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY
  );
}

function getS3Client() {
  if (!isStorageConfigured()) {
    const err = new Error('Private object storage (S3/R2/MinIO) is not configured');
    err.status = 503;
    throw err;
  }

  if (!s3Client) {
    s3Client = new S3Client({
      region: process.env.S3_REGION || 'auto',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  return s3Client;
}

function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || 'file')).replace(/[^\w.\-() ]+/g, '_').trim();
  return (base || 'file').slice(0, 255);
}

async function createPresignedUpload({ appUserId, roomId, fileName, mimeType, sizeBytes, sha256 = null }) {
  const room = await getAuthorizedRoom(appUserId, roomId);
  if (!room) {
    const err = new Error('Room not found or access denied');
    err.status = 403;
    throw err;
  }

  const cleanMime = String(mimeType || '').toLowerCase().trim();
  if (!ALLOWED_MIME_TYPES.has(cleanMime)) {
    const err = new Error(`Unsupported MIME type: ${cleanMime || 'empty'}`);
    err.status = 400;
    throw err;
  }

  const numericSize = Number(sizeBytes);
  if (!Number.isInteger(numericSize) || numericSize <= 0 || numericSize > MAX_ATTACHMENT_BYTES) {
    const err = new Error(`File size must be between 1 and ${MAX_ATTACHMENT_BYTES} bytes`);
    err.status = 400;
    throw err;
  }

  if (sha256 !== null && sha256 !== undefined && !/^[a-f0-9]{64}$/i.test(String(sha256))) {
    const err = new Error('Invalid sha256 hex digest');
    err.status = 400;
    throw err;
  }

  const client = getS3Client();
  const safeName = sanitizeFileName(fileName);
  const fileId = randomUUID();
  const objectKey = `rooms/${room.id}/${fileId}/${safeName}`;

  const putCmd = new PutObjectCommand({
    Bucket: process.env.S3_BUCKET,
    Key: objectKey,
    ContentType: cleanMime,
    ContentLength: numericSize,
  });

  const uploadUrl = await getSignedUrl(client, putCmd, { expiresIn: PRESIGNED_EXPIRES_SECONDS });

  const { rows } = await query(
    `INSERT INTO chat_attachment (id, message_id, room_id, uploader_id, object_key, file_name, mime_type, size_bytes, sha256)
     VALUES ($1::uuid, NULL, $2::uuid, $3, $4, $5, $6, $7, $8)
     RETURNING id, room_id, object_key, file_name, mime_type, size_bytes, sha256, created_at`,
    [fileId, room.id, Number(appUserId), objectKey, safeName, cleanMime, numericSize, sha256 ? String(sha256).toLowerCase() : null]
  );

  return {
    attachment: rows[0],
    uploadUrl,
    expiresInSeconds: PRESIGNED_EXPIRES_SECONDS,
  };
}

async function createPresignedDownload({ appUserId, fileId }) {
  if (!isValidUuid(fileId)) {
    const err = new Error('Invalid fileId UUID');
    err.status = 400;
    throw err;
  }

  const { rows } = await query(
    `SELECT a.id, a.room_id, a.object_key, a.file_name, a.mime_type, a.size_bytes
     FROM chat_attachment a
     WHERE a.id = $1::uuid
     LIMIT 1`,
    [fileId.trim()]
  );

  if (rows.length === 0) {
    const err = new Error('Attachment not found');
    err.status = 404;
    throw err;
  }

  const attachment = rows[0];
  const room = await getAuthorizedRoom(appUserId, String(attachment.room_id));
  if (!room) {
    const err = new Error('Access denied for this attachment');
    err.status = 403;
    throw err;
  }

  const client = getS3Client();
  const safeName = sanitizeFileName(attachment.file_name);
  const getCmd = new GetObjectCommand({
    Bucket: process.env.S3_BUCKET,
    Key: attachment.object_key,
    ResponseContentDisposition: `attachment; filename="${safeName}"`,
  });

  const downloadUrl = await getSignedUrl(client, getCmd, { expiresIn: PRESIGNED_EXPIRES_SECONDS });
  return {
    attachmentId: attachment.id,
    fileName: attachment.file_name,
    mimeType: attachment.mime_type,
    sizeBytes: Number(attachment.size_bytes),
    downloadUrl,
    expiresInSeconds: PRESIGNED_EXPIRES_SECONDS,
  };
}

module.exports = {
  MAX_ATTACHMENT_BYTES,
  ALLOWED_MIME_TYPES,
  isStorageConfigured,
  createPresignedUpload,
  createPresignedDownload,
};
