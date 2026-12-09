/**
 * End-to-End Encryption (E2EE) Manager
 * Primary Engine: Web Crypto API (SubtleCrypto) AES-256-GCM
 * Universal Resilient Engine: @noble/ciphers AES-256-GCM (100% interoperable for Insecure Contexts like LAN HTTP / IP)
 * Backward Compatibility Engine: CryptoJS AES (for legacy fallback messages)
 * 
 * Rules:
 * 1. Server NEVER receives room keys.
 * 2. Server NEVER receives plaintext messages.
 * 3. Room keys are shared exclusively via URL Fragment (#hash) or Explore Lobby for public rooms.
 * 4. RFC 3986 guarantees URL fragments are NOT sent over HTTP/WSS requests.
 */

import { gcm } from '@noble/ciphers/aes.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

// Lazily load CryptoJS only on legacy HTTP / fallback decryption paths
let _cryptoJsPromise = null;
async function getCryptoJS() {
  if (!_cryptoJsPromise) {
    _cryptoJsPromise = import('crypto-js').then((mod) => mod.default || mod);
  }
  return _cryptoJsPromise;
}

// In-memory key store (Never persisted to disk or localStorage to prevent XSS exfiltration)
const roomKeyStore = new Map();
// Pairwise X25519 ECDH derived key cache: `${myPubB64}|${peerPubB64}|${contextId}` -> CryptoKey/fallback key
const ecdhDerivedKeyCache = new Map();

// Ephemeral session X25519 identity keypair in RAM (regenerated on wipe/logout)
let sessionEcdhKeyPair = null;

// Trust-On-First-Use (TOFU) RAM cache for server RSA-2048 identity fingerprint
let trustedServerFingerprint = null;

// Replay Attack Protection: In-memory sliding ring-buffer of seen IVs
const seenMessageIVs = new Set();
const MAX_SEEN_IVS = 1000;

export function isReplayDetected(ivBase64) {
  if (!ivBase64 || typeof ivBase64 !== 'string') return false;
  return seenMessageIVs.has(ivBase64);
}

export function recordSeenIV(ivBase64) {
  if (!ivBase64 || typeof ivBase64 !== 'string') return;
  seenMessageIVs.add(ivBase64);
  if (seenMessageIVs.size > MAX_SEEN_IVS) {
    const oldest = seenMessageIVs.values().next().value;
    seenMessageIVs.delete(oldest);
  }
}

/**
 * Check if native Web Crypto API (SubtleCrypto) is available in current browser context
 */
export const hasSubtleCrypto = () => {
  return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
};

/**
 * Check if running in a Secure Context (HTTPS or localhost)
 */
export const isSecureContext = () => {
  return typeof window !== 'undefined' && Boolean(window.isSecureContext);
};

/**
 * ArrayBuffer / Uint8Array to Base64 string using chunked conversion
 */
export function bufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const CHUNK_SIZE = 0x8000;
  if (bytes.byteLength <= CHUNK_SIZE) {
    return btoa(String.fromCharCode(...bytes));
  }
  const chunks = [];
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE)));
  }
  return btoa(chunks.join(''));
}

/**
 * Base64 string to Uint8Array
 */
export function base64ToBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generate a random 256-bit AES Key
 */
export async function generateRoomKey() {
  if (hasSubtleCrypto()) {
    try {
      const key = await window.crypto.subtle.generateKey(
        {
          name: 'AES-GCM',
          length: 256,
        },
        true,
        ['encrypt', 'decrypt']
      );
      try {
        const raw = await window.crypto.subtle.exportKey('raw', key);
        key.rawBytes = new Uint8Array(raw);
        key.base64 = bufferToBase64(raw);
      } catch (e) {}
      return key;
    } catch (e) {
      console.warn('Native subtle.generateKey failed, using universal pure-JS generator:', e);
    }
  }

  // Universal cryptographically secure 256-bit random key generator
  const rawBytes = new Uint8Array(32);
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(rawBytes);
  } else {
    const CryptoJS = await getCryptoJS();
    const randomWords = CryptoJS.lib.WordArray.random(32);
    const b64 = CryptoJS.enc.Base64.stringify(randomWords);
    const buf = base64ToBuffer(b64);
    rawBytes.set(buf);
  }

  const base64Key = bufferToBase64(rawBytes);
  return {
    isFallback: true,
    rawBytes,
    base64: base64Key
  };
}

