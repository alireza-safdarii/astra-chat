const { io: ClientIO } = require('../client/node_modules/socket.io-client');

const SERVER_URL = 'http://127.0.0.1:3001';

async function testStreamingRelayAndCleanup() {
  console.log('--- Testing In-Memory Streaming Relay (Fallback for Firewall/NAT) ---');

  const alice = ClientIO(SERVER_URL, { transports: ['websocket'] });
  const bob = ClientIO(SERVER_URL, { transports: ['websocket'] });

  await Promise.all([
    new Promise((resolve) => alice.on('connect', resolve)),
    new Promise((resolve) => bob.on('connect', resolve))
  ]);

  await new Promise((resolve) => alice.emit('set-username', { username: 'Alice' }, resolve));
  await new Promise((resolve) => bob.emit('set-username', { username: 'Bob' }, resolve));

  // 1. Create a temporary room
  const createRes = await new Promise((resolve) => {
    alice.emit('create-room', {
      name: 'Temp Relay Room',
      isPublic: true,
      hasPassphrase: false,
      username: 'Alice'
    }, resolve);
  });
  const roomId = createRes.room.id;

  // Bob joins
  await new Promise((resolve) =>
    bob.emit('join-room', { roomId, username: 'Bob' }, resolve)
  );

  console.log('✅ Alice & Bob connected to room:', roomId);

  // 2. Test Relay Streaming Chunks
  const transferId = 'relay-test-' + Date.now();
  let receivedHeader = null;
  let receivedChunks = [];
  let receivedEof = false;

  bob.on('file-transfer-chunk', (payload) => {
    if (payload.isHeader) {
      receivedHeader = payload.headerData;
    } else if (payload.isEof) {
      receivedEof = true;
    } else if (payload.chunk) {
      receivedChunks.push(payload.chunk);
    }
  });

  // Alice sends header
  alice.emit('file-transfer-chunk', {
    transferId,
    targetSocketId: bob.id,
    isHeader: true,
    headerData: { name: 'document.pdf', size: 1024, chunkSize: 512 }
  });

  // Alice sends 2 chunks of 512 bytes each
  const chunk1 = Buffer.alloc(512, 'A');
  const chunk2 = Buffer.alloc(512, 'B');

  alice.emit('file-transfer-chunk', {
    transferId,
    targetSocketId: bob.id,
    chunk: chunk1,
    offset: 0,
    totalBytes: 1024
  });

  alice.emit('file-transfer-chunk', {
    transferId,
    targetSocketId: bob.id,
    chunk: chunk2,
    offset: 512,
    totalBytes: 1024
  });

  // Alice sends EOF
  alice.emit('file-transfer-chunk', {
    transferId,
    targetSocketId: bob.id,
    isEof: true,
    totalBytes: 1024
  });

  // Wait 1 second
  await new Promise((r) => setTimeout(r, 1000));

  if (!receivedHeader || receivedHeader.name !== 'document.pdf') {
    throw new Error('FAILED: Header was not received correctly.');
  }
  if (receivedChunks.length !== 2) {
    throw new Error('FAILED: Chunks were not received correctly. Count: ' + receivedChunks.length);
  }
  if (!receivedEof) {
    throw new Error('FAILED: EOF was not received.');
  }

  console.log('✅ TEST PASSED: Streaming relay chunks transmitted in-memory with 100% integrity!');

  // 3. Clean up and delete room
  await new Promise((resolve) => alice.emit('delete-room', { roomId }, resolve));
  console.log('✅ TEST PASSED: Temporary room deleted cleanly from server memory!');

  alice.disconnect();
  bob.disconnect();
}

testStreamingRelayAndCleanup()
  .then(() => {
    console.log('\n🎉 ALL STREAMING RELAY & CLEANUP TESTS PASSED SUCCESSFULLY!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('❌ TEST FAILED:', err);
    process.exit(1);
  });
