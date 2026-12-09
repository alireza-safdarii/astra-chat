import { useState, useRef, useEffect, useCallback } from 'react';

// Maximum allowed file size: 1 GB (1,073,741,824 bytes)
export const MAX_FILE_SIZE = 1024 * 1024 * 1024;

// Chunk size: 64 KB (standard for high-performance WebRTC DataChannels)
const CHUNK_SIZE = 64 * 1024;

// High watermark buffer threshold: 1 MB before pausing to prevent RAM overload
const BUFFER_HIGH_WATERMARK = 1024 * 1024;

// Low watermark threshold: 256 KB before resuming reader
const BUFFER_LOW_WATERMARK = 256 * 1024;

// Stream transfers >= 25 MB straight to disk via File System Access API when supported
const STREAM_SAVE_THRESHOLD_BYTES = 25 * 1024 * 1024;

// Dedicated WebRTC configuration for P2P DataChannel with reliable public STUN servers
const P2P_RTC_CONFIGURATION = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:19302'] },
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: ['stun:stun2.l.google.com:19302', 'stun:stun3.l.google.com:19302'] },
    { urls: ['stun:stun.services.mozilla.com:3478'] }
  ],
  iceCandidatePoolSize: 10
};

// Safe helper to serialize ICE candidates across browser implementations
const serializeCandidate = (cand) => {
  if (!cand) return null;
  if (typeof cand.toJSON === 'function') {
    return cand.toJSON();
  }
  return {
    candidate: cand.candidate,
    sdpMid: cand.sdpMid,
    sdpMLineIndex: cand.sdpMLineIndex,
    usernameFragment: cand.usernameFragment
  };
};

// Safe helper to add ICE candidate
const addCandidateSafely = async (pc, candData) => {
  if (!pc || !candData) return;
  try {
    const candidate = new RTCIceCandidate(candData);
    await pc.addIceCandidate(candidate);
  } catch (err) {
    console.warn('[P2P ICE] Candidate handling warning:', err);
  }
};

