const { io: ClientIO } = require('../client/node_modules/socket.io-client');

const SERVER_URL = 'http://127.0.0.1:3001';

async function runInviteTest() {
  console.log('--- Starting Private Group Invite Link Flow Test ---');

  // 1. Admin creates private room
  const admin = ClientIO(SERVER_URL, { transports: ['websocket'] });
  await new Promise((resolve) => admin.on('connect', resolve));
  await new Promise((resolve) => admin.emit('set-username', { username: 'AdminUser' }, resolve));

  const privateRoomId = 'priv-' + Date.now();
  const createRes = await new Promise((resolve) => {
    admin.emit('create-room', {
      name: 'Secret Bunker',
      isPublic: false,
      hasPassphrase: false,
      publicKey: null,
      username: 'AdminUser'
    }, resolve);
  });
  console.log(`[Admin Create Private Room]:`, createRes);

  // 2. Admin creates single-use invite link
  const inviteRes = await new Promise((resolve) => {
    admin.emit('create-invite', { roomId: createRes.room.id }, resolve);
  });
  console.log(`[Admin Create Invite]:`, inviteRes);
  const token = inviteRes.token || inviteRes.inviteToken;
  if (!inviteRes.success || !token) {
    throw new Error('Failed to create invite token!');
  }

  // 3. User joins via invite token
  const guest = ClientIO(SERVER_URL, { transports: ['websocket'] });
  await new Promise((resolve) => guest.on('connect', resolve));
  await new Promise((resolve) => guest.emit('set-username', { username: 'InvitedGuest' }, resolve));

  const joinRes = await new Promise((resolve) => {
    guest.emit('join-room', {
      roomId: createRes.room.id,
      username: 'InvitedGuest',
      inviteToken: token
    }, resolve);
  });
  console.log(`[Guest Join with Token]:`, joinRes);
  if (!joinRes.success) {
    throw new Error('Failed to join private room with valid invite token!');
  }
  console.log('✅ TEST PASSED: Guest successfully joined private room with invite link without error!');

  // 4. Test Single-Use enforcement: second user trying same token must be rejected
  const intruder = ClientIO(SERVER_URL, { transports: ['websocket'] });
  await new Promise((resolve) => intruder.on('connect', resolve));
  await new Promise((resolve) => intruder.emit('set-username', { username: 'Intruder' }, resolve));

  const secondJoinRes = await new Promise((resolve) => {
    intruder.emit('join-room', {
      roomId: createRes.room.id,
      username: 'Intruder',
      inviteToken: token
    }, resolve);
  });
  console.log(`[Second Join Attempt with Used Token]:`, secondJoinRes);
  if (!secondJoinRes.error || secondJoinRes.error !== 'INVITE_ALREADY_USED') {
    throw new Error('FAILED: Single-use invite token was not rejected on re-use!');
  }
  console.log('✅ TEST PASSED: Second join attempt correctly blocked with INVITE_ALREADY_USED!');

  admin.disconnect();
  guest.disconnect();
  intruder.disconnect();

  console.log('\n🎉 ALL INVITE LINK TESTS PASSED WITH 100% SUCCESS!');
}

runInviteTest()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ TEST FAILED:', err);
    process.exit(1);
  });
