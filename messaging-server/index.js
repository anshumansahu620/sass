const { createServer } = require('node:http');
const { join } = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { Server } = require('socket.io');

require('dotenv').config({ path: join(__dirname, '../.env') });
require('dotenv').config();

const { closePool } = require('./config/db');
const { initSchema } = require('./config/schema');
const { socketAuthMiddleware } = require('./middleware/auth');
const { registerSocket, unregisterSocket } = require('./services/socketRegistry');
const { isValidUuid, getAuthorizedRoom } = require('./services/membership');
const { getRoomMessages, sendMessageAtomic } = require('./services/messages');

const healthRouter = require('./routes/health');
const roomsRouter = require('./routes/rooms');
const filesRouter = require('./routes/files');
const createInternalRouter = require('./routes/internal');

const PORT = Number(process.env.PORT || 8080);

function parseAllowedOrigins() {
  const raw =
    process.env.CORS_ORIGINS ||
    'http://localhost:8000,http://127.0.0.1:8000,http://localhost:3000,http://localhost:5173';
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

const allowedOrigins = parseAllowedOrigins();

function corsOriginValidator(origin, callback) {
  // Allow non-browser clients (curl, server-to-server, Node test clients without Origin header)
  if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    return callback(null, true);
  }
  return callback(new Error(`Origin ${origin} is not allowed by CORS`));
}

function isTokenExpired(tokenExp) {
  return Boolean(tokenExp && Date.now() >= tokenExp * 1000);
}

async function bootstrap() {
  await initSchema();

  const app = express();
  app.use(helmet());
  app.use(
    cors({
      origin: corsOriginValidator,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Internal-Secret'],
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const server = createServer(app);
  const io = new Server(server, {
    cors: {
      origin: corsOriginValidator,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Authorization'],
    },
  });

  app.use('/api', healthRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api', filesRouter);
  app.use('/internal', createInternalRouter(io));

  io.use(socketAuthMiddleware);

  io.on('connection', (socket) => {
    const { userId, appUserId, username, tokenExp } = socket.data;
    registerSocket(userId, socket);

    let expiryTimer = null;
    if (tokenExp) {
      const msRemaining = tokenExp * 1000 - Date.now();
      if (msRemaining <= 0) {
        socket.emit('token_expired', { reason: 'Access token has expired.' });
        socket.disconnect(true);
        return;
      }
      expiryTimer = setTimeout(() => {
        socket.emit('token_expired', {
          reason: 'Your access token has expired. Please refresh and reconnect.',
          timestamp: new Date().toISOString(),
        });
        socket.disconnect(true);
      }, msRemaining);
    }

    socket.on('disconnect', () => {
      if (expiryTimer) clearTimeout(expiryTimer);
      unregisterSocket(userId, socket);
    });

    socket.on('join_room', async (payload, ack) => {
      const roomId = typeof payload === 'string' ? payload.trim() : String(payload?.roomId || '').trim();
      if (!isValidUuid(roomId)) {
        if (typeof ack === 'function') ack({ success: false, error: 'Valid roomId UUID is required' });
        return;
      }

      if (isTokenExpired(tokenExp)) {
        socket.emit('token_expired', { reason: 'Token expired during session.' });
        socket.disconnect(true);
        if (typeof ack === 'function') ack({ success: false, error: 'Token expired' });
        return;
      }

      try {
        const room = await getAuthorizedRoom(appUserId, roomId);
        if (!room) {
          socket.emit('unauthorized', {
            roomId,
            error: 'Access denied: you are not authorized to join this room.',
          });
          if (typeof ack === 'function') ack({ success: false, error: 'Unauthorized for this room' });
          return;
        }

        await socket.join(roomId);
        const messages = await getRoomMessages({ appUserId, roomId, limit: 50 });
        socket.emit('room:history', { roomId, room, messages });
        if (typeof ack === 'function') ack({ success: true, roomId });
      } catch (err) {
        if (typeof ack === 'function') ack({ success: false, error: err.message || 'Failed to join room' });
      }
    });

    socket.on('leave_room', async (payload, ack) => {
      const roomId = typeof payload === 'string' ? payload.trim() : String(payload?.roomId || '').trim();
      if (roomId && socket.rooms.has(roomId)) {
        await socket.leave(roomId);
      }
      if (typeof ack === 'function') ack({ success: true, roomId });
    });

    socket.on('chat:send', async (payload = {}, ack) => {
      const { roomId, content, messageType = 'text', attachmentId = null } = payload;

      if (isTokenExpired(tokenExp)) {
        socket.emit('token_expired', { reason: 'Token expired during session.' });
        socket.disconnect(true);
        if (typeof ack === 'function') ack({ success: false, error: 'Token expired' });
        return;
      }

      if (!isValidUuid(roomId)) {
        if (typeof ack === 'function') ack({ success: false, error: 'Valid roomId UUID is required' });
        return;
      }

      if (!socket.rooms.has(roomId)) {
        if (typeof ack === 'function') ack({ success: false, error: 'Join the room before sending messages' });
        return;
      }

      try {
        const savedMessage = await sendMessageAtomic({
          appUserId,
          roomId,
          content,
          messageType,
          attachmentId,
        });

        io.to(roomId).emit('chat:message', savedMessage);
        if (typeof ack === 'function') ack({ success: true, message: savedMessage });
      } catch (err) {
        if (err.status === 403) {
          await socket.leave(roomId);
          socket.emit('membership_revoked', {
            roomId,
            userId,
            reason: err.message,
            timestamp: new Date().toISOString(),
          });
        }
        if (typeof ack === 'function') ack({ success: false, error: err.message || 'Failed to send message' });
      }
    });

    socket.on('typing:start', ({ roomId } = {}) => {
      if (isValidUuid(roomId) && socket.rooms.has(roomId)) {
        socket.to(roomId).emit('typing:start', { roomId, userId, username });
      }
    });

    socket.on('typing:stop', ({ roomId } = {}) => {
      if (isValidUuid(roomId) && socket.rooms.has(roomId)) {
        socket.to(roomId).emit('typing:stop', { roomId, userId, username });
      }
    });
  });

  server.listen(PORT, () => {
    console.log(`[Messaging Server] Express + Socket.IO listening on port ${PORT}`);
  });

  async function shutdown(signal) {
    console.log(`[Messaging Server] ${signal} received, shutting down...`);
    io.close();
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[FATAL MESSAGING SERVER ERROR]', err);
  process.exit(1);
});
