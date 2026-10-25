/**
 * index.js
 * ============================================================================
 * Synapse Real-Time Enterprise WebSocket Server
 * 
 * Modular architecture:
 *   - utils/db.js      -> MongoDB connection & compound indexing
 *   - utils/message.js -> MongoDB chat persistence & history queries
 *   - utils/auth.js    -> Django SimpleJWT verification & auth proxy
 *   - utils/user.js    -> Active user socket tracking (multi-tab support)
 *   - utils/redis.js   -> Redis DB 0 authorization cache & Pub/Sub instant kick
 */

const express = require('express');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { Server } = require('socket.io');

// Load environment variables (.env from parent workspace or local)
require('dotenv').config({ path: join(__dirname, '../.env') });
require('dotenv').config();

// Modular Utilities
const { connectDB, getDB, closeDB, MONGO_URL } = require('./utils/db');
const { saveMessage, getRoomHistory } = require('./utils/message');
const { socketAuthMiddleware, loginWithDjango, refreshTokenWithDjango } = require('./utils/auth');
const { registerUserSocket, unregisterUserSocket } = require('./utils/user');
const { 
  connectRedis, 
  isMemberOfGroup, 
  getGroupMembers, 
  listAllGroupsWithCounts, 
  getRedisStatus,
  REDIS_URL,
  PUBSUB_CHANNEL 
} = require('./utils/redis');

const PORT = process.env.PORT || 8080;