/**
 * Export Key to Base64 string for URL fragment
 */
export async function exportKeyToBase64(key) {
  if (!key) return '';
  if (typeof key === 'string') return key;
  if (key.base64) return key.base64;
  if (key.rawBytes) return bufferToBase64(key.rawBytes);

  if (hasSubtleCrypto() && typeof key.type === 'string') {
    try {
      const raw = await window.crypto.subtle.exportKey('raw', key);
      return bufferToBase64(raw);
    } catch (e) {
      console.warn('Native exportKey failed:', e);
    }
  }
  return '';
}

/**
 * Import Base64 string into a CryptoKey (or universal key object)
 */
export async function importKeyFromBase64(base64Key) {
  if (!base64Key) return null;
  const rawBytes = base64ToBuffer(base64Key);

  if (hasSubtleCrypto()) {
    try {
      const key = await window.crypto.subtle.importKey(
        'raw',
        rawBytes,
        {
          name: 'AES-GCM',
        },
        true,
        ['encrypt', 'decrypt']
      );
      // Attach rawBytes and base64 for instant fallback if subtle fails
      key.rawBytes = rawBytes;
      key.base64 = base64Key;
      return key;
    } catch (err) {
      console.warn('Native importKey failed, using universal pure-JS key:', err);
    }
  }

  return {
    isFallback: true,
    rawBytes,
    base64: base64Key
  };
}

/**
 * Extract raw 32-byte key from any key representation
 */
export async function extractRawKeyBytes(key) {
  if (!key) return null;
  if (key.rawBytes && key.rawBytes.length === 32) return key.rawBytes;
  if (key.base64) return base64ToBuffer(key.base64);
  if (typeof key === 'string') return base64ToBuffer(key);

  if (hasSubtleCrypto() && typeof key.type === 'string') {
    try {
      const raw = await window.crypto.subtle.exportKey('raw', key);
      return new Uint8Array(raw);
    } catch (e) {}
  }
  return null;
}

/**
 * Derive AES-256 key from user passphrase using PBKDF2
 */
export async function deriveKeyFromPassphrase(passphrase, roomId) {
  const saltStr = `telecrypt-salt-${roomId}-v1`;

  if (hasSubtleCrypto()) {
    try {
      const keyMaterial = await window.crypto.subtle.importKey(
        'raw',
        TEXT_ENCODER.encode(passphrase),
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
      );

      const salt = TEXT_ENCODER.encode(saltStr);

      const derivedKey = await window.crypto.subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt,
          iterations: 100000,
          hash: 'SHA-256'
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );

      try {
        const raw = await window.crypto.subtle.exportKey('raw', derivedKey);
        derivedKey.rawBytes = new Uint8Array(raw);
        derivedKey.base64 = bufferToBase64(raw);
      } catch (e) {}

      return derivedKey;
    } catch (e) {
      console.warn('Native deriveKey failed, using universal PBKDF2:', e);
    }
  }

  // Fallback PBKDF2 using CryptoJS
  const CryptoJS = await getCryptoJS();
  const derivedWords = CryptoJS.PBKDF2(passphrase, saltStr, {
    keySize: 256 / 32,
    iterations: 100000,
    hasher: CryptoJS.algo.SHA256
  });

  const base64Key = CryptoJS.enc.Base64.stringify(derivedWords);
  const rawBytes = base64ToBuffer(base64Key);
  return {
    isFallback: true,
    rawBytes,
    base64: base64Key
  };
}

