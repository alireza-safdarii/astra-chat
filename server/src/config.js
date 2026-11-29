const fs = require('fs');
const path = require('path');

// Auto-load .env if present (zero-dependency)
try {
  const envPath = path.join(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const [k, ...v] = trimmed.split('=');
        if (k && v.length) {
          process.env[k.trim()] = v.join('=').trim();
        }
      }
    }
  }
} catch (e) {}

module.exports = {
  PORT: process.env.PORT || 3001,
  HOST: process.env.HOST || '0.0.0.0',
  CORS_ORIGIN: process.env.CORS_ORIGIN || '*',
  CLOUDFLARE_TURNSTILE: {
    SITEKEY: process.env.CLOUDFLARE_TURNSTILE_SITEKEY || '',
    SECRET: process.env.CLOUDFLARE_TURNSTILE_SECRET || '',
    DOMAIN: process.env.DOMAIN || ''
  },
  RATE_LIMIT: {
    MAX_MESSAGES: 5,
    WINDOW_MS: 3000 // 5 messages per 3 seconds
  },
  LIMITS: {
    MAX_MESSAGE_PAYLOAD_BYTES: 64 * 1024, // 64 KB max encrypted payload
    MAX_RECENT_MESSAGES_PER_ROOM: 100, // Ring buffer: strictly 100 messages per room
    MAX_MESSAGE_CHARACTERS: 2000, // Max 2000 characters per message
    MAX_USERNAME_LENGTH: 20, // Min 3, max 20 chars for username
    MIN_USERNAME_LENGTH: 3,
    MAX_ROOM_NAME_LENGTH: 50,
    INACTIVITY_TIMEOUT_MS: 30 * 60 * 1000 // 30 minutes
  }
};
