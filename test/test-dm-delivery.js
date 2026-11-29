const { io: ClientIO } = require('../client/node_modules/socket.io-client');
const crypto = require('crypto');

const SERVER_URL = 'http://127.0.0.1:3001';

async function runDMTest() {
  console.log('--- Starting Direct Message Delivery & Freshness Test ---');

  // 1. Verify "Alpha Hub" is not on server
  const clientExplore = ClientIO(SERVER_URL, { transports: ['websocket'] });
  await new Promise((resolve) => clientExplore.on('connect', resolve));

  const publicRooms = await new Promise((resolve) => {
    clientExplore.emit('get-public-rooms', (rooms) => resolve(rooms));
  });

  const alphaFound = publicRooms.some((r) => r.name.toLowerCase().includes('alpha'));
  console.log(`[Explore Test] Public rooms count: ${publicRooms.length}. "Alpha hub" present: ${alphaFound}`);
  if (alphaFound) {
    throw new Error('FAILED: "Alpha hub" was found on the server!');
  }
  console.log('✅ TEST PASSED: No default/dummy "Alpha hub" exists on the server.');
  clientExplore.disconnect();

  // 2. Test Direct Message between Alice and Bob
  const clientAlice = ClientIO(SERVER_URL, { transports: ['websocket'] });
  const clientBob = ClientIO(SERVER_URL, { transports: ['websocket'] });

  await Promise.all([
    new Promise((resolve) => clientAlice.on('connect', resolve)),
    new Promise((resolve) => clientBob.on('connect', resolve))
  ]);

  // Set usernames
  await new Promise((resolve) => clientAlice.emit('set-username', { username: 'Alice' }, resolve));
  await new Promise((resolve) => clientBob.emit('set-username', { username: 'Bob' }, resolve));

  console.log('✅ Connected Alice and Bob on server.');

  const dmRoomId = 'dm-alice-bob';

  // Alice opens direct chat with Bob
  const aliceJoinRes = await new Promise((resolve) => {
    clientAlice.emit('join-room', {
      roomId: dmRoomId,
      username: 'Alice',
      isDirect: true,
      targetUser: 'Bob'
    }, resolve);
  });
  console.log(`[Alice Join DM] Success: ${aliceJoinRes.success}`);

  // Bob is listening for incoming messages (Bob has NOT called join-room yet!)
  const bobReceivedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Bob did not receive direct message!')), 6000);
    clientBob.on('new-message', (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
  });

  // Alice sends encrypted message
  const msgPayload = {
    id: 'msg-' + Date.now(),
    iv: Buffer.from('test-iv-1234').toString('base64'),
    ciphertext: Buffer.from('Encrypted secret for Bob').toString('base64'),
    clientTimestamp: Date.now()
  };

  const sendRes = await new Promise((resolve) => {
    clientAlice.emit('send-message', {
      roomId: dmRoomId,
      payload: msgPayload
    }, resolve);
  });
  console.log(`[Alice Send Message] Result:`, sendRes);

  const bobReceivedMsg = await bobReceivedPromise;
  console.log(`[Bob Received Message]:`, bobReceivedMsg);

  if (bobReceivedMsg.id !== msgPayload.id || bobReceivedMsg.sender !== 'Alice') {
    throw new Error('FAILED: Bob received mismatched message payload!');
  }
  console.log('✅ TEST PASSED: Bob successfully received direct message from Alice in real time without prior manual join!');

  // Now test Bob replying to Alice
  const aliceReceivedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT: Alice did not receive reply from Bob!')), 6000);
    clientAlice.on('new-message', (msg) => {
      if (msg.sender === 'Bob') {
        clearTimeout(timer);
        resolve(msg);
      }
    });
  });

  const bobReplyPayload = {
    id: 'reply-' + Date.now(),
    iv: Buffer.from('test-iv-reply').toString('base64'),
    ciphertext: Buffer.from('Encrypted reply from Bob to Alice').toString('base64'),
    clientTimestamp: Date.now()
  };

  const bobReplyRes = await new Promise((resolve) => {
    clientBob.emit('send-message', {
      roomId: dmRoomId,
      payload: bobReplyPayload
    }, resolve);
  });
  console.log(`[Bob Send Reply] Result:`, bobReplyRes);

  const aliceReceivedReply = await aliceReceivedPromise;
  console.log(`[Alice Received Reply]:`, aliceReceivedReply);
  if (aliceReceivedReply.id !== bobReplyPayload.id || aliceReceivedReply.sender !== 'Bob') {
    throw new Error('FAILED: Alice received mismatched reply payload!');
  }
  console.log('✅ TEST PASSED: Alice successfully received Bob reply in real time!');

  clientAlice.disconnect();
  clientBob.disconnect();

  console.log('\n🎉 ALL DIRECT MESSAGE TESTS PASSED WITH 100% SUCCESS!');
}

runDMTest()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ TEST FAILED:', err);
    process.exit(1);
  });
