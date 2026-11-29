const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const AUTH_FILE = path.join(__dirname, '../admin_auth.json');
const DEFAULT_PASS = 'Astra123!@#';
const ITERATIONS = 310000; // OWASP recommended high-security PBKDF2-SHA-512
const KEYLEN = 64; // 512 bits
const DIGEST = 'sha512';

// 10 Failed Attempts Honeypot / Troll Threshold
const TROLL_THRESHOLD = 10;

// Map of IP / Identifier -> { count: number, isTroll: boolean, lastAttempt: number }
const intruderTracker = new Map();

// Ephemeral active session tokens cache (Token -> timestamp)
const activeSessionTokens = new Map();
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function generateSalt() {
  return crypto.randomBytes(32).toString('hex');
}

function hashPassword(password, salt = generateSalt()) {
  const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString('hex');
  return {
    algo: 'pbkdf2-sha512',
    iterations: ITERATIONS,
    keylen: KEYLEN,
    salt,
    hash,
    updatedAt: Date.now()
  };
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const derived = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString('hex');
    const a = Buffer.from(derived, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}

let cachedAuth = null;

function loadAuthRecord() {
  if (cachedAuth) return cachedAuth;

  try {
    if (fs.existsSync(AUTH_FILE)) {
      const content = fs.readFileSync(AUTH_FILE, 'utf8');
      const parsed = JSON.parse(content);
      if (parsed && parsed.salt && parsed.hash) {
        cachedAuth = parsed;
        return cachedAuth;
      }
    }
  } catch (err) {
    console.error('[AdminAuth] Error reading admin_auth.json:', err.message);
  }

  // Fallback to initial password (Astra123!@# or ADMIN_KEY env var)
  const initialPassword = process.env.ADMIN_KEY || DEFAULT_PASS;
  cachedAuth = hashPassword(initialPassword);
  try {
    fs.writeFileSync(AUTH_FILE, JSON.stringify(cachedAuth, null, 2), 'utf8');
    console.log('[AdminAuth] Initialized default master password with PBKDF2-SHA-512 (310,000 rounds).');
  } catch (e) {
    console.warn('[AdminAuth] Could not persist admin_auth.json to disk. Keeping in RAM.');
  }

  return cachedAuth;
}

function createSessionToken() {
  const token = 'astk_' + crypto.randomBytes(32).toString('hex');
  activeSessionTokens.set(token, Date.now());
  return token;
}

function cleanExpiredTokens() {
  const now = Date.now();
  for (const [token, created] of activeSessionTokens.entries()) {
    if (now - created > SESSION_TTL_MS) {
      activeSessionTokens.delete(token);
    }
  }
}

/**
 * Validates either a raw master password OR an active session token
 */
function checkAdminKey(providedKey) {
  if (!providedKey || typeof providedKey !== 'string') return false;
  const trimmed = providedKey.trim();

  // 1. Fast-path check: Is it an active session token?
  cleanExpiredTokens();
  if (activeSessionTokens.has(trimmed)) {
    return true;
  }

  // 2. Strong PBKDF2-SHA-512 check against stored hash
  const auth = loadAuthRecord();
  if (verifyPassword(trimmed, auth.salt, auth.hash)) {
    return true;
  }

  return false;
}

/**
 * Authenticates login without blocking the input field.
 * Tracks failed attempts; after 10 failed attempts, sends user to the Honeypot Fake Troll Page!
 */
function loginAdmin(key, clientIdentifier = 'local') {
  const record = intruderTracker.get(clientIdentifier) || { count: 0, isTroll: false, lastAttempt: 0 };
  const isValid = checkAdminKey(key);

  if (isValid) {
    // Legitimate admin login: reset intruder tracking and issue session token
    intruderTracker.delete(clientIdentifier);
    const token = createSessionToken();
    return {
      success: true,
      isFake: false,
      message: 'Admin authenticated successfully.',
      token
    };
  }

  // Wrong password: increment failure counter
  record.count++;
  record.lastAttempt = Date.now();

  // If 10 or more failed attempts, trigger honeypot troll page
  if (record.count >= TROLL_THRESHOLD) {
    record.isTroll = true;
    intruderTracker.set(clientIdentifier, record);
    return {
      success: false,
      isFake: true,
      troll: true,
      message: 'Access granted. Initializing master control room...'
    };
  }

  intruderTracker.set(clientIdentifier, record);
  return {
    success: false,
    isFake: false,
    message: 'Invalid admin master password.'
  };
}

/**
 * Changes admin password and persists new PBKDF2-SHA-512 hash
 */
function updateAdminPassword(currentKey, newKey) {
  if (!checkAdminKey(currentKey)) {
    return { success: false, message: 'Current master password is incorrect.' };
  }

  if (!newKey || typeof newKey !== 'string' || newKey.length < 6) {
    return { success: false, message: 'New password must be at least 6 characters.' };
  }

  const auth = hashPassword(newKey);
  cachedAuth = auth;

  // Invalidate previous session tokens for safety
  activeSessionTokens.clear();
  const newToken = createSessionToken();

  try {
    fs.writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2), 'utf8');
    console.log('[AdminAuth] Admin password successfully updated and persisted with PBKDF2-SHA-512.');
    return {
      success: true,
      message: 'Master password updated successfully.',
      token: newToken
    };
  } catch (err) {
    console.error('[AdminAuth] Error saving updated password to disk:', err);
    return {
      success: true,
      message: 'Password updated in memory.',
      token: newToken
    };
  }
}

function isClientTroll(clientIdentifier) {
  const record = intruderTracker.get(clientIdentifier);
  return Boolean(record && record.isTroll);
}

module.exports = {
  checkAdminKey,
  loginAdmin,
  updateAdminPassword,
  hashPassword,
  verifyPassword,
  isClientTroll,
  DEFAULT_PASS
};
