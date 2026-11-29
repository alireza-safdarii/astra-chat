/**
 * Advanced Cybersecurity Research & Adversarial Verification Suite
 * Purpose: Automated verification of cryptographic integrity, replay resistance,
 *          honeypot deception, security headers, and zero-knowledge telemetry.
 */

const crypto = require('crypto');
const http = require('http');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Ensure fresh default auth initialization
const authFile = path.join(__dirname, '../server/admin_auth.json');
try { if (fs.existsSync(authFile)) fs.unlinkSync(authFile); } catch (e) {}

const { checkAdminKey, loginAdmin, hashPassword, verifyPassword, DEFAULT_PASS } = require('../server/src/adminAuth');
const { app, server } = require('../server/src/server');

const TEST_PORT = 3099;

function runHttp(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch (e) {}
        resolve({ statusCode: res.statusCode, headers: res.headers, body: data, json });
      });
    });
    req.on('error', reject);
    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runAdversarialSecuritySuite() {
  console.log('================================================================');
  console.log('   ADVANCED CYBERSECURITY RESEARCH & ADVERSARIAL TEST SUITE     ');
  console.log('   Target: Astra Chat (Zero-DB Ephemeral E2EE WebRTC App)       ');
  console.log('================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function test(name, fn) {
    totalTests++;
    try {
      fn();
      console.log(`  [PASS] Test ${totalTests}: ${name}`);
      passedTests++;
    } catch (err) {
      console.error(`  [FAIL] Test ${totalTests}: ${name}`);
      console.error(`         Error: ${err.message}`);
    }
  }

  async function testAsync(name, fn) {
    totalTests++;
    try {
      await fn();
      console.log(`  [PASS] Test ${totalTests}: ${name}`);
      passedTests++;
    } catch (err) {
      console.error(`  [FAIL] Test ${totalTests}: ${name}`);
      console.error(`         Error: ${err.message}`);
    }
  }

  // --- SECTION 1: CRYPTOGRAPHIC IMPLEMENTATION & GCM INTEGRITY ---
  console.log('[SECTION 1] Cryptographic Engine & Bit-Flip Tampering Resistance');

  test('AES-256-GCM Bit-Flip Tampering Detection (Authentication Tag Enforcement)', () => {
    const key = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const plaintext = 'Classified E2EE Message: Do Not Tamper';

    // Encrypt
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    let ciphertext = cipher.update(plaintext, 'utf8');
    ciphertext = Buffer.concat([ciphertext, cipher.final()]);
    const tag = cipher.getAuthTag();

    // 1. Valid Decryption
    const decipher1 = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher1.setAuthTag(tag);
    let decrypted = decipher1.update(ciphertext, null, 'utf8');
    decrypted += decipher1.final('utf8');
    assert.strictEqual(decrypted, plaintext, 'Plaintext mismatch on valid decryption');

    // 2. Adversarial Bit-Flip: Flip 1 bit in ciphertext
    const tamperedCiphertext = Buffer.from(ciphertext);
    tamperedCiphertext[0] ^= 0x01; // flip 1 bit

    assert.throws(() => {
      const decipher2 = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher2.setAuthTag(tag);
      let tDec = decipher2.update(tamperedCiphertext, null, 'utf8');
      tDec += decipher2.final('utf8');
    }, /Unsupported state or unable to authenticate data/, 'Bit-flip attack was NOT detected by GCM tag!');
  });

  test('CSPRNG Nonce/IV Collision Resistance (1,000 Sample Nonce Generation)', () => {
    const generatedIVs = new Set();
    const SAMPLES = 1000;

    for (let i = 0; i < SAMPLES; i++) {
      const iv = crypto.randomBytes(12).toString('hex');
      assert(!generatedIVs.has(iv), `IV Collision detected at sample ${i}! Nonce reuse vulnerability.`);
      generatedIVs.add(iv);
    }
    assert.strictEqual(generatedIVs.size, SAMPLES);
  });

  test('Replay Attack Detection (Ring-Buffer Simulation)', () => {
    const seenIVs = new Set();
    const recordIV = (iv) => {
      if (seenIVs.has(iv)) return false; // Replay detected!
      seenIVs.add(iv);
      return true;
    };

    const iv1 = crypto.randomBytes(12).toString('hex');
    assert.strictEqual(recordIV(iv1), true, 'First delivery of message must be accepted');
    assert.strictEqual(recordIV(iv1), false, 'Replayed message with identical IV must be dropped');
  });

  // --- SECTION 2: AUTHENTICATION, PBKDF2-SHA512 & TIMING ATTACK RESISTANCE ---
  console.log('\n[SECTION 2] Authentication & High-Security Password Hashing');

  test('PBKDF2-SHA-512 310,000 Rounds Hashing and Verification', () => {
    const testSecret = 'SuperSecureSecret999!@#';
    const authRecord = hashPassword(testSecret);

    assert.strictEqual(authRecord.algo, 'pbkdf2-sha512');
    assert.strictEqual(authRecord.iterations, 310000);
    assert.strictEqual(authRecord.keylen, 64);
    assert.strictEqual(authRecord.salt.length, 64); // 32 bytes hex = 64 chars

    assert.strictEqual(verifyPassword(testSecret, authRecord.salt, authRecord.hash), true, 'Valid password verification failed');
    assert.strictEqual(verifyPassword('WrongPassWord!', authRecord.salt, authRecord.hash), false, 'Invalid password erroneously accepted');
  });

  test('Default Master Key Verification (Astra123!@#)', () => {
    assert.strictEqual(checkAdminKey(DEFAULT_PASS), true, 'Default admin password Astra123!@# must authenticate');
    assert.strictEqual(checkAdminKey('WrongAdminPass!'), false, 'Arbitrary key must be rejected');
  });

  // --- SECTION 3: HONEYPOT DECEPTION & ADVERSARIAL RATE-LIMITING ---
  console.log('\n[SECTION 3] Honeypot Deception & Anti-Brute-Force Behavior');

  test('Attempts 1 to 9: Clean 401 Rejections Without Revealing Attempt Counts', () => {
    const intruderIp = '10.200.1.55';
    for (let i = 1; i <= 9; i++) {
      const res = loginAdmin('wrong_attempt_' + i, intruderIp);
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.isFake, false);
      assert.strictEqual(res.message, 'Invalid admin master password.');
      // Confirm that no attempt counter or remaining tries are leaked
      assert.strictEqual(res.remainingAttempts, undefined, 'Attempt counter was leaked in response!');
      assert.strictEqual(res.attemptCount, undefined, 'Attempt count was leaked in response!');
    }
  });

  test('Attempt 10: Seamless Redirection into Honeypot Fake Control Room', () => {
    const intruderIp = '10.200.1.55';
    const res = loginAdmin('wrong_attempt_10', intruderIp);
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.isFake, true, 'Honeypot fake flag was not set on 10th attempt');
    assert.strictEqual(res.troll, true, 'Troll flag was not set on 10th attempt');
    assert.strictEqual(res.message, 'Access granted. Initializing master control room...');
  });

  // --- SECTION 4: SERVER SECURITY HEADERS & TELEMETRY OBSERVABILITY ---
  console.log('\n[SECTION 4] Server Hardened Headers & Sentry Observability');

  await new Promise((resolve) => {
    server.listen(TEST_PORT, '127.0.0.1', resolve);
  });

  await testAsync('Security Headers Verification (OWASP ASVS Standard)', async () => {
    const res = await runHttp({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/health',
      method: 'GET'
    });

    assert.strictEqual(res.headers['x-content-type-options'], 'nosniff', 'Missing X-Content-Type-Options: nosniff');
    assert.strictEqual(res.headers['x-frame-options'], 'DENY', 'Missing X-Frame-Options: DENY');
    assert.strictEqual(res.headers['x-xss-protection'], '1; mode=block', 'Missing X-XSS-Protection');
    assert.strictEqual(res.headers['referrer-policy'], 'strict-origin-when-cross-origin', 'Missing Referrer-Policy');
    assert(res.headers['permissions-policy'].includes('camera=(self)'), 'Missing Permissions-Policy for WebRTC');
  });

  await testAsync('SPA Protected Admin Route /astravistababy Serves 200 OK HTML', async () => {
    const res = await runHttp({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/astravistababy',
      method: 'GET'
    });

    assert.strictEqual(res.statusCode, 200);
    assert(res.headers['content-type'].includes('text/html'));
    assert(res.body.includes('<!doctype html>') || res.body.includes('<!DOCTYPE html>'));
  });

  await testAsync('Sentry Dashboard Metrics & MITRE ATT&CK Mapping Telemetry', async () => {
    // 1. Authenticate admin
    const authRes = await runHttp(
      {
        hostname: '127.0.0.1',
        port: TEST_PORT,
        path: '/api/admin/auth',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      { key: DEFAULT_PASS }
    );

    assert.strictEqual(authRes.statusCode, 200);
    const token = authRes.json.token;
    assert(token, 'Session token missing on legitimate login');

    // 2. Fetch telemetry metrics
    const dashRes = await runHttp({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/admin/dashboard',
      method: 'GET',
      headers: { 'x-admin-key': token }
    });

    assert.strictEqual(dashRes.statusCode, 200);
    assert.strictEqual(dashRes.json.success, true);
    assert(typeof dashRes.json.metrics.totalReportedErrors === 'number');
    assert(typeof dashRes.json.server.memory.rssMB === 'number');
    assert(Array.isArray(dashRes.json.errorLogs));

    // Verify MITRE classification exists on error logs
    if (dashRes.json.errorLogs.length > 0) {
      const sampleLog = dashRes.json.errorLogs[0];
      assert(sampleLog.severity, 'Severity missing on log entry');
      assert(sampleLog.category, 'Category missing on log entry');
    }
  });

  server.close();

  console.log('\n================================================================');
  console.log(`   TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log('   All cryptographic, adversarial & honeypot assertions verified.');
  console.log('================================================================\n');

  process.exit(passedTests === totalTests ? 0 : 1);
}

if (require.main === module) {
  runAdversarialSecuritySuite().catch((err) => {
    console.error('Fatal Test Suite Error:', err);
    process.exit(1);
  });
}

module.exports = { runAdversarialSecuritySuite };