async function bootstrap() {
  console.log('='.repeat(65));
  console.log('  STARTING SYNAPSE WEBSOCKET SERVER (MONGODB + REDIS + SOCKET.IO)');
  console.log('='.repeat(65));

  // 1. Initialize MongoDB (Persistent Chat Store)
  await connectDB();

  // 2. Initialize Express & HTTP Server
  const app = express();
  app.use(express.json());
  const server = createServer(app);

  // 3. Initialize Socket.IO Server
  const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    connectionStateRecovery: {}
  });

  // 4. Initialize Redis Authorization Cache & Instant Revocation Subscriber
  await connectRedis(io);

  // 5. Socket.IO Authentication Middleware (Validates SimpleJWT token)
  io.use(socketAuthMiddleware);

  // 6. Socket.IO Connection Lifecycle
  io.on('connection', (socket) => {
    const { userId, username, tokenExp } = socket.data;
    console.log(`[Connected] Socket ${socket.id} (User ID: ${userId}, @${username})`);

    // Track user socket connection in registry (supports multi-tab)
    registerUserSocket(userId, socket);

    // Active Session Expiration Timer (Decision Q3 - Option A)
    let expiryTimer = null;
    if (tokenExp) {
      const msRemaining = (tokenExp * 1000) - Date.now();
      if (msRemaining <= 0) {
        socket.emit('token_expired', { reason: 'Token already expired.' });
        socket.disconnect(true);
        return;
      }

      expiryTimer = setTimeout(() => {
        console.log(`[Session Expiry] Token expired for socket ${socket.id} (User ${userId})`);
        socket.emit('token_expired', {
          reason: 'Your access token has expired. Please refresh your token and reconnect.',
          timestamp: new Date().toISOString()
        });
        socket.disconnect(true);
      }, msRemaining);
    }

    // Cleanup on disconnect
    socket.on('disconnect', (reason) => {
      if (expiryTimer) clearTimeout(expiryTimer);
      unregisterUserSocket(userId, socket);
      console.log(`[Disconnected] Socket ${socket.id} (User ID: ${userId}, Reason: ${reason})`);
    });

    // ────────────────────────────────────────────────────────────────────────
    // Event: join_room
    // Validates Redis SET membership before granting entry and loads Mongo history
    // ────────────────────────────────────────────────────────────────────────
    socket.on('join_room', async (roomName, ack) => {
      if (typeof roomName !== 'string' || !roomName.trim()) {
        if (typeof ack === 'function') ack({ success: false, error: 'Invalid room name' });
        return;
      }
      const roomId = roomName.trim();

      // Check session expiry before proceeding
      if (tokenExp && Date.now() >= tokenExp * 1000) {
        socket.emit('token_expired', { reason: 'Token expired during session.' });
        socket.disconnect(true);
        if (typeof ack === 'function') ack({ success: false, error: 'Token expired' });
        return;
      }

      try {
        // Authorization check: SISMEMBER group:<roomId>:members <userId> (Decision Q1)
        const isAuthorized = await isMemberOfGroup(roomId, userId);

        if (!isAuthorized) {
          console.warn(`[Join Forbidden] User ${userId} blocked from room ${roomId} by Redis cache`);
          socket.emit('unauthorized', {
            room: roomId,
            error: `Access Denied: You are not authorized to join group '${roomId}'. User ID ${userId} was not found in the Redis group membership set.`,
            timestamp: new Date().toISOString()
          });
          if (typeof ack === 'function') ack({ success: false, error: 'Unauthorized: Not a member of this group' });
          return;
        }

        socket.join(roomId);
        console.log(`[Join Approved] User ${userId} (@${username}) joined room '${roomId}'`);

        // Load chat history from MongoDB
        const messages = await getRoomHistory(roomId, 50, userId);
        socket.emit('history', {
          room: roomId,
          messages
        });

        if (typeof ack === 'function') ack({ success: true, room: roomId });
      } catch (err) {
        console.error('[join_room error]', err);
        if (typeof ack === 'function') ack({ success: false, error: 'Internal server error' });
      }
    });

    // ────────────────────────────────────────────────────────────────────────
    // Event: leave_room
    // ────────────────────────────────────────────────────────────────────────
    socket.on('leave_room', (roomId, ack) => {
      if (roomId && socket.rooms.has(roomId)) {
        socket.leave(roomId);
        socket.emit('left_room', { room: roomId });
        if (typeof ack === 'function') ack({ success: true });
      }
    });

    // ────────────────────────────────────────────────────────────────────────
    // Event: chat message
    // Validates Redis membership on every message, persists to MongoDB, & broadcasts
    // ────────────────────────────────────────────────────────────────────────
    socket.on('chat message', async ({ room, msg } = {}, ack) => {
      if (typeof room !== 'string' || typeof msg !== 'string' || !msg.trim()) {
        if (typeof ack === 'function') ack({ success: false, error: 'Invalid message payload' });
        return;
      }
      const cleanMsg = msg.trim();

      // Check session expiry
      if (tokenExp && Date.now() >= tokenExp * 1000) {
        socket.emit('token_expired', { reason: 'Token expired during session.' });
        socket.disconnect(true);
        if (typeof ack === 'function') ack({ success: false, error: 'Token expired' });
        return;
      }

      // Check room membership on socket
      if (!socket.rooms.has(room)) {
        socket.emit('error', { error: `You must join room '${room}' before sending messages.` });
        if (typeof ack === 'function') ack({ success: false, error: 'Not in room' });
        return;
      }

      try {
        // Real-Time Redis Security Safeguard (Decision Q2)
        const isAuthorized = await isMemberOfGroup(room, userId);
        if (!isAuthorized) {
          console.warn(`[Send Blocked] User ${userId} sent message to ${room} but is NOT in Redis SET!`);
          socket.leave(room);
          socket.emit('membership_revoked', {
            room,
            userId,
            reason: 'Membership revoked: You are no longer authorized in this group.',
            timestamp: new Date().toISOString()
          });
          if (typeof ack === 'function') ack({ success: false, error: 'Membership revoked' });
          return;
        }

        // Persist message to MongoDB (Decision Q4)
        const savedDoc = await saveMessage({
          room,
          userId,
          username,
          content: cleanMsg
        });

        const payload = {
          id: savedDoc.id,
          room,
          user_id: userId,
          user: username,
          msg: cleanMsg,
          created_at: savedDoc.createdAt,
          from: socket.id
        };

        // Broadcast to all sockets in the room
        io.to(room).emit('chat message', payload);

        if (typeof ack === 'function') ack({ success: true, id: savedDoc.id });
      } catch (err) {
        console.error('[chat message error]', err);
        if (typeof ack === 'function') ack({ success: false, error: 'Failed to save message' });
      }
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  // REST API Endpoints (Proxies & Debugging)
  // ────────────────────────────────────────────────────────────────────────

  app.get('/', (req, res) => {
    res.sendFile(join(__dirname, 'index.html'));
  });

  // Proxy: Login with Django SimpleJWT
  app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    try {
      const data = await loginWithDjango(username, password);
      return res.json(data);
    } catch (err) {
      return res.status(err.status || 502).json({ error: err.message, details: err.details });
    }
  });

  // Proxy: Refresh Token
  app.post('/api/auth/refresh', async (req, res) => {
    const { refresh } = req.body || {};
    if (!refresh) {
      return res.status(400).json({ error: 'Refresh token required' });
    }
    try {
      const data = await refreshTokenWithDjango(refresh);
      return res.json(data);
    } catch (err) {
      return res.status(err.status || 502).json({ error: err.message });
    }
  });

  // Inspect Redis membership for a group
  app.get('/api/groups/:groupId/members', async (req, res) => {
    const { groupId } = req.params;
    try {
      const members = await getGroupMembers(groupId);
      return res.json({
        groupId,
        redisKey: `group:${groupId}:members`,
        members,
        count: members.length
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  // List all Redis groups with member counts
  app.get('/api/groups', async (req, res) => {
    try {
      const groups = await listAllGroupsWithCounts();
      return res.json({ groups });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  // Health and Diagnostics endpoint
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      storage: 'mongodb',
      mongo: Boolean(getDB()),
      redis: getRedisStatus(),
      port: PORT,
      timestamp: new Date().toISOString()
    });
  });

  // Start HTTP & WebSocket Server
  server.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`  Socket.IO Messaging Server running at http://localhost:${PORT}`);
    console.log(`  Database:     MongoDB (${MONGO_URL})`);
    console.log(`  Redis Cache:  ${REDIS_URL} (Real-time DB 0)`);
    console.log(`  Pub/Sub Chan: ${PUBSUB_CHANNEL}`);
    console.log(`====================================================`);
  });
}

bootstrap().catch((err) => {
  console.error('[FATAL SERVER ERROR]', err);
  process.exit(1);
});