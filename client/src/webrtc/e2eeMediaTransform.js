/**
 * WebRTC Encoded Transforms for Application-Layer End-to-End Encrypted (E2EE) Media Frames
 * Standard: W3C WebRTC Encoded Transform / SFrame-inspired ChaCha20 Frame Cipher
 *
 * Uses @noble/ciphers/chacha20 synchronously in TransformStream with:
 * - Unencrypted RTP header prefix (1 byte audio / 10 bytes video) so jitter buffer & packetizer operate normally
 * - 12-byte unique per-frame nonce (4B random stream salt + 8B monotonic frame counter)
 * - 2-byte trailer magic [0xA5, 0x5A] to detect E2EE-wrapped frames safely without breaking non-transform peers
 */

import { chacha20 } from '@noble/ciphers/chacha.js';

const FRAME_MAGIC_0 = 0xA5;
const FRAME_MAGIC_1 = 0x5A;
const TRAILER_BYTES = 14; // 12-byte nonce + 2-byte magic

export const isEncodedTransformSupported = () => {
  return (
    typeof RTCRtpSender !== 'undefined' &&
    typeof RTCRtpSender.prototype.createEncodedStreams === 'function' &&
    typeof RTCRtpReceiver !== 'undefined' &&
    typeof RTCRtpReceiver.prototype.createEncodedStreams === 'function'
  );
};

function getHeaderPreserveLength(kind) {
  return kind === 'video' ? 10 : 1;
}

/**
 * Create a mutable E2EE frame transform controller for a peer connection.
 */
export function createMediaE2EEController(initialKeyBytes = null) {
  return {
    encryptEnabled: false,
    keyBytes: initialKeyBytes instanceof Uint8Array && initialKeyBytes.length === 32 ? initialKeyBytes : null,
    attachedSenders: new WeakSet(),
    attachedReceivers: new WeakSet()
  };
}

/**
 * Setup Encoded Transform Sender Stream (ChaCha20 Frame Encryption when controller.encryptEnabled is true)
 */
export function setupSenderTransform(sender, controller, kind = 'audio') {
  if (!isEncodedTransformSupported() || !sender || !sender.createEncodedStreams) {
    return false;
  }
  if (controller?.attachedSenders?.has(sender)) {
    return true;
  }

  try {
    const { readable, writable } = sender.createEncodedStreams();
    controller?.attachedSenders?.add(sender);

    const streamSalt = new Uint8Array(4);
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(streamSalt);
    }
    let counter = 1;
    const headerKeep = getHeaderPreserveLength(kind || sender.track?.kind);

    const transformStream = new TransformStream({
      transform(encodedFrame, ctrl) {
        const keyBytes = controller?.keyBytes;
        if (!controller?.encryptEnabled || !keyBytes || keyBytes.length !== 32) {
          ctrl.enqueue(encodedFrame);
          return;
        }

        const src = new Uint8Array(encodedFrame.data);
        const keep = Math.min(headerKeep, src.length);
        const body = src.subarray(keep);

        const nonce = new Uint8Array(12);
        nonce.set(streamSalt, 0);
        const seq = counter++;
        nonce[4] = (seq >>> 24) & 0xFF;
        nonce[5] = (seq >>> 16) & 0xFF;
        nonce[6] = (seq >>> 8) & 0xFF;
        nonce[7] = seq & 0xFF;
        nonce[8] = encodedFrame.type === 'key' ? 1 : 0;

        const encryptedBody = chacha20(keyBytes, nonce, body);
        const out = new Uint8Array(keep + encryptedBody.length + TRAILER_BYTES);
        if (keep > 0) out.set(src.subarray(0, keep), 0);
        out.set(encryptedBody, keep);
        out.set(nonce, keep + encryptedBody.length);
        out[out.length - 2] = FRAME_MAGIC_0;
        out[out.length - 1] = FRAME_MAGIC_1;

        encodedFrame.data = out.buffer;
        ctrl.enqueue(encodedFrame);
      }
    });

    readable.pipeThrough(transformStream).pipeTo(writable).catch((err) => {
      console.warn('Sender transform stream ended:', err?.message || err);
    });

    return true;
  } catch (err) {
    console.warn('Could not setup sender transform:', err);
    return false;
  }
}

/**
 * Setup Encoded Transform Receiver Stream (ChaCha20 Frame Decryption for tagged E2EE frames)
 */
export function setupReceiverTransform(receiver, controller, kind = 'audio') {
  if (!isEncodedTransformSupported() || !receiver || !receiver.createEncodedStreams) {
    return false;
  }
  if (controller?.attachedReceivers?.has(receiver)) {
    return true;
  }

  try {
    const { readable, writable } = receiver.createEncodedStreams();
    controller?.attachedReceivers?.add(receiver);
    const headerKeep = getHeaderPreserveLength(kind || receiver.track?.kind);

    const transformStream = new TransformStream({
      transform(encodedFrame, ctrl) {
        const keyBytes = controller?.keyBytes;
        const src = new Uint8Array(encodedFrame.data);

        const isEncryptedTagged =
          keyBytes &&
          keyBytes.length === 32 &&
          src.length >= TRAILER_BYTES &&
          src[src.length - 2] === FRAME_MAGIC_0 &&
          src[src.length - 1] === FRAME_MAGIC_1;

        if (!isEncryptedTagged) {
          ctrl.enqueue(encodedFrame);
          return;
        }

        const keep = Math.min(headerKeep, src.length - TRAILER_BYTES);
        const cipherBody = src.subarray(keep, src.length - TRAILER_BYTES);
        const nonce = src.subarray(src.length - TRAILER_BYTES, src.length - 2);
        const decryptedBody = chacha20(keyBytes, nonce, cipherBody);

        const out = new Uint8Array(keep + decryptedBody.length);
        if (keep > 0) out.set(src.subarray(0, keep), 0);
        out.set(decryptedBody, keep);

        encodedFrame.data = out.buffer;
        ctrl.enqueue(encodedFrame);
      }
    });

    readable.pipeThrough(transformStream).pipeTo(writable).catch((err) => {
      console.warn('Receiver transform stream ended:', err?.message || err);
    });

    return true;
  } catch (err) {
    console.warn('Could not setup receiver transform:', err);
    return false;
  }
}
