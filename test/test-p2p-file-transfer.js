const { io: ClientIO } = require('../client/node_modules/socket.io-client');

const SERVER_URL = 'http://127.0.0.1:3001';

async function runP2PFileTransferTests() {
  console.log('--- Starting WebRTC P2P File Transfer Signaling & Limit Tests ---');

  // Connect Alice and Bob
  const alice = ClientIO(SERVER_URL, { transports: ['websocket'] });
  const bob = ClientIO(SERVER_URL, { transports: ['websocket'] });

  await Promise.all([
    new Promise((resolve) => alice.on('connect', resolve)),
    new Promise((resolve) => bob.on('connect', resolve))
  ]);

  await new Promise((resolve) => alice.emit('set-username', { username: 'Alice' }, resolve));
  await new Promise((resolve) => bob.emit('set-username', { username: 'Bob' }, resolve));

  // 0. Alice creates a room
  const createRes = await new Promise((resolve) => {
    alice.emit('create-room', {
      name: 'P2P Test Room',
      isPublic: true,
      hasPassphrase: false,
      username: 'Alice'
    }, resolve);
  });
  const roomId = createRes.room.id;

  // Bob joins the room
  const bobJoinRes = await new Promise((resolve) =>
    bob.emit('join-room', { roomId, username: 'Bob', isDirect: false }, resolve)
  );

  console.log('✅ Alice created and Bob joined room:', roomId, bobJoinRes.success);

  // 1. Test 1 GB File Limit Enforcement on Server
  console.log('\n[Test 1] Testing 1 GB File Limit Enforcement:');
  const oversizedFileMeta = {
    id: 'p2p-oversized',
    name: 'huge_archive.iso',
    size: 1.5 * 1024 * 1024 * 1024, // 1.5 GB (> 1 GB limit)
    type: 'application/x-iso9660-image'
  };

  let bobReceivedOversized = false;
  bob.once('file-transfer-offer', () => {
    bobReceivedOversized = true;
  });

  alice.emit('file-transfer-offer', {
    roomId,
    transferId: 'p2p-oversized',
    fileMeta: oversizedFileMeta,
    sender: { socketId: alice.id, username: 'Alice' }
  });

  // Wait 1 second to verify Bob does NOT receive the oversized offer
  await new Promise((r) => setTimeout(r, 1000));
  if (bobReceivedOversized) {
    throw new Error('FAILED: Server allowed file transfer offer exceeding 1 GB limit!');
  }
  console.log('✅ TEST PASSED: File > 1 GB was blocked and rejected!');

  // 2. Test Valid File Offer within 1 GB limit (e.g. 850 MB)
  console.log('\n[Test 2] Testing Valid File Offer <= 1 GB:');
  const validFileMeta = {
    id: 'p2p-valid-1',
    name: 'project_backup.zip',
    size: 850 * 1024 * 1024, // 850 MB (< 1 GB)
    type: 'application/zip'
  };

  const bobOfferPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Bob did not receive valid file offer!')), 5000);
    bob.once('file-transfer-offer', (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  alice.emit('file-transfer-offer', {
    roomId,
    transferId: 'p2p-valid-1',
    fileMeta: validFileMeta,
    sender: { socketId: alice.id, username: 'Alice' }
  });

  const offerReceived = await bobOfferPromise;
  console.log('[Bob Received Offer]:', offerReceived.fileMeta);
  if (offerReceived.fileMeta.name !== validFileMeta.name || offerReceived.fileMeta.size !== validFileMeta.size) {
    throw new Error('FAILED: Mismatched file metadata received by Bob!');
  }
  console.log('✅ TEST PASSED: Valid file offer (850 MB) successfully delivered to Bob!');

  // 3. Test Accept Response from Bob to Alice
  console.log('\n[Test 3] Testing File Transfer Response (Accept):');
  const aliceResponsePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Alice did not receive response!')), 5000);
    alice.once('file-transfer-response', (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });

  bob.emit('file-transfer-response', {
    roomId,
    transferId: 'p2p-valid-1',
    targetSocketId: alice.id,
    accepted: true,
    receiver: { socketId: bob.id, username: 'Bob' }
  });

  const responseReceived = await aliceResponsePromise;
  console.log('[Alice Received Response]:', responseReceived);
  if (!responseReceived.accepted || responseReceived.receiver.username !== 'Bob') {
    throw new Error('FAILED: Alice did not receive correct acceptance response!');
  }
  console.log('✅ TEST PASSED: Alice received acceptance response from Bob!');

  // 4. Test WebRTC Signaling Exchange (Offer, Answer, ICE Candidates)
  console.log('\n[Test 4] Testing WebRTC Signaling Relay (SDP Offer/Answer & ICE):');
  const bobSignalPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Bob did not receive SDP offer!')), 5000);
    bob.once('file-transfer-signal', (signal) => {
      clearTimeout(timer);
      resolve(signal);
    });
  });

  alice.emit('file-transfer-signal', {
    roomId,
    transferId: 'p2p-valid-1',
    targetSocketId: bob.id,
    signalData: { type: 'offer', sdp: 'v=0\r\no=Alice 1234 1234 IN IP4 127.0.0.1...' }
  });

  const signalReceivedByBob = await bobSignalPromise;
  console.log('[Bob Received Signal]:', signalReceivedByBob.signalData.type);
  if (signalReceivedByBob.signalData.type !== 'offer') {
    throw new Error('FAILED: Bob received mismatched signal type!');
  }

  // Bob replies with SDP Answer
  const aliceSignalPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Alice did not receive SDP answer!')), 5000);
    alice.once('file-transfer-signal', (signal) => {
      clearTimeout(timer);
      resolve(signal);
    });
  });

  bob.emit('file-transfer-signal', {
    roomId,
    transferId: 'p2p-valid-1',
    targetSocketId: alice.id,
    signalData: { type: 'answer', sdp: 'v=0\r\no=Bob 5678 5678 IN IP4 127.0.0.1...' }
  });

  const signalReceivedByAlice = await aliceSignalPromise;
  console.log('[Alice Received Signal]:', signalReceivedByAlice.signalData.type);
  if (signalReceivedByAlice.signalData.type !== 'answer') {
    throw new Error('FAILED: Alice received mismatched signal type!');
  }
  console.log('✅ TEST PASSED: WebRTC SDP signaling exchange verified successfully!');

  // 5. Test Transfer Cancel / Abort
  console.log('\n[Test 5] Testing File Transfer Cancel Relay:');
  const cancelPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Cancel event not received!')), 5000);
    bob.once('file-transfer-cancel', (cancelPayload) => {
      clearTimeout(timer);
      resolve(cancelPayload);
    });
  });

  alice.emit('file-transfer-cancel', {
    roomId,
    transferId: 'p2p-valid-1',
    targetSocketId: bob.id,
    reason: 'Sender aborted transfer'
  });

  const cancelReceived = await cancelPromise;
  console.log('[Bob Received Cancel]:', cancelReceived);
  if (cancelReceived.transferId !== 'p2p-valid-1') {
    throw new Error('FAILED: Bob received mismatched cancel payload!');
  }
  console.log('✅ TEST PASSED: Transfer cancel relayed properly to peer!');

  // Clean up: delete test room so it doesn't appear in explore tab
  await new Promise((resolve) => alice.emit('delete-room', { roomId }, resolve));
  console.log('✅ Cleaned up and deleted test room from server.');

  alice.disconnect();
  bob.disconnect();

  console.log('\n🎉 ALL P2P FILE TRANSFER SIGNALING & LIMIT TESTS PASSED WITH 100% SUCCESS!');
}

runP2PFileTransferTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ TEST FAILED:', err);
    process.exit(1);
  });
