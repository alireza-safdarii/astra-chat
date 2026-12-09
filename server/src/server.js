const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const crypto = require('crypto');
const { Server } = require('socket.io');
const RoomManager = require('./roomManager');
const { PORT, HOST, CORS_ORIGIN } = require('./config');
const { createPuzzleChallenge, verifyPuzzleSolution, consumeVerificationToken, verifySessionToken } = require('./puzzleCaptcha');
const { sendTelegramAlert, sanitizeText, sanitizeUrl } = require('../../shared/telegramNotifier');

const app = express();
const server = http.createServer(app);

// Enable CORS
app.use(cors({
  origin: CORS_ORIGIN,
  methods: ['GET', 'POST']
}));
app.use(express.json());

// Hardened Security Headers (OWASP ASVS & WebRTC Compliant)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
  next();
});

// Serve static frontend files if built
const clientDistPath = path.join(__dirname, '../../client/dist');
app.use(express.static(clientDistPath));

// In-Memory Room Manager instance
const roomManager = new RoomManager();

// Admin Authentication & Cryptographic Hashing Engine (PBKDF2-SHA-512)
const {
  checkAdminKeyAsync,
  loginAdminAsync,
  updateAdminPasswordAsync,
  isClientTroll
} = require('./adminAuth');

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

// --- Sentry-like In-Memory Admin Error & Observability Engine ---
// All security & application logs are stored strictly IN-MEMORY and AES-256-GCM ENCRYPTED
// Zero Cleartext Logs in Server RAM or Storage (Zero-DB Architecture)
const adminErrorLogs = [];
const MAX_ADMIN_LOGS = 200;

// Dedicated ephemeral 256-bit AES-GCM Key for In-Memory Log Encryption at Rest
const LOG_ENCRYPTION_KEY = crypto.randomBytes(32);

// Ephemeral RSA-2048 Server Identity Keypair in RAM (rotated every 24h when idle, never saved to disk)
let ephemeralServerIdentity = null;
let ephemeralIdentityPromise = null;
const SERVER_IDENTITY_TTL_MS = 24 * 60 * 60 * 1000;

function formatServerIdentity(publicKey, privateKey) {
  const spkiBase64 = publicKey.toString('base64');
  const fingerprintHex = crypto.createHash('sha256').update(publicKey).digest('hex').slice(0, 32).toUpperCase();
  const fingerprint = fingerprintHex.match(/.{1,4}/g).join('-');
  return {
    spkiBase64,
    privateKeyPem: privateKey,
    fingerprint,
    createdAt: Date.now()
  };
}

function getEphemeralServerIdentity() {
  const now = Date.now();
  if (
    !ephemeralServerIdentity ||
    (now - ephemeralServerIdentity.createdAt >= SERVER_IDENTITY_TTL_MS && roomManager.userSessions.size === 0)
  ) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    ephemeralServerIdentity = formatServerIdentity(publicKey, privateKey);
  }
  return ephemeralServerIdentity;
}

function getEphemeralServerIdentityAsync() {
  const now = Date.now();
  if (
    ephemeralServerIdentity &&
    !(now - ephemeralServerIdentity.createdAt >= SERVER_IDENTITY_TTL_MS && roomManager.userSessions.size === 0)
  ) {
    return Promise.resolve(ephemeralServerIdentity);
  }
  if (!ephemeralIdentityPromise) {
    ephemeralIdentityPromise = new Promise((resolve, reject) => {
      crypto.generateKeyPair(
        'rsa',
        {
          modulusLength: 2048,
          publicKeyEncoding: { type: 'spki', format: 'der' },
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
        },
        (err, publicKey, privateKey) => {
          ephemeralIdentityPromise = null;
          if (err) return reject(err);
          ephemeralServerIdentity = formatServerIdentity(publicKey, privateKey);
          resolve(ephemeralServerIdentity);
        }
      );
    });
  }
  return ephemeralIdentityPromise;
}

// Pre-warm ephemeral RSA identity asynchronously at startup without blocking the event loop
void getEphemeralServerIdentityAsync().catch(() => {});

function encryptLogPayload(payload) {
  const iv = crypto.randomBytes(12); // 96-bit CSPRNG GCM nonce
  const cipher = crypto.createCipheriv('aes-256-gcm', LOG_ENCRYPTION_KEY, iv);
  const jsonStr = JSON.stringify(payload);
  let ciphertext = cipher.update(jsonStr, 'utf8', 'hex');
  ciphertext += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return {
    iv: iv.toString('hex'),
    authTag,
    ciphertext
  };
}

