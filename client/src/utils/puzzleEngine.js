/**
 * Client-Side Puzzle Captcha Engine
 * Zero Server Dependency • Operates 100% in Browser for GitHub Pages
 */

function getJigsawPath(x, y, w = 44, h = 44) {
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

  let stars = '';
  for (let i = 0; i < 45; i++) {
    const sx = Math.floor(rng(i * 3 + 10) * width);
    const sy = Math.floor(rng(i * 3 + 11) * height);
    const sr = (rng(i * 3 + 12) * 1.8 + 0.4).toFixed(1);
    const op = (rng(i * 3 + 13) * 0.7 + 0.3).toFixed(2);
    stars += `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#ffffff" opacity="${op}" />`;
  }

  const p1x = Math.floor(rng(20) * (width - 100)) + 50;
  const p1y = Math.floor(rng(21) * (height - 60)) + 30;
  const p1r = Math.floor(rng(22) * 35) + 25;

  const p2x = (p1x + 130) % width;
  const p2y = (p1y + 70) % height;
  const p2r = Math.floor(rng(23) * 25) + 15;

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
        <radialGradient id="planetGrad1" cx="35%" cy="35%" r="65%">
          <stop offset="0%" stop-color="${pal.c1}" />
          <stop offset="100%" stop-color="${pal.c2}" />
        </radialGradient>
        <radialGradient id="planetGrad2" cx="30%" cy="30%" r="70%">
          <stop offset="0%" stop-color="${pal.c3}" />
          <stop offset="100%" stop-color="${pal.bg2}" />
        </radialGradient>
        <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>
    `,
    elements: `
      <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
      ${gridLines}
      <circle cx="${p1x}" cy="${p1y}" r="${p1r + 8}" fill="${pal.glow}" opacity="0.3" filter="url(#softGlow)" />
      <circle cx="${p1x}" cy="${p1y}" r="${p1r}" fill="url(#planetGrad1)" />
      <circle cx="${p2x}" cy="${p2y}" r="${p2r}" fill="url(#planetGrad2)" />
      ${stars}
    `
  };
}

export function createClientPuzzleChallenge() {
  const width = 320;
  const height = 160;
  const pieceSize = 44;
  const margin = 12;
  const pieceBoxSize = pieceSize + margin * 2; // 68px

  const minX = 75;
  const maxX = width - pieceSize - 25;
  const targetX = Math.floor(Math.random() * (maxX - minX + 1)) + minX;

  const minY = 20;
  const maxY = height - pieceSize - 25;
  const targetY = Math.floor(Math.random() * (maxY - minY + 1)) + minY;

  const seed = Math.floor(Math.random() * 1000000);
  const cosmic = generateCosmicArt(width, height, seed);
  const jigsawHolePath = getJigsawPath(targetX, targetY, pieceSize, pieceSize);
  const jigsawPiecePath = getJigsawPath(margin, margin, pieceSize, pieceSize);
  const challengeId = `client_ch_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const shortId = challengeId.slice(-6);

  const bgSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="width:100%;height:100%;display:block;" preserveAspectRatio="none">
      ${cosmic.defs}
      <g>
        ${cosmic.elements}
      </g>
      <!-- Shadow Slot -->
      <path d="${jigsawHolePath}" fill="rgba(0, 0, 0, 0.72)" stroke="rgba(255, 255, 255, 0.4)" stroke-width="2" stroke-dasharray="4,4" />
    </svg>
  `.replace(/\s+/g, ' ').trim();

  // Floating Puzzle Piece SVG
  const pieceSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pieceBoxSize} ${pieceBoxSize}" style="width:100%;height:100%;display:block;" preserveAspectRatio="none">
      <defs>
        ${cosmic.defs}
        <clipPath id="pieceClip_${shortId}">
          <path d="${jigsawPiecePath}" />
        </clipPath>
        <filter id="pieceGlow_${shortId}" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#000000" flood-opacity="0.9" />
        </filter>
      </defs>
      <g filter="url(#pieceGlow_${shortId})">
        <g clip-path="url(#pieceClip_${shortId})">
          <g transform="translate(-${targetX - margin}, -${targetY - margin})">
            ${cosmic.elements}
          </g>
        </g>
        <path d="${jigsawPiecePath}" fill="none" stroke="#38bdf8" stroke-width="2" />
      </g>
    </svg>
  `.replace(/\s+/g, ' ').trim();

  // Store in memory for client verification
  window._astra_active_challenge = {
    challengeId,
    targetX,
    targetY,
    width,
    pieceSize,
    createdAt: Date.now()
  };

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
    timestamp: Date.now(),
    isClientGenerated: true
  };
}

export function verifyClientPuzzleSolution({ challengeId, userX, durationMs, trail = [] }) {
  const active = window._astra_active_challenge;
  if (!active || active.challengeId !== challengeId) {
    return { success: false, message: 'Challenge expired or invalid. Please refresh.' };
  }

  // Check tolerance (+/- 6 pixels)
  const diff = Math.abs(userX - active.targetX);
  if (diff > 6) {
    return { success: false, message: 'Alignment is off. Try again.' };
  }

  // Check duration (humans take > 250ms)
  if (durationMs < 200) {
    return { success: false, message: 'Slider moved too quickly. Please slide naturally.' };
  }

  const verificationToken = `pow_client_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
  const sessionToken = `sess_client_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;

  delete window._astra_active_challenge;

  return {
    success: true,
    verificationToken,
    sessionToken
  };
}
