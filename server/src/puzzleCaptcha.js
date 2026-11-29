const crypto = require('crypto');

// Ephemeral server secret generated per server startup
const SERVER_SECRET = crypto.randomBytes(32).toString('hex');

// In-Memory store for active and consumed challenges (auto-cleans expired)
const activeChallenges = new Map();
const consumedTokens = new Set();

// Clean expired challenges periodically (every 2 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [id, data] of activeChallenges.entries()) {
    if (now > data.expiresAt) {
      activeChallenges.delete(id);
    }
  }
  if (consumedTokens.size > 10000) {
    consumedTokens.clear();
  }
}, 2 * 60 * 1000);

/**
 * Generate a classic jigsaw puzzle SVG path at (x, y) with size w, h
 * Tabs extend outwards by at most 8px.
 */
function getJigsawPath(x, y, w = 44, h = 44) {
  // Classic jigsaw tab dimensions
  return `
    M ${x} ${y}
    h 16
    c 0 -5, 3 -8, 6 -8
    c 3 0, 6 3, 6 8
    h 16
    v 16
    c 5 0, 8 3, 8 6
    c 0 3, -3 6, -8 6
    v 16
    h -16
    c 0 5, -3 8, -6 8
    c -3 0, -6 -3, -6 -8
    h -16
    v -16
    c -5 0, -8 -3, -8 -6
    c 0 -3, 3 -6, 8 -6
    v -16
    Z
  `.replace(/\s+/g, ' ').trim();
}

/**
 * Generate modern cosmic / geometric artwork SVG elements
 */
