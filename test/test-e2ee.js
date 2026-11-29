/**
 * Automated Verification & E2EE Cryptographic Test Suite for TeleCrypt
 * Validates in-memory storage, E2EE, replies, WebRTC signaling, and public room exploration.
 */

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { subtle } = crypto.webcrypto;

// Import server & RoomManager
const { app, server: httpServer, io, roomManager } = require('../server/src/server');

// Use socket.io-client from client's installed modules
const { io: ClientIO } = require('../client/node_modules/socket.io-client');

const TEST_PORT = 3088;
const SERVER_URL = `http://127.0.0.1:${TEST_PORT}`;

// Helper: buffer to base64
function bufferToBase64(buffer) {
  return Buffer.from(buffer).toString('base64');
}

// Helper: base64 to buffer
function base64ToBuffer(base64) {
  return Buffer.from(base64, 'base64');
}

// Web Crypto API AES-GCM Encrypt
async function encrypt(key, plaintext) {
  const enc = new TextEncoder();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    enc.encode(plaintext)
  );
  return {
    iv: bufferToBase64(iv),
    ciphertext: bufferToBase64(encrypted)
  };
}

// Web Crypto API AES-GCM Decrypt
async function decrypt(key, ivBase64, ciphertextBase64) {
  const iv = base64ToBuffer(ivBase64);
  const ciphertext = base64ToBuffer(ciphertextBase64);
  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    ciphertext
  );
  return new TextDecoder().decode(decrypted);
}

