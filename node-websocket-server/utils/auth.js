/**
 * utils/auth.js
 * ============================================================================
 * Authentication & JWT Verification Service.
 * - Validates Django SimpleJWT tokens during Socket.IO handshakes.
 * - Resolves Django auth.User.id from token payload (Decision Q1).
 * - Enforces session token expiration (Decision Q3).
 * - Proxies auth requests to Django backend.
 */

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || process.env.SECRET_KEY || 'django-insecure-dummy-key';
const DJANGO_URL = process.env.DJANGO_URL || 'http://127.0.0.1:8000';

/**
 * Validates a JWT access token signature, expiration, and permitted algorithm.
 * @param {string} token - Raw JWT token string
 * @returns {Object} Decoded payload
 */
function verifyToken(token) {
  if (!token) {
    throw new Error('Token is required');
  }

  // Validate signature and algorithm
  const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

  if (!decoded.user_id) {
    throw new Error("Missing 'user_id' claim in JWT payload");
  }

  // Check expiration explicitly
  const nowSec = Math.floor(Date.now() / 1000);
  if (decoded.exp && decoded.exp <= nowSec) {
    throw new Error('Token has expired');
  }

  return decoded;
}

/**
 * Socket.IO Middleware for JWT Authentication.
 */
function socketAuthMiddleware(socket, next) {
  const authHeader = socket.handshake.headers?.authorization;
  const token = socket.handshake.auth?.token ||
                (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null);

  if (!token) {
    return next(new Error('Authentication failed: Missing JWT access token'));
  }

  try {
    const decoded = verifyToken(token);

    // Attach authenticated identity to socket.data
    socket.data.userId = Number(decoded.user_id); // Django auth.User.id
    socket.data.username = decoded.username || `user_${decoded.user_id}`;
    socket.data.tokenExp = decoded.exp;
    socket.data.token = token;

    console.log(`[Auth Success] Socket ${socket.id} authenticated: User ID ${socket.data.userId} (@${socket.data.username})`);
    next();
  } catch (err) {
    console.warn(`[Auth Rejection] Socket ${socket.id} rejected: ${err.message}`);
    return next(new Error(`Authentication failed: ${err.message}`));
  }
}

/**
 * Proxies username & password authentication to Django SimpleJWT endpoint.
 */
async function loginWithDjango(username, password) {
  const response = await fetch(`${DJANGO_URL}/core/api/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.detail || data.error || 'Django authentication failed');
    err.status = response.status;
    err.details = data;
    throw err;
  }

  const decoded = jwt.decode(data.access);
  return {
    access: data.access,
    refresh: data.refresh,
    user_id: decoded?.user_id,
    username,
    exp: decoded?.exp
  };
}

/**
 * Proxies token refresh to Django SimpleJWT refresh endpoint.
 */
async function refreshTokenWithDjango(refresh) {
  const response = await fetch(`${DJANGO_URL}/core/api/token/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh })
  });

  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.detail || 'Token refresh failed');
    err.status = response.status;
    throw err;
  }

  const decoded = jwt.decode(data.access);
  return {
    access: data.access,
    user_id: decoded?.user_id,
    exp: decoded?.exp
  };
}

module.exports = {
  verifyToken,
  socketAuthMiddleware,
  loginWithDjango,
  refreshTokenWithDjango,
  JWT_SECRET,
  DJANGO_URL
};