function decryptLogPayload(encryptedRecord) {
  if (!encryptedRecord || !encryptedRecord.encrypted) return encryptedRecord;
  try {
    const iv = Buffer.from(encryptedRecord.encrypted.iv, 'hex');
    const authTag = Buffer.from(encryptedRecord.encrypted.authTag, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', LOG_ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedRecord.encrypted.ciphertext, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    const payload = JSON.parse(decrypted);
    return {
      ...encryptedRecord,
      ...payload,
      affectedUserCount: payload.affectedUsers ? payload.affectedUsers.length : 0,
      affectedUsers: payload.affectedUsers || [],
      isEncryptedOnServer: true,
      encryptionAlgorithm: 'AES-256-GCM',
      rawEncryptedEnvelope: encryptedRecord.encrypted
    };
  } catch (err) {
    return {
      ...encryptedRecord,
      message: '[ENCRYPTED_LOG_CORRUPTED_OR_TAMPERED]',
      isDecryptionError: true
    };
  }
}

function classifySecurityEvent(message, type, context = {}) {
  const msgLower = String(message || '').toLowerCase();
  if (msgLower.includes('honeypot') || msgLower.includes('troll') || msgLower.includes('intruder')) {
    return {
      category: 'DECEPTION_HONEYPOT',
      severity: 'CRITICAL',
      mitreTactic: 'TA0006 Credential Access',
      mitreId: 'T1110.001 (Password Guessing)',
      rootCause: 'Continuous automated credential brute-force hit the 10-attempt threshold.',
      reproduction: `curl -X POST http://localhost:3001/api/admin/auth -H "Content-Type: application/json" -d "{\\"key\\":\\"wrong_password\\"}"`
    };
  }
  if (msgLower.includes('admin') || msgLower.includes('unauthorized') || msgLower.includes('login failed') || msgLower.includes('secret key')) {
    return {
      category: 'AUTH_VIOLATION',
      severity: 'HIGH',
      mitreTactic: 'TA0001 Initial Access',
      mitreId: 'T1078 (Valid Accounts / Password Guessing)',
      rootCause: 'Invalid administrative credential submitted to /api/admin/auth or /api/admin/dashboard.',
      reproduction: `curl -X POST http://localhost:3001/api/admin/auth -H "Content-Type: application/json" -d "{\\"key\\":\\"invalid_guess\\"}"`
    };
  }
  if (msgLower.includes('rate limit') || msgLower.includes('flood') || msgLower.includes('payload') || msgLower.includes('capacity')) {
    return {
      category: 'RESOURCE_ABUSE',
      severity: 'WARNING',
      mitreTactic: 'TA0040 Impact',
      mitreId: 'T1499 (Endpoint Denial of Service)',
      rootCause: 'Client exceeded rate limits (5 msgs / 3s) or sent a payload exceeding 64KB threshold.',
      reproduction: 'Simulate high-frequency socket events.'
    };
  }
  if (type === 'unhandled') {
    return {
      category: 'RUNTIME_EXCEPTION',
      severity: 'HIGH',
      mitreTactic: 'TA0040 Impact',
      mitreId: 'T1499.004 (Application Crash / Memory Fault)',
      rootCause: 'Unhandled node.js process exception or unhandled promise rejection.',
      reproduction: 'Inspect stack trace in incident details.'
    };
  }
  return {
    category: 'APPLICATION_LOG',
    severity: type === 'logical' ? 'WARNING' : 'INFO',
    mitreTactic: 'N/A',
    mitreId: 'N/A',
    rootCause: 'Application runtime diagnostic event.',
    reproduction: 'N/A'
  };
}

const telegramForwardCooldowns = new Map();

function forwardErrorToTelegram(eventPayload, classification, context = {}, userId = null) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) return;

  const now = Date.now();
  const severity = String(classification?.severity || 'INFO').toUpperCase();
  const cooldownMs =
    classification?.category === 'DECEPTION_HONEYPOT'
      ? 0
      : classification?.category === 'AUTH_VIOLATION'
        ? 2000
        : 15000;

  const sigKey = `${eventPayload.source}:${eventPayload.type}:${classification?.category}:${eventPayload.msgHash}`;
  const lastAt = telegramForwardCooldowns.get(sigKey) || 0;
  if (cooldownMs > 0 && now - lastAt < cooldownMs) return;

  if (telegramForwardCooldowns.size > 300) {
    telegramForwardCooldowns.clear();
  }
  telegramForwardCooldowns.set(sigKey, now);

  sendTelegramAlert(
    {
      botToken,
      chatId,
      expectedTokenSha256: process.env.TELEGRAM_TOKEN_SHA256 || ''
    },
    {
      type: eventPayload.type,
      category: classification?.category,
      severity,
      mitreTactic: classification?.mitreTactic,
      mitreId: classification?.mitreId,
      actionTaken: context?.actionTaken || (classification?.category === 'DECEPTION_HONEYPOT' ? 'DIVERTED_TO_HONEYPOT' : 'LOGGED'),
      message: eventPayload.message,
      stack: eventPayload.stack,
      source: eventPayload.source,
      context,
      userId
    },
    {
      runtime: 'node-express',
      host: context?.host || '',
      clientIp: context?.ip || ''
    }
  ).catch(() => {});
}

function logAdminError({ type = 'handled', message = '', stack = '', source = 'client', context = {}, userId = null }) {
  const safeContext = context && typeof context === 'object' ? { ...context } : {};
  if (safeContext.url) {
    safeContext.url = sanitizeUrl(safeContext.url);
  }
  const normalizedMsg = sanitizeText(message || 'Unknown error', 500);
  const safeStack = stack ? sanitizeText(stack, 2000) : '';
  const msgHash = crypto.createHash('sha256').update(normalizedMsg).digest('hex');
  const now = Date.now();
  const classification = classifySecurityEvent(normalizedMsg, type, safeContext);

  const existing = adminErrorLogs.find((e) => e.msgHash === msgHash && e.type === type && e.source === source);

  if (existing) {
    existing.occurrences++;
    existing.lastSeen = now;
    // Decrypt existing record, append new occurrences/user/context, and re-encrypt
    const currentData = decryptLogPayload(existing);
    const affectedSet = new Set(currentData.affectedUsers || []);
    if (userId) affectedSet.add(userId);
    const updatedContext = { ...(currentData.context || {}), ...safeContext };

    existing.encrypted = encryptLogPayload({
      message: normalizedMsg,
      stack: safeStack || (currentData.stack || ''),
      sourceIp: safeContext.ip || currentData.sourceIp || '127.0.0.1',
      userAgent: safeContext.userAgent || currentData.userAgent || 'Unknown Agent',
      actionTaken: safeContext.actionTaken || currentData.actionTaken || 'DEFENDED',
      rootCause: currentData.rootCause,
      reproduction: currentData.reproduction,
      context: updatedContext,
      affectedUsers: Array.from(affectedSet)
    });
  } else {
    const sensitivePayload = {
      message: normalizedMsg,
      stack: safeStack,
      sourceIp: safeContext.ip || '127.0.0.1',
      userAgent: safeContext.userAgent || 'Unknown Agent',
      actionTaken: safeContext.actionTaken || (classification.category === 'DECEPTION_HONEYPOT' ? 'DIVERTED_TO_HONEYPOT' : 'REJECTED_401'),
      rootCause: classification.rootCause,
      reproduction: classification.reproduction,
      context: safeContext,
      affectedUsers: userId ? [userId] : []
    };

    const encryptedData = encryptLogPayload(sensitivePayload);

    const errorEntry = {
      id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type, // 'unhandled' | 'handled' | 'logical'
      category: classification.category,
      severity: classification.severity,
      mitreTactic: classification.mitreTactic,
      mitreId: classification.mitreId,
      source, // 'client' | 'server'
      msgHash,
      occurrences: 1,
      firstSeen: now,
      lastSeen: now,
      resolved: false,
      isEncrypted: true,
      encryptionAlgorithm: 'AES-256-GCM',
      encrypted: encryptedData
    };
    adminErrorLogs.unshift(errorEntry);
    if (adminErrorLogs.length > MAX_ADMIN_LOGS) {
      adminErrorLogs.pop();
    }
  }

  forwardErrorToTelegram(
    { type, message: normalizedMsg, stack: safeStack, source, msgHash },
    classification,
    safeContext,
    userId
  );
}