/**
 * Encrypt plaintext string using AES-256-GCM
 * Returns { iv: base64, ciphertext: base64 }
 * Fully interoperable across native WebCrypto and pure-JS noble-ciphers
 */
export async function encryptMessage(key, plaintext) {
  if (!key) {
    throw new Error('Encryption key is not available for this room.');
  }

  const encodedText = TEXT_ENCODER.encode(plaintext);

  // 12-byte IV for AES-GCM (NIST SP 800-38D standard) - CSPRNG guaranteed
  const iv = new Uint8Array(12);
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(iv);
  } else {
    const CryptoJS = await getCryptoJS();
    const randomWords = CryptoJS.lib.WordArray.random(12);
    const b64 = CryptoJS.enc.Base64.stringify(randomWords);
    const buf = base64ToBuffer(b64);
    iv.set(buf.slice(0, 12));
  }

  // 1. Native Web Crypto API path (AES-256-GCM)
  if (hasSubtleCrypto() && !key.isFallback && typeof key.type === 'string') {
    try {
      const encryptedBuffer = await window.crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: iv,
          tagLength: 128
        },
        key,
        encodedText
      );

      return {
        iv: bufferToBase64(iv),
        ciphertext: bufferToBase64(encryptedBuffer)
      };
    } catch (e) {
      console.warn('Native subtle.encrypt failed, switching to noble AES-GCM:', e);
    }
  }

  // 2. Universal pure-JS AES-256-GCM using @noble/ciphers (100% standard GCM interoperable!)
  const rawKeyBytes = await extractRawKeyBytes(key);
  if (rawKeyBytes && rawKeyBytes.length === 32) {
    try {
      const cipher = gcm(rawKeyBytes, iv);
      const encrypted = cipher.encrypt(encodedText);
      return {
        iv: bufferToBase64(iv),
        ciphertext: bufferToBase64(encrypted)
      };
    } catch (e) {
      console.warn('Noble AES-GCM encrypt failed:', e);
    }
  }

  // 3. Fallback CryptoJS AES-CBC if raw key cannot be extracted
  const CryptoJS = await getCryptoJS();
  const base64Key = await exportKeyToBase64(key);
  const keyWords = CryptoJS.enc.Base64.parse(base64Key);
  const ivWords = CryptoJS.lib.WordArray.random(16);
  const encrypted = CryptoJS.AES.encrypt(plaintext, keyWords, {
    iv: ivWords,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  });

  return {
    iv: CryptoJS.enc.Base64.stringify(ivWords),
    ciphertext: 'fb:' + encrypted.ciphertext.toString(CryptoJS.enc.Base64)
  };
}

async function decryptLegacyCryptoJsCbc(key, ivBase64, ciphertextBase64) {
  try {
    const cleanCiphertext = ciphertextBase64.startsWith('fb:')
      ? ciphertextBase64.slice(3)
      : ciphertextBase64;
    const base64Key = await exportKeyToBase64(key);
    if (!base64Key) return null;
    const CryptoJS = await getCryptoJS();
    const keyWords = CryptoJS.enc.Base64.parse(base64Key);
    const ivWords = CryptoJS.enc.Base64.parse(ivBase64);
    const cipherParams = CryptoJS.lib.CipherParams.create({
      ciphertext: CryptoJS.enc.Base64.parse(cleanCiphertext)
    });

    const decrypted = CryptoJS.AES.decrypt(cipherParams, keyWords, {
      iv: ivWords,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    });

    const text = decrypted.toString(CryptoJS.enc.Utf8);
    return text || null;
  } catch {
    return null;
  }
}

/**
 * Decrypt ciphertext using AES-256-GCM
 * Returns plaintext string
 * Handles both native WebCrypto AES-GCM, noble-ciphers AES-GCM, and legacy fb: fallback
 */
