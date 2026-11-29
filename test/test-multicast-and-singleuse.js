const { io: ClientIO } = require('../client/node_modules/socket.io-client');

const SERVER_URL = 'http://127.0.0.1:3001';

async function testMulticastAndSingleUse() {
  console.log('=== [1] Testing In-Memory Multicast Room Streaming (Multiple Receivers) ===');

  const alice = ClientIO(SERVER_URL, { transports: ['websocket'] });
  const bob = ClientIO(SERVER_URL, { transports: ['websocket'] });
  const charlie = ClientIO(SERVER_URL, { transports: ['websocket'] });

  await Promise.all([
    new Promise((r) => alice.on('connect', r)),
    new Promise((r) => bob.on('connect', r)),
    new Promise((r) => charlie.on('connect', r))
  ]);

  await new Promise((r) => alice.emit('set-username', { username: 'Alice', verificationToken: 'test-token' }, r));
  await new Promise((r) => bob.emit('set-username', { username: 'Bob', verificationToken: 'test-token' }, r));
  await new Promise((r) => charlie.emit('set-username', { username: 'Charlie', verificationToken: 'test-token' }, r));

  // 1. Create a room
  const createRes = await new Promise((r) => {
    alice.emit('create-room', { name: 'Multicast Room', isPublic: true, hasPassphrase: false, username: 'Alice' }, r);
  });
  const roomId = createRes.room.id;

  // Bob and Charlie join
  await new Promise((r) => bob.emit('join-room', { roomId, username: 'Bob' }, r));
  await new Promise((r) => charlie.emit('join-room', { roomId, username: 'Charlie' }, r));

  console.log('✅ Alice, Bob, and Charlie joined room:', roomId);

  // 2. Alice sends a Room Multicast offer
  const multicastTransferId = 'multi-' + Date.now();
  let bobReceivedChunks = [];
  let charlieReceivedChunks = [];
  let bobReceivedEof = false;
  let charlieReceivedEof = false;

  bob.on('file-transfer-chunk', (payload) => {
    if (payload.transferId === multicastTransferId) {
      if (payload.chunk) bobReceivedChunks.push(payload.chunk);
      if (payload.isEof) bobReceivedEof = true;
    }
  });

  charlie.on('file-transfer-chunk', (payload) => {
    if (payload.transferId === multicastTransferId) {
      if (payload.chunk) charlieReceivedChunks.push(payload.chunk);
      if (payload.isEof) charlieReceivedEof = true;
    }
  });

  // Alice streams chunks with isRoomBroadcast = true
  const testData = Buffer.from('Multicast Streaming Test Payload 1234567890');
  alice.emit('file-transfer-chunk', {
    transferId: multicastTransferId,
    roomId,
    isRoomBroadcast: true,
    isHeader: true,
    headerData: { name: 'multicast_test.txt', size: testData.length }
  });

  alice.emit('file-transfer-chunk', {
    transferId: multicastTransferId,
    roomId,
    isRoomBroadcast: true,
    chunk: testData,
    offset: 0,
    totalBytes: testData.length
  });

  alice.emit('file-transfer-chunk', {
    transferId: multicastTransferId,
    roomId,
    isRoomBroadcast: true,
    isEof: true,
    totalBytes: testData.length
  });

  // Wait 300ms for delivery
  await new Promise((r) => setTimeout(r, 300));

  if (bobReceivedChunks.length > 0 && bobReceivedEof && charlieReceivedChunks.length > 0 && charlieReceivedEof) {
    console.log('✅ TEST PASSED: Both Bob and Charlie simultaneously received the multicast stream!');
  } else {
    throw new Error('FAIL: Multicast stream was not received by both users!');
  }

  // 3. Test Single-Use (One-Time) Transfer
  console.log('\n=== [2] Testing Single-Use One-Time Transfer for Specific User ===');
  const singleUseTransferId = 'single-' + Date.now();

  // Alice emits single-use offer for Bob only
  alice.emit('file-transfer-offer', {
    roomId,
    transferId: singleUseTransferId,
    fileMeta: { name: 'secret_file.pdf', size: 100 },
    targetUsername: 'Bob',
    targetSocketId: bob.id,
    scope: 'user',
    singleUse: true,
    sender: { username: 'Alice' }
  });

  // Bob accepts
  const bobResponse = await new Promise((resolve) => {
    bob.emit('file-transfer-response', {
      roomId,
      transferId: singleUseTransferId,
      targetSocketId: alice.id,
      accepted: true,
      singleUse: true,
      receiver: { username: 'Bob' }
    });
    setTimeout(resolve, 150);
  });

  // Bob downloads and sends completed
  bob.emit('file-transfer-completed', { transferId: singleUseTransferId, roomId });
  await new Promise((r) => setTimeout(r, 150));

  // Now Charlie tries to accept the same single-use transfer
  let charlieRejected = false;
  charlie.on('file-transfer-cancel', (p) => {
    if (p.transferId === singleUseTransferId && p.reason.includes('already been downloaded')) {
      charlieRejected = true;
    }
  });

  charlie.emit('file-transfer-response', {
    roomId,
    transferId: singleUseTransferId,
    targetSocketId: alice.id,
    accepted: true,
    singleUse: true,
    receiver: { username: 'Charlie' }
  });

  await new Promise((r) => setTimeout(r, 300));

  if (charlieRejected) {
    console.log('✅ TEST PASSED: Second user was rejected from downloading single-use file!');
  } else {
    throw new Error('FAIL: Single-use transfer was not expired!');
  }

  // Cleanup room
  await new Promise((r) => alice.emit('delete-room', { roomId }, r));
  alice.disconnect();
  bob.disconnect();
  charlie.disconnect();

  console.log('\n======================================================');
  console.log('🎉 ALL MULTICAST & SINGLE-USE TRANSFER TESTS PASSED 100%');
  console.log('======================================================');
}

testMulticastAndSingleUse().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});