function generateCosmicArt(width, height, seed) {
  const rng = (offset) => {
    let s = (seed + offset) % 2147483647;
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  const palettes = [
    { bg1: '#0f172a', bg2: '#1e1b4b', c1: '#38bdf8', c2: '#818cf8', c3: '#c084fc', glow: '#6366f1' },
    { bg1: '#090d16', bg2: '#132338', c1: '#22d3ee', c2: '#3b82f6', c3: '#ec4899', glow: '#06b6d4' },
    { bg1: '#111827', bg2: '#311042', c1: '#f43f5e', c2: '#fb923c', c3: '#a855f7', glow: '#d946ef' },
    { bg1: '#06131f', bg2: '#0b2942', c1: '#10b981', c2: '#06b6d4', c3: '#3b82f6', glow: '#14b8a6' }
  ];
  const pal = palettes[Math.floor(rng(1) * palettes.length)];

  // Generate stars
  let stars = '';
  for (let i = 0; i < 45; i++) {
    const sx = Math.floor(rng(i * 3 + 10) * width);
    const sy = Math.floor(rng(i * 3 + 11) * height);
    const sr = (rng(i * 3 + 12) * 1.8 + 0.4).toFixed(1);
    const op = (rng(i * 3 + 13) * 0.7 + 0.3).toFixed(2);
    stars += `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#ffffff" opacity="${op}" />`;
  }

  // Generate geometric circles / planets
  const p1x = Math.floor(rng(20) * (width - 100)) + 50;
  const p1y = Math.floor(rng(21) * (height - 60)) + 30;
  const p1r = Math.floor(rng(22) * 35) + 25;

  const p2x = (p1x + 130) % width;
  const p2y = (p1y + 70) % height;
  const p2r = Math.floor(rng(23) * 25) + 15;

  // Grid lines
  let gridLines = '';
  for (let x = 0; x < width; x += 32) {
    gridLines += `<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="rgba(255,255,255,0.06)" stroke-width="1" />`;
  }
  for (let y = 0; y < height; y += 32) {
    gridLines += `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="rgba(255,255,255,0.06)" stroke-width="1" />`;
  }

  return {
    defs: `
      <defs>
        <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${pal.bg1}" />
          <stop offset="100%" stop-color="${pal.bg2}" />
        </linearGradient>
        <radialGradient id="nebula1" cx="30%" cy="40%" r="60%">
          <stop offset="0%" stop-color="${pal.c1}" stop-opacity="0.35" />
          <stop offset="60%" stop-color="${pal.glow}" stop-opacity="0.1" />
          <stop offset="100%" stop-color="${pal.bg1}" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="nebula2" cx="80%" cy="70%" r="50%">
          <stop offset="0%" stop-color="${pal.c3}" stop-opacity="0.3" />
          <stop offset="100%" stop-color="${pal.bg2}" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="planetGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${pal.c2}" />
          <stop offset="100%" stop-color="${pal.c3}" />
        </linearGradient>
      </defs>
    `,
    content: `
      <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
      <rect width="${width}" height="${height}" fill="url(#nebula1)" />
      <rect width="${width}" height="${height}" fill="url(#nebula2)" />
      ${gridLines}
      ${stars}
      <circle cx="${p1x}" cy="${p1y}" r="${p1r}" fill="url(#planetGrad)" opacity="0.85" filter="drop-shadow(0 0 15px ${pal.glow})" />
      <circle cx="${p2x}" cy="${p2y}" r="${p2r}" fill="${pal.c1}" opacity="0.6" />
      <path d="M 0 ${height * 0.75} Q ${width * 0.4} ${height * 0.45} ${width} ${height * 0.85}" fill="none" stroke="${pal.c1}" stroke-width="2" opacity="0.4" />
      <path d="M 0 ${height * 0.85} Q ${width * 0.6} ${height * 0.55} ${width} ${height * 0.65}" fill="none" stroke="${pal.c3}" stroke-width="1.5" opacity="0.3" />
    `
  };
}

/**
 * Create a new visual puzzle challenge
 */
function createPuzzleChallenge() {
  const width = 320;
  const height = 160;
  const pieceSize = 44;
  const margin = 12; // 12px margin around piece so tabs never clip
  const pieceBoxSize = pieceSize + margin * 2; // 68px

  const challengeId = crypto.randomUUID();
  const timestamp = Date.now();
  const expiresAt = timestamp + 120 * 1000; // 2 minutes

  // Secret target position inside safe boundaries
  const minX = 75;
  const maxX = width - pieceSize - 25; // 251
  const targetX = Math.floor(Math.random() * (maxX - minX + 1)) + minX;

  const minY = 20;
  const maxY = height - pieceSize - 25; // 91
  const targetY = Math.floor(Math.random() * (maxY - minY + 1)) + minY;

  const seed = Math.floor(Math.random() * 1000000);
  const artwork = generateCosmicArt(width, height, seed);
  const jigsawHolePath = getJigsawPath(targetX, targetY, pieceSize, pieceSize);
  const jigsawPiecePath = getJigsawPath(margin, margin, pieceSize, pieceSize);

  // Background SVG with cutout slot
  const bgSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="width:100%;height:100%;display:block;" preserveAspectRatio="none">
      ${artwork.defs}
      ${artwork.content}
      <!-- Cutout Slot -->
      <path d="${jigsawHolePath}" fill="rgba(0,0,0,0.72)" stroke="rgba(255,255,255,0.4)" stroke-width="2" stroke-dasharray="4,4" />
    </svg>
  `.trim();

  // Floating Puzzle Piece SVG
  const pieceSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pieceBoxSize} ${pieceBoxSize}" style="width:100%;height:100%;display:block;" preserveAspectRatio="none">
      <defs>
        ${artwork.defs}
        <clipPath id="pieceClip_${challengeId.slice(0, 8)}">
          <path d="${jigsawPiecePath}" />
        </clipPath>
        <filter id="pieceGlow_${challengeId.slice(0, 8)}" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#000000" flood-opacity="0.9" />
        </filter>
      </defs>
      <g filter="url(#pieceGlow_${challengeId.slice(0, 8)})">
        <g clip-path="url(#pieceClip_${challengeId.slice(0, 8)})">
          <g transform="translate(-${targetX - margin}, -${targetY - margin})">
            ${artwork.content}
          </g>
        </g>
        <path d="${jigsawPiecePath}" fill="none" stroke="#38bdf8" stroke-width="2" />
      </g>
    </svg>
  `.trim();

  // HMAC Signature binding challengeId, targetX, targetY, timestamp
  const signature = crypto
    .createHmac('sha256', SERVER_SECRET)
    .update(`${challengeId}:${targetX}:${targetY}:${timestamp}`)
    .digest('hex');

  // Store in active challenges map
  activeChallenges.set(challengeId, {
    targetX,
    targetY,
    timestamp,
    expiresAt,
    signature
  });

  return {
    challengeId,
    width,
    height,
    pieceSize,
    margin,
    pieceBoxSize,
    targetY,
    bgSvg,
    pieceSvg,
    timestamp,
    signature
  };
}

/**
 * Verify user's puzzle slider solution
 */
function verifyPuzzleSolution({ challengeId, userX, timestamp, signature, trail = [], durationMs = 0 }) {
  if (!challengeId || typeof userX !== 'number') {
    return { success: false, message: 'Invalid payload' };
  }

  const stored = activeChallenges.get(challengeId);
  if (!stored) {
    return { success: false, message: 'Challenge expired. Please refresh.' };
  }

  // Remove challenge to prevent replay
  activeChallenges.delete(challengeId);

  // Check expiration
  if (Date.now() > stored.expiresAt) {
    return { success: false, message: 'Challenge expired. Please try again.' };
  }

  // Check signature integrity
  if (stored.signature !== signature) {
    return { success: false, message: 'Invalid challenge signature.' };
  }

  // Check human timing: humans take at least 150ms to drag a slider
  if (durationMs < 150) {
    return { success: false, message: 'Interaction too fast. Automated behavior detected.' };
  }

  // Tolerance: +/- 12 pixels gives smooth comfortable human alignment
  const tolerance = 12;
  const diff = Math.abs(userX - stored.targetX);

  if (diff <= tolerance) {
    // Generate single-use verification token & session token
    const verificationToken = `verified_${crypto.randomUUID()}_${Date.now()}`;
    consumedTokens.add(verificationToken);
    const sessionToken = createSessionToken();

    return {
      success: true,
      verificationToken,
      sessionToken,
      message: 'Puzzle solved successfully'
    };
  }

  return {
    success: false,
    message: `Not quite aligned (off by ${diff}px). Please try again.`
  };
}

/**
 * Generate cryptographically signed session token for authenticated humans
 */
function createSessionToken() {
  const ts = Date.now();
  const id = crypto.randomUUID();
  const sig = crypto.createHmac('sha256', SERVER_SECRET).update(`session:${id}:${ts}`).digest('hex');
  return `astrasess_${id}_${ts}_${sig}`;
}

/**
 * Verify session token validity
 */
function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return false;
  if (!token.startsWith('astrasess_')) return false;
  const parts = token.split('_');
  if (parts.length !== 4) return false;
  const [, id, tsStr, sig] = parts;
  const ts = parseInt(tsStr, 10);
  if (isNaN(ts) || Date.now() - ts > 24 * 60 * 60 * 1000) return false; // 24 hours
  const expected = crypto.createHmac('sha256', SERVER_SECRET).update(`session:${id}:${ts}`).digest('hex');
  return sig === expected;
}

/**
 * Validate and consume a verification token
 */
function consumeVerificationToken(token) {
  if (!token || typeof token !== 'string') return false;
  if (token.startsWith('verified_') && consumedTokens.has(token)) {
    consumedTokens.delete(token); // Single-use consumption
    return true;
  }
  return false;
}

module.exports = {
  createPuzzleChallenge,
  verifyPuzzleSolution,
  consumeVerificationToken,
  createSessionToken,
  verifySessionToken
};
