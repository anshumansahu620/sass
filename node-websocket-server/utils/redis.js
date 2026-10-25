/**
 * utils/redis.js
 * ============================================================================
 * Redis Authorization Cache & Pub/Sub Subscriber Service.
 * - Connects to Redis DB 0 (Dedicated Real-Time Membership DB).
 * - Checks SISMEMBER group:<uuid>:members <auth.User.id> (Decision Q1).
 * - Subscribes to 'group_membership_changes' channel.
 * - Executes Instant Kick on membership revocation (Decision Q2).
 */

const { createClient } = require('redis');
const { getSocketsForUser } = require('./user');

const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379/0';
const PUBSUB_CHANNEL = process.env.REDIS_PUBSUB_CHANNEL || 'group_membership_changes';

let redisClient = null;
let redisSub = null;
let isConnected = false;

async function connectRedis(io) {
  if (isConnected) return { redisClient, redisSub };

  console.log(`[Redis] Connecting to ${REDIS_URL}...`);
  redisClient = createClient({ url: REDIS_URL });
  redisSub = createClient({ url: REDIS_URL });

  redisClient.on('error', (err) => console.error('[Redis Client Error]', err.message));
  redisSub.on('error', (err) => console.error('[Redis Sub Error]', err.message));

  try {
    await redisClient.connect();
    await redisSub.connect();
    isConnected = true;
    console.log('[Redis] Connected successfully to Redis DB 0');

    // Subscribe to membership revocation and addition events (Decision Q2)
    await setupMembershipSubscriber(io);

    return { redisClient, redisSub };
  } catch (err) {
    console.error('[Redis] Connection failed:', err.message);
    throw err;
  }
}

/**
 * Subscribes to the group_membership_changes channel and enforces instant kicks.
 */
async function setupMembershipSubscriber(io) {
  try {
    await redisSub.subscribe(PUBSUB_CHANNEL, (rawMessage) => {
      try {
        const payload = JSON.parse(rawMessage);
        const { event, group_id, user_id } = payload;
        console.log(`[Redis Pub/Sub] Event '${event}' for group ${group_id}, user ${user_id}`);

        if (event === 'removed') {
          const targetUserId = Number(user_id);
          const targetGroupId = String(group_id);

          // Find all active sockets for this user across all tabs/connections
          const sockets = getSocketsForUser(targetUserId);
          let kickedCount = 0;

          for (const socket of sockets) {
            if (socket.rooms.has(targetGroupId)) {
              socket.leave(targetGroupId);
              kickedCount++;

              // Notify the affected user's client immediately
              socket.emit('membership_revoked', {
                room: targetGroupId,
                userId: targetUserId,
                reason: 'Your membership in this group was revoked by an administrator.',
                timestamp: new Date().toISOString()
              });
            }
          }

          if (kickedCount > 0) {
            // Broadcast system message to remaining members in the room
            io.to(targetGroupId).emit('system_message', {
              room: targetGroupId,
              sys: `User #${targetUserId} was removed from the group by an administrator.`,
              timestamp: new Date().toISOString()
            });
            console.log(`[Instant Kick] Kicked user ${targetUserId} from room '${targetGroupId}' across ${kickedCount} socket(s)`);
          }
        } else if (event === 'added') {
          const targetUserId = Number(user_id);
          const targetGroupId = String(group_id);
          const sockets = getSocketsForUser(targetUserId);

          for (const socket of sockets) {
            socket.emit('membership_granted', {
              room: targetGroupId,
              userId: targetUserId,
              message: `You were added to group ${targetGroupId}! You can now join this room.`,
              timestamp: new Date().toISOString()
            });
          }
        }
      } catch (err) {
        console.error('[Redis Pub/Sub] Error handling message:', err.message);
      }
    });

    console.log(`[Redis Pub/Sub] Subscribed to channel '${PUBSUB_CHANNEL}'`);
  } catch (e) {
    console.error('[Redis Pub/Sub] Subscription error:', e.message);
  }
}

/**
 * Checks if a user is an authorized member in the Redis group set.
 * @param {string} groupId - Group UUID
 * @param {number|string} userId - Django auth.User.id
 * @returns {Promise<boolean>}
 */
async function isMemberOfGroup(groupId, userId) {
  if (!isConnected || !redisClient) return false;
  try {
    const key = `group:${groupId}:members`;
    const result = await redisClient.sIsMember(key, String(userId));
    return Boolean(result);
  } catch (err) {
    console.error(`[Redis] sIsMember error for group ${groupId}:`, err.message);
    return false;
  }
}

/**
 * Retrieves all authorized user IDs in a group's Redis set.
 * @param {string} groupId - Group UUID
 * @returns {Promise<Array<number>>}
 */
async function getGroupMembers(groupId) {
  if (!isConnected || !redisClient) return [];
  try {
    const key = `group:${groupId}:members`;
    const members = await redisClient.sMembers(key);
    return members.map(Number);
  } catch (err) {
    console.error(`[Redis] sMembers error for group ${groupId}:`, err.message);
    return [];
  }
}

/**
 * Lists all active group authorization keys and their member counts.
 */
async function listAllGroupsWithCounts() {
  if (!isConnected || !redisClient) return [];
  try {
    const keys = await redisClient.keys('group:*:members');
    const results = [];
    for (const key of keys) {
      const parts = key.split(':');
      const groupId = parts[1];
      const members = await redisClient.sMembers(key);
      results.push({
        groupId,
        redisKey: key,
        members: members.map(Number),
        count: members.length
      });
    }
    return results;
  } catch (err) {
    console.error('[Redis] listAllGroups error:', err.message);
    return [];
  }
}

function getRedisStatus() {
  return isConnected ? 'connected' : 'disconnected';
}

module.exports = {
  connectRedis,
  isMemberOfGroup,
  getGroupMembers,
  listAllGroupsWithCounts,
  getRedisStatus,
  REDIS_URL,
  PUBSUB_CHANNEL
};
