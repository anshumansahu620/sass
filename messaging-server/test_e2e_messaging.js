const { execSync } = require('node:child_process');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const { io } = require('socket.io-client');

require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('dotenv').config();

const DJANGO_URL = process.env.DJANGO_URL || 'http://localhost:8000';
const MSG_URL = process.env.MESSAGING_URL || 'http://localhost:8080';
const JWT_SECRET = process.env.JWT_SECRET || 'django-insecure-dummy-key';

function assert(cond, message) {
  if (!cond) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(url, { method = 'GET', token = null, body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

function setupTestUsersInDjango(suffix) {
  const py = [
    'from django.contrib.auth import get_user_model',
    'from core.models import AppUser',
    'User = get_user_model()',
    `names = ['e2e_msg_admin_${suffix}', 'e2e_msg_member_${suffix}', 'e2e_msg_outsider_${suffix}']`,
    'for uname in names:',
    "    u, _ = User.objects.get_or_create(username=uname, defaults={'email': f'{uname}@test.local'})",
    "    u.set_password('TestPass123!')",
    '    u.is_active = True',
    '    u.save()',
    '    AppUser.objects.get_or_create(user=u)',
    "print('USERS_READY')",
  ].join('\n');

  execSync('docker exec -i web_app python manage.py shell', {
    input: py,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function cleanupTestUsersInDjango(suffix) {
  const py = [
    'from django.contrib.auth import get_user_model',
    'User = get_user_model()',
    `deleted, _ = User.objects.filter(username__endswith='_${suffix}', username__startswith='e2e_msg_').delete()`,
    "print('CLEANED', deleted)",
  ].join('\n');

  execSync('docker exec -i web_app python manage.py shell', {
    input: py,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function login(username, password) {
  const res = await api(`${DJANGO_URL}/core/api/token/`, {
    method: 'POST',
    body: { username, password },
  });
  assert(res.status === 200 && res.data?.access, `Login failed for ${username}: ${JSON.stringify(res)}`);
  return res.data.access;
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = io(MSG_URL, {
      auth: { token },
      reconnection: false,
      timeout: 5000,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => reject(err));
  });
}

function emitWithAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack));
  });
}

async function run() {
  const suffix = Date.now();
  const adminName = `e2e_msg_admin_${suffix}`;
  const memberName = `e2e_msg_member_${suffix}`;
  const outsiderName = `e2e_msg_outsider_${suffix}`;

  console.log('='.repeat(70));
  console.log('  MESSAGING SERVER (POSTGRES + EXPRESS + SOCKET.IO) E2E TEST SUITE');
  console.log('='.repeat(70));

  try {
    // 1. Health check
    console.log('\n[1/8] Checking messaging server /api/health...');
    const health = await api(`${MSG_URL}/api/health`);
    assert(health.status === 200 && health.data?.db === 'connected', `Health failed: ${JSON.stringify(health)}`);
    console.log('  [PASS] Neon PostgreSQL connected');

    // Provision 3 active users in Neon via Django
    setupTestUsersInDjango(suffix);
    const adminToken = await login(adminName, 'TestPass123!');
    const memberToken = await login(memberName, 'TestPass123!');
    const outsiderToken = await login(outsiderName, 'TestPass123!');

    const adminDecoded = jwt.decode(adminToken);
    const memberDecoded = jwt.decode(memberToken);

    // 2. Unauthenticated and expired JWT socket rejection
    console.log('\n[2/8] Testing unauthenticated and expired JWT socket rejection...');
    let unauthRejected = false;
    try {
      await connectSocket('');
    } catch (err) {
      unauthRejected = true;
      console.log('  Unauthenticated error:', err.message);
    }
    assert(unauthRejected, 'Unauthenticated socket should be rejected');

    const expiredToken = jwt.sign(
      { user_id: adminDecoded.user_id, username: adminName, exp: Math.floor(Date.now() / 1000) - 60 },
      JWT_SECRET,
      { algorithm: 'HS256' }
    );
    let expiredRejected = false;
    try {
      await connectSocket(expiredToken);
    } catch (err) {
      expiredRejected = true;
      console.log('  Expired JWT error:', err.message);
    }
    assert(expiredRejected, 'Expired JWT socket should be rejected');
    console.log('  [PASS] Unauthenticated and expired tokens rejected');

    // 3. Create Organisation, Group, and add member in Django
    console.log('\n[3/8] Creating Organisation, Group, and adding member via Django API...');
    const orgRes = await api(`${DJANGO_URL}/group/organisation/register/`, {
      method: 'POST',
      token: adminToken,
      body: { org_name: `E2E Org ${suffix}` },
    });
    assert(orgRes.status === 201 && orgRes.data?.id, `Org create failed: ${JSON.stringify(orgRes)}`);

    const grpRes = await api(`${DJANGO_URL}/group/create/`, {
      method: 'POST',
      token: adminToken,
      body: { organisation: orgRes.data.id, group_name: `E2E Group ${suffix}` },
    });
    assert(grpRes.status === 201 && grpRes.data?.id, `Group create failed: ${JSON.stringify(grpRes)}`);
    const groupId = grpRes.data.id;

    const addRes = await api(`${DJANGO_URL}/group/${groupId}/add-member/${memberName}/`, {
      method: 'POST',
      token: adminToken,
      body: { role: 'member' },
    });
    assert(addRes.status === 201, `Add member failed: ${JSON.stringify(addRes)}`);
    console.log('  [PASS] Group created and member added in Neon Postgres');

    // 4. Multiple group_channel rooms (auto #general + custom #engineering)
    console.log('\n[4/8] Listing auto-created #general and creating #engineering channel...');
    const listRooms = await api(`${MSG_URL}/api/rooms?groupId=${groupId}`, { token: memberToken });
    assert(listRooms.status === 200 && listRooms.data?.rooms?.length === 1, 'Expected default #general room');
    assert(listRooms.data.rooms[0].name === 'general', 'Default room should be general');
    const generalRoomId = listRooms.data.rooms[0].id;

    const createEng = await api(`${MSG_URL}/api/rooms`, {
      method: 'POST',
      token: memberToken,
      body: { groupId, name: 'engineering' },
    });
    assert(createEng.status === 201 && createEng.data?.room?.name === 'engineering', 'Failed to create #engineering');
    const engRoomId = createEng.data.room.id;
    console.log('  [PASS] Multiple group_channel rooms created and listed');

    // 5. Socket join, chat:send, persistence, and history reload
    console.log('\n[5/8] Testing Socket.IO join_room, chat:send, and Neon persistence...');
    const adminSocket = await connectSocket(adminToken);
    const memberSocket = await connectSocket(memberToken);

    const historyPromise = new Promise((resolve) => {
      memberSocket.once('room:history', (data) => resolve(data));
    });
    const joinAck = await emitWithAck(memberSocket, 'join_room', { roomId: engRoomId });
    assert(joinAck.success, `Member join failed: ${JSON.stringify(joinAck)}`);
    await historyPromise;

    const adminJoinAck = await emitWithAck(adminSocket, 'join_room', { roomId: engRoomId });
    assert(adminJoinAck.success, `Admin join failed: ${JSON.stringify(adminJoinAck)}`);

    const broadcastPromise = new Promise((resolve) => {
      adminSocket.once('chat:message', (msg) => resolve(msg));
    });
    const msgText = `Hello Neon Postgres ${suffix}`;
    const sendAck = await emitWithAck(memberSocket, 'chat:send', {
      roomId: engRoomId,
      content: msgText,
    });
    assert(sendAck.success && sendAck.message?.content === msgText, `chat:send failed: ${JSON.stringify(sendAck)}`);
    const broadcasted = await broadcastPromise;
    assert(broadcasted.id === sendAck.message.id, 'Broadcasted message ID mismatch');

    const historyRes = await api(`${MSG_URL}/api/rooms/${engRoomId}/messages?limit=50`, { token: adminToken });
    assert(
      historyRes.status === 200 && historyRes.data?.messages?.some((m) => m.id === sendAck.message.id),
      'Persisted message not found in GET /messages'
    );
    console.log('  [PASS] Message persisted to Neon chat_message and loaded via history');

    // 6. Non-member blocked from joining, reading history, uploading/downloading, and sending
    console.log('\n[6/8] Verifying outsider is blocked from all group room actions...');
    const outsiderList = await api(`${MSG_URL}/api/rooms?groupId=${groupId}`, { token: outsiderToken });
    assert(outsiderList.status === 403, `Expected 403 for outsider list, got ${outsiderList.status}`);

    const outsiderHist = await api(`${MSG_URL}/api/rooms/${engRoomId}/messages`, { token: outsiderToken });
    assert(outsiderHist.status === 403, `Expected 403 for outsider history, got ${outsiderHist.status}`);

    const outsiderUpload = await api(`${MSG_URL}/api/rooms/${engRoomId}/upload-url`, {
      method: 'POST',
      token: outsiderToken,
      body: { fileName: 'secret.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
    });
    assert(outsiderUpload.status === 403, `Expected 403 for outsider upload-url, got ${outsiderUpload.status}`);

    const outsiderSocket = await connectSocket(outsiderToken);
    const outsiderJoin = await emitWithAck(outsiderSocket, 'join_room', { roomId: engRoomId });
    assert(!outsiderJoin.success, 'Outsider should not be allowed to join group room');
    const outsiderSend = await emitWithAck(outsiderSocket, 'chat:send', {
      roomId: engRoomId,
      content: 'Unauthorized inject',
    });
    assert(!outsiderSend.success, 'Outsider should not be allowed to send message');
    outsiderSocket.disconnect();
    console.log('  [PASS] Non-member blocked from rooms, history, upload-url, join, and send');

    // 7. Personal storage room isolation
    console.log('\n[7/8] Testing personal_storage room isolation...');
    const personalRes = await api(`${MSG_URL}/api/rooms/personal`, { token: memberToken });
    assert(personalRes.status === 200 && personalRes.data?.room?.room_type === 'personal_storage', 'Personal room failed');
    const personalRoomId = personalRes.data.room.id;

    const pJoin = await emitWithAck(memberSocket, 'join_room', { roomId: personalRoomId });
    assert(pJoin.success, 'Owner should join own personal_storage room');
    const pSend = await emitWithAck(memberSocket, 'chat:send', {
      roomId: personalRoomId,
      content: 'Private note in Neon',
    });
    assert(pSend.success, 'Owner should send to own personal_storage room');

    // Admin of group must STILL be blocked from member's personal_storage room
    const adminPersonalHist = await api(`${MSG_URL}/api/rooms/${personalRoomId}/messages`, { token: adminToken });
    assert(adminPersonalHist.status === 403, `Admin should be blocked from member personal room, got ${adminPersonalHist.status}`);
    const adminPersonalJoin = await emitWithAck(adminSocket, 'join_room', { roomId: personalRoomId });
    assert(!adminPersonalJoin.success, 'Admin must not join another user personal_storage room');
    console.log('  [PASS] personal_storage accessible only to owner');

    // 8. Instant kick on Django remove_group_member + atomic send block
    console.log('\n[8/8] Testing instant revocation via Django remove_group_member...');
    // Ensure member is also joined to #general
    await emitWithAck(memberSocket, 'join_room', { roomId: generalRoomId });

    const revokedEvents = [];
    memberSocket.on('membership_revoked', (ev) => revokedEvents.push(ev));

    const remRes = await api(`${DJANGO_URL}/group/${groupId}/remove-member/${memberName}/`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert(remRes.status === 200, `Remove member failed: ${JSON.stringify(remRes)}`);

    await wait(600);
    assert(revokedEvents.length >= 1, 'Expected membership_revoked event on memberSocket after Django removal');

    // Even if member tries chat:send (on room or via direct rejoin attempt), it must fail
    const postKickJoin = await emitWithAck(memberSocket, 'join_room', { roomId: engRoomId });
    assert(!postKickJoin.success, 'Removed member must not rejoin room');
    const postKickSend = await emitWithAck(memberSocket, 'chat:send', {
      roomId: engRoomId,
      content: 'Post-kick message',
    });
    assert(!postKickSend.success, 'Removed member must be blocked from sending');

    adminSocket.disconnect();
    memberSocket.disconnect();
    console.log('  [PASS] Instant kick and atomic SQL block verified');

    console.log('\n' + '='.repeat(70));
    console.log('  ALL 8 E2E MESSAGING TESTS PASSED!');
    console.log('='.repeat(70));
  } finally {
    try {
      cleanupTestUsersInDjango(suffix);
    } catch (cleanupErr) {
      console.error('[Cleanup Warning]', cleanupErr.message);
    }
  }
}

run().catch((err) => {
  console.error('\n[E2E TEST FAILED]', err);
  process.exit(1);
});