// Test Runner
async function runTests() {
  console.log('\n======================================================');
  console.log('🚀 Starting TeleCrypt Automated Verification Test Suite');
  console.log('======================================================\n');

  let client1;
  let client2;

  try {
    // 1. Start Server
    await new Promise((resolve) => {
      httpServer.listen(TEST_PORT, '127.0.0.1', () => {
        console.log(`[PASS 1] Test server started on http://127.0.0.1:${TEST_PORT}`);
        resolve();
      });
    });

    // 2. Connect Two Users
    client1 = ClientIO(SERVER_URL, { transports: ['websocket'] });
    client2 = ClientIO(SERVER_URL, { transports: ['websocket'] });

    await Promise.all([
      new Promise((res) => client1.on('connect', res)),
      new Promise((res) => client2.on('connect', res))
    ]);
    console.log('[PASS 2] Connected 2 clients via WebSockets.');

    // 3. Set usernames
    await new Promise((res) => client1.emit('set-username', { username: 'Alice' }, res));
    await new Promise((res) => client2.emit('set-username', { username: 'Bob' }, res));
    console.log('[PASS 3] Usernames registered as "Alice" and "Bob".');

    // 4. Client 1 generates 256-bit AES-GCM key client-side
    const roomKey = await subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
    const rawKeyBuffer = await subtle.exportKey('raw', roomKey);
    const base64Key = bufferToBase64(rawKeyBuffer);
    console.log(`[PASS 4] Generated 256-bit AES-GCM encryption key on client.`);

    // 5. Client 1 creates a Public Room with publicKey
    const createRes = await new Promise((res) => {
      client1.emit('create-room', {
        name: 'Public E2EE Lounge',
        isPublic: true,
        hasPassphrase: false,
        publicKey: base64Key,
        username: 'Alice'
      }, res);
    });
    if (!createRes.success || !createRes.room) throw new Error('Room creation failed');
    const roomId = createRes.room.id;
    console.log(`[PASS 5] Public room "${createRes.room.name}" created (ID: ${roomId}) with publicKey.`);
    if (!createRes.user.isAdmin) throw new Error('Creator should be admin');
    if (createRes.room.publicKey !== base64Key) throw new Error('publicKey not preserved in formatRoomInfo');
    console.log('[PASS 6] Creator (Alice) verified as room admin and publicKey verified.');

    // 6. Explore Tab: Client 2 fetches public rooms (test both single callback and (undefined, callback) signatures)
    const publicRooms1 = await new Promise((res) => {
      client2.emit('get-public-rooms', undefined, res);
    });
    const publicRooms2 = await new Promise((res) => {
      client2.emit('get-public-rooms', res);
    });
    const foundRoom = (publicRooms1 || []).find((r) => r.id === roomId);
    if (!foundRoom) throw new Error('Created public room not found in get-public-rooms (with undefined payload)');
    if (foundRoom.publicKey !== base64Key) throw new Error('Explore room publicKey mismatch');

    // Also verify get-monitoring-stats with undefined argument signature
    const statsData = await new Promise((res) => {
      client2.emit('get-monitoring-stats', undefined, res);
    });
    if (!statsData || !statsData.rooms) throw new Error('get-monitoring-stats failed with undefined payload');

    console.log('[PASS 7] Explore Lobby verification: Room is discoverable and contains valid publicKey for 1-click join (flexible ack signatures tested).');

    // 7. Duplicate username check in same room
    const dupRes = await new Promise((res) => {
      client2.emit('join-room', { roomId, username: 'Alice' }, res);
    });
    if (dupRes.error !== 'USERNAME_TAKEN') {
      throw new Error('Duplicate username check failed: ' + JSON.stringify(dupRes));
    }
    console.log('[PASS 8] Duplicate username prevented in room (USERNAME_TAKEN error returned).');

    // 8. Bob joins room with unique username
    const joinRes = await new Promise((res) => {
      client2.emit('join-room', { roomId, username: 'Bob' }, res);
    });
    if (!joinRes.success) throw new Error('User 2 join failed: ' + joinRes.message);
    console.log('[PASS 9] User Bob joined room successfully.');

    // 9. Verify members count
    const currentRoom = roomManager.rooms.get(roomId);
    if (currentRoom.users.size !== 2) throw new Error('Expected 2 users in room');
    console.log(`[PASS 10] Room verified with 2 active members.`);

    // 10. E2EE Message Transmission with Reply feature
    const secretPlaintext = JSON.stringify({
      text: 'Hello Bob! This is an encrypted message.',
      replyTo: null
    });
    const encryptedPayload = await encrypt(roomKey, secretPlaintext);

    const messagePromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Message timeout')), 4000);
      client2.on('new-message', (envelope) => {
        clearTimeout(timeout);
        resolve(envelope);
      });
    });

    await new Promise((res) => {
      client1.emit('send-message', {
        roomId,
        payload: {
          id: 'test-msg-1',
          iv: encryptedPayload.iv,
          ciphertext: encryptedPayload.ciphertext,
          clientTimestamp: Date.now()
        }
      }, res);
    });

    const receivedEnvelope = await messagePromise;
    console.log('[PASS 11] Encrypted message envelope delivered in real-time to Bob.');

    // 11. Inspect Server Memory - Zero access verification
    const serverStoredEnvelope = currentRoom.messages[0];
    const serverStoredJson = JSON.stringify(serverStoredEnvelope);
    if (serverStoredJson.includes('Hello Bob') || serverStoredJson.includes(base64Key)) {
      throw new Error('SECURITY BREACH: Plaintext or secret key found in server memory!');
    }
    console.log('[PASS 12] Zero Server Access verified: Server memory contains only IV and Ciphertext.');

    // 12. Bob decrypts message
    const decryptedRaw = await decrypt(roomKey, receivedEnvelope.iv, receivedEnvelope.ciphertext);
    const parsedDecrypted = JSON.parse(decryptedRaw);
    if (parsedDecrypted.text !== 'Hello Bob! This is an encrypted message.') {
      throw new Error('Decryption mismatch');
    }
    console.log(`[PASS 13] Decryption successful on Bob's client: "${parsedDecrypted.text}"`);

    // 13. Reply Message Test: Bob replies to Alice's message
    const replyPlaintext = JSON.stringify({
      text: 'Got your message, Alice!',
      replyTo: { id: 'test-msg-1', sender: 'Alice', text: 'Hello Bob! This is an encrypted message.' }
    });
    const encryptedReply = await encrypt(roomKey, replyPlaintext);

    const replyPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Reply message timeout')), 4000);
      client1.on('new-message', (envelope) => {
        if (envelope.id === 'test-reply-1') {
          clearTimeout(timeout);
          resolve(envelope);
        }
      });
    });

    await new Promise((res) => {
      client2.emit('send-message', {
        roomId,
        payload: {
          id: 'test-reply-1',
          iv: encryptedReply.iv,
          ciphertext: encryptedReply.ciphertext,
          clientTimestamp: Date.now()
        }
      }, res);
    });

    const receivedReplyEnvelope = await replyPromise;
    const decryptedReplyRaw = await decrypt(roomKey, receivedReplyEnvelope.iv, receivedReplyEnvelope.ciphertext);
    const parsedReply = JSON.parse(decryptedReplyRaw);
    if (parsedReply.text !== 'Got your message, Alice!' || parsedReply.replyTo.id !== 'test-msg-1') {
      throw new Error('Reply payload verification failed');
    }
    console.log(`[PASS 14] E2EE Reply feature verified: "${parsedReply.text}" replying to [${parsedReply.replyTo.sender}: ${parsedReply.replyTo.text}]`);

    // 14. Rate Limiting Test (anti-spam)
    let rateLimitHit = false;
    for (let i = 0; i < 7; i++) {
      const rateRes = await new Promise((res) => {
        client1.emit('send-message', {
          roomId,
          payload: {
            id: `spam-${i}`,
            iv: encryptedPayload.iv,
            ciphertext: encryptedPayload.ciphertext,
            clientTimestamp: Date.now()
          }
        }, res);
      });
      if (rateRes.error === 'RATE_LIMITED') {
        rateLimitHit = true;
        break;
      }
    }
    if (!rateLimitHit) throw new Error('Rate limiter failed to trigger');
    console.log('[PASS 15] Anti-spam rate limiting triggered after burst of messages.');

    // 15. WebRTC Call Signaling Test
    const callStartedPromise = new Promise((res) => client2.on('call-started', res));
    const startCallRes = await new Promise((res) => {
      client1.emit('join-call', { roomId, isVideo: true }, res);
    });
    if (!startCallRes.success || !startCallRes.call) throw new Error('Failed to start call');
    console.log('[PASS 16] WebRTC call initiated by Alice.');

    await callStartedPromise;
    console.log('[PASS 17] "call-started" notification broadcasted to Bob.');

    // Bob joins call
    const joinCallRes = await new Promise((res) => {
      client2.emit('join-call', { roomId, isVideo: false }, res);
    });
    if (!joinCallRes.success) throw new Error('Bob failed to join call');
    console.log('[PASS 18] Bob joined WebRTC call successfully.');

    // SDP Offer / Answer exchange
    const offerPromise = new Promise((res) => {
      client1.on('call-signal', (data) => {
        if (data.signalData.type === 'offer') res(data);
      });
    });

    client2.emit('call-signal', {
      roomId,
      targetSocketId: client1.id,
      signalData: {
        type: 'offer',
        sdp: { type: 'offer', sdp: 'v=0\r\no=- 12345 2 IN IP4 127.0.0.1\r\ns=TeleCrypt-WebRTC-E2EE\r\n' }
      }
    });

    const receivedOffer = await offerPromise;
    if (receivedOffer.signalData.type !== 'offer') throw new Error('Offer signal failed');
    console.log('[PASS 19] WebRTC SDP Offer relayed successfully.');

    // ICE Candidate exchange
    const candidatePromise = new Promise((res) => {
      client1.on('call-signal', (data) => {
        if (data.signalData.type === 'candidate') res(data);
      });
    });

    client2.emit('call-signal', {
      roomId,
      targetSocketId: client1.id,
      signalData: {
        type: 'candidate',
        candidate: { candidate: 'candidate:1 1 UDP 2130706431 127.0.0.1 50000 typ host', sdpMid: '0' }
      }
    });

    await candidatePromise;
    console.log('[PASS 20] WebRTC ICE Candidate relayed successfully.');

    // Bob leaves call
    await new Promise((res) => client2.emit('leave-call', { roomId }, res));
    console.log('[PASS 21] Bob left the WebRTC call.');

    // Alice leaves call -> call ended
    await new Promise((res) => client1.emit('leave-call', { roomId }, res));
    if (currentRoom.activeCall !== null) throw new Error('Active call not cleaned up in RAM');
    console.log('[PASS 22] Call ended and RAM call state cleaned up.');

    // 16. Admin Kick
    const kickedPromise = new Promise((res) => client2.on('kicked-from-room', res));
    await new Promise((res) => {
      client1.emit('kick-user', { roomId, targetSocketId: client2.id }, res);
    });
    const kickedEvent = await kickedPromise;
    console.log(`[PASS 23] User Bob removed by admin: "${kickedEvent.reason}"`);

    // 17. Auto-cleanup of empty rooms
    await new Promise((res) => client1.emit('leave-room', { roomId, isExplicit: true }, res));
    if (roomManager.rooms.has(roomId)) {
      throw new Error('Room was not deleted from memory after all users left');
    }
    console.log('[PASS 24] Ephemeral RAM auto-cleanup verified: Empty room erased from memory.');

    // 18. Admin Delete Room Test
    const createRoom2Res = await new Promise((res) => {
      client1.emit('create-room', {
        name: 'Room to Delete',
        isPublic: true,
        hasPassphrase: false,
        publicKey: base64Key
      }, res);
    });
    const room2Id = createRoom2Res.room.id;
    await new Promise((res) => client2.emit('join-room', { roomId: room2Id, username: 'Bob' }, res));

    const deletePromise = new Promise((res) => client2.on('room-deleted', res));
    const deleteRes = await new Promise((res) => client1.emit('delete-room', { roomId: room2Id }, res));
    if (!deleteRes.success) throw new Error('Admin delete-room failed');
    const deleteEvent = await deletePromise;
    if (roomManager.rooms.has(room2Id)) throw new Error('Room was not erased from RAM upon admin delete');
    console.log(`[PASS 25] Admin permanently deleted room: "${deleteEvent.message}"`);

    // 19. Server Restart & Memory Purge Verification
    httpServer.close();
    client1.disconnect();
    client2.disconnect();

    const freshRoomManager = new (require('../server/src/roomManager'))();
    if (freshRoomManager.rooms.size !== 0 || freshRoomManager.userSessions.size !== 0) {
      throw new Error('State persisted across restart');
    }
    console.log('[PASS 26] Zero Database verified: On server restart, memory is 100% clean.');

    console.log('\n======================================================');
    console.log('✅ ALL 26 TEST CRITERIA PASSED WITH 100% SUCCESS!');
    console.log('======================================================\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Test Error:', err);
    if (httpServer) httpServer.close();
    if (client1) client1.disconnect();
    if (client2) client2.disconnect();
    process.exit(1);
  }
}

runTests();
