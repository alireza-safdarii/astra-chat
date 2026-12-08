/**
 * Utility helpers for Telegram-like UI, formatting, and Web Audio notification
 */

// Palette of colors for user names in Telegram / Astra style
const USERNAME_COLORS = [
  '#f87171', // Red / Coral
  '#fb923c', // Orange
  '#fbbf24', // Amber
  '#34d399', // Emerald
  '#2dd4bf', // Teal
  '#38bdf8', // Sky / Cyan
  '#60a5fa', // Blue
  '#818cf8', // Indigo
  '#a78bfa', // Violet
  '#c084fc', // Purple
  '#f472b6', // Pink
  '#fb7185', // Rose
  '#4ade80', // Green
  '#22d3ee', // Bright Cyan
];

/**
 * Deterministic color choice based on username string
 */
export function getUsernameColor(username) {
  if (!username) return USERNAME_COLORS[0];
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = (hash << 5) - hash + username.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % USERNAME_COLORS.length;
  return USERNAME_COLORS[index];
}

/**
 * Get light transparent background and border style matching the user's color
 */
export function getUsernameStyle(username) {
  const color = getUsernameColor(username);
  return {
    color,
    avatarBg: `${color}25`, // 15% opacity hex
    avatarBorder: `${color}60` // 37% opacity hex
  };
}

/**
 * Format timestamp to HH:mm
 */
export function formatTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Numeric string helper
 */
export function toPersianDigits(str) {
  if (str === null || str === undefined) return '';
  return str.toString();
}

/**
 * Detect if text starts with RTL (Persian/Arabic) characters or LTR (English)
 */
export function getTextDirection(text) {
  if (!text) return 'ltr';
  const trimmed = text.trim();
  if (!trimmed) return 'ltr';
  const firstChar = trimmed.charAt(0);
  const rtlRegex = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  return rtlRegex.test(firstChar) ? 'rtl' : 'ltr';
}

/**
 * Generate Avatar Initials
 */
export function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/**
 * Generate deterministic gradient for Room / User avatar
 */
export function getAvatarGradient(name) {
  const gradients = [
    'from-blue-500 to-indigo-600',
    'from-emerald-400 to-teal-600',
    'from-rose-400 to-pink-600',
    'from-amber-400 to-orange-500',
    'from-violet-500 to-purple-600',
    'from-cyan-400 to-blue-500',
  ];
  if (!name) return gradients[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
  }
  return gradients[Math.abs(hash) % gradients.length];
}

/**
 * Play subtle notification sound using Web Audio API (No external mp3 needed)
 */
let audioCtx = null;
export function playNotificationSound() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.12); // A5

    gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + 0.25);
  } catch (e) {
    // Audio might be blocked by browser autoplay policy before user interaction
  }
}

/**
 * Request browser notification permission safely
 */
export async function requestNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    const perm = await Notification.requestPermission();
    return perm;
  } catch (e) {
    return Notification.permission;
  }
}

/**
 * Display a desktop / browser system notification
 */
export function showBrowserNotification(title, options = {}) {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return null;
    if (Notification.permission !== 'granted') return null;

    const notif = new Notification(title, {
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      ...options
    });
    return notif;
  } catch (e) {
    console.warn('Browser notification failed:', e);
    return null;
  }
}

/**
 * Universal clipboard copy function with resilient fallback for HTTP / LAN contexts
 */
export async function copyToClipboard(text) {
  if (!text) return false;

  // 1. Try modern navigator.clipboard if in Secure Context
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      console.warn('navigator.clipboard failed, attempting fallback:', e);
    }
  }

  // 2. Resilient fallback using textarea + execCommand('copy')
  try {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.top = '-9999px';
    textArea.style.left = '-9999px';
    textArea.setAttribute('readonly', '');
    document.body.appendChild(textArea);
    textArea.select();
    textArea.setSelectionRange(0, 99999);
    const successful = document.execCommand('copy');
    document.body.removeChild(textArea);
    return successful;
  } catch (err) {
    console.error('All copy methods failed:', err);
    return false;
  }
}

export const FIELD_ERROR_BOX_CLASS =
  'border-rose-500 dark:border-rose-500 ring-2 ring-rose-500/25 focus:ring-rose-500 focus:border-rose-500 bg-rose-50/40 dark:bg-rose-950/20';

/**
 * Return red error box border/ring classes when a required field fails validation.
 */
export function getFieldBorderClass(hasError, defaultClass) {
  return hasError ? FIELD_ERROR_BOX_CLASS : defaultClass;
}

const STATIC_EDGE_HOST_SUFFIXES = [
  '.github.io',
  '.pages.dev',
  '.workers.dev',
  '.netlify.app',
  '.vercel.app',
  'chat.alirezasafdari.ir',
];

/**
 * Detect static/edge hosting environments (GitHub Pages, Cloudflare Pages, Netlify, Vercel, file://)
 * where no Express/Socket.IO backend exists unless explicitly overridden.
 */
export function isStaticEdgeHost() {
  if (typeof window === 'undefined') return false;
  try {
    const forcedMode = typeof localStorage !== 'undefined' ? localStorage.getItem('astra_signaling_mode') : null;
    if (forcedMode === 'serverless') return true;
    if (forcedMode === 'socketio') return false;
  } catch {}

  const host = (window.location.hostname || '').toLowerCase();
  if (window.location.protocol === 'file:') return true;
  if (STATIC_EDGE_HOST_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix))) {
    return true;
  }
  try {
    if (import.meta?.env?.VITE_SERVERLESS === 'true') return true;
  } catch {}
  return false;
}

const NO_TELEMETRY_BACKEND_SUFFIXES = [
  '.github.io',
  '.pages.dev',
  '.netlify.app',
  '.vercel.app',
];

/**
 * Determine whether the current origin exposes `/api/admin/log-error`
 * (Cloudflare Worker edge API on custom/workers domain or self-hosted Express server).
 */
export function canReportTelemetryEndpoint() {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol === 'file:') return false;
  const host = (window.location.hostname || '').toLowerCase();
  return !NO_TELEMETRY_BACKEND_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/**
 * Check whether an HTTP response advertises a JSON payload (prevents SPA HTML 200 fallbacks from breaking API detection).
 */
export function isJsonResponse(res) {
  const ct = res?.headers?.get?.('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}
