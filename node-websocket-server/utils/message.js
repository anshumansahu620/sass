/**
 * utils/message.js
 * ============================================================================
 * MongoDB Message Service.
 * Provides functions to save chat messages, query room history, and paginate.
 */

const { getDB } = require('./db');

const COLLECTION_NAME = 'messages';

/**
 * Persists a new chat message to MongoDB.
 * @param {Object} params
 * @param {string} params.room - Room / Group UUID
 * @param {number|string} params.userId - Django auth.User.id
 * @param {string} params.username - Username
 * @param {string} params.content - Message text
 * @returns {Promise<Object>} Inserted message document
 */
async function saveMessage({ room, userId, username, content }) {
  if (!room || !content) {
    throw new Error('Room and content are required to save message');
  }

  const db = getDB();
  const col = db.collection(COLLECTION_NAME);

  const doc = {
    room: String(room).trim(),
    userId: Number(userId),
    username: String(username || `user_${userId}`),
    content: String(content).trim(),
    createdAt: new Date(),
  };

  const result = await col.insertOne(doc);
  return {
    id: result.insertedId.toString(),
    room: doc.room,
    userId: doc.userId,
    user: doc.username,
    msg: doc.content,
    createdAt: doc.createdAt.toISOString()
  };
}

/**
 * Loads recent messages for a room ordered chronologically.
 * @param {string} room - Room / Group UUID
 * @param {number} limit - Maximum number of messages to return (default 50)
 * @param {string} [currentUserId] - Optional user ID to calculate `mine: boolean`
 * @returns {Promise<Array>} Array of message objects
 */
async function getRoomHistory(room, limit = 50, currentUserId = null) {
  if (!room) return [];

  const db = getDB();
  const col = db.collection(COLLECTION_NAME);

  // Query latest messages in descending order, then reverse for chronological display
  const docs = await col
    .find({ room: String(room).trim() })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();

  return docs.reverse().map((d) => ({
    id: d._id.toString(),
    room: d.room,
    user_id: d.userId,
    user: d.username,
    msg: d.content,
    created_at: d.createdAt ? d.createdAt.toISOString() : new Date().toISOString(),
    mine: currentUserId !== null && Number(d.userId) === Number(currentUserId)
  }));
}

/**
 * Counts total messages stored in a room.
 * @param {string} room
 * @returns {Promise<number>}
 */
async function getRoomMessageCount(room) {
  const db = getDB();
  const col = db.collection(COLLECTION_NAME);
  return col.countDocuments({ room: String(room).trim() });
}

module.exports = {
  saveMessage,
  getRoomHistory,
  getRoomMessageCount
};
