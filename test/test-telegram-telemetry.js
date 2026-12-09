/**
 * Unit & Security Verification Tests for Telegram Panel Telemetry Relay & Worker Edge API.
 * Uses ephemeral synthetic test tokens only — zero real secrets.
 */

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const notifier = require('../shared/telegramNotifier');

const {
  sanitizeText,
  sanitizeUrl,
  sha256Hex,
  verifyTokenSha256,
  formatTelegramAlert,
  sendTelegramAlert
} = notifier;

async function runTests() {
  console.log('--- Running Telegram Telemetry & Zero-Secret Worker Security Tests ---');

  // 1. E2EE #fragment and query secret redaction
  const dirtyUrl = 'https://chat.alirezasafdari.ir/?invite=secret123&room=pub#room=abc&key=SUPER_PRIVATE_E2EE_KEY';
  const cleanUrl = sanitizeUrl(dirtyUrl);
  assert(!cleanUrl.includes('SUPER_PRIVATE_E2EE_KEY'), 'URL #fragment key must be stripped');
  assert(!cleanUrl.includes('secret123'), 'Sensitive query token/invite params must be redacted');
  assert(cleanUrl.includes('chat.alirezasafdari.ir'), 'Origin hostname should remain intact');

  // 2. Accidental bot token redaction inside messages/stacks
  const fakeBotToken = '9999999999:AAFakeTokenForTestingRedaction_1234567890';
  const dirtyMsg = `Error calling https://api.telegram.org/bot${fakeBotToken}/sendMessage with #dm=supersecret`;
  const cleanMsg = sanitizeText(dirtyMsg);
  assert(!cleanMsg.includes(fakeBotToken), 'Raw Telegram bot token pattern must be redacted');
  assert(!cleanMsg.includes('supersecret'), 'Fragment token inside message must be redacted');

  // 3. Constant-time SHA-256 integrity verification
  const expectedDigest = await sha256Hex(fakeBotToken);
  assert.strictEqual(expectedDigest.length, 64, 'SHA-256 digest should be 64 hex chars');
  assert.strictEqual(await verifyTokenSha256(fakeBotToken, expectedDigest), true, 'Matching SHA-256 must verify');
  const flippedDigest = (expectedDigest[0] === '0' ? '1' : '0') + expectedDigest.slice(1);
  assert.strictEqual(await verifyTokenSha256(fakeBotToken, flippedDigest), false, 'Mismatched SHA-256 must fail');
  assert.strictEqual(await verifyTokenSha256(fakeBotToken, 'not-a-hex-digest'), false, 'Malformed digest must fail');

  // 4. HTML escaping & Telegram length bounds
  const alertText = await formatTelegramAlert(
    {
      type: 'logical',
      category: 'DECEPTION_HONEYPOT',
      severity: 'CRITICAL',
      message: 'Intruder failed <script>alert(1)</script> #key=leak',
      stack: 'Error at foo_<anonymous>[0]\n'.repeat(80),
      source: 'client-edge',
      context: { url: dirtyUrl, attempts: 10 }
    },
    { runtime: 'cloudflare-worker', host: 'chat.alirezasafdari.ir', clientIp: '203.0.113.5', country: 'DE' }
  );
  assert(alertText.includes('&lt;script&gt;'), 'HTML special characters must be escaped');
  assert(!alertText.includes('SUPER_PRIVATE_E2EE_KEY'), 'Formatted Telegram alert must never include room key');
  assert(alertText.length <= 3600, 'Alert text must stay safely within Telegram 4096-char limit');

  // 5. sendTelegramAlert behavior with SHA-256 pin + mocked fetch
  const missingChatRes = await sendTelegramAlert({ botToken: fakeBotToken, chatId: '' }, { message: 'test' });
  assert.strictEqual(missingChatRes.delivered, false);
  assert.strictEqual(missingChatRes.reason, 'missing_chat_id');

  const mismatchPinRes = await sendTelegramAlert(
    { botToken: fakeBotToken, chatId: '123456', expectedTokenSha256: flippedDigest },
    { message: 'test' }
  );
  assert.strictEqual(mismatchPinRes.delivered, false);
  assert.strictEqual(mismatchPinRes.reason, 'token_sha256_mismatch');

  let capturedCall = null;
  const okRes = await sendTelegramAlert(
    {
      botToken: fakeBotToken,
      chatId: '123456',
      expectedTokenSha256: expectedDigest,
      fetchImpl: async (url, init) => {
        capturedCall = { url, body: JSON.parse(init.body) };
        return { ok: true, status: 200 };
      }
    },
    { type: 'unhandled', message: 'Synthetic client crash', source: 'client-react' },
    { runtime: 'cloudflare-worker', clientIp: '198.51.100.7' }
  );
  assert.strictEqual(okRes.delivered, true);
  assert(capturedCall && capturedCall.url.endsWith(`/bot${fakeBotToken}/sendMessage`));
  assert.strictEqual(capturedCall.body.chat_id, '123456');
  assert.strictEqual(capturedCall.body.parse_mode, 'HTML');

  // 6. Cloudflare Worker handler end-to-end checks
  const workerModule = await import(pathToFileURL(path.join(__dirname, '../worker/src/index.js')).href);
  const worker = workerModule.default;

  const originalFetch = globalThis.fetch;
  let workerTelegramCalls = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.telegram.org/bot')) {
      workerTelegramCalls++;
      return { ok: true, status: 200 };
    }
    return originalFetch(url, init);
  };

  try {
    const testEnv = {
      TELEGRAM_BOT_TOKEN: fakeBotToken,
      TELEGRAM_CHAT_ID: '123456',
      TELEGRAM_TOKEN_SHA256: expectedDigest,
      ASSETS: {
        fetch: async (req) => new Response(`ASSET:${new URL(req.url).pathname}`, { status: 200 })
      }
    };

    // Status endpoint never leaks token or chat ID
    const statusRes = await worker.fetch(new Request('https://chat.alirezasafdari.ir/api/admin/telegram-status'), testEnv);
    const statusBodyText = await statusRes.text();
    const statusJson = JSON.parse(statusBodyText);
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusJson.botConfigured, true);
    assert.strictEqual(statusJson.chatConfigured, true);
    assert.strictEqual(statusJson.tokenHashVerified, true);
    assert(!statusBodyText.includes(fakeBotToken), 'Status endpoint must never leak bot token');
    assert(!statusBodyText.includes('123456'), 'Status endpoint must never leak chat ID');

    // Valid CRITICAL security log forwards to Telegram immediately (sync fallback when no ctx)
    const logRes = await worker.fetch(
      new Request('https://chat.alirezasafdari.ir/api/admin/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.10' },
        body: JSON.stringify({
          type: 'logical',
          category: 'DECEPTION_HONEYPOT',
          severity: 'CRITICAL',
          message: 'Honeypot Triggered: 10 failed admin login attempts detected',
          source: 'client-edge',
          context: { url: dirtyUrl, attempts: 10 }
        })
      }),
      testEnv
    );
    const logJson = await logRes.json();
    assert.strictEqual(logRes.status, 200);
    assert.strictEqual(logJson.success, true);
    assert.strictEqual(logJson.delivered, true);
    assert.strictEqual(workerTelegramCalls, 1);

    // Non-blocking Cloudflare Worker path (with ctx.waitUntil) returns queued immediately
    const waitPromises = [];
    const asyncRes = await worker.fetch(
      new Request('https://chat.alirezasafdari.ir/api/admin/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.12' },
        body: JSON.stringify({
          type: 'logical',
          category: 'DECEPTION_HONEYPOT',
          severity: 'CRITICAL',
          message: 'Honeypot Triggered Async Verification',
          source: 'client-edge'
        })
      }),
      testEnv,
      { waitUntil: (promise) => waitPromises.push(promise) }
    );
    const asyncJson = await asyncRes.json();
    assert.strictEqual(asyncRes.status, 200);
    assert.strictEqual(asyncJson.success, true);
    assert.strictEqual(asyncJson.queued, true);
    assert.strictEqual(waitPromises.length, 1);
    await Promise.all(waitPromises);
    assert.strictEqual(workerTelegramCalls, 2);

    // Oversized body (> 16 KB) rejected with 413
    const hugeRes = await worker.fetch(
      new Request('https://chat.alirezasafdari.ir/api/admin/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.11' },
        body: JSON.stringify({ message: 'x'.repeat(20000) })
      }),
      testEnv
    );
    assert.strictEqual(hugeRes.status, 413);

    // Fallback to ASSETS for non-telemetry paths
    const assetRes = await worker.fetch(new Request('https://chat.alirezasafdari.ir/api/health'), testEnv);
    assert.strictEqual(await assetRes.text(), 'ASSET:/api/health');
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log('ALL TELEGRAM TELEMETRY & WORKER SECURITY TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
