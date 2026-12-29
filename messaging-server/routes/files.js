const express = require('express');
const { requireHttpAuth } = require('../middleware/auth');
const { createPresignedUpload, createPresignedDownload } = require('../services/storage');

const router = express.Router();

router.use(requireHttpAuth);

// POST /api/rooms/:roomId/upload-url
router.post('/rooms/:roomId/upload-url', async (req, res) => {
  const { roomId } = req.params;
  const { fileName, mimeType, sizeBytes, sha256 } = req.body || {};
  try {
    const result = await createPresignedUpload({
      appUserId: req.user.appUserId,
      roomId,
      fileName,
      mimeType,
      sizeBytes,
      sha256,
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /api/files/:fileId/download-url
router.get('/files/:fileId/download-url', async (req, res) => {
  const { fileId } = req.params;
  try {
    const result = await createPresignedDownload({
      appUserId: req.user.appUserId,
      fileId,
    });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