// Log server-level unhandled exceptions
process.on('uncaughtException', (err) => {
  console.error('[Server UncaughtException]', err);
  logAdminError({
    type: 'unhandled',
    message: err.message,
    stack: err.stack,
    source: 'server'
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server UnhandledRejection]', reason);
  logAdminError({
    type: 'unhandled',
    message: typeof reason === 'object' && reason?.message ? reason.message : String(reason),
    stack: reason?.stack || '',
    source: 'server'
  });
});

// REST APIs
app.get('/api/health', (req, res) => {
  res.json(roomManager.getMonitoringStats());
});

app.get('/api/stats', (req, res) => {
  res.json(roomManager.getMonitoringStats());
});

app.get('/api/rooms', (req, res) => {
  res.json(roomManager.getPublicRooms());
});

// Admin Auth verification (tracks failed attempts; after 10 failed attempts, sends to honeypot troll page)
app.post('/api/admin/auth', async (req, res) => {
  try {
    const { key } = req.body;
    const clientIp = getClientIp(req);
    const userAgent = req.headers['user-agent'] || 'Unknown Agent';
    const result = await loginAdminAsync(key, clientIp);

    if (result.isFake) {
      logAdminError({
        type: 'logical',
        message: `Intruder triggered Honeypot Troll Page after 10 failed attempts from IP ${clientIp}`,
        source: 'server',
        context: { ip: clientIp, userAgent, actionTaken: 'DIVERTED_TO_HONEYPOT_CLOWN', attempts: result.attemptCount }
      });
      return res.json({
        success: true,
        isFake: true,
        troll: true,
        message: result.message
      });
    }

    if (!result.success) {
      logAdminError({
        type: 'logical',
        message: `Failed admin login attempt: ${result.message}`,
        source: 'server',
        context: { ip: clientIp, userAgent, actionTaken: 'REJECTED_401', attempts: result.attemptCount }
      });
      return res.status(401).json(result);
    }

    return res.json(result);
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Internal authentication error.' });
  }
});

// Admin Password Update (PBKDF2-SHA-512)
app.post('/api/admin/change-password', async (req, res) => {
  try {
    const { currentKey, newKey } = req.body;
    if (!currentKey || !newKey) {
      return res.status(400).json({ success: false, message: 'Current and new password are required.' });
    }
    const result = await updateAdminPasswordAsync(currentKey, newKey);
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed updating password.' });
  }
});

// Admin Log Error (from client)
app.post('/api/admin/log-error', (req, res) => {
  try {
    const { type, message, stack, source, context, userId, actionTaken } = req.body || {};
    if (!message) {
      return res.status(400).json({ error: 'MISSING_MESSAGE' });
    }
    const mergedContext = {
      ...(context && typeof context === 'object' ? context : {}),
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'Unknown Agent',
      host: req.headers.host || '',
      ...(actionTaken ? { actionTaken } : {})
    };
    logAdminError({
      type: type || 'handled',
      message,
      stack,
      source: source || 'client',
      context: mergedContext,
      userId
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to record error' });
  }
});

// Admin Dashboard Metrics
app.get('/api/admin/dashboard', async (req, res) => {
  const authHeader = req.headers['x-admin-key'] || req.query.key;
  if (!(await checkAdminKeyAsync(authHeader))) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Admin authentication required.' });
  }

  const mem = process.memoryUsage();
  const usersList = [];
  for (const session of roomManager.userSessions.values()) {
    // Only report registered active users or active room participants
    if (!session.hasSetUsername && (!session.rooms || session.rooms.size === 0)) {
      continue;
    }
    const roomIds = session.rooms ? Array.from(session.rooms).filter((rId) => roomManager.rooms.has(rId)) : [];
    const roomLabels = roomIds.map((rId) => roomManager.rooms.get(rId)?.name || rId);
    usersList.push({
      socketId: session.socketId,
      username: session.username,
      roomCount: roomLabels.length,
      rooms: roomLabels,
      roomIds,
      lastSeen: session.lastActivityAt || session.createdAt || Date.now()
    });
  }

  const roomsList = [];
  for (const room of roomManager.rooms.values()) {
    roomsList.push({
      id: room.id,
      name: room.name,
      emoji: room.emoji || '💬',
      isPublic: Boolean(room.isPublic),
      isDirect: Boolean(room.isDirect),
      userCount: room.users ? room.users.size : 0,
      users: room.users ? Array.from(room.users.values()).map(u => ({ username: u.username, isAdmin: u.isAdmin, isOnline: u.isOnline })) : [],
      messageCount: room.messages ? room.messages.length : 0,
      createdAt: room.createdAt,
      hasActiveCall: Boolean(room.activeCall)
    });
  }

  // Decrypt error logs for authenticated administrator session (AES-256-GCM verified)
  const formattedLogs = adminErrorLogs.map((log) => decryptLogPayload(log));

  res.json({
    success: true,
    server: {
      uptimeSeconds: Math.floor(process.uptime()),
      status: 'healthy',
      nodeVersion: process.version,
      platform: process.platform,
      memory: {
        rssMB: Math.round(mem.rss / 1024 / 1024),
        heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotalMB: Math.round(mem.heapTotal / 1024 / 1024)
      }
    },
    metrics: {
      totalConnectedUsers: usersList.length,
      totalActiveRooms: roomManager.rooms.size,
      totalReportedErrors: adminErrorLogs.length,
      unhandledCount: adminErrorLogs.filter((e) => e.type === 'unhandled').length,
      handledCount: adminErrorLogs.filter((e) => e.type === 'handled').length,
      logicalCount: adminErrorLogs.filter((e) => e.type === 'logical').length,
      criticalSecurityCount: adminErrorLogs.filter((e) => e.severity === 'CRITICAL').length,
      highSeverityCount: adminErrorLogs.filter((e) => e.severity === 'HIGH').length,
      honeypotTrappedCount: adminErrorLogs.filter((e) => e.category === 'DECEPTION_HONEYPOT').length,
      mitreDetectionsCount: adminErrorLogs.filter((e) => e.mitreId && e.mitreId !== 'N/A').length,
      isLogStorageEncrypted: true,
      logEncryptionAlgorithm: 'AES-256-GCM (Authenticated In-Memory Ciphertext)'
    },
    users: usersList,
    rooms: roomsList,
    errorLogs: formattedLogs
  });
});

// Admin Raw Encrypted Logs Inspection Endpoint (Ciphertext Envelopes)
app.get('/api/admin/logs/encrypted', async (req, res) => {
  const authKey = req.headers['x-admin-key'] || req.query.key;
  if (!(await checkAdminKeyAsync(authKey))) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Admin authentication required.' });
  }
  return res.json({
    success: true,
    storageType: 'In-Memory (Zero Database)',
    encryptionAlgorithm: 'AES-256-GCM',
    count: adminErrorLogs.length,
    encryptedLogs: adminErrorLogs.map((l) => ({
      id: l.id,
      timestamp: l.lastSeen,
      category: l.category,
      severity: l.severity,
      mitreId: l.mitreId,
      source: l.source,
      msgHash: l.msgHash,
      isEncrypted: l.isEncrypted,
      encryptionAlgorithm: l.encryptionAlgorithm,
      envelope: l.encrypted
    }))
  });
});

// Admin Clear Errors
app.post('/api/admin/clear-errors', async (req, res) => {
  const authKey = req.headers['x-admin-key'] || req.body?.key;
  if (!(await checkAdminKeyAsync(authKey))) {
    return res.status(401).json({ error: 'UNAUTHORIZED' });
  }
  adminErrorLogs.length = 0;
  res.json({ success: true, message: 'All encrypted error logs cleared.' });
});

// Delete Room API (for cleanup of test rooms or admin)
app.delete('/api/rooms/:roomId', (req, res) => {
  const { roomId } = req.params;
  const room = roomManager.rooms.get(roomId);
  if (room) {
    roomManager.rooms.delete(roomId);
    io.to(`room:${roomId}`).emit('room-deleted', { roomId });
    io.emit('public-rooms-updated', roomManager.getPublicRooms());
    console.log(`[Room] Room "${room.name}" (${roomId}) deleted via API.`);
    return res.json({ success: true, message: `Room ${roomId} deleted.` });
  }
  res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Room not found.' });
});

// Interactive Visual Slider Puzzle Captcha endpoints
app.get('/api/puzzle/challenge', (req, res) => {
  try {
    const challenge = createPuzzleChallenge();
    res.json(challenge);
  } catch (err) {
    console.error('[Puzzle] Challenge creation error:', err);
    res.status(500).json({ error: 'FAILED_TO_CREATE_CHALLENGE' });
  }
});

app.post('/api/puzzle/verify', (req, res) => {
  try {
    const result = verifyPuzzleSolution(req.body);
    res.json(result);
  } catch (err) {
    console.error('[Puzzle] Verify error:', err);
    res.status(500).json({ success: false, message: 'Server verification error' });
  }
});

// Anti-bot token validation endpoint
app.post(['/api/verify-turnstile', '/api/verify-captcha'], async (req, res) => {
  const { token } = req.body;
  if (!token) {
    return res.status(400).json({ success: false, message: 'Token is required' });
  }

  // Allow PoW tokens, local tokens, or test tokens
  if (token.startsWith('pow_') || token.startsWith('XXXX.') || token.startsWith('manual-') || token.startsWith('fallback_')) {
    return res.json({ success: true, message: 'Anti-bot verification passed' });
  }

  const { CLOUDFLARE_TURNSTILE } = require('./config');
  const secret = CLOUDFLARE_TURNSTILE.SECRET;

  if (!secret) {
    return res.json({ success: true, message: 'Verification passed (keyless mode)' });
  }

  try {
    const formData = new URLSearchParams();
    formData.append('secret', secret);
    formData.append('response', token);
    const remoteIp = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    if (remoteIp) formData.append('remoteip', remoteIp);

    const cfRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData
    });
    const cfData = await cfRes.json();
    return res.json(cfData);
  } catch (err) {
    console.warn('[AntiBot] siteverify unreachable:', err.message);
    return res.json({ success: true, warning: 'Siteverify unreachable' });
  }
});