export async function decryptMessage(key, ivBase64, ciphertextBase64) {
  if (!key) {
    throw new Error('Decryption key is missing.');
  }

  const isFallbackCiphertext = typeof ciphertextBase64 === 'string' && ciphertextBase64.startsWith('fb:');

  // Handle legacy fallback ciphertext
  if (isFallbackCiphertext) {
    const text = await decryptLegacyCryptoJsCbc(key, ivBase64, ciphertextBase64);
    if (text) return text;
  }

  // 1. Native Web Crypto API path (AES-256-GCM)
  if (hasSubtleCrypto()) {
    try {
      let nativeKey = key;
      if (key.isFallback && key.base64) {
        nativeKey = await importKeyFromBase64(key.base64);
      }

      if (nativeKey && typeof nativeKey.type === 'string') {
        const iv = base64ToBuffer(ivBase64);
        const ciphertext = base64ToBuffer(ciphertextBase64);

        const decryptedBuffer = await window.crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: iv,
            tagLength: 128
          },
          nativeKey,
          ciphertext
        );

        return TEXT_DECODER.decode(decryptedBuffer);
      }
    } catch (err) {
      // Native decrypt failed (e.g. tag mismatch or key context issue), try Noble fallback
    }
  }

  // 2. Universal pure-JS AES-256-GCM using @noble/ciphers (runs on ANY browser, including mobile HTTP LAN)
  try {
    const rawKeyBytes = await extractRawKeyBytes(key);
    if (rawKeyBytes && rawKeyBytes.length === 32) {
      const iv = base64ToBuffer(ivBase64);
      const ciphertext = base64ToBuffer(ciphertextBase64);

      const cipher = gcm(rawKeyBytes, iv);
      const decrypted = cipher.decrypt(ciphertext);

      const text = TEXT_DECODER.decode(decrypted);
      if (text) return text;
    }
  } catch (err) {
    // noble decrypt failed
  }

  // 3. Last-resort CryptoJS decrypt in case message was encrypted in CBC without fb: prefix
  return decryptLegacyCryptoJsCbc(key, ivBase64, ciphertextBase64);
}

/**
 * In-memory room key cache management
 */
export function setRoomKey(roomId, key) {
  roomKeyStore.set(roomId, key);
}

export function getRoomKey(roomId) {
  return roomKeyStore.get(roomId);
}

export function hasRoomKey(roomId) {
  return roomKeyStore.has(roomId);
}

export function removeRoomKey(roomId) {
  roomKeyStore.delete(roomId);
}

export function clearAllRoomKeys() {
  roomKeyStore.clear();
  ecdhDerivedKeyCache.clear();
  seenMessageIVs.clear();
  sessionEcdhKeyPair = null;
  trustedServerFingerprint = null;
}

/**
 * Get or lazily generate this session's ephemeral X25519 keypair in volatile RAM.
 */
export function getOrCreateSessionEcdhKeyPair() {
  if (!sessionEcdhKeyPair) {
    const privateKey = x25519.utils.randomSecretKey();
    const publicKeyBytes = x25519.getPublicKey(privateKey);
    sessionEcdhKeyPair = {
      privateKey,
      publicKeyBytes,
      publicKeyBase64: bufferToBase64(publicKeyBytes)
    };
  }
  return sessionEcdhKeyPair;
}

/**
 * Explicitly rotate this session's ephemeral X25519 keypair in RAM.
 */
export function rotateSessionEcdhKeyPair() {
  sessionEcdhKeyPair = null;
  ecdhDerivedKeyCache.clear();
  return getOrCreateSessionEcdhKeyPair();
}

/**
 * Import raw 32-byte key into CryptoKey directly without Base64 roundtrips.
 */
