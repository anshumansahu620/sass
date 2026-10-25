/**
 * utils/user.js
 * ============================================================================
 * Connected User & Socket Registry.
 * Tracks active socket connections by Django User ID.
 * Supports users having multiple active tabs or devices.
 */

// Map of userId -> Set of Socket instances
const userSockets = new Map();

/**
 * Registers an authenticated socket connection for a user.
 * @param {number} userId - Django auth.User.id
 * @param {Object} socket - Socket.IO socket instance
 */
function registerUserSocket(userId, socket) {
  const id = Number(userId);
  if (!userSockets.has(id)) {
    userSockets.set(id, new Set());
  }
  userSockets.get(id).add(socket);
}

/**
 * Removes a disconnected socket from the registry.
 * @param {number} userId - Django auth.User.id
 * @param {Object} socket - Socket.IO socket instance
 */
function unregisterUserSocket(userId, socket) {
  const id = Number(userId);
  if (userSockets.has(id)) {
    const sockets = userSockets.get(id);
    sockets.delete(socket);
    if (sockets.size === 0) {
      userSockets.delete(id);
    }
  }
}

/**
 * Returns all active sockets for a given user.
 * @param {number} userId - Django auth.User.id
 * @returns {Array<Object>} List of socket instances
 */
function getSocketsForUser(userId) {
  const id = Number(userId);
  const sockets = userSockets.get(id);
  return sockets ? Array.from(sockets) : [];
}

/**
 * Checks if a user currently has at least one active socket.
 * @param {number} userId
 * @returns {boolean}
 */
function isUserOnline(userId) {
  return userSockets.has(Number(userId));
}

/**
 * Gets total count of unique online users.
 * @returns {number}
 */
function getOnlineUserCount() {
  return userSockets.size;
}

module.exports = {
  registerUserSocket,
  unregisterUserSocket,
  getSocketsForUser,
  isUserOnline,
  getOnlineUserCount
};