export function useP2PFileTransfer({ socket, username, addToast }) {
  // State for rendering UI
  const [transfers, setTransfers] = useState({});

  // Synchronous ref to prevent stale closure issues in async callbacks
  const transfersRef = useRef({});

  // Local files kept in memory by sender: transferId -> File object
  const filesRef = useRef(new Map());

  // Active PeerConnections and DataChannels: transferId -> { pc, dc, iceQueue, connectTimeout, ... }
  const connectionsRef = useRef(new Map());

  // Set of finalized transfer IDs to strictly prevent duplicate downloads
  const finalizedTransfersRef = useRef(new Set());

  // Track created ObjectURLs so completed blobs can be freed on cancel or unmount
  const objectUrlsRef = useRef(new Map());

  const revokeTransferUrl = useCallback((transferId) => {
    const existingUrl = objectUrlsRef.current.get(transferId);
    if (existingUrl) {
      try {
        URL.revokeObjectURL(existingUrl);
      } catch {}
      objectUrlsRef.current.delete(transferId);
    }
  }, []);

  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
      objectUrlsRef.current.clear();
      filesRef.current.clear();
    };
  }, []);

  // Update transfer state both in ref (instant synchronous) and state (for React re-render)
  const updateTransfer = useCallback((transferId, partial) => {
    const existing = transfersRef.current[transferId] || {};
    const updated = { ...existing, ...partial };
    transfersRef.current[transferId] = updated;
    setTransfers((prev) => ({
      ...prev,
      [transferId]: updated
    }));
  }, []);

  // Clean up RTCPeerConnection and DataChannel for a transfer or specific stream
  const cleanupConnection = useCallback((key) => {
    // If key is a base transferId, also cleanup any child streamKeys: `${key}_*`
    const keysToClean = [key];
    for (const k of connectionsRef.current.keys()) {
      if (k.startsWith(`${key}_`)) {
        keysToClean.push(k);
      }
    }

    for (const k of keysToClean) {
      const conn = connectionsRef.current.get(k);
      if (conn) {
        if (conn.fallbackTimer) {
          clearTimeout(conn.fallbackTimer);
          conn.fallbackTimer = null;
        }
        if (conn.connectTimeout) {
          clearTimeout(conn.connectTimeout);
          conn.connectTimeout = null;
        }
        conn.isCanceled = true;
        if (conn.writableStream && !conn.streamClosed) {
          conn.streamClosed = true;
          try {
            conn.writableStream.abort().catch(() => {});
          } catch {}
        }
        try {
          if (conn.dc) {
            conn.dc.onopen = null;
            conn.dc.onmessage = null;
            conn.dc.onerror = null;
            conn.dc.onclose = null;
            conn.dc.onbufferedamountlow = null;
            if (conn.dc.readyState === 'open' || conn.dc.readyState === 'connecting') {
              conn.dc.close();
            }
          }
          if (conn.pc) {
            conn.pc.onicecandidate = null;
            conn.pc.ondatachannel = null;
            conn.pc.oniceconnectionstatechange = null;
            conn.pc.onconnectionstatechange = null;
            conn.pc.close();
          }
        } catch (err) {
          console.warn('[P2P] Cleanup warning:', err);
        }
        connectionsRef.current.delete(k);
      }
    }
  }, []);

  // ----------------------------------------------------
  // SENDER: Start a P2P File Transfer Offer
  // ----------------------------------------------------
  const startFileTransfer = useCallback(
    async ({ roomId, file, targetSocketId = null, targetUsername = null, scope = 'room', singleUse = false }) => {
      if (!socket || !socket.connected) {
        throw new Error('You are not connected to the chat server.');
      }

      if (!file) {
        throw new Error('No file selected.');
      }

      // Enforce 1 GB limit strictly
      if (file.size > MAX_FILE_SIZE) {
        throw new Error(
          `File size exceeds 1 GB limit! Selected file is ${(file.size / (1024 * 1024 * 1024)).toFixed(2)} GB.`
        );
      }

      if (file.size === 0) {
        throw new Error('Cannot send empty files (0 bytes).');
      }

      const transferId = `p2p-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

      // Retain the File object for streaming slices
      filesRef.current.set(transferId, file);

      const fileMeta = {
        id: transferId,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        lastModified: file.lastModified
      };

      const transferRecord = {
        transferId,
        roomId,
        role: 'sender',
        fileMeta,
        scope,
        singleUse,
        targetUsername,
        sender: {
          socketId: socket.id,
          username
        },
        receiver: targetUsername ? { socketId: targetSocketId, username: targetUsername } : null,
        status: 'pending', // 'pending' | 'connecting' | 'transferring' | 'completed' | 'declined' | 'canceled' | 'failed'
        progress: 0,
        transferredBytes: 0,
        totalBytes: file.size,
        speed: 0,
        etaSeconds: 0,
        timestamp: Date.now()
      };

      updateTransfer(transferId, transferRecord);

      // Emit offer to recipient or room
      socket.emit('file-transfer-offer', {
        roomId,
        targetSocketId,
        targetUsername,
        transferId,
        fileMeta,
        scope,
        singleUse,
        sender: transferRecord.sender
      });

      return transferRecord;
    },
    [socket, username, updateTransfer]
  );

  // ----------------------------------------------------
  // SENDER: Setup DataChannel with Flow Control (Backpressure)
  // ----------------------------------------------------
  const setupSenderDataChannel = useCallback(
    (dc, transferId, file, receiverSocketId, streamKey) => {
      dc.binaryType = 'arraybuffer';
      dc.bufferedAmountLowThreshold = BUFFER_LOW_WATERMARK;

      const startSendingStream = () => {
        console.log(`[P2P Sender] Direct WebRTC DataChannel is OPEN for ${file.name} to receiver ${receiverSocketId}. Initializing stream...`);
        const conn = connectionsRef.current.get(streamKey) || connectionsRef.current.get(transferId);
        if (conn) {
          if (conn.fallbackTimer) {
            clearTimeout(conn.fallbackTimer);
            conn.fallbackTimer = null;
          }
          if (conn.connectTimeout) {
            clearTimeout(conn.connectTimeout);
            conn.connectTimeout = null;
          }
          conn.usedWebRTC = true;
        }
        updateTransfer(transferId, {
          status: 'transferring',
          transferMode: 'p2p',
          speed: 0,
          transferredBytes: 0
        });

        // Send metadata header first
        try {
          dc.send(
            JSON.stringify({
              type: 'HEADER',
              transferId,
              name: file.name,
              size: file.size,
              fileType: file.type || 'application/octet-stream',
              chunkSize: CHUNK_SIZE,
              totalChunks: Math.ceil(file.size / CHUNK_SIZE)
            })
          );
        } catch (headerErr) {
          console.error('[P2P Sender] Error sending header:', headerErr);
          return;
        }

        let offset = 0;
        let isPaused = false;
        let isPumping = false;
        let lastTime = Date.now();
        let lastBytes = 0;

        // Flow-controlled async chunk streaming loop (avoids per-chunk FileReader allocations)
        const readAndSend = async () => {
          if (isPumping || isPaused || conn?.isCanceled || !dc || dc.readyState !== 'open') {
            return;
          }
          isPumping = true;
          try {
            while (offset < file.size) {
              if (conn?.isCanceled || !dc || dc.readyState !== 'open') return;

              // BACKPRESSURE CHECK: If buffer exceeds high watermark, pause reading!
              if (dc.bufferedAmount > BUFFER_HIGH_WATERMARK) {
                isPaused = true;
                return; // Wait for onbufferedamountlow event
              }

              const slice = file.slice(offset, offset + CHUNK_SIZE);
              let buffer;
              try {
                buffer = await slice.arrayBuffer();
              } catch (readErr) {
                console.error('[P2P Sender] Slice read error:', readErr);
                updateTransfer(transferId, {
                  status: 'failed',
                  errorMessage: 'Failed reading file slice.'
                });
                cleanupConnection(streamKey || transferId);
                return;
              }

              if (conn?.isCanceled || !dc || dc.readyState !== 'open') return;
              dc.send(buffer);
              offset += buffer.byteLength;

              const now = Date.now();
              const elapsed = (now - lastTime) / 1000;
              if (elapsed >= 0.25 || offset >= file.size) {
                const delta = offset - lastBytes;
                const speed = delta / (elapsed || 1);
                const remaining = Math.max(0, file.size - offset);
                const eta = speed > 0 ? Math.ceil(remaining / speed) : 0;
                lastTime = now;
                lastBytes = offset;

                updateTransfer(transferId, {
                  status: offset >= file.size ? 'completed' : 'transferring',
                  transferMode: 'p2p',
                  progress: Math.min(100, Math.round((offset / file.size) * 100)),
                  transferredBytes: offset,
                  speed,
                  etaSeconds: eta
                });
              }

              if (offset >= file.size) {
                // Send EOF signal
                console.log(`[P2P Sender] File "${file.name}" sent completely via P2P DataChannel.`);
                try {
                  dc.send(JSON.stringify({ type: 'EOF', transferId }));
                } catch (e) {}

                updateTransfer(transferId, {
                  status: 'completed',
                  transferMode: 'p2p',
                  progress: 100,
                  transferredBytes: file.size,
                  speed: 0,
                  etaSeconds: 0
                });

                const transfer = transfersRef.current[transferId];
                if (transfer?.singleUse) {
                  filesRef.current.delete(transferId);
                }
                if (conn) {
                  conn.isFinished = true;
                }
                cleanupConnection(streamKey);
                return;
              }
            }
          } catch (sendErr) {
            console.error('[P2P Sender] Send error:', sendErr);
            updateTransfer(transferId, {
              status: 'failed',
              errorMessage: sendErr.message || 'Error transmitting chunk.'
            });
            cleanupConnection(streamKey || transferId);
          } finally {
            isPumping = false;
          }
        };

        // Resume when buffer drains below low watermark
        dc.onbufferedamountlow = () => {
          if (isPaused) {
            isPaused = false;
            readAndSend();
          }
        };

        // Start stream
        readAndSend();
      };

      if (dc.readyState === 'open') {
        startSendingStream();
      } else {
        dc.onopen = startSendingStream;
      }

      dc.onerror = (err) => {
        console.error('[P2P Sender] DataChannel error:', err);
        updateTransfer(transferId, {
          status: 'failed',
          errorMessage: 'WebRTC DataChannel error.'
        });
        cleanupConnection(streamKey || transferId);
      };

      dc.onclose = () => {
        console.log(`[P2P Sender] DataChannel closed for ${receiverSocketId}.`);
      };
    },
    [updateTransfer, cleanupConnection]
  );

  // ----------------------------------------------------
  // Pure WebRTC DataChannel P2P Architecture
  // ZERO SERVER BANDWIDTH: File chunks flow directly between browsers over RTCDataChannel.
  // ----------------------------------------------------

  // ----------------------------------------------------
  // RECEIVER: Accept incoming P2P File Transfer
  // ----------------------------------------------------
  const acceptFileTransfer = useCallback(
    async (transferId, fallbackTransfer = null) => {
      let transfer = transfersRef.current[transferId];
      if (!transfer && fallbackTransfer) {
        transfer = {
          ...fallbackTransfer,
          role: 'receiver',
          status: 'pending'
        };
        transfersRef.current[transferId] = transfer;
      }
      if (!transfer) {
        console.warn('[P2P Receiver] Transfer not found:', transferId);
        return;
      }

      console.log(`[P2P Receiver] Accepting transfer ${transferId} from @${transfer.sender.username}...`);

      if (transfer.status === 'transferring' || transfer.status === 'completed') {
        console.log(`[P2P Receiver] Transfer ${transferId} already transferring or completed.`);
        return;
      }

      // Prompt Save-As stream picker synchronously in click gesture for large files (>= 25 MB)
      let writableStream = null;
      const expectedSize = transfer.fileMeta?.size || 0;
      if (
        expectedSize >= STREAM_SAVE_THRESHOLD_BYTES &&
        typeof window !== 'undefined' &&
        typeof window.showSaveFilePicker === 'function'
      ) {
        try {
          const fileHandle = await window.showSaveFilePicker({
            suggestedName: transfer.fileMeta?.name || 'download'
          });
          writableStream = await fileHandle.createWritable();
        } catch (pickerErr) {
          if (pickerErr?.name === 'AbortError') {
            addToast?.('File save cancelled.', 'info');
            return;
          }
          console.warn('[P2P Receiver] Streaming save fallback to Blob:', pickerErr?.message || pickerErr);
          writableStream = null;
        }
      }

      updateTransfer(transferId, {
        status: 'connecting',
        transferMode: 'p2p',
        errorMessage: null
      });

      const pc = new RTCPeerConnection(P2P_RTC_CONFIGURATION);
      const connState = {
        pc,
        dc: null,
        iceQueue: [],
        receivedChunks: [],
        writableStream,
        writeChain: Promise.resolve(),
        writeFailed: false,
        streamClosed: false,
        receivedBytes: 0,
        lastTime: Date.now(),
        lastBytes: 0,
        connectTimeout: setTimeout(() => {
          const current = transfersRef.current[transferId];
          if (current && current.status === 'connecting') {
            console.warn(`[P2P Receiver] Transfer ${transferId} connection timed out.`);
            updateTransfer(transferId, {
              status: 'failed',
              errorMessage: 'Transfer timed out. No response received from sender.'
            });
            cleanupConnection(transferId);
          }
        }, 60000)
      };
      connectionsRef.current.set(transferId, connState);

      // ICE candidates generated by receiver
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const candidateData = serializeCandidate(event.candidate);
          socket.emit('file-transfer-signal', {
            roomId: transfer.roomId,
            transferId,
            targetSocketId: transfer.sender.socketId,
            signalData: { type: 'candidate', candidate: candidateData }
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        console.log(`[P2P Receiver] ICE connection state: ${pc.iceConnectionState}`);
        // If direct WebRTC fails, do NOT abort here; let the streaming relay deliver the data seamlessly!
      };

      pc.onconnectionstatechange = () => {
        console.log(`[P2P Receiver] PeerConnection state: ${pc.connectionState}`);
        if (pc.connectionState === 'connected') {
          if (connState.connectTimeout) {
            clearTimeout(connState.connectTimeout);
            connState.connectTimeout = null;
          }
        } else if (pc.connectionState === 'failed') {
          updateTransfer(transferId, {
            status: 'failed',
            errorMessage: 'P2P connection failed.'
          });
          cleanupConnection(transferId);
        }
      };

      // Receiver listens for incoming DataChannel
      pc.ondatachannel = (event) => {
        const dc = event.channel;
        connState.dc = dc;
        dc.binaryType = 'arraybuffer';

        let activeMeta = transfer.fileMeta;

        const onDataChannelOpen = () => {
          console.log('[P2P Receiver] DataChannel is OPEN! Receiving incoming file stream...');
          if (connState.connectTimeout) {
            clearTimeout(connState.connectTimeout);
            connState.connectTimeout = null;
          }
          updateTransfer(transferId, { status: 'transferring' });
        };

        if (dc.readyState === 'open') {
          onDataChannelOpen();
        } else {
          dc.onopen = onDataChannelOpen;
        }

        dc.onmessage = (e) => {
          // Control Message (JSON string)
          if (typeof e.data === 'string') {
            try {
              const msg = JSON.parse(e.data);
              if (msg.type === 'HEADER') {
                activeMeta = { ...activeMeta, ...msg };
                updateTransfer(transferId, {
                  status: 'transferring',
                  fileMeta: activeMeta,
                  totalBytes: activeMeta.size
                });
                return;
              } else if (msg.type === 'EOF') {
                finalizeFile(connState.receivedChunks, activeMeta, transferId, connState);
                return;
              }
            } catch (jsonErr) {}
          }

          // Binary Chunk (ArrayBuffer)
          if (e.data instanceof ArrayBuffer) {
            if (connState.writableStream) {
              const chunk = e.data;
              connState.writeChain = connState.writeChain
                .then(() => {
                  if (connState.isCanceled || connState.writeFailed || connState.streamClosed) return;
                  return connState.writableStream.write(chunk);
                })
                .catch((writeErr) => {
                  if (connState.writeFailed || connState.isCanceled) return;
                  connState.writeFailed = true;
                  console.error('[P2P Receiver] Disk stream write error:', writeErr);
                  updateTransfer(transferId, {
                    status: 'failed',
                    errorMessage: 'Failed writing incoming file chunk to disk.'
                  });
                  cleanupConnection(transferId);
                });
            } else {
              connState.receivedChunks.push(e.data);
            }
            connState.receivedBytes += e.data.byteLength;

            const now = Date.now();
            const elapsed = (now - connState.lastTime) / 1000;
            if (elapsed >= 0.25 || connState.receivedBytes >= activeMeta.size) {
              const delta = connState.receivedBytes - connState.lastBytes;
              const speed = delta / (elapsed || 1);
              const remaining = Math.max(0, activeMeta.size - connState.receivedBytes);
              const eta = speed > 0 ? Math.ceil(remaining / speed) : 0;
              connState.lastTime = now;
              connState.lastBytes = connState.receivedBytes;

              updateTransfer(transferId, {
                status: connState.receivedBytes >= activeMeta.size ? 'completed' : 'transferring',
                progress: Math.min(100, Math.round((connState.receivedBytes / activeMeta.size) * 100)),
                transferredBytes: connState.receivedBytes,
                speed,
                etaSeconds: eta
              });
            }

            if (connState.receivedBytes >= activeMeta.size) {
              finalizeFile(connState.receivedChunks, activeMeta, transferId, connState);
            }
          }
        };

        dc.onerror = (err) => {
          console.error('[P2P Receiver] DataChannel error:', err);
          updateTransfer(transferId, {
            status: 'failed',
            errorMessage: 'WebRTC DataChannel connection failed.'
          });
          cleanupConnection(transferId);
        };

        dc.onclose = () => {
          console.log('[P2P Receiver] DataChannel closed.');
        };
      };

      // Notify sender that receiver accepted the offer
      socket.emit('file-transfer-response', {
        roomId: transfer.roomId,
        transferId,
        targetSocketId: transfer.sender.socketId,
        accepted: true,
        receiver: {
          socketId: socket.id,
          username
        }
      });
    },
    [socket, username, updateTransfer, cleanupConnection]
  );

  // Helper to finalize streamed disk file or assemble Blob & trigger download (Idempotent: runs once)
  const finalizeFile = async (chunks, fileMeta, transferId, connState = null) => {
    const isDiskStream = Boolean(connState?.writableStream);
    if (!isDiskStream && (!chunks || chunks.length === 0)) return;
    if (finalizedTransfersRef.current.has(transferId)) {
      console.log(`[P2P Receiver] Transfer ${transferId} already finalized. Ignoring duplicate trigger.`);
      return;
    }
    finalizedTransfersRef.current.add(transferId);

    try {
      if (isDiskStream) {
        await connState.writeChain;
        if (connState.writeFailed || connState.isCanceled) return;
        if (!connState.streamClosed) {
          connState.streamClosed = true;
          await connState.writableStream.close();
        }
        updateTransfer(transferId, {
          status: 'completed',
          progress: 100,
          transferredBytes: fileMeta.size,
          speed: 0,
          etaSeconds: 0
        });
        console.log(`[P2P Receiver] File "${fileMeta.name}" streamed directly to disk.`);
        addToast?.(`P2P File "${fileMeta.name}" saved directly to disk!`, 'success');
      } else {
        const blob = new Blob(chunks, { type: fileMeta.type || 'application/octet-stream' });
        revokeTransferUrl(transferId);
        const downloadUrl = URL.createObjectURL(blob);
        objectUrlsRef.current.set(transferId, downloadUrl);

        updateTransfer(transferId, {
          status: 'completed',
          progress: 100,
          transferredBytes: fileMeta.size,
          speed: 0,
          etaSeconds: 0,
          downloadUrl
        });

        console.log(`[P2P Receiver] File "${fileMeta.name}" successfully reassembled.`);
        addToast?.(`P2P File "${fileMeta.name}" received successfully!`, 'success');

        // Auto trigger download once
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = fileMeta.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      // Notify server of completion (for single-use tracking)
      socket.emit('file-transfer-completed', {
        transferId,
        roomId: fileMeta.roomId
      });

      // Clean up connection after 2 seconds
      setTimeout(() => cleanupConnection(transferId), 2000);
    } catch (err) {
      console.error('[P2P Receiver] Error finalizing file:', err);
      updateTransfer(transferId, {
        status: 'failed',
        errorMessage: isDiskStream ? 'Failed closing file stream on disk.' : 'Failed to reassemble file in memory.'
      });
    }
  };

  // ----------------------------------------------------
  // RECEIVER: Decline incoming P2P File Transfer
  // ----------------------------------------------------
  const declineFileTransfer = useCallback(
    (transferId) => {
      const transfer = transfersRef.current[transferId];
      if (!transfer) return;

      updateTransfer(transferId, {
        status: 'declined',
        errorMessage: 'Transfer declined.'
      });

      socket.emit('file-transfer-response', {
        roomId: transfer.roomId,
        transferId,
        targetSocketId: transfer.sender.socketId,
        accepted: false,
        reason: 'Declined by recipient.',
        receiver: {
          socketId: socket.id,
          username
        }
      });

      cleanupConnection(transferId);
    },
    [socket, username, updateTransfer, cleanupConnection]
  );

  // ----------------------------------------------------
  // CANCEL: Cancel an ongoing or pending transfer
  // ----------------------------------------------------
  const cancelFileTransfer = useCallback(
    (transferId, reason = 'Transfer canceled by user.') => {
      const transfer = transfersRef.current[transferId];
      if (!transfer) return;

      updateTransfer(transferId, {
        status: 'canceled',
        errorMessage: reason
      });

      const peerSocketId =
        transfer.role === 'sender'
          ? transfer.receiver?.socketId
          : transfer.sender?.socketId;

      socket.emit('file-transfer-cancel', {
        roomId: transfer.roomId,
        transferId,
        targetSocketId: peerSocketId || null,
        reason
      });

      filesRef.current.delete(transferId);
      revokeTransferUrl(transferId);
      cleanupConnection(transferId);
    },
    [socket, updateTransfer, cleanupConnection, revokeTransferUrl]
  );

  // ----------------------------------------------------
  // SOCKET EVENT LISTENERS (Signaling Router)
  // Stable listeners without stale closures via transfersRef
  // ----------------------------------------------------
  useEffect(() => {
    if (!socket) return;

    // 1. Incoming File Offer
    const onFileOffer = (payload) => {
      const { transferId, roomId, fileMeta, sender, scope, singleUse, targetUsername } = payload;
      // If we are the sender, ignore our own broadcast
      if (sender.socketId === socket.id) return;

      // If single-use or user-targeted, only display to the intended recipient
      if (
        singleUse &&
        targetUsername &&
        targetUsername.trim().toLowerCase() !== (username || '').trim().toLowerCase()
      ) {
        return;
      }

      const record = {
        transferId,
        roomId,
        role: 'receiver',
        fileMeta,
        sender,
        receiver: { socketId: socket.id, username },
        status: 'pending',
        scope: scope || 'room',
        singleUse: Boolean(singleUse),
        targetUsername: targetUsername || null,
        progress: 0,
        transferredBytes: 0,
        totalBytes: fileMeta.size,
        speed: 0,
        etaSeconds: 0,
        timestamp: payload.timestamp || Date.now()
      };

      transfersRef.current[transferId] = record;
      setTransfers((prev) => ({
        ...prev,
        [transferId]: record
      }));

      addToast?.(`@${sender.username} offered a file: ${fileMeta.name}`, 'info');
    };

    // 2. Incoming File Response (from Receiver to Sender)
    const onFileResponse = async (payload) => {
      const { transferId, accepted, reason, receiver, scope, singleUse } = payload;
      const transfer = transfersRef.current[transferId];
      const localFile = filesRef.current.get(transferId);

      if (!accepted) {
        const isSingle = transfer?.singleUse || singleUse;
        if (isSingle) {
          updateTransfer(transferId, {
            status: 'declined',
            errorMessage: reason || 'Transfer declined by recipient.'
          });
          filesRef.current.delete(transferId);
          cleanupConnection(transferId);
        }
        addToast?.(`@${receiver?.username || 'User'} declined the file transfer.`, 'warning');
        return;
      }

      if (!localFile) {
        console.error('[P2P Sender] Local file not found in memory:', transferId);
        return;
      }

      console.log(`[P2P Sender] Receiver @${receiver.username} (${receiver.socketId}) accepted! Establishing direct P2P DataChannel...`);
      addToast?.(`@${receiver.username} started downloading ${localFile.name}.`, 'info');

      updateTransfer(transferId, {
        status: 'connecting',
        transferMode: 'p2p',
        receiver
      });

      const streamKey = `${transferId}_${receiver.socketId}`;
      const pc = new RTCPeerConnection(P2P_RTC_CONFIGURATION);
      const connState = {
        pc,
        dc: null,
        iceQueue: [],
        receiverSocketId: receiver.socketId,
        connectTimeout: setTimeout(() => {
          const current = transfersRef.current[transferId];
          if (current && current.status === 'connecting') {
            console.warn(`[P2P Sender] Transfer ${transferId} connection timed out with ${receiver.socketId}.`);
            updateTransfer(transferId, {
              status: 'failed',
              errorMessage: 'Connection timed out. Direct P2P path could not be established.'
            });
            cleanupConnection(streamKey);
          }
        }, 30000)
      };
      connectionsRef.current.set(streamKey, connState);

      pc.onicecandidate = (event) => {
        if (event.candidate && socket) {
          const candidateData = serializeCandidate(event.candidate);
          socket.emit('file-transfer-signal', {
            roomId: transfer?.roomId || payload.roomId,
            transferId,
            targetSocketId: receiver.socketId,
            signalData: { type: 'candidate', candidate: candidateData }
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        console.log(`[P2P Sender] ICE connection state with ${receiver.socketId}: ${pc.iceConnectionState}`);
        if (pc.iceConnectionState === 'failed') {
          updateTransfer(transferId, {
            status: 'failed',
            errorMessage: 'Direct P2P ICE connection failed.'
          });
          cleanupConnection(streamKey);
        }
      };

      pc.onconnectionstatechange = () => {
        console.log(`[P2P Sender] PeerConnection state with ${receiver.socketId}: ${pc.connectionState}`);
        if (pc.connectionState === 'connected') {
          if (connState.connectTimeout) {
            clearTimeout(connState.connectTimeout);
            connState.connectTimeout = null;
          }
        } else if (pc.connectionState === 'failed') {
          updateTransfer(transferId, {
            status: 'failed',
            errorMessage: 'P2P PeerConnection failed.'
          });
          cleanupConnection(streamKey);
        }
      };

      // Create DataChannel on Sender
      const dc = pc.createDataChannel(`p2p-dc-${transferId}`, { ordered: true });
      connState.dc = dc;
      setupSenderDataChannel(dc, transferId, localFile, receiver.socketId, streamKey);

      // Create Offer SDP
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        socket.emit('file-transfer-signal', {
          roomId: transfer?.roomId || payload.roomId,
          transferId,
          targetSocketId: receiver.socketId,
          signalData: { type: 'offer', sdp: offer.sdp }
        });
      } catch (err) {
        console.error('[P2P Sender] Failed creating offer:', err);
        updateTransfer(transferId, {
          status: 'failed',
          errorMessage: 'Failed to negotiate direct WebRTC connection.'
        });
        cleanupConnection(streamKey);
      }
    };

    // 3. WebRTC Signaling (Offer / Answer / ICE Candidate)
    const onFileSignal = async (payload) => {
      const { transferId, senderSocketId, signalData } = payload;
      const streamKey = `${transferId}_${senderSocketId}`;
      const conn = connectionsRef.current.get(streamKey) || connectionsRef.current.get(transferId);
      if (!conn || !conn.pc) {
        console.warn(`[P2P Signal] Connection not found for transfer ${transferId} (streamKey: ${streamKey})`);
        return;
      }

      const pc = conn.pc;

      try {
        if (signalData.type === 'offer') {
          console.log(`[P2P Receiver] Received SDP offer for ${transferId} from ${senderSocketId}. Setting remote description...`);
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: signalData.sdp }));

          // Flush any buffered ICE candidates safely
          if (conn.iceQueue && conn.iceQueue.length) {
            for (const cand of conn.iceQueue) {
              await addCandidateSafely(pc, cand);
            }
            conn.iceQueue = [];
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          socket.emit('file-transfer-signal', {
            roomId: payload.roomId,
            transferId,
            targetSocketId: senderSocketId,
            signalData: { type: 'answer', sdp: answer.sdp }
          });
        } else if (signalData.type === 'answer') {
          console.log(`[P2P Sender] Received SDP answer for ${transferId} from ${senderSocketId}. Setting remote description...`);
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: signalData.sdp }));

          // Flush any buffered ICE candidates safely
          if (conn.iceQueue && conn.iceQueue.length) {
            for (const cand of conn.iceQueue) {
              await addCandidateSafely(pc, cand);
            }
            conn.iceQueue = [];
          }
        } else if (signalData.type === 'candidate' && signalData.candidate) {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await addCandidateSafely(pc, signalData.candidate);
          } else {
            conn.iceQueue = conn.iceQueue || [];
            conn.iceQueue.push(signalData.candidate);
          }
        }
      } catch (signalErr) {
        console.error('[P2P Signal] Error processing signal:', signalErr);
      }
    };

    // 4. File Transfer Canceled
    const onFileCancel = (payload) => {
      const { transferId, reason } = payload;
      updateTransfer(transferId, {
        status: 'canceled',
        errorMessage: reason || 'Transfer canceled by peer.'
      });
      filesRef.current.delete(transferId);
      cleanupConnection(transferId);
      addToast?.('P2P file transfer was canceled.', 'warning');
    };

    const onFileExpired = ({ transferId }) => {
      console.log(`[P2P Transfer] Transfer ${transferId} has expired/consumed.`);
      updateTransfer(transferId, {
        status: 'completed',
        isExpired: true,
        errorMessage: 'This single-use file transfer was downloaded and expired.'
      });
    };

    socket.on('file-transfer-offer', onFileOffer);
    socket.on('file-transfer-response', onFileResponse);
    socket.on('file-transfer-signal', onFileSignal);
    socket.on('file-transfer-cancel', onFileCancel);
    socket.on('file-transfer-expired', onFileExpired);

    return () => {
      socket.off('file-transfer-offer', onFileOffer);
      socket.off('file-transfer-response', onFileResponse);
      socket.off('file-transfer-signal', onFileSignal);
      socket.off('file-transfer-cancel', onFileCancel);
      socket.off('file-transfer-expired', onFileExpired);
    };
  }, [socket, username, updateTransfer, cleanupConnection, setupSenderDataChannel, addToast]);

  return {
    transfers,
    startFileTransfer,
    acceptFileTransfer,
    declineFileTransfer,
    cancelFileTransfer
  };
}
