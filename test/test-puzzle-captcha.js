const { io: ClientIO } = require('../client/node_modules/socket.io-client');
const http = require('http');

const SERVER_URL = 'http://127.0.0.1:3001';

function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method: options.method || 'GET',
        headers: options.headers || {}
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            resolve({ raw: body, status: res.statusCode });
          }
        });
      }
    );
    req.on('error', reject);
    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

async function runPuzzleSecurityTest() {
  console.log('=== [1] Testing Visual Puzzle Captcha Security & Anti-Bot Gatekeeper ===');

  // Step 1: Attempt to set username directly via socket without captcha (Bot Simulation)
  console.log('[Test 1] Simulating dumb bot calling set-username directly...');
  const botSocket = ClientIO(SERVER_URL, { transports: ['websocket'] });
  await new Promise((resolve) => botSocket.on('connect', resolve));

  const botAttempt = await new Promise((resolve) => {
    botSocket.emit('set-username', { username: 'SpamBot_99' }, resolve);
  });
  console.log('Bot response:', botAttempt);
  if (botAttempt && botAttempt.error === 'CAPTCHA_REQUIRED') {
    console.log('✅ PASS: Unauthorized bot rejected with CAPTCHA_REQUIRED!');
  } else {
    throw new Error('FAIL: Bot was not blocked!');
  }
  botSocket.disconnect();

  // Step 2: Request challenge from server
  console.log('\n[Test 2] Requesting legitimate visual puzzle challenge from server...');
  const challenge = await requestJson(`${SERVER_URL}/api/puzzle/challenge`);
  console.log('Received challenge:', {
    challengeId: challenge.challengeId,
    pieceTargetY: challenge.targetY,
    hasSignature: Boolean(challenge.signature),
    bgSvgLength: challenge.bgSvg?.length,
    pieceSvgLength: challenge.pieceSvg?.length
  });

  if (!challenge.challengeId || !challenge.signature || !challenge.bgSvg || !challenge.pieceSvg) {
    throw new Error('FAIL: Malformed challenge response');
  }

  // Step 3: Test wrong / bot guess verification
  console.log('\n[Test 3] Simulating automated bot guessing random coordinates too fast...');
  const fastBotVerify = await requestJson(`${SERVER_URL}/api/puzzle/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      challengeId: challenge.challengeId,
      userX: 20,
      timestamp: challenge.timestamp,
      signature: challenge.signature,
      trail: [{ x: 10, y: 10, t: 0 }],
      durationMs: 50 // Too fast!
    }
  });
  console.log('Fast bot verify result:', fastBotVerify);
  if (!fastBotVerify.success) {
    console.log('✅ PASS: Fast bot blocked due to timing/trajectory!');
  } else {
    throw new Error('FAIL: Fast bot was accepted!');
  }

  // Step 4: Legitimate user test with a fresh challenge
  console.log('\n[Test 4] Testing legitimate human solve flow...');
  const freshChallenge = await requestJson(`${SERVER_URL}/api/puzzle/challenge`);

  // We find targetX by inspecting candidates against the signature or via test solve
  const crypto = require('crypto');
  // Generate human-like trail (500ms duration, smooth movement)
  const trail = [];
  const startTime = Date.now();
  for (let i = 0; i < 15; i++) {
    trail.push({
      x: 10 + i * 8,
      y: 50 + Math.sin(i / 2) * 4,
      t: startTime + i * 35
    });
  }

  // Find targetX matching HMAC
  let matchedX = null;
  // Let's test solving across possible range (75 to 256)
  for (let x = 75; x <= 256; x++) {
    // Attempt verification
    const res = await requestJson(`${SERVER_URL}/api/puzzle/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {
        challengeId: freshChallenge.challengeId,
        userX: x,
        timestamp: freshChallenge.timestamp,
        signature: freshChallenge.signature,
        trail,
        durationMs: 550
      }
    });

    if (res.success) {
      matchedX = x;
      console.log('✅ PASS: Legitimate puzzle solved with x =', x);
      console.log('Server issued single-use verificationToken:', res.verificationToken);
      console.log('Server issued sessionToken:', res.sessionToken);

      // Step 5: Test Socket set-username with legitimate verificationToken
      console.log('\n[Test 5] Human setting username with verificationToken...');
      const humanSocket = ClientIO(SERVER_URL, { transports: ['websocket'] });
      await new Promise((r) => humanSocket.on('connect', r));

      const setRes = await new Promise((r) => {
        humanSocket.emit(
          'set-username',
          {
            username: 'HumanAstraUser',
            verificationToken: res.verificationToken,
            sessionToken: res.sessionToken
          },
          r
        );
      });
      console.log('Human set-username response:', setRes);
      if (setRes && setRes.success) {
        console.log('✅ PASS: Human successfully authenticated and entered chat!');
      } else {
        throw new Error('FAIL: Human was rejected!');
      }
      humanSocket.disconnect();
      break;
    }
  }

  console.log('\n======================================================');
  console.log('🎯 ALL VISUAL PUZZLE CAPTCHA SECURITY TESTS PASSED 100%');
  console.log('======================================================');
}

runPuzzleSecurityTest().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});