export async function importKeyFromRawBytes(rawBytes) {
  if (!rawBytes || rawBytes.length !== 32) {
    throw new Error('Expected 32-byte key material.');
  }
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const base64Key = bufferToBase64(bytes);

  if (hasSubtleCrypto()) {
    try {
      const key = await window.crypto.subtle.importKey(
        'raw',
        bytes,
        { name: 'AES-GCM' },
        true,
        ['encrypt', 'decrypt']
      );
      key.rawBytes = bytes;
      key.base64 = base64Key;
      return key;
    } catch (err) {
      console.warn('Native importKeyFromRawBytes failed, using universal pure-JS key:', err);
    }
  }

  return {
    isFallback: true,
    rawBytes: bytes,
    base64: base64Key
  };
}

/**
 * Derive (and cache in RAM) a pairwise 256-bit AES-GCM key via X25519 ECDH + domain-separated SHA-256 KDF.
 */
export async function deriveEcdhSharedAesKey(peerPublicKeyBase64, contextId = '') {
  if (!peerPublicKeyBase64 || typeof peerPublicKeyBase64 !== 'string') {
    throw new Error('Peer X25519 public key is required.');
  }
  const normalizedPeerPub = peerPublicKeyBase64.trim();
  const { privateKey, publicKeyBase64 } = getOrCreateSessionEcdhKeyPair();
  const cacheKey = `${publicKeyBase64}|${normalizedPeerPub}|${contextId}`;
  const cached = ecdhDerivedKeyCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const peerPubBytes = base64ToBuffer(normalizedPeerPub);
  if (peerPubBytes.length !== 32) {
    throw new Error('Invalid peer X25519 public key length.');
  }

  const sharedSecret = x25519.getSharedSecret(privateKey, peerPubBytes);
  if (!sharedSecret.some((b) => b !== 0)) {
    throw new Error('Rejected degenerate X25519 shared secret.');
  }

  const domainBytes = TEXT_ENCODER.encode(`astra-x25519-dm-v1|${contextId}|`);
  const kdfInput = new Uint8Array(domainBytes.length + sharedSecret.length);
  kdfInput.set(domainBytes, 0);
  kdfInput.set(sharedSecret, domainBytes.length);

  const derivedBytes = sha256(kdfInput);
  const derivedKey = await importKeyFromRawBytes(derivedBytes);
  if (ecdhDerivedKeyCache.size > 128) {
    const oldestKey = ecdhDerivedKeyCache.keys().next().value;
    ecdhDerivedKeyCache.delete(oldestKey);
  }
  ecdhDerivedKeyCache.set(cacheKey, derivedKey);
  return derivedKey;
}

/**
 * Derive a dedicated 32-byte WebRTC media frame key from a room key.
 */
export async function deriveMediaFrameKeyBytes(roomKey) {
  const rawKeyBytes = await extractRawKeyBytes(roomKey);
  if (!rawKeyBytes || rawKeyBytes.length !== 32) return null;
  const domainBytes = TEXT_ENCODER.encode('astra-webrtc-sframe-v1|');
  const kdfInput = new Uint8Array(domainBytes.length + rawKeyBytes.length);
  kdfInput.set(domainBytes, 0);
  kdfInput.set(rawKeyBytes, domainBytes.length);
  return sha256(kdfInput);
}

/**
 * Compute human-readable 64-bit hex fingerprint (e.g. 4F2A-9C1E-8B07-3D51) for a room key or public key.
 */
export async function computeKeyFingerprint(keyOrBase64) {
  try {
    let rawBytes = null;
    if (keyOrBase64 instanceof Uint8Array) {
      rawBytes = keyOrBase64;
    } else if (typeof keyOrBase64 === 'string') {
      rawBytes = base64ToBuffer(keyOrBase64);
    } else {
      rawBytes = await extractRawKeyBytes(keyOrBase64);
    }
    if (!rawBytes || rawBytes.length === 0) return null;
    const digest = sha256(rawBytes);
    const hex = Array.from(digest.slice(0, 8))
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join('');
    return hex.match(/.{1,4}/g).join('-');
  } catch {
    return null;
  }
}

