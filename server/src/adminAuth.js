const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const pbkdf2Async = promisify(crypto.pbkdf2);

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

function buildAuthRecord(hashHex, salt) {
  return {
    algo: 'pbkdf2-sha512',
    iterations: ITERATIONS,
    keylen: KEYLEN,
    salt,
    hash: hashHex,
    updatedAt: Date.now()
  };
}

function timingSafeHexEqual(derivedHex, expectedHash) {
  const a = Buffer.from(derivedHex, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function hashPassword(password, salt = generateSalt()) {
  const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString('hex');
  return buildAuthRecord(hash, salt);
}

async function hashPasswordAsync(password, salt = generateSalt()) {
  const buf = await pbkdf2Async(password, salt, ITERATIONS, KEYLEN, DIGEST);
  return buildAuthRecord(buf.toString('hex'), salt);
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const derived = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString('hex');
    return timingSafeHexEqual(derived, expectedHash);
  } catch (e) {
    return false;
  }
}

async function verifyPasswordAsync(password, salt, expectedHash) {
  try {
    const buf = await pbkdf2Async(password, salt, ITERATIONS, KEYLEN, DIGEST);
    return timingSafeHexEqual(buf.toString('hex'), expectedHash);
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

function isActiveSessionToken(trimmedKey) {
  cleanExpiredTokens();
  return activeSessionTokens.has(trimmedKey);
}

/**
 * Validates either a raw master password OR an active session token (sync)
 */
function checkAdminKey(providedKey) {
  if (!providedKey || typeof providedKey !== 'string') return false;
  const trimmed = providedKey.trim();

  if (isActiveSessionToken(trimmed)) {
    return true;
  }

  const auth = loadAuthRecord();
  return verifyPassword(trimmed, auth.salt, auth.hash);
}

/**
 * Non-blocking async version of checkAdminKey (offloads PBKDF2-SHA-512 to libuv threadpool)
 */
async function checkAdminKeyAsync(providedKey) {
  if (!providedKey || typeof providedKey !== 'string') return false;
  const trimmed = providedKey.trim();

  if (isActiveSessionToken(trimmed)) {
    return true;
  }

  const auth = loadAuthRecord();
  return verifyPasswordAsync(trimmed, auth.salt, auth.hash);
}

function buildLoginOutcome(clientIdentifier, isValid) {
  const record = intruderTracker.get(clientIdentifier) || { count: 0, isTroll: false, lastAttempt: 0 };

  if (isValid) {
    intruderTracker.delete(clientIdentifier);
    const token = createSessionToken();
    return {
      success: true,
      isFake: false,
      message: 'Admin authenticated successfully.',
      token
    };
  }

  record.count++;
  record.lastAttempt = Date.now();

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
 * Authenticates login without blocking the input field.
 * Tracks failed attempts; after 10 failed attempts, sends user to the Honeypot Fake Troll Page!
 */
function loginAdmin(key, clientIdentifier = 'local') {
  return buildLoginOutcome(clientIdentifier, checkAdminKey(key));
}

async function loginAdminAsync(key, clientIdentifier = 'local') {
  return buildLoginOutcome(clientIdentifier, await checkAdminKeyAsync(key));
}

function applyUpdatedPasswordRecord(auth) {
  cachedAuth = auth;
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
  return applyUpdatedPasswordRecord(hashPassword(newKey));
}

async function updateAdminPasswordAsync(currentKey, newKey) {
  if (!(await checkAdminKeyAsync(currentKey))) {
    return { success: false, message: 'Current master password is incorrect.' };
  }
  if (!newKey || typeof newKey !== 'string' || newKey.length < 6) {
    return { success: false, message: 'New password must be at least 6 characters.' };
  }
  return applyUpdatedPasswordRecord(await hashPasswordAsync(newKey));
}

function isClientTroll(clientIdentifier) {
  const record = intruderTracker.get(clientIdentifier);
  return Boolean(record && record.isTroll);
}

module.exports = {
  checkAdminKey,
  checkAdminKeyAsync,
  loginAdmin,
  loginAdminAsync,
  updateAdminPassword,
  updateAdminPasswordAsync,
  hashPassword,
  hashPasswordAsync,
  verifyPassword,
  verifyPasswordAsync,
  isClientTroll,
  DEFAULT_PASS
};