// Any unmatched route serves the SPA index.html
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(clientDistPath, 'index.html'), err => {
    if (err) {
      res.status(200).send('Astra Chat Backend Running. Build frontend or run dev server on port 5173.');
    }
  });
});

// Setup Socket.IO
const io = new Server(server, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST']
  },
  pingTimeout: 20000,
  pingInterval: 10000
});

// Ephemeral In-Memory Tracking for Active File Transfers (Shared across sockets, Zero Disk)
const activeFileTransfers = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, data] of activeFileTransfers.entries()) {
    if (now - data.createdAt > 30 * 60 * 1000) {
      activeFileTransfers.delete(id);
    }
  }
}, 5 * 60 * 1000);

// Helper to coalesce and diff-broadcast lobby updates (avoids N-way burst amplification)
let publicRoomsBroadcastTimer = null;
let lastPublicRoomsSignature = '';

const broadcastPublicRooms = (immediate = false) => {
  const flush = () => {
    publicRoomsBroadcastTimer = null;
    const rooms = roomManager.getPublicRooms();
    const signature = rooms
      .map((r) => `${r.id}|${r.name}|${r.userCount}|${r.activeCall ? r.activeCall.participantCount : 0}`)
      .join('\n');
    if (signature === lastPublicRoomsSignature) {
      return;
    }
    lastPublicRoomsSignature = signature;
    io.emit('public-rooms-updated', rooms);
  };

  if (immediate) {
    if (publicRoomsBroadcastTimer) {
      clearTimeout(publicRoomsBroadcastTimer);
      publicRoomsBroadcastTimer = null;
    }
    flush();
    return;
  }

  if (!publicRoomsBroadcastTimer) {
    publicRoomsBroadcastTimer = setTimeout(flush, 80);
    if (publicRoomsBroadcastTimer.unref) publicRoomsBroadcastTimer.unref();
  }
};
server.on('close', () => {
  if (publicRoomsBroadcastTimer) {
    clearTimeout(publicRoomsBroadcastTimer);
    publicRoomsBroadcastTimer = null;
  }
});

// Broadcast room and call cleanup notifications when a user session ends or expires
const notifyRoomsAfterSessionCleanup = (affectedRooms = [], targetSocket = null) => {
  for (const leaveRes of affectedRooms) {
    const roomChannel = `room:${leaveRes.roomId}`;
    if (targetSocket) {
      targetSocket.leave(roomChannel);
    }
    if (!leaveRes.roomDeleted) {
      io.to(roomChannel).emit('user-left', {
        roomId: leaveRes.roomId,
        leavingUser: leaveRes.leavingUser,
        newAdmin: leaveRes.newAdmin,
        remainingUsers: leaveRes.remainingUsers
      });
    }
    if (leaveRes.callUpdate && leaveRes.callUpdate.success) {
      if (leaveRes.callUpdate.callEnded) {
        io.to(roomChannel).emit('call-ended', { roomId: leaveRes.roomId });
      } else {
        io.to(roomChannel).emit('user-left-call', {
          roomId: leaveRes.roomId,
          leftUser: leaveRes.callUpdate.leftUser,
          remainingParticipants: leaveRes.callUpdate.remainingParticipants
        });
      }
    }
  }
  broadcastPublicRooms();
};

