const express = require('express');
const { checkDatabaseHealth } = require('../config/db');
const { isStorageConfigured } = require('../services/storage');

const router = express.Router();

router.get('/health', async (req, res) => {
  try {
    await checkDatabaseHealth();
    return res.status(200).json({
      status: 'ok',
      db: 'connected',
      storageConfigured: isStorageConfigured(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      db: 'disconnected',
      error: err.message,
      timestamp: new Date().toISOString(),
    });
  }
});

module.exports = router;
