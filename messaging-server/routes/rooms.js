const express = require('express');
const { requireHttpAuth } = require('../middleware/auth');
const {
  listGroupRoomsOrCreateDefault,
  getOrCreatePersonalRoom,
  createGroupRoom,
  getRoomMessages,
} = require('../services/messages');

const router = express.Router();

router.use(requireHttpAuth);

// GET /api/rooms/personal -> get or create caller's private personal_storage room
router.get('/personal', async (req, res) => {
  try {
    const room = await getOrCreatePersonalRoom({
      appUserId: req.user.appUserId,
      username: req.user.username,
    });
    return res.status(200).json({ room });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /api/rooms?groupId=<uuid> -> authorize group membership and list rooms (creates default #general)
router.get('/', async (req, res) => {
  const { groupId } = req.query;
  try {
    const rooms = await listGroupRoomsOrCreateDefault({
      appUserId: req.user.appUserId,
      groupId,
    });
    return res.status(200).json({ rooms });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

// POST /api/rooms -> create a new group_channel in an authorized group
router.post('/', async (req, res) => {
  const { groupId, name } = req.body || {};
  try {
    const room = await createGroupRoom({
      appUserId: req.user.appUserId,
      groupId,
      name,
    });
    return res.status(201).json({ room });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /api/rooms/:roomId/messages?before=<iso>&limit=50
router.get('/:roomId/messages', async (req, res) => {
  const { roomId } = req.params;
  const { before, limit } = req.query;
  try {
    const messages = await getRoomMessages({
      appUserId: req.user.appUserId,
      roomId,
      before: before || null,
      limit: limit ? Number(limit) : 50,
    });
    return res.status(200).json({ roomId, messages });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
