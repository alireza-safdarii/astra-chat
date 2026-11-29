/**
 * WebRTC Configuration & ICE Server settings
 */

export const RTC_CONFIGURATION = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:19302'] },
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: ['stun:stun2.l.google.com:19302', 'stun:stun3.l.google.com:19302'] },
    { urls: ['stun:stun.services.mozilla.com:3478'] },
    { urls: ['stun:openrelay.metered.ca:80'] },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    }
  ],
  iceCandidatePoolSize: 10,
};

export const DEFAULT_MEDIA_CONSTRAINTS = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30 },
  },
};

/**
 * Safe wrapper for getUserMedia with legacy fallbacks and descriptive error messages for insecure contexts
 */
export async function safeGetUserMedia(constraints) {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        throw new Error('Permission denied. Please allow microphone and camera access in your browser.');
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        throw new Error('No microphone or camera device found on your system.');
      }
      throw err;
    }
  }

  // Legacy fallback
  if (typeof navigator !== 'undefined') {
    const legacyGUM =
      navigator.getUserMedia ||
      navigator.webkitGetUserMedia ||
      navigator.mozGetUserMedia ||
      navigator.msGetUserMedia;

    if (legacyGUM) {
      return new Promise((resolve, reject) => {
        legacyGUM.call(navigator, constraints, resolve, reject);
      });
    }
  }

  throw new Error(
    'Camera/Microphone access is blocked by your browser on insecure origins (HTTP with raw IP). Please access via http://localhost:3001 or HTTPS domain.'
  );
}

/**
 * Safe wrapper for getDisplayMedia (Screen Sharing)
 */
export async function safeGetDisplayMedia(constraints) {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
    return await navigator.mediaDevices.getDisplayMedia(constraints);
  }
  throw new Error('Screen sharing requires a Secure Context (localhost or HTTPS).');
}

/**
 * Get available audio and video devices
 */
export async function getMediaDevices() {
  try {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return { audioInputs: [], videoInputs: [], audioOutputs: [] };
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      audioInputs: devices.filter(d => d.kind === 'audioinput'),
      videoInputs: devices.filter(d => d.kind === 'videoinput'),
      audioOutputs: devices.filter(d => d.kind === 'audiooutput'),
    };
  } catch (err) {
    console.warn('Could not enumerate devices:', err);
    return { audioInputs: [], videoInputs: [], audioOutputs: [] };
  }
}
