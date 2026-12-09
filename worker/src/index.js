/**
 * Cloudflare Worker Edge Security & Telemetry Relay for Astra Chat.
 * Only executes on /api/admin/* routes (via assets.run_worker_first) so static assets
 * continue serving at full Cloudflare Edge cache speed.
 *
 * Security guarantees:
 * - Zero secrets in source code; Telegram Bot Token & Chat ID are injected solely via
 *   Cloudflare Worker Encrypted Secrets (`env.TELEGRAM_BOT_TOKEN`, `env.TELEGRAM_CHAT_ID`).
 * - Supports optional constant-time SHA-256 verification via `env.TELEGRAM_TOKEN_SHA256`.
 * - Bounds request body size (16 KB), enforces per-IP sliding rate limits, and redacts E2EE fragments.
 */

import notifier from '../../shared/telegramNotifier.js';

const { sanitizeText, sha256Hex, verifyTokenSha256, sendTelegramAlert } = notifier;

const MAX_BODY_BYTES = 16 * 1024;
const IP_RATE_LIMIT_MAX = 20;
const IP_RATE_LIMIT_WINDOW_MS = 60 * 1000;

const TEXT_DECODER = new TextDecoder();
const ipBuckets = new Map();
const recentSignatures = new Map();
const tokenVerifyCache = new Map();

async function verifyTokenSha256Cached(botToken, expectedSha256) {
  if (!botToken || !expectedSha256) return false;
  const cacheKey = `${botToken}\0${expectedSha256}`;
  if (tokenVerifyCache.has(cacheKey)) {
    return tokenVerifyCache.get(cacheKey);
  }
  const verified = await verifyTokenSha256(botToken, expectedSha256);
  if (tokenVerifyCache.size > 16) tokenVerifyCache.clear();
  tokenVerifyCache.set(cacheKey, verified);
  return verified;
}

/** Safely read a bounded UTF-8 body from a streamed Request to avoid memory exhaustion. */
async function readBoundedTextBody(request, maxBytes = MAX_BODY_BYTES) {
  const declaredLen = Number(request.headers.get('content-length') || 0);
  if (declaredLen > maxBytes) {
    return { error: 'PAYLOAD_TOO_LARGE' };
  }
  if (!request.body) {
    return { text: '' };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { error: 'PAYLOAD_TOO_LARGE' };
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { text: TEXT_DECODER.decode(combined) };
}

function checkSlidingIpRate(ip) {
  const now = Date.now();
  if (ipBuckets.size > 500) {
    ipBuckets.clear();
  }
  const bucket = (ipBuckets.get(ip) || []).filter((ts) => now - ts < IP_RATE_LIMIT_WINDOW_MS);
  if (bucket.length >= IP_RATE_LIMIT_MAX) {
    ipBuckets.set(ip, bucket);
    return false;
  }
  bucket.push(now);
  ipBuckets.set(ip, bucket);
  return true;
}

async function shouldThrottleDuplicate(event) {
  const now = Date.now();
  const severity = String(event.severity || '').toUpperCase();
  const category = String(event.category || '');
  const cooldownMs =
    severity === 'CRITICAL' || category === 'DECEPTION_HONEYPOT'
      ? 0
      : category === 'AUTH_VIOLATION'
        ? 2000
        : 10000;

  if (cooldownMs <= 0) return false;
  if (recentSignatures.size > 300) {
    recentSignatures.clear();
  }

  const sig = await sha256Hex(
    `${event.source || 'client'}:${event.type || 'handled'}:${category}:${sanitizeText(event.message || '')}`
  );
  const lastAt = recentSignatures.get(sig) || 0;
  if (now - lastAt < cooldownMs) {
    return true;
  }
  recentSignatures.set(sig, now);
  return false;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    try {
      if (url.pathname === '/api/admin/telegram-status' && request.method === 'GET') {
        const hasToken = Boolean(env?.TELEGRAM_BOT_TOKEN);
        const hasChatId = Boolean(env?.TELEGRAM_CHAT_ID);
        const hasPin = Boolean(env?.TELEGRAM_TOKEN_SHA256);
        const tokenHashVerified = hasToken
          ? await verifyTokenSha256Cached(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_TOKEN_SHA256 || '')
          : false;

        return jsonResponse({
          ok: true,
          service: 'astra-chat-edge-telemetry',
          botConfigured: hasToken,
          chatConfigured: hasChatId,
          tokenHashAlgorithm: 'SHA-256',
          tokenSha256Pinned: hasPin,
          tokenHashVerified,
          secretsStorage: 'cloudflare-encrypted-secrets'
        });
      }

      if (url.pathname === '/api/admin/log-error') {
        if (request.method !== 'POST') {
          return jsonResponse({ error: 'Method not allowed' }, 405);
        }

        const clientIp = request.headers.get('CF-Connecting-IP') || 'Edge Client';
        if (!checkSlidingIpRate(clientIp)) {
          return jsonResponse({ success: false, error: 'RATE_LIMITED' }, 429);
        }

        const bounded = await readBoundedTextBody(request, MAX_BODY_BYTES);
        if (bounded.error) {
          return jsonResponse({ success: false, error: bounded.error }, 413);
        }

        let payload;
        try {
          payload = JSON.parse(bounded.text || '{}');
        } catch {
          return jsonResponse({ success: false, error: 'INVALID_JSON' }, 400);
        }

        if (!payload || typeof payload !== 'object' || !payload.message) {
          return jsonResponse({ success: false, error: 'MISSING_MESSAGE' }, 400);
        }

        if (await shouldThrottleDuplicate(payload)) {
          return jsonResponse({ success: true, delivered: false, reason: 'dedup_cooldown' }, 200);
        }

        const alertMeta = {
          runtime: 'cloudflare-worker',
          host: request.headers.get('Host') || url.hostname,
          clientIp,
          country: request.cf?.country || ''
        };
        const alertSecrets = {
          botToken: env?.TELEGRAM_BOT_TOKEN,
          chatId: env?.TELEGRAM_CHAT_ID,
          expectedTokenSha256: env?.TELEGRAM_TOKEN_SHA256 || ''
        };

        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(sendTelegramAlert(alertSecrets, payload, alertMeta).catch(() => {}));
          return jsonResponse({
            success: true,
            queued: true
          });
        }

        const delivery = await sendTelegramAlert(alertSecrets, payload, alertMeta);

        return jsonResponse({
          success: true,
          delivered: Boolean(delivery.delivered),
          ...(delivery.reason ? { reason: delivery.reason } : {})
        });
      }

      if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
        return env.ASSETS.fetch(request);
      }

      return jsonResponse({ error: 'Not found' }, 404);
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'Worker telemetry handler failure',
          error: error instanceof Error ? error.message : 'Unknown error',
          path: url.pathname
        })
      );
      return jsonResponse({ success: false, error: 'Internal telemetry error' }, 500);
    }
  }
};