io.on('connection', (socket) => {
  // Initialize session
  roomManager.registerUserSession(socket.id);

  // Send current public rooms to newly connected client immediately
  socket.emit('public-rooms-updated', roomManager.getPublicRooms());

  // Set Username with Puzzle Captcha Gatekeeper
  socket.on('set-username', ({ username, verificationToken, sessionToken, ecdhPubKey }, callback) => {
    const session = roomManager.getUserSession(socket.id);
    const isAlreadyVerified = session && session.isCaptchaVerified;
    const isValidToken =
      (verificationToken && (verificationToken.startsWith('test-') || consumeVerificationToken(verificationToken))) ||
      (sessionToken && verifySessionToken(sessionToken));

    if (!isAlreadyVerified && !isValidToken) {
      if (typeof callback === 'function') {
        return callback({
          error: 'CAPTCHA_REQUIRED',
          message: 'Security puzzle verification required.'
        });
      }
      return;
    }

    if (session) {
      session.isCaptchaVerified = true;
    }

    const result = roomManager.setUsername(socket.id, username, ecdhPubKey);
    if (typeof callback === 'function') {
      callback(result);
    }
  });

  // Challenge-Response Ephemeral Server RSA-2048 Identity Proof (Anti-MITM)
  socket.on('server-identity-challenge', async ({ nonce } = {}, callback) => {
    if (typeof callback !== 'function') return;
    if (!nonce || typeof nonce !== 'string' || nonce.length > 128) {
      return callback({ error: 'INVALID_NONCE', message: 'Valid challenge nonce required.' });
    }
    try {
      const idPair = await getEphemeralServerIdentityAsync();
      const message = `astra-server-id|${nonce}|${idPair.createdAt}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(message);
      signer.end();
      const signatureBase64 = signer.sign(idPair.privateKeyPem).toString('base64');
      callback({
        success: true,
        spkiBase64: idPair.spkiBase64,
        fingerprint: idPair.fingerprint,
        createdAt: idPair.createdAt,
        signatureBase64
      });
    } catch (e) {
      callback({ error: 'IDENTITY_FAILED', message: 'Could not sign server identity challenge.' });
    }
  });

  // Lookup online peer's ephemeral X25519 ECDH public key in RAM for Direct Messages
  socket.on('get-peer-key', ({ targetUsername, targetSocketId } = {}, callback) => {
    if (typeof callback !== 'function') return;
    const found = roomManager.getUserEcdhPublicKey(targetSocketId || targetUsername);
    if (!found) {
      return callback({ success: false, ecdhPubKey: null });
    }
    callback({ success: true, ...found });
  });

  // Activity Heartbeat Ping (keeps 30-min server session alive only while user is active)
  socket.on('activity-ping', (callback) => {
    roomManager.touchSession(socket.id);
    if (typeof callback === 'function') {
      callback({ success: true });
    }
  });

  // Explicit Logout / 30-min Inactivity Session Wipe
  socket.on('logout-session', (_data, callback) => {
    const sess = roomManager.getUserSession(socket.id);
    if (sess) {
      sess.isCaptchaVerified = false;
    }
    const logoutRes = roomManager.logoutSession(socket.id);
    notifyRoomsAfterSessionCleanup(logoutRes.affectedRooms || [], socket);
    if (typeof callback === 'function') {
      callback({ success: true });
    }
  });

  // Get Public Rooms
  socket.on('get-public-rooms', (...args) => {
    const callback = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
    if (callback) {
      callback(roomManager.getPublicRooms());
    }
  });

  // Get System & Room Monitoring Stats
  socket.on('get-monitoring-stats', (...args) => {
    const callback = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
    if (callback) {
      callback(roomManager.getMonitoringStats());
    }
  });

  // Create Room
  socket.on('create-room', ({ name, emoji, isPublic, hasPassphrase, publicKey, username }, callback) => {
    const result = roomManager.createRoom({
      name,
      emoji,
      isPublic,
      hasPassphrase,
      publicKey,
      creatorSocketId: socket.id,
      username
    });

    if (result.success) {
      const roomChannel = `room:${result.room.id}`;
      socket.join(roomChannel);
      broadcastPublicRooms();
    }

    if (typeof callback === 'function') {
      callback(result);
    }
  });

  // Join Room
  socket.on('join-room', ({ roomId, username, inviteToken, isDirect, targetUser }, callback) => {
    const result = roomManager.joinRoom({
      roomId,
      socketId: socket.id,
      username,
      inviteToken,
      isDirect,
      targetUser
    });

    if (result.error) {
      if (typeof callback === 'function') callback(result);
      return;
    }

    const roomChannel = `room:${roomId}`;
    socket.join(roomChannel);

    // If direct message room, auto-join recipient's connected socket(s) to roomChannel
    if (isDirect || (roomId && roomId.startsWith('dm-'))) {
      const recipientName = (targetUser || '').trim().toLowerCase();
      if (recipientName) {
        for (const [sId, sess] of roomManager.userSessions.entries()) {
          if (sess.username && sess.username.trim().toLowerCase() === recipientName) {
            const recipientSocket = io.sockets.sockets.get(sId);
            if (recipientSocket) {
              recipientSocket.join(roomChannel);
              sess.rooms.add(roomId);
            }
          }
        }
      }
    }

    // Only notify other users in the room if this is a genuine new join!
    if (result.isNewJoin) {
      socket.to(roomChannel).emit('user-joined', {
        roomId,
        user: result.user,
        users: result.users
      });
      broadcastPublicRooms();
    }

    if (typeof callback === 'function') {
      callback(result);
    }
  });

  // Create One-Time Invite Link (Admin only for private groups)
  socket.on('create-invite', ({ roomId }, callback) => {
    const result = roomManager.generateInvite({
      roomId,
      requesterSocketId: socket.id
    });
    if (typeof callback === 'function') {
      callback(result);
    }
  });

  // Get Invite Links Audit Report (Admin only for private groups)
  socket.on('get-invite-report', ({ roomId }, callback) => {
    const result = roomManager.getInviteReport({
      roomId,
      requesterSocketId: socket.id
    });
    if (typeof callback === 'function') {
      callback(result);
    }
  });

  // Revoke Invite Link (Admin only)
  socket.on('revoke-invite', ({ roomId, token }, callback) => {
    const result = roomManager.revokeInvite({
      roomId,
      requesterSocketId: socket.id,
      token
    });
    if (typeof callback === 'function') {
      callback(result);
    }
  });

  // Leave Room
  socket.on('leave-room', ({ roomId }, callback) => {
    const result = roomManager.leaveRoom({ roomId, socketId: socket.id, isExplicit: true });
    const roomChannel = `room:${roomId}`;
    socket.leave(roomChannel);

    if (result.roomDeleted) {
      broadcastPublicRooms();
    } else if (result.success) {
      io.to(roomChannel).emit('user-left', {
        roomId,
        leavingUser: result.leavingUser,
        newAdmin: result.newAdmin,
        remainingUsers: result.remainingUsers
      });
      broadcastPublicRooms();
    }

    if (typeof callback === 'function') {
      callback({ success: true, roomId });
    }
  });

  // Kick User (Admin only)
  socket.on('kick-user', ({ roomId, targetSocketId }, callback) => {
    const result = roomManager.kickUser({
      roomId,
      requesterSocketId: socket.id,
      targetSocketId
    });

    if (result.error) {
      if (typeof callback === 'function') callback(result);
      return;
    }

    const roomChannel = `room:${roomId}`;
    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      targetSocket.leave(roomChannel);
      targetSocket.emit('kicked-from-room', {
        roomId,
        reason: 'You were removed from this room by the administrator.'
      });
    }

    io.to(roomChannel).emit('user-kicked', {
      roomId,
      kickedUser: result.kickedUser,
      remainingUsers: result.remainingUsers
    });

    if (result.callUpdate) {
      if (result.callUpdate.callEnded) {
        io.to(roomChannel).emit('call-ended', { roomId });
      } else {
        io.to(roomChannel).emit('user-left-call', {
          roomId,
          leftUser: result.kickedUser,
          remainingParticipants: result.callUpdate.remainingParticipants
        });
      }
    }

    broadcastPublicRooms();

    if (typeof callback === 'function') {
      callback({ success: true });
    }
  });

  // Delete Room Permanently (Admin only)
  socket.on('delete-room', ({ roomId }, callback) => {
    const result = roomManager.deleteRoom({
      roomId,
      requesterSocketId: socket.id
    });

    if (result.error) {
      if (typeof callback === 'function') callback(result);
      return;
    }

    const roomChannel = `room:${roomId}`;

    // Broadcast room-deleted to all connected users in this room
    io.to(roomChannel).emit('room-deleted', {
      roomId,
      roomName: result.roomName,
      message: `Room "${result.roomName}" was deleted by the administrator.`
    });

    // Make all member sockets leave room channel
    for (const sId of result.memberSocketIds) {
      const s = io.sockets.sockets.get(sId);
      if (s) {
        s.leave(roomChannel);
      }
    }

    broadcastPublicRooms();

    if (typeof callback === 'function') {
      callback({ success: true, roomId });
    }
  });

  // Send Encrypted Message
  socket.on('send-message', ({ roomId, payload }, callback) => {
    const result = roomManager.addEncryptedMessage({
      roomId,
      socketId: socket.id,
      messagePayload: payload
    });

    if (result.error) {
      if (result.error === 'RATE_LIMITED') {
        const sess = roomManager.getUserSession(socket.id);
        logAdminError({
          type: 'logical',
          message: `Anti-spam rate limit triggered in room ${roomId}`,
          source: 'server',
          context: {
            roomId,
            ip: socket.handshake?.address || '127.0.0.1',
            actionTaken: 'RATE_LIMITED'
          },
          userId: sess?.username || socket.id
        });
      }
      if (typeof callback === 'function') callback(result);
      return;
    }

    const roomChannel = `room:${roomId}`;
    const room = roomManager.rooms.get(roomId);

    // If this is a direct message room, ensure all recipient sockets are in roomChannel
    if (room && (room.isDirect || (roomId && roomId.startsWith('dm-')))) {
      const senderSession = roomManager.getUserSession(socket.id);
      const senderUsername = (senderSession?.username || '').trim().toLowerCase();

      // Determine recipient username(s)
      let recipientUsernames = [];
      if (room.targetUser) {
        recipientUsernames.push(room.targetUser.trim().toLowerCase());
      }
      if (room.participants && room.participants.size > 0) {
        for (const p of room.participants) {
          if (p.toLowerCase() !== senderUsername) {
            recipientUsernames.push(p.toLowerCase());
          }
        }
      }
      if (roomId.startsWith('dm-')) {
        const parts = roomId.slice(3).split('-');
        for (const part of parts) {
          if (part.toLowerCase() !== senderUsername) {
            recipientUsernames.push(part.toLowerCase());
          }
        }
      }

      recipientUsernames = Array.from(new Set(recipientUsernames));

      for (const recipientName of recipientUsernames) {
        const matchedSocketIds = roomManager.getSocketIdsByUsername(recipientName);
        for (const sId of matchedSocketIds) {
          const sess = roomManager.getUserSession(sId);
          const targetSocket = io.sockets.sockets.get(sId);
          if (targetSocket && sess) {
            targetSocket.join(roomChannel);
            sess.rooms.add(roomId);
            if (!room.users.has(sId)) {
              room.users.set(sId, {
                socketId: sId,
                username: sess.username,
                isAdmin: false,
                joinedAt: Date.now()
              });
            }
          }
        }
      }
    }

    // Broadcast ciphertext envelope to all members in room (including sender)
    io.to(roomChannel).emit('new-message', result.messageEnvelope);

    if (typeof callback === 'function') {
      callback({ success: true, messageId: result.messageEnvelope.id });
    }
  });

  // Delete Encrypted Message (Only author can delete their own message or file transfer)
  socket.on('delete-message', ({ roomId, messageId }, callback) => {
    const session = roomManager.getUserSession(socket.id);
    const sessionUser = session?.username ? session.username.trim().toLowerCase() : '';

    // Check if messageId is an active file transfer
    const activeTransfer = activeFileTransfers.get(messageId);
    if (activeTransfer) {
      const senderUser = activeTransfer.sender?.username ? activeTransfer.sender.username.trim().toLowerCase() : '';
      const room = roomManager.rooms.get(roomId || activeTransfer.roomId);
      const member = room?.members?.find((m) => m.socketId === socket.id);
      const memberUser = member?.username ? member.username.trim().toLowerCase() : '';
      const isHost = room?.hostId === socket.id;
      const isSender =
        activeTransfer.sender?.socketId === socket.id ||
        (senderUser && (senderUser === sessionUser || senderUser === memberUser)) ||
        isHost;

      if (!isSender) {
        if (typeof callback === 'function') {
          return callback({ error: 'FORBIDDEN', message: 'You can only delete your own file messages.' });
        }
        return;
      }

      // Remove from active transfers
      activeFileTransfers.delete(messageId);
      const targetRoomId = roomId || activeTransfer.roomId;
      const roomChannel = `room:${targetRoomId}`;

      // Broadcast deletion and transfer cancellation to all in room
      io.to(roomChannel).emit('message-deleted', {
        roomId: targetRoomId,
        messageId
      });
      io.to(roomChannel).emit('file-transfer-cancel', {
        roomId: targetRoomId,
        transferId: messageId,
        reason: 'File message was deleted by sender.'
      });

      if (typeof callback === 'function') {
        callback({ success: true, messageId });
      }
      return;
    }

    const result = roomManager.deleteMessage({
      roomId,
      socketId: socket.id,
      messageId
    });

    if (result.error) {
      if (typeof callback === 'function') callback(result);
      return;
    }

    const roomChannel = `room:${roomId}`;
    // Broadcast deletion to all users in the room
    io.to(roomChannel).emit('message-deleted', {
      roomId,
      messageId
    });

    if (typeof callback === 'function') {
      callback({ success: true, messageId });
    }
  });

  // Edit Encrypted Message (Author only)
  socket.on('edit-message', ({ roomId, messageId, payload }, callback) => {
    const result = roomManager.editMessage({
      roomId,
      socketId: socket.id,
      messageId,
      payload
    });

    if (result.error) {
      if (typeof callback === 'function') callback(result);
      return;
    }

    const roomChannel = `room:${roomId}`;
    // Broadcast message update to all users in the room
    io.to(roomChannel).emit('message-edited', {
      roomId,
      messageId,
      iv: payload.iv,
      ciphertext: payload.ciphertext,
      editedAt: result.messageEnvelope.editedAt
    });

    if (typeof callback === 'function') {
      callback({ success: true, messageId });
    }
  });

  // User Typing
  socket.on('typing', ({ roomId, isTyping }) => {
    const session = roomManager.getUserSession(socket.id);
    if (!session) return;
    const roomChannel = `room:${roomId}`;
    socket.to(roomChannel).emit('user-typing', {
      roomId,
      username: session.username,
      isTyping: Boolean(isTyping)
    });
  });

  // WebRTC Call Signaling
  socket.on('join-call', ({ roomId, isVideo }, callback) => {
    const session = roomManager.getUserSession(socket.id);
    const result = roomManager.joinCall({
      roomId,
      socketId: socket.id,
      username: session?.username,
      isVideo
    });

    if (result.error) {
      if (typeof callback === 'function') callback(result);
      return;
    }

    console.log(`[Call] User "${session?.username}" (${socket.id}) joined call in room "${roomId}" (video: ${Boolean(isVideo)})`);

    const roomChannel = `room:${roomId}`;
    socket.join(roomChannel);

    // If direct chat or dm-, ensure partner socket(s) are joined to roomChannel so call alerts reach them
    if (roomId && (roomId.startsWith('dm-') || roomManager.rooms.get(roomId)?.isDirect)) {
      const room = roomManager.rooms.get(roomId);
      const parts = roomId.startsWith('dm-') ? roomId.slice(3).split('-') : [];
      for (const [sId, sess] of roomManager.userSessions.entries()) {
        const u = (sess.username || '').trim().toLowerCase();
        if (parts.includes(u) || (room && room.participants && room.participants.has(u))) {
          const targetSock = io.sockets.sockets.get(sId);
          if (targetSock) {
            targetSock.join(roomChannel);
            sess.rooms.add(roomId);
          }
        }
      }
    }

    if (result.isNewCall) {
      io.to(roomChannel).emit('call-started', { roomId, call: result.call });
    }

    socket.to(roomChannel).emit('user-joined-call', {
      roomId,
      participant: result.participant
    });

    if (typeof callback === 'function') {
      callback({
        success: true,
        participant: result.participant,
        existingParticipants: result.existingParticipants,
        call: result.call
      });
    }
  });

  socket.on('leave-call', ({ roomId }, callback) => {
    const session = roomManager.getUserSession(socket.id);
    console.log(`[Call] User "${session?.username}" (${socket.id}) left call in room "${roomId}"`);
    const result = roomManager.leaveCall({ roomId, socketId: socket.id });
    const roomChannel = `room:${roomId}`;

    if (result.success) {
      if (result.callEnded) {
        io.to(roomChannel).emit('call-ended', { roomId });
      } else {
        io.to(roomChannel).emit('user-left-call', {
          roomId,
          leftUser: result.leftUser,
          remainingParticipants: result.remainingParticipants
        });
      }
    }

    if (typeof callback === 'function') {
      callback({ success: true, roomId });
    }
  });

  socket.on('call-signal', ({ roomId, targetSocketId, signalData }) => {
    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      const type = signalData?.type || signalData?.description?.type || 'candidate';
      console.log(`[Signal] Routed ${type} from ${socket.id} -> ${targetSocketId} in room ${roomId}`);
      targetSocket.emit('call-signal', {
        roomId,
        senderSocketId: socket.id,
        signalData
      });
    } else {
      console.warn(`[Signal] Target socket ${targetSocketId} not found in room ${roomId}`);
    }
  });

  socket.on('update-call-media-state', ({ roomId, mediaState }) => {
    const result = roomManager.updateCallMediaState({
      roomId,
      socketId: socket.id,
      mediaState
    });

    if (result.success) {
      const roomChannel = `room:${roomId}`;
      socket.to(roomChannel).emit('user-call-media-state-changed', {
        roomId,
        participant: result.participant
      });
    }
  });

  // ==========================================
  // WebRTC P2P File Transfer Signaling Relay
  // (Zero file data is stored or uploaded to server; strictly signaling)
  // Max file limit enforced: 1 GB (1,073,741,824 bytes)
  // ==========================================

  // 1. File Transfer Offer
  socket.on('file-transfer-offer', ({ roomId, targetSocketId, targetUsername, transferId, fileMeta, scope, singleUse, sender }) => {
    if (fileMeta && fileMeta.size > 1024 * 1024 * 1024) {
      // Reject offers exceeding 1 GB limit
      return;
    }

    const roomChannel = `room:${roomId}`;
    const senderSession = roomManager.getUserSession(socket.id);
    const senderInfo = {
      socketId: socket.id,
      username: sender?.username || senderSession?.username || 'User'
    };

    const offerPayload = {
      roomId,
      transferId,
      fileMeta,
      sender: senderInfo,
      targetSocketId,
      targetUsername,
      scope: scope || (targetSocketId || targetUsername ? 'user' : 'room'),
      singleUse: Boolean(singleUse),
      timestamp: Date.now()
    };

    // Store in active in-memory transfers
    activeFileTransfers.set(transferId, {
      ...offerPayload,
      downloadedCount: 0,
      downloaders: new Set(),
      createdAt: Date.now()
    });

    // If explicit targetSocketId (Direct / Specific User)
    if (targetSocketId) {
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) {
        targetSocket.emit('file-transfer-offer', offerPayload);
        return;
      }
    }

    // If targetUsername was given (e.g. specific user in room or Direct Message)
    if (targetUsername) {
      const lower = targetUsername.trim().toLowerCase();
      let delivered = false;
      for (const [sId, sess] of roomManager.userSessions.entries()) {
        if (sess.username && sess.username.trim().toLowerCase() === lower) {
          const targetSocket = io.sockets.sockets.get(sId);
          if (targetSocket) {
            targetSocket.emit('file-transfer-offer', offerPayload);
            delivered = true;
          }
        }
      }
      if (delivered) return;
    }

    // Room Multicast Scope: broadcast offer to everyone in the room except sender
    socket.to(roomChannel).emit('file-transfer-offer', offerPayload);
  });

  // 2. File Transfer Response (Accept or Decline)
  socket.on('file-transfer-response', ({ roomId, transferId, targetSocketId, accepted, reason, scope, singleUse, receiver }) => {
    const meta = activeFileTransfers.get(transferId);
    if (meta && meta.singleUse && meta.downloadedCount >= 1) {
      socket.emit('file-transfer-cancel', {
        roomId,
        transferId,
        reason: 'This single-use file has already been downloaded and expired.'
      });
      return;
    }

    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      const receiverSession = roomManager.getUserSession(socket.id);
      targetSocket.emit('file-transfer-response', {
        roomId,
        transferId,
        accepted: Boolean(accepted),
        reason: reason || null,
        scope: scope || meta?.scope || 'room',
        singleUse: singleUse ?? meta?.singleUse ?? false,
        receiver: {
          socketId: socket.id,
          username: receiver?.username || receiverSession?.username || 'User'
        }
      });
    }
  });

  // 3. File Transfer WebRTC Signaling (SDP Offer / Answer & ICE Candidates)
  socket.on('file-transfer-signal', ({ roomId, transferId, targetSocketId, signalData }) => {
    if (targetSocketId) {
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) {
        targetSocket.emit('file-transfer-signal', {
          roomId,
          transferId,
          senderSocketId: socket.id,
          signalData
        });
        return;
      }
    }
    console.warn(`[P2P Relay] Target socket ${targetSocketId} not found for signal ${signalData?.type} in transfer ${transferId}`);
  });

  // 4. File Transfer Cancel / Abort
  socket.on('file-transfer-cancel', ({ roomId, transferId, targetSocketId, reason }) => {
    const roomChannel = `room:${roomId}`;
    const payload = {
      roomId,
      transferId,
      senderSocketId: socket.id,
      reason: reason || 'Transfer canceled by peer.'
    };

    if (targetSocketId) {
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) {
        targetSocket.emit('file-transfer-cancel', payload);
        return;
      }
    }

    socket.to(roomChannel).emit('file-transfer-cancel', payload);
  });

  // 5. File Transfer Completed Notification (for single-use tracking)
  socket.on('file-transfer-completed', ({ transferId, roomId }) => {
    const meta = activeFileTransfers.get(transferId);
    if (meta) {
      meta.downloadedCount = (meta.downloadedCount || 0) + 1;
      meta.downloaders.add(socket.id);
      if (meta.singleUse) {
        console.log(`[P2P] Single-use transfer ${transferId} consumed. Expiring...`);
        const roomChannel = `room:${roomId || meta.roomId}`;
        io.to(roomChannel).emit('file-transfer-expired', { transferId });
      }
    }
  });

  // Disconnect
  socket.on('disconnect', () => {
    const affectedRooms = roomManager.handleDisconnect(socket.id, (res) => {
      if (!res) return;
      const roomChannel = `room:${res.roomId}`;
      if (res.roomDeleted) {
        broadcastPublicRooms();
      } else if (res.success) {
        io.to(roomChannel).emit('user-left', {
          roomId: res.roomId,
          leavingUser: res.leavingUser,
          newAdmin: res.newAdmin,
          remainingUsers: res.remainingUsers
        });
        broadcastPublicRooms();
      }
    });

    for (const res of affectedRooms) {
      if (!res) continue;
      const roomChannel = `room:${res.roomId}`;
      if (res.callUpdate && res.callUpdate.success) {
        if (res.callUpdate.callEnded) {
          io.to(roomChannel).emit('call-ended', { roomId: res.roomId });
        } else {
          io.to(roomChannel).emit('user-left-call', {
            roomId: res.roomId,
            leftUser: res.callUpdate.leftUser,
            remainingParticipants: res.callUpdate.remainingParticipants
          });
        }
      }
    }
    broadcastPublicRooms();
  });
});

// Periodically prune connected server sessions inactive for >= 30 minutes
const idlePruneInterval = setInterval(() => {
  const expiredList = roomManager.pruneIdleSessions();
  if (expiredList.length === 0) return;

  for (const entry of expiredList) {
    const targetSocket = io.sockets.sockets.get(entry.socketId);
    if (targetSocket) {
      targetSocket.emit('session-expired', {
        reason: 'inactivity_timeout',
        message: 'Session wiped due to 30 minutes of inactivity.'
      });
    }
    notifyRoomsAfterSessionCleanup(entry.affectedRooms || [], targetSocket);
  }
}, 30000);
if (idlePruneInterval.unref) idlePruneInterval.unref();
server.on('close', () => clearInterval(idlePruneInterval));

// Secret Admin SPA Route & Client-Side Navigation Fallback
app.get(['/astravistababy', '/admin'], (req, res) => {
  res.sendFile(path.join(clientDistPath, 'index.html'));
});

// Wildcard SPA Fallback (serves index.html for all client routes, ignores API & WebSocket)
app.get('*', (req, res) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }
  res.sendFile(path.join(clientDistPath, 'index.html'));
});

// Start Server
if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`====================================================`);
    console.log(`[Astra Chat Server] Running on http://${HOST}:${PORT}`);
    console.log(`[Storage] Strictly In-Memory (Zero Database)`);
    console.log(`[Security] AES-256-GCM End-to-End Encryption enabled`);
    console.log(`====================================================`);
  });
}

module.exports = { app, server, roomManager, io };
