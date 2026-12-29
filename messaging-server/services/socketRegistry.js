// Tracks active sockets by auth_user.id (multi-tab support) and room metadata
const userSockets = new Map();

function registerSocket(userId, socket) {
  const id = Number(userId);
  if (!userSockets.has(id)) {
    userSockets.set(id, new Set());
  }
  userSockets.get(id).add(socket);
}

function unregisterSocket(userId, socket) {
  const id = Number(userId);
  const set = userSockets.get(id);
  if (!set) return;
  set.delete(socket);
  if (set.size === 0) {
    userSockets.delete(id);
  }
}

function getSocketsForUser(userId) {
  const set = userSockets.get(Number(userId));
  return set ? Array.from(set) : [];
}

function getOnlineUserCount() {
  return userSockets.size;
}

module.exports = {
  registerSocket,
  unregisterSocket,
  getSocketsForUser,
  getOnlineUserCount,
};