/**
 * Compute symmetric Safety Number from two X25519 Base64 public keys (order-independent).
 */
export function computePairSafetyNumber(pubKeyA, pubKeyB) {
  if (!pubKeyA || !pubKeyB) return null;
  const sorted = [pubKeyA.trim(), pubKeyB.trim()].sort();
  const input = TEXT_ENCODER.encode(`astra-safety-v1|${sorted[0]}|${sorted[1]}`);
  const digest = sha256(input);
  const hex = Array.from(digest.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return hex.match(/.{1,4}/g).join('-');
}

/**
 * Compute Base64/Hex SHA-256 fingerprint of raw bytes.
 */
export function sha256Hex(bytesOrString) {
  const data = typeof bytesOrString === 'string'
    ? TEXT_ENCODER.encode(bytesOrString)
    : bytesOrString;
  return Array.from(sha256(data))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verify ephemeral server RSA-2048 identity signature + enforce RAM TOFU pinning against MITM swap.
 */
export async function verifyServerIdentityChallenge(response, expectedNonceHex) {
  if (!response || !response.spkiBase64 || !response.signatureBase64 || !expectedNonceHex) {
    return { verified: false, reason: 'Missing server identity proof fields.' };
  }

  try {
    const spkiBytes = base64ToBuffer(response.spkiBase64);
    const computedFp = sha256Hex(spkiBytes).slice(0, 32).toUpperCase().match(/.{1,4}/g).join('-');

    if (response.fingerprint && response.fingerprint !== computedFp) {
      return { verified: false, reason: 'Server public key fingerprint mismatch.' };
    }

    if (trustedServerFingerprint && trustedServerFingerprint !== computedFp) {
      return {
        verified: false,
        mitmAlert: true,
        previousFingerprint: trustedServerFingerprint,
        currentFingerprint: computedFp,
        reason: 'WARNING: Server identity key rotated unexpectedly mid-session (possible MITM interception)!'
      };
    }

    if (!hasSubtleCrypto()) {
      trustedServerFingerprint = trustedServerFingerprint || computedFp;
      return { verified: true, fingerprint: computedFp, subtleSkipped: true };
    }

    const rsaKey = await window.crypto.subtle.importKey(
      'spki',
      spkiBytes,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const payloadBytes = TEXT_ENCODER.encode(
      `astra-server-id|${expectedNonceHex}|${response.createdAt || 0}`
    );
    const sigBytes = base64ToBuffer(response.signatureBase64);

    const isValidSig = await window.crypto.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' },
      rsaKey,
      sigBytes,
      payloadBytes
    );

    if (!isValidSig) {
      return { verified: false, mitmAlert: true, reason: 'Invalid RSA-2048 server signature!' };
    }

    trustedServerFingerprint = computedFp;
    return { verified: true, fingerprint: computedFp, createdAt: response.createdAt };
  } catch (err) {
    return { verified: false, reason: err?.message || 'Verification failed.' };
  }
}

/**
 * Build shareable invite link with key and optional single-use invite token in URL Hash Fragment
 */
export function buildInviteLink(roomId, base64Key, inviteToken = null) {
  const origin = window.location.origin;
  const pathname = window.location.pathname;
  let link = `${origin}${pathname}#room=${encodeURIComponent(roomId)}&key=${encodeURIComponent(base64Key)}`;
  if (inviteToken) {
    link += `&invite=${encodeURIComponent(inviteToken)}`;
  }
  return link;
}

/**
 * Parse room ID, encryption key, and optional one-time invite token from URL Hash Fragment
 */
export function parseHashInvite() {
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return null;

  const cleanHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(cleanHash.includes('?') ? cleanHash.split('?')[1] : cleanHash);

  const roomId = params.get('room');
  const key = params.get('key');
  const inviteToken = params.get('invite');

  if (roomId) {
    return { roomId, key, inviteToken: inviteToken || null };
  }

  return null;
}
