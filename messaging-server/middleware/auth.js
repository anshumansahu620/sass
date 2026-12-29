const jwt = require('jsonwebtoken');
const { query } = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET || process.env.SECRET_KEY || 'django-insecure-dummy-key';

function verifyJwtToken(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing JWT access token');
  }

  const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (!decoded || !decoded.user_id) {
    throw new Error("Missing 'user_id' claim in JWT payload");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (decoded.exp && decoded.exp <= nowSec) {
    throw new Error('Token has expired');
  }

  return decoded;
}

async function resolveUserIdentity(decoded) {
  const userId = Number(decoded.user_id);
  const { rows } = await query(
    `SELECT au.id AS app_user_id, u.id AS user_id, u.username, au.avatar
     FROM core_appuser au
     JOIN auth_user u ON u.id = au.user_id
     WHERE u.id = $1 AND u.is_active = TRUE
     LIMIT 1`,
    [userId]
  );

  if (rows.length === 0) {
    throw new Error('Active AppUser profile not found for token user_id');
  }

  const row = rows[0];
  return {
    userId: Number(row.user_id),
    appUserId: Number(row.app_user_id),
    username: row.username || decoded.username || `user_${row.user_id}`,
    avatar: row.avatar || null,
    tokenExp: decoded.exp || null,
  };
}

async function requireHttpAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const decoded = verifyJwtToken(token);
    req.user = await resolveUserIdentity(decoded);
    return next();
  } catch (err) {
    return res.status(401).json({ error: err.message || 'Invalid or expired token' });
  }
}

async function socketAuthMiddleware(socket, next) {
  const authHeader = socket.handshake.headers?.authorization || '';
  const token =
    socket.handshake.auth?.token ||
    (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null);

  if (!token) {
    return next(new Error('Authentication failed: Missing JWT access token'));
  }

  try {
    const decoded = verifyJwtToken(token);
    const identity = await resolveUserIdentity(decoded);
    socket.data.userId = identity.userId;
    socket.data.appUserId = identity.appUserId;
    socket.data.username = identity.username;
    socket.data.avatar = identity.avatar;
    socket.data.tokenExp = identity.tokenExp;
    return next();
  } catch (err) {
    return next(new Error(`Authentication failed: ${err.message}`));
  }
}

module.exports = {
  verifyJwtToken,
  resolveUserIdentity,
  requireHttpAuth,
  socketAuthMiddleware,
};
