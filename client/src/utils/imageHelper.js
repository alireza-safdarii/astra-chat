/**
 * Client-side Image Compression & Strict XSS/IP-Leak Validation for E2EE Chat
 * Strictly allows raster data URLs only (blocks SVG XSS and remote tracking pixels).
 */

export const SAFE_IMAGE_DATA_URL_REGEX = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
export const MAX_INLINE_IMAGES_PER_MSG = 3;
export const TOTAL_IMAGES_BUDGET_BYTES = 44000; // Fits safely inside 64 KB E2EE ciphertext envelope limit
export const MAX_SINGLE_IMAGE_DATA_URL_CHARS = 60000;

/**
 * Validate that an image source is a bounded safe raster base64 Data URL.
 */
export function isSafeImageDataUrl(src) {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  return trimmed.length <= MAX_SINGLE_IMAGE_DATA_URL_CHARS && SAFE_IMAGE_DATA_URL_REGEX.test(trimmed);
}

/**
 * Format compact byte string.
 */
export function formatCompactBytes(bytes) {
  if (!bytes || isNaN(bytes)) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Compress an Image/File into a compact raster Data URL suitable for E2EE AES-GCM transport.
 */
export function compressImageForE2EE(file, options = {}) {
  const maxDataUrlBytes = options.maxDataUrlBytes || 40000;
  const maxDimension = options.maxDimension || 1080;

  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      return reject(new Error('Selected file is not a supported image.'));
    }

    if (file.type === 'image/svg+xml') {
      return reject(new Error('SVG images are blocked for security (XSS protection). Send as P2P file instead.'));
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const origW = img.naturalWidth || img.width || 1;
        const origH = img.naturalHeight || img.height || 1;

        const dimSteps = [maxDimension, 800, 600, 440, 320];
        const qualitySteps = [0.85, 0.72, 0.58, 0.44, 0.32];
        const mimeCandidates = ['image/webp', 'image/jpeg'];

        let bestDataUrl = '';
        let bestW = origW;
        let bestH = origH;

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        for (const dimCap of dimSteps) {
          const scale = Math.min(1, dimCap / Math.max(origW, origH));
          const targetW = Math.max(1, Math.round(origW * scale));
          const targetH = Math.max(1, Math.round(origH * scale));

          canvas.width = targetW;
          canvas.height = targetH;
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          for (const mime of mimeCandidates) {
            for (const q of qualitySteps) {
              const candidate = canvas.toDataURL(mime, q);
              // Some browsers return image/png when webp encoder is unavailable
              if (!isSafeImageDataUrl(candidate)) continue;
              if (!bestDataUrl || candidate.length < bestDataUrl.length) {
                bestDataUrl = candidate;
                bestW = targetW;
                bestH = targetH;
              }
              if (candidate.length <= maxDataUrlBytes) {
                return resolve({
                  id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                  name: file.name || `image.${mime.split('/')[1]}`,
                  dataUrl: candidate,
                  width: targetW,
                  height: targetH,
                  byteSize: candidate.length
                });
              }
            }
          }
        }

        if (bestDataUrl && bestDataUrl.length <= maxDataUrlBytes + 4000) {
          return resolve({
            id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name || 'image.webp',
            dataUrl: bestDataUrl,
            width: bestW,
            height: bestH,
            byteSize: bestDataUrl.length
          });
        }

        reject(new Error('Image is still too large after compression. Try sending it via P2P Direct transfer (max 1 GB).'));
      } catch (err) {
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode pasted or dropped image.'));
    };

    img.src = objectUrl;
  });
}
