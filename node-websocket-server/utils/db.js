/**
 * utils/db.js
 * ============================================================================
 * MongoDB connection manager for persistent chat storage.
 * Handles database connection pooling, reconnect logic, and index creation.
 */

const { MongoClient } = require('mongodb');

const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/chatapp';
const DB_NAME = process.env.MONGO_DB_NAME || 'chatapp';

let client = null;
let db = null;

async function connectDB() {
  if (db) return db;

  try {
    console.log(`[MongoDB] Connecting to ${MONGO_URL}...`);
    client = new MongoClient(MONGO_URL, {
      maxPoolSize: 20,
      serverSelectionTimeoutMS: 5000,
    });

    await client.connect();
    db = client.db(DB_NAME);
    console.log(`[MongoDB] Connected successfully to database: '${DB_NAME}'`);

    // Ensure compound index for fast room history queries: { room: 1, createdAt: -1 }
    const messagesCol = db.collection('messages');
    await messagesCol.createIndex({ room: 1, createdAt: -1 });
    await messagesCol.createIndex({ userId: 1, createdAt: -1 });
    console.log(`[MongoDB] Indexes verified on collection 'messages'`);

    return db;
  } catch (err) {
    console.error(`[MongoDB] Connection failed: ${err.message}`);
    throw err;
  }
}

function getDB() {
  if (!db) {
    throw new Error('Database not initialized. Call connectDB() first.');
  }
  return db;
}

async function closeDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    console.log('[MongoDB] Connection closed.');
  }
}

module.exports = {
  connectDB,
  getDB,
  closeDB,
  MONGO_URL,
  DB_NAME
};
