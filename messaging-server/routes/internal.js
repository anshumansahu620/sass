const crypto = require('node:crypto');
const express = require('express');
const { isValidUuid, listRoomIdsForGroup } = require('../services/membership');
const { getSocketsForUser } = require('../services/socketRegistry');

function constantTimeEquals(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function createInternalRouter(io) {
  const router = express.Router();

  router.post('/membership-revoked', async (req, res) => {
    const expectedSecret = process.env.MESSAGING_INTERNAL_SECRET || '';
    const providedSecret = req.headers['x-internal-secret'] || '';

    if (!constantTimeEquals(providedSecret, expectedSecret)) {
      return res.status(401).json({ error: 'Unauthorized internal request' });
    }

    const { groupId, userId } = req.body || {};
    if (!isValidUuid(groupId) || !Number.isInteger(Number(userId)) || Number(userId) <= 0) {
      return res.status(400).json({ error: 'Valid groupId UUID and positive integer userId are required' });
    }

    try {
      const targetUserId = Number(userId);
      const roomIds = await listRoomIdsForGroup(groupId);
      const sockets = getSocketsForUser(targetUserId);
      let kickedCount = 0;

      for (const socket of sockets) {
        for (const roomId of roomIds) {
          if (socket.rooms.has(roomId)) {
            socket.leave(roomId);
            kickedCount++;
            socket.emit('membership_revoked', {
              groupId,
              roomId,
              userId: targetUserId,
              reason: 'Your membership in this group was revoked by an administrator.',
              timestamp: new Date().toISOString(),
            });
          }
        }
      }

      if (kickedCount > 0) {
        for (const roomId of roomIds) {
          io.to(roomId).emit('system_message', {
            roomId,
            groupId,
            message: `User #${targetUserId} was removed from the group.`,
            timestamp: new Date().toISOString(),
          });
        }
      }

      return res.status(200).json({
        status: 'ok',
        groupId,
        userId: targetUserId,
        checkedRooms: roomIds.length,
        kickedSockets: kickedCount,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = createInternalRouter;
