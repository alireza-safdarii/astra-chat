const { server, roomManager } = require('../server/src/server');
const { io: ClientIO } = require('../client/node_modules/socket.io-client');

const TEST_PORT = 3008;
const SERVER_URL = `http://127.0.0.1:${TEST_PORT}`;

async function testIndependentDownloads() {
  console.log('=== Testing On-Demand Independent File Downloads in Room ===');

  await new Promise((resolve) => {
    server.listen(TEST_PORT, '127.0.0.1', () => {
      console.log(`[Test Server] Listening on ${SERVER_URL}`);
      resolve();
    });
  });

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

  // Alice creates room
  const createRes = await new Promise((r) => {
    alice.emit('create-room', { name: 'Independent Room', isPublic: true, hasPassphrase: false, username: 'Alice' }, r);
  });
  const roomId = createRes.room.id;

  // Bob and Charlie join room
  await new Promise((r) => bob.emit('join-room', { roomId, username: 'Bob' }, r));
  await new Promise((r) => charlie.emit('join-room', { roomId, username: 'Charlie' }, r));

  console.log('✅ Room created and joined by Alice (sender), Bob, and Charlie');

  const transferId = 'transfer-' + Date.now();
  const fileContent = Buffer.from('Hello Astra Chat - Ephemeral Independent RAM File Transfer Content 987654321');

  // Alice simulates the sender file transfer hook logic:
  // Alice keeps file in memory and listens for file-transfer-response from any peer
  alice.on('file-transfer-response', ({ transferId: tid, accepted, receiver }) => {
    if (tid === transferId && accepted && receiver) {
      console.log(`[Alice Hook] Received acceptance from @${receiver.username} (${receiver.socketId}). Streaming directly to receiver on-demand...`);
      // Stream directly to this receiver!
      alice.emit('file-transfer-chunk', {
        transferId: tid,
        roomId,
        isRoomBroadcast: false,
        targetSocketId: receiver.socketId,
        isHeader: true,
        headerData: { name: 'independent_test.txt', size: fileContent.length }
      });

      alice.emit('file-transfer-chunk', {
        transferId: tid,
        roomId,
        isRoomBroadcast: false,
        targetSocketId: receiver.socketId,
        chunk: fileContent,
        offset: 0,
        totalBytes: fileContent.length
      });

      alice.emit('file-transfer-chunk', {
        transferId: tid,
        roomId,
        isRoomBroadcast: false,
        targetSocketId: receiver.socketId,
        isEof: true,
        totalBytes: fileContent.length
      });
    }
  });

  // Track received chunks on Bob and Charlie
  let bobChunks = [];
  let bobEof = false;
  bob.on('file-transfer-chunk', (payload) => {
    if (payload.transferId === transferId) {
      if (payload.chunk) bobChunks.push(payload.chunk);
      if (payload.isEof) bobEof = true;
    }
  });

  let charlieChunks = [];
  let charlieEof = false;
  charlie.on('file-transfer-chunk', (payload) => {
    if (payload.transferId === transferId) {
      if (payload.chunk) charlieChunks.push(payload.chunk);
      if (payload.isEof) charlieEof = true;
    }
  });

  // 1. Alice emits offer to room
  alice.emit('file-transfer-offer', {
    roomId,
    transferId,
    fileMeta: { name: 'independent_test.txt', size: fileContent.length },
    scope: 'room',
    singleUse: false,
    sender: { username: 'Alice', socketId: alice.id }
  });

  await new Promise((r) => setTimeout(r, 100));

  // 2. Only Bob clicks Accept first
  console.log('\n--- Step 1: Bob clicks Accept. Charlie does NOT click Accept ---');
  bob.emit('file-transfer-response', {
    roomId,
    transferId,
    targetSocketId: alice.id,
    accepted: true,
    scope: 'room',
    receiver: { username: 'Bob', socketId: bob.id }
  });

  await new Promise((r) => setTimeout(r, 200));

  if (bobChunks.length > 0 && bobEof) {
    console.log('✅ Bob successfully received all chunks and EOF!');
  } else {
    throw new Error('FAIL: Bob did not receive chunks!');
  }

  if (charlieChunks.length === 0 && !charlieEof) {
    console.log('✅ PASS: Charlie received 0 chunks (NO unwanted auto-download for Charlie)!');
  } else {
    throw new Error('FAIL: Charlie received chunks without clicking Accept!');
  }

  // 3. Later, Charlie decides he wants to download the file ("هرکی دلش خواست دانلود کنه")
  console.log('\n--- Step 2: Later, Charlie decides he wants to download and clicks Accept ---');
  charlie.emit('file-transfer-response', {
    roomId,
    transferId,
    targetSocketId: alice.id,
    accepted: true,
    scope: 'room',
    receiver: { username: 'Charlie', socketId: charlie.id }
  });

  await new Promise((r) => setTimeout(r, 200));

  if (charlieChunks.length > 0 && charlieEof) {
    console.log('✅ Charlie successfully received all chunks and EOF on-demand!');
  } else {
    throw new Error('FAIL: Charlie did not receive on-demand file!');
  }

  // Clean up
  alice.disconnect();
  bob.disconnect();
  charlie.disconnect();
  server.close();

  console.log('\n=============================================================');
  console.log('🎉 ALL INDEPENDENT ON-DEMAND DOWNLOAD TESTS PASSED 100%!');
  console.log('=============================================================');
  process.exit(0);
}

testIndependentDownloads().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});
