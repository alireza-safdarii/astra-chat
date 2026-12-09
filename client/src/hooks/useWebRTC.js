import { useState, useRef, useEffect, useCallback } from 'react';
import {
  RTC_CONFIGURATION,
  DEFAULT_MEDIA_CONSTRAINTS,
  getMediaDevices,
  safeGetUserMedia,
  safeGetDisplayMedia
} from '../webrtc/webrtcConfig';
import { getRoomKey, deriveMediaFrameKeyBytes } from '../crypto/cryptoManager';
import {
  isEncodedTransformSupported,
  createMediaE2EEController,
  setupSenderTransform,
  setupReceiverTransform
} from '../webrtc/e2eeMediaTransform';

export function useWebRTC(socket, emitWithAck) {
  const [isInCall, setIsInCall] = useState(false);
  const [callRoomId, setCallRoomId] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remotePeers, setRemotePeers] = useState({}); // { [socketId]: { socketId, username, stream, isSpeaking, isMuted, isVideoOn, isScreenSharing } }
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOn, setIsVideoOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isSpeakingSelf, setIsSpeakingSelf] = useState(false);
  const [isMediaE2EEActive, setIsMediaE2EEActive] = useState(false);
  const [devices, setDevices] = useState({ audioInputs: [], videoInputs: [] });
  const [selectedAudioDevice, setSelectedAudioDevice] = useState('');
  const [selectedVideoDevice, setSelectedVideoDevice] = useState('');
  const [callDuration, setCallDuration] = useState(0);

  // References to eliminate closure races & state sync delays
  const isInCallRef = useRef(false);
  const callRoomIdRef = useRef(null);
  const remotePeersRef = useRef({});
  const peerConnectionsRef = useRef(new Map()); // socketId -> RTCPeerConnection
  const mediaControllersRef = useRef(new Map()); // socketId -> ChaCha20 frame transform controller
  const peerStatesRef = useRef(new Map()); // socketId -> { makingOffer, ignoreOffer, isPolite }
  const pendingCandidatesRef = useRef(new Map()); // socketId -> candidate[]
  const remoteStreamsRef = useRef(new Map()); // socketId -> MediaStream
  const audioMonitorsRef = useRef(new Map()); // socketId -> { stop }
  const localStreamRef = useRef(null);
  const screenTrackRef = useRef(null);
  const originalVideoTrackRef = useRef(null);
  const selfAudioMonitorRef = useRef(null);
  const timerIntervalRef = useRef(null);
  const isVideoOnRef = useRef(false);
  const isScreenSharingRef = useRef(false);
  const isMutedRef = useRef(false);

  useEffect(() => {
    isInCallRef.current = isInCall;
  }, [isInCall]);

  useEffect(() => {
    remotePeersRef.current = remotePeers;
  }, [remotePeers]);

  useEffect(() => {
    isVideoOnRef.current = isVideoOn;
  }, [isVideoOn]);

  useEffect(() => {
    isScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // Shared AudioContext + single polling loop across all call speaking monitors
  const sharedAudioCtxRef = useRef(null);
  const sharedMonitorEntriesRef = useRef(new Set());
  const sharedMonitorTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (sharedMonitorTimerRef.current) {
        clearInterval(sharedMonitorTimerRef.current);
        sharedMonitorTimerRef.current = null;
      }
      for (const item of sharedMonitorEntriesRef.current) {
        try {
          item.source.disconnect();
          item.analyser.disconnect();
        } catch {}
      }
      sharedMonitorEntriesRef.current.clear();
      if (sharedAudioCtxRef.current && sharedAudioCtxRef.current.state !== 'closed') {
        sharedAudioCtxRef.current.close().catch(() => {});
        sharedAudioCtxRef.current = null;
      }
    };
  }, []);

  // Update available devices
  const refreshDevices = useCallback(async () => {
    const devs = await getMediaDevices();
    setDevices(devs);
    if (devs.audioInputs.length > 0) {
      setSelectedAudioDevice((prev) => prev || devs.audioInputs[0].deviceId);
    }
    if (devs.videoInputs.length > 0) {
      setSelectedVideoDevice((prev) => prev || devs.videoInputs[0].deviceId);
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
      };
    }
  }, [refreshDevices]);

  // Duration timer
  useEffect(() => {
    if (isInCall) {
      setCallDuration(0);
      timerIntervalRef.current = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      setCallDuration(0);
    }
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [isInCall]);

  // Speaking detection for a stream (shares one AudioContext and one interval across all peers)
  const setupAudioMonitoring = useCallback((stream, onSpeakingChange) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx || !stream.getAudioTracks().length) return null;

      let audioCtx = sharedAudioCtxRef.current;
      if (!audioCtx || audioCtx.state === 'closed') {
        audioCtx = new AudioCtx();
        sharedAudioCtxRef.current = audioCtx;
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;

      const source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      const entry = {
        analyser,
        source,
        dataArray: new Uint8Array(analyser.frequencyBinCount),
        isCurrentlySpeaking: false,
        onSpeakingChange
      };
      sharedMonitorEntriesRef.current.add(entry);

      if (!sharedMonitorTimerRef.current) {
        sharedMonitorTimerRef.current = setInterval(() => {
          const ctx = sharedAudioCtxRef.current;
          if (!ctx || ctx.state === 'closed') return;
          for (const item of sharedMonitorEntriesRef.current) {
            item.analyser.getByteFrequencyData(item.dataArray);
            let sum = 0;
            for (let i = 0; i < item.dataArray.length; i++) {
              sum += item.dataArray[i];
            }
            const speaking = sum / item.dataArray.length > 18;
            if (speaking !== item.isCurrentlySpeaking) {
              item.isCurrentlySpeaking = speaking;
              item.onSpeakingChange(speaking);
            }
          }
        }, 120);
      }

      return {
        stop: () => {
          sharedMonitorEntriesRef.current.delete(entry);
          try {
            source.disconnect();
            analyser.disconnect();
          } catch (e) {}
          if (sharedMonitorEntriesRef.current.size === 0) {
            if (sharedMonitorTimerRef.current) {
              clearInterval(sharedMonitorTimerRef.current);
              sharedMonitorTimerRef.current = null;
            }
            const ctx = sharedAudioCtxRef.current;
            sharedAudioCtxRef.current = null;
            if (ctx && ctx.state !== 'closed') {
              ctx.close().catch(() => {});
            }
          }
        }
      };
    } catch (err) {
      return null;
    }
  }, []);

  /**
   * Apply any ICE candidates that were queued while remoteDescription was setting
   */
  const applyPendingIceCandidates = async (peerSocketId, pc) => {
    const queue = pendingCandidatesRef.current.get(peerSocketId) || [];
    if (!queue.length) return;

    for (const cand of queue) {
      if (!cand) continue;
      try {
        await pc.addIceCandidate(cand);
      } catch (err) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch (e2) {
          console.warn(`Could not add queued ICE candidate for peer ${peerSocketId}:`, e2);
        }
      }
    }
    pendingCandidatesRef.current.set(peerSocketId, []);
  };

  /**
   * Helper to find the video sender on an RTCPeerConnection reliably using W3C Transceivers
   */
  const getVideoSender = (pc) => {
    if (!pc) return null;
    if (typeof pc.getTransceivers === 'function') {
      const transceivers = pc.getTransceivers();
      const videoTransceiver = transceivers.find(
        (t) =>
          (t.sender && t.sender.track && t.sender.track.kind === 'video') ||
          (t.receiver && t.receiver.track && t.receiver.track.kind === 'video')
      );
      if (videoTransceiver && videoTransceiver.sender) {
        if (videoTransceiver.direction === 'recvonly') {
          videoTransceiver.direction = 'sendrecv';
        }
        return videoTransceiver.sender;
      }
    }
    const senders = pc.getSenders();
    return (
      senders.find((s) => s.track && s.track.kind === 'video') ||
      senders.find((s) => !s.track) ||
      null
    );
  };

  /**
   * Create an RTCPeerConnection for a specific remote peer with Perfect Negotiation
   */
  const createPeerConnection = useCallback(
    (peerSocketId, peerUsername, roomId) => {
      if (peerConnectionsRef.current.has(peerSocketId)) {
        const existingPc = peerConnectionsRef.current.get(peerSocketId);
        if (localStreamRef.current) {
          const senders = existingPc.getSenders();
          localStreamRef.current.getTracks().forEach((track) => {
            const hasSender = senders.some((s) => s.track && s.track.id === track.id);
            if (!hasSender) {
              try {
                existingPc.addTrack(track, localStreamRef.current);
              } catch (e) {}
            }
          });
        }
        return existingPc;
      }

      // Deterministic politeness by socket ID comparison
      const isPolite = socket && socket.id ? socket.id.localeCompare(peerSocketId) > 0 : false;
      peerStatesRef.current.set(peerSocketId, {
        makingOffer: false,
        ignoreOffer: false,
        isPolite
      });

      const supportsEncoded = isEncodedTransformSupported();
      const rtcConfig = supportsEncoded
        ? { ...RTC_CONFIGURATION, encodedInsertableStreams: true }
        : RTC_CONFIGURATION;

      const pc = new RTCPeerConnection(rtcConfig);
      peerConnectionsRef.current.set(peerSocketId, pc);

      const mediaCtrl = createMediaE2EEController();
      mediaControllersRef.current.set(peerSocketId, mediaCtrl);
      const rKey = getRoomKey(roomId);
      if (rKey) {
        deriveMediaFrameKeyBytes(rKey)
          .then((keyBytes) => {
            if (keyBytes) {
              mediaCtrl.keyBytes = keyBytes;
            }
          })
          .catch(() => {});
      }

      // Add local audio track
      if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current);
        });
      } else {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
      }

      // ALWAYS add or reserve a video transceiver up front
      // This allows turning on camera or sharing screen instantly with replaceTrack without renegotiation!
      if (localStreamRef.current && localStreamRef.current.getVideoTracks().length > 0) {
        localStreamRef.current.getVideoTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current);
        });
      } else {
        pc.addTransceiver('video', { direction: 'sendrecv' });
      }

      if (supportsEncoded) {
        try {
          pc.getSenders().forEach((sender) => {
            setupSenderTransform(sender, mediaCtrl, sender.track?.kind || 'audio');
          });
        } catch (e) {}
      }

      // Emit ICE Candidates to remote peer via socket
      pc.onicecandidate = (event) => {
        if (event.candidate && socket) {
          socket.emit('call-signal', {
            roomId,
            targetSocketId: peerSocketId,
            signalData: {
              type: 'candidate',
              candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate
            }
          });
        }
      };

      // Handle remote tracks received
      pc.ontrack = (event) => {
        console.log(`[WebRTC] ontrack (${event.track.kind}) from ${peerSocketId}`);

        if (isEncodedTransformSupported() && event.receiver) {
          const ctrl = mediaControllersRef.current.get(peerSocketId);
          if (ctrl) {
            setupReceiverTransform(event.receiver, ctrl, event.track.kind);
          }
        }

        let peerStream = remoteStreamsRef.current.get(peerSocketId);
        if (!peerStream) {
          peerStream = new MediaStream();
        }

        // Replace any existing track of the same kind to prevent stale frozen frames
        peerStream.getTracks().forEach((t) => {
          if (t.kind === event.track.kind && t.id !== event.track.id) {
            peerStream.removeTrack(t);
          }
        });

        if (!peerStream.getTracks().some((t) => t.id === event.track.id)) {
          peerStream.addTrack(event.track);
        }

        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((track) => {
            if (!peerStream.getTracks().some((t) => t.id === track.id)) {
              peerStream.addTrack(track);
            }
          });
        }

        const freshStream = new MediaStream(peerStream.getTracks());
        remoteStreamsRef.current.set(peerSocketId, freshStream);

        const updatePeerVideoState = () => {
          const curr = remoteStreamsRef.current.get(peerSocketId) || peerStream;
          const fresh = new MediaStream(curr.getTracks());
          remoteStreamsRef.current.set(peerSocketId, fresh);
          const vTracks = fresh.getVideoTracks();
          const hasVideo = vTracks.length > 0 && vTracks.some((t) => t.enabled && !t.muted);

          setRemotePeers((prev) => {
            const existing = prev[peerSocketId] || {
              socketId: peerSocketId,
              username: peerUsername || remotePeersRef.current[peerSocketId]?.username || 'User'
            };
            return {
              ...prev,
              [peerSocketId]: {
                ...existing,
                socketId: peerSocketId,
                username: peerUsername || existing.username || 'User',
                stream: fresh,
                isVideoOn: hasVideo || Boolean(existing.isVideoOn),
                isScreenSharing: Boolean(existing.isScreenSharing)
              }
            };
          });
        };

        event.track.onmute = updatePeerVideoState;
        event.track.onunmute = updatePeerVideoState;
        event.track.onended = updatePeerVideoState;

        const vTracks = freshStream.getVideoTracks();
        const hasVideo = vTracks.length > 0 && vTracks.some((t) => t.enabled && !t.muted);
        const resolvedUsername = peerUsername || remotePeersRef.current[peerSocketId]?.username || 'User';

        setRemotePeers((prev) => {
          const existing = prev[peerSocketId] || {};
          return {
            ...prev,
            [peerSocketId]: {
              ...existing,
              socketId: peerSocketId,
              username: resolvedUsername,
              stream: freshStream,
              trackCount: freshStream.getTracks().length,
              isSpeaking: existing.isSpeaking || false,
              isMuted: existing.isMuted || false,
              isVideoOn: hasVideo || Boolean(existing.isVideoOn),
              isScreenSharing: Boolean(existing.isScreenSharing)
            }
          };
        });

        // Monitor remote audio for speaking indicator
        if (event.track.kind === 'audio' || peerStream.getAudioTracks().length > 0) {
          if (audioMonitorsRef.current.has(peerSocketId)) {
            try {
              audioMonitorsRef.current.get(peerSocketId).stop();
            } catch (e) {}
          }
          const monitor = setupAudioMonitoring(peerStream, (speaking) => {
            setRemotePeers((prev) => {
              if (!prev[peerSocketId]) return prev;
              return {
                ...prev,
                [peerSocketId]: {
                  ...prev[peerSocketId],
                  isSpeaking: speaking
                }
              };
            });
          });
          if (monitor) {
            audioMonitorsRef.current.set(peerSocketId, monitor);
          }
        }
      };

      pc.oniceconnectionstatechange = () => {
        console.log(`[WebRTC] ICE state with ${peerSocketId}:`, pc.iceConnectionState);
        if (pc.iceConnectionState === 'failed') {
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
        }
      };

      pc.onconnectionstatechange = () => {
        console.log(`[WebRTC] Conn state with ${peerSocketId}:`, pc.connectionState);
        if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed'
        ) {
          removePeer(peerSocketId);
        }
      };

      return pc;
    },
    [socket]
  );

  /**
   * Explicitly create and send an initial offer to a target peer
   */
  const createAndSendOffer = useCallback(
    async (targetSocketId, roomId) => {
      const pc = peerConnectionsRef.current.get(targetSocketId);
      if (!pc) return;

      try {
        const peerState = peerStatesRef.current.get(targetSocketId);
        if (peerState) peerState.makingOffer = true;

        if (pc.signalingState === 'stable') {
          const offer = await pc.createOffer();
          if (pc.signalingState === 'stable') {
            await pc.setLocalDescription(offer);
            socket?.emit('call-signal', {
              roomId,
              targetSocketId,
              signalData: {
                type: 'offer',
                sdp: pc.localDescription.sdp,
                mediaE2EE: isEncodedTransformSupported()
              }
            });
          }
        }
      } catch (err) {
        console.error(`[WebRTC] Error creating offer to ${targetSocketId}:`, err);
      } finally {
        const peerState = peerStatesRef.current.get(targetSocketId);
        if (peerState) peerState.makingOffer = false;
      }
    },
    [socket]
  );

  /**
   * Deterministically set up peer connection between two peers without negotiation loops
   */
  const setupPeerMesh = useCallback(
    async (peerSocketId, peerUsername, roomId) => {
      if (!peerSocketId || peerSocketId === socket?.id) return;

      const pc = createPeerConnection(peerSocketId, peerUsername, roomId);
      const shouldInitiate = socket?.id ? socket.id.localeCompare(peerSocketId) > 0 : false;

      if (shouldInitiate && pc.signalingState === 'stable') {
        console.log(`[WebRTC] Deterministic initiator: ${socket.id} -> ${peerSocketId}`);
        await createAndSendOffer(peerSocketId, roomId);
      } else {
        console.log(`[WebRTC] Deterministic answerer: ${socket.id} awaiting offer from ${peerSocketId}`);
      }
    },
    [socket, createPeerConnection, createAndSendOffer]
  );

  const removePeer = useCallback((peerSocketId) => {
    const pc = peerConnectionsRef.current.get(peerSocketId);
    if (pc) {
      pc.close();
      peerConnectionsRef.current.delete(peerSocketId);
    }
    peerStatesRef.current.delete(peerSocketId);
    if (audioMonitorsRef.current.has(peerSocketId)) {
      try {
        audioMonitorsRef.current.get(peerSocketId).stop();
      } catch (e) {}
      audioMonitorsRef.current.delete(peerSocketId);
    }
    pendingCandidatesRef.current.delete(peerSocketId);
    remoteStreamsRef.current.delete(peerSocketId);
    mediaControllersRef.current.delete(peerSocketId);
    const anyMediaE2EE = Array.from(mediaControllersRef.current.values()).some((c) => c.encryptEnabled && c.keyBytes);
    setIsMediaE2EEActive(anyMediaE2EE);

    setRemotePeers((prev) => {
      const copy = { ...prev };
      delete copy[peerSocketId];
      return copy;
    });
  }, []);

  /**
   * Start or Join Call in Room
   */
  const startOrJoinCall = useCallback(
    async ({ roomId, isVideo = false, username }) => {
      try {
        // Stop any stale tracks if user clicked twice
        if (localStreamRef.current) {
          try {
            localStreamRef.current.getTracks().forEach((t) => t.stop());
          } catch (e) {}
          localStreamRef.current = null;
        }

        callRoomIdRef.current = roomId;
        isInCallRef.current = true;

        // Acquire local media stream
        const constraints = {
          audio: selectedAudioDevice
            ? { deviceId: { exact: selectedAudioDevice }, ...DEFAULT_MEDIA_CONSTRAINTS.audio }
            : DEFAULT_MEDIA_CONSTRAINTS.audio,
          video: isVideo
            ? selectedVideoDevice
              ? { deviceId: { exact: selectedVideoDevice }, ...DEFAULT_MEDIA_CONSTRAINTS.video }
              : DEFAULT_MEDIA_CONSTRAINTS.video
            : false
        };

        const stream = await safeGetUserMedia(constraints);

        // Guard: if user left/cancelled while awaiting mic permission
        if (!isInCallRef.current || callRoomIdRef.current !== roomId) {
          stream.getTracks().forEach((t) => t.stop());
          return null;
        }

        localStreamRef.current = stream;
        setLocalStream(stream);
        setIsVideoOn(Boolean(isVideo));
        setIsMuted(false);
        setIsInCall(true);
        setCallRoomId(roomId);

        // Local speaking detection
        if (selfAudioMonitorRef.current) {
          try {
            selfAudioMonitorRef.current.stop();
          } catch (e) {}
        }
        selfAudioMonitorRef.current = setupAudioMonitoring(stream, (speaking) => {
          setIsSpeakingSelf(speaking);
        });

        // Join call on server
        const res = await emitWithAck('join-call', { roomId, isVideo: Boolean(isVideo) });

        // Guard: if user hung up while join-call signaling was in-flight
        if (!isInCallRef.current || callRoomIdRef.current !== roomId) {
          stream.getTracks().forEach((t) => t.stop());
          emitWithAck('leave-call', { roomId }).catch(() => {});
          return null;
        }

        // Connect to any existing participants concurrently via P2P Mesh
        if (res && res.existingParticipants && res.existingParticipants.length > 0) {
          await Promise.allSettled(
            res.existingParticipants.map((existingPeer) =>
              setupPeerMesh(existingPeer.socketId, existingPeer.username, roomId)
            )
          );
        }

        return res;
      } catch (err) {
        console.error('Failed to start/join call:', err);
        leaveCall();
        throw err;
      }
    },
    [emitWithAck, selectedAudioDevice, selectedVideoDevice, setupPeerMesh, socket]
  );

  /**
   * Leave Call
   */
  const leaveCall = useCallback(() => {
    const targetRoomId = callRoomIdRef.current || callRoomId;
    const wasInCall = isInCallRef.current;

    callRoomIdRef.current = null;
    isInCallRef.current = false;

    setLocalStream(null);
    setRemotePeers({});
    setIsInCall(false);
    setCallRoomId(null);
    setIsMuted(false);
    setIsVideoOn(false);
    setIsScreenSharing(false);
    setIsSpeakingSelf(false);

    if (targetRoomId && (wasInCall || socket)) {
      if (typeof emitWithAck === 'function') {
        emitWithAck('leave-call', { roomId: targetRoomId }).catch(() => {
          try {
            socket?.emit?.('leave-call', { roomId: targetRoomId });
          } catch (e) {}
        });
      } else if (socket) {
        try {
          socket.emit('leave-call', { roomId: targetRoomId });
        } catch (e) {}
      }
    }

    // Stop all local media tracks safely
    try {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          try { track.stop(); } catch (e) {}
        });
        localStreamRef.current = null;
      }
    } catch (e) {}
    try {
      if (screenTrackRef.current) {
        screenTrackRef.current.stop();
        screenTrackRef.current = null;
      }
    } catch (e) {}
    try {
      if (originalVideoTrackRef.current) {
        originalVideoTrackRef.current.stop();
        originalVideoTrackRef.current = null;
      }
    } catch (e) {}
    try {
      if (selfAudioMonitorRef.current) {
        selfAudioMonitorRef.current.stop();
        selfAudioMonitorRef.current = null;
      }
    } catch (e) {}

    // Stop all remote audio monitors
    audioMonitorsRef.current.forEach((monitor) => {
      try {
        monitor.stop();
      } catch (e) {}
    });
    audioMonitorsRef.current.clear();

    // Close all peer connections
    peerConnectionsRef.current.forEach((pc) => {
      try { pc.close(); } catch (e) {}
    });
    peerConnectionsRef.current.clear();
    mediaControllersRef.current.clear();
    setIsMediaE2EEActive(false);
    peerStatesRef.current.clear();
    pendingCandidatesRef.current.clear();
    remoteStreamsRef.current.clear();
  }, [callRoomId, socket, emitWithAck]);

  /**
   * Toggle Audio Mute
   */
  const toggleAudio = useCallback(
    (forceState) => {
      if (!localStreamRef.current) return;
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (!audioTrack) return;

      const newMuted = typeof forceState === 'boolean' ? forceState : !isMuted;
      audioTrack.enabled = !newMuted;
      setIsMuted(newMuted);

      const targetRoomId = callRoomIdRef.current || callRoomId;
      if (targetRoomId && socket) {
        socket.emit('update-call-media-state', {
          roomId: targetRoomId,
          mediaState: { isMuted: newMuted }
        });
      }
    },
    [isMuted, callRoomId, socket]
  );

  /**
   * Helper to push updated video / screen track to all peers and trigger renegotiation
   */
  const pushVideoTrackToPeers = async (trackToSend) => {
    const targetRoomId = callRoomIdRef.current || callRoomId;

    for (const [peerSocketId, pc] of peerConnectionsRef.current.entries()) {
      try {
        let videoTransceiver = null;
        if (typeof pc.getTransceivers === 'function') {
          videoTransceiver = pc.getTransceivers().find(
            (t) =>
              (t.receiver && t.receiver.track && t.receiver.track.kind === 'video') ||
              (t.sender && t.sender.track && t.sender.track.kind === 'video')
          );
        }

        if (videoTransceiver) {
          videoTransceiver.direction = trackToSend ? 'sendrecv' : 'recvonly';
          await videoTransceiver.sender.replaceTrack(trackToSend || null);
        } else if (trackToSend) {
          pc.addTrack(trackToSend, localStreamRef.current);
        }

        // Trigger renegotiation so the remote peer's SDP switches video to active sendrecv
        if (pc.signalingState === 'stable') {
          const peerState = peerStatesRef.current.get(peerSocketId);
          try {
            if (peerState) peerState.makingOffer = true;
            const offer = await pc.createOffer();
            if (pc.signalingState === 'stable') {
              await pc.setLocalDescription(offer);
              socket?.emit('call-signal', {
                roomId: targetRoomId,
                targetSocketId: peerSocketId,
                signalData: {
                  type: 'offer',
                  sdp: pc.localDescription.sdp,
                  mediaE2EE: isEncodedTransformSupported()
                }
              });
            }
          } finally {
            if (peerState) peerState.makingOffer = false;
          }
        }
      } catch (err) {
        console.warn(`[WebRTC] Track switch renegotiation notice with ${peerSocketId}:`, err);
      }
    }
  };

  /**
   * Toggle Video Camera (voice to video transition with SDP renegotiation)
   */
  const toggleVideo = useCallback(
    async (forceState) => {
      if (!isInCall || !localStreamRef.current) return;
      const shouldEnable = typeof forceState === 'boolean' ? forceState : !isVideoOnRef.current;

      try {
        if (shouldEnable) {
          let videoTrack = localStreamRef.current.getVideoTracks()[0];
          if (!videoTrack || videoTrack.readyState === 'ended') {
            const videoStream = await safeGetUserMedia({
              video: selectedVideoDevice ? { deviceId: { exact: selectedVideoDevice } } : true
            });
            videoTrack = videoStream.getVideoTracks()[0];
            localStreamRef.current.getVideoTracks().forEach((t) => {
              localStreamRef.current.removeTrack(t);
            });
            localStreamRef.current.addTrack(videoTrack);
          } else {
            videoTrack.enabled = true;
          }

          const updatedStream = new MediaStream(localStreamRef.current.getTracks());
          localStreamRef.current = updatedStream;
          setLocalStream(updatedStream);

          if (!isScreenSharingRef.current) {
            await pushVideoTrackToPeers(videoTrack);
          }

          isVideoOnRef.current = true;
          setIsVideoOn(true);
        } else {
          const videoTrack = localStreamRef.current.getVideoTracks()[0];
          if (videoTrack) {
            videoTrack.stop();
            localStreamRef.current.removeTrack(videoTrack);
          }

          const updatedStream = new MediaStream(localStreamRef.current.getTracks());
          localStreamRef.current = updatedStream;
          setLocalStream(updatedStream);

          if (!isScreenSharingRef.current) {
            await pushVideoTrackToPeers(null);
          }

          isVideoOnRef.current = false;
          setIsVideoOn(false);
        }

        const targetRoomId = callRoomIdRef.current || callRoomId;
        if (targetRoomId && socket) {
          socket.emit('update-call-media-state', {
            roomId: targetRoomId,
            mediaState: { isVideoOn: shouldEnable }
          });
        }
      } catch (err) {
        console.error('Could not toggle video:', err);
      }
    },
    [isInCall, selectedVideoDevice, callRoomId, socket]
  );

  /**
   * Stop Screen Sharing cleanly
   */
  const stopScreenShare = useCallback(async () => {
    if (!isScreenSharingRef.current) return;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);

    if (screenTrackRef.current) {
      try {
        screenTrackRef.current.stop();
      } catch (e) {}
      screenTrackRef.current = null;
    }

    const camTrack =
      originalVideoTrackRef.current ||
      (isVideoOnRef.current
        ? localStreamRef.current?.getVideoTracks().find((t) => t !== screenTrackRef.current)
        : null);

    await pushVideoTrackToPeers(camTrack || null);

    const revertedTracks = [
      ...(camTrack ? [camTrack] : []),
      ...(localStreamRef.current ? localStreamRef.current.getAudioTracks() : [])
    ];
    const revertedStream = new MediaStream(revertedTracks);
    localStreamRef.current = revertedStream;
    setLocalStream(revertedStream);

    const targetRoomId = callRoomIdRef.current || callRoomId;
    if (targetRoomId && socket) {
      socket.emit('update-call-media-state', {
        roomId: targetRoomId,
        mediaState: { isScreenSharing: false, isVideoOn: isVideoOnRef.current }
      });
    }
  }, [callRoomId, socket]);

  /**
   * Toggle Screen Sharing (with full track renegotiation for crystal clear resolution)
   */
  const toggleScreenShare = useCallback(async () => {
    if (!isInCall) return;

    if (isScreenSharingRef.current) {
      await stopScreenShare();
    } else {
      try {
        const screenStream = await safeGetDisplayMedia({
          video: { cursor: 'always' },
          audio: false
        });

        const screenTrack = screenStream.getVideoTracks()[0];
        if (!screenTrack) return;

        screenTrackRef.current = screenTrack;
        originalVideoTrackRef.current = localStreamRef.current?.getVideoTracks()[0] || null;

        isScreenSharingRef.current = true;
        setIsScreenSharing(true);

        await pushVideoTrackToPeers(screenTrack);

        const screenLocalTracks = [
          screenTrack,
          ...(localStreamRef.current ? localStreamRef.current.getAudioTracks() : [])
        ];
        const screenLocalStream = new MediaStream(screenLocalTracks);
        localStreamRef.current = screenLocalStream;
        setLocalStream(screenLocalStream);

        screenTrack.onended = () => {
          stopScreenShare();
        };

        const targetRoomId = callRoomIdRef.current || callRoomId;
        if (targetRoomId && socket) {
          socket.emit('update-call-media-state', {
            roomId: targetRoomId,
            mediaState: { isScreenSharing: true, isVideoOn: true }
          });
        }
      } catch (err) {
        console.error('Screen share error:', err);
        stopScreenShare();
      }
    }
  }, [isInCall, stopScreenShare, callRoomId, socket]);

  /**
   * Switch Audio or Video Input Device
   */
  const switchDevice = useCallback(
    async (kind, deviceId) => {
      if (kind === 'audio' || kind === 'audioinput') {
        setSelectedAudioDevice(deviceId);
        if (localStreamRef.current) {
          try {
            const newStream = await safeGetUserMedia({
              audio: { deviceId: { exact: deviceId } }
            });
            const newAudioTrack = newStream.getAudioTracks()[0];
            const oldAudioTrack = localStreamRef.current.getAudioTracks()[0];

            if (oldAudioTrack) {
              oldAudioTrack.stop();
              localStreamRef.current.removeTrack(oldAudioTrack);
            }
            localStreamRef.current.addTrack(newAudioTrack);

            peerConnectionsRef.current.forEach((pc) => {
              const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
              if (sender) sender.replaceTrack(newAudioTrack);
            });
          } catch (e) {
            console.warn('Failed to switch audio device:', e);
          }
        }
      } else if (kind === 'video' || kind === 'videoinput') {
        setSelectedVideoDevice(deviceId);
        if (localStreamRef.current && isVideoOn) {
          try {
            const newStream = await safeGetUserMedia({
              video: { deviceId: { exact: deviceId } }
            });
            const newVideoTrack = newStream.getVideoTracks()[0];
            const oldVideoTrack = localStreamRef.current.getVideoTracks()[0];

            if (oldVideoTrack) {
              oldVideoTrack.stop();
              localStreamRef.current.removeTrack(oldVideoTrack);
            }
            localStreamRef.current.addTrack(newVideoTrack);

            peerConnectionsRef.current.forEach((pc) => {
              const videoSender = getVideoSender(pc);
              if (videoSender && !isScreenSharing) {
                videoSender.replaceTrack(newVideoTrack);
              }
            });
          } catch (e) {
            console.warn('Failed to switch video device:', e);
          }
        }
      }
    },
    [isVideoOn, isScreenSharing]
  );

  /**
   * WebRTC Signal Socket Event Listeners with Perfect Negotiation Glare Protection
   */
  useEffect(() => {
    if (!socket) return;

    const onCallSignal = async ({ roomId, senderSocketId, signalData }) => {
      const currentCallRoom = callRoomIdRef.current || callRoomId;
      if (!isInCallRef.current || !currentCallRoom || roomId !== currentCallRoom) return;

      let pc = peerConnectionsRef.current.get(senderSocketId);

      const sdpString = signalData.sdp || signalData.description?.sdp;
      const signalType = signalData.type || signalData.description?.type;

      if (signalType === 'offer') {
        if (!pc) {
          pc = createPeerConnection(senderSocketId, null, roomId);
        }

        const peerState = peerStatesRef.current.get(senderSocketId);
        const isPolite = peerState?.isPolite;

        // Perfect negotiation glare detection
        const offerCollision = peerState?.makingOffer || pc.signalingState !== 'stable';
        if (offerCollision) {
          if (!isPolite) {
            console.log(`[WebRTC] Glare: impolite peer ${socket.id} ignoring offer from ${senderSocketId}`);
            return;
          }
          console.log(`[WebRTC] Glare: polite peer ${socket.id} accepting colliding offer from ${senderSocketId}`);
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch (e) {
            console.warn('[WebRTC] Rollback error:', e);
          }
        }

        try {
          const ctrl = mediaControllersRef.current.get(senderSocketId);
          if (ctrl && signalData.mediaE2EE === true && isEncodedTransformSupported()) {
            const rKey = getRoomKey(roomId);
            if (rKey && !ctrl.keyBytes) {
              const keyBytes = await deriveMediaFrameKeyBytes(rKey);
              if (keyBytes) ctrl.keyBytes = keyBytes;
            }
            if (ctrl.keyBytes) {
              ctrl.encryptEnabled = true;
              setIsMediaE2EEActive(true);
            }
          }

          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: sdpString }));
          await applyPendingIceCandidates(senderSocketId, pc);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          socket.emit('call-signal', {
            roomId,
            targetSocketId: senderSocketId,
            signalData: {
              type: 'answer',
              sdp: pc.localDescription.sdp,
              mediaE2EE: isEncodedTransformSupported()
            }
          });
        } catch (err) {
          console.error('[WebRTC] Error handling offer signal:', err);
        }
      } else if (signalType === 'answer') {
        if (pc && pc.signalingState === 'have-local-offer') {
          try {
            const ctrl = mediaControllersRef.current.get(senderSocketId);
            if (ctrl && signalData.mediaE2EE === true && isEncodedTransformSupported()) {
              const rKey = getRoomKey(roomId);
              if (rKey && !ctrl.keyBytes) {
                const keyBytes = await deriveMediaFrameKeyBytes(rKey);
                if (keyBytes) ctrl.keyBytes = keyBytes;
              }
              if (ctrl.keyBytes) {
                ctrl.encryptEnabled = true;
                setIsMediaE2EEActive(true);
              }
            }
            await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: sdpString }));
            await applyPendingIceCandidates(senderSocketId, pc);
          } catch (err) {
            console.error('[WebRTC] Error handling answer signal:', err);
          }
        }
      } else if (signalType === 'candidate') {
        const candidateData = signalData.candidate;
        if (!candidateData) return;

        if (pc && pc.remoteDescription && pc.remoteDescription.type) {
          try {
            await pc.addIceCandidate(candidateData);
          } catch (e) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidateData));
            } catch (e2) {
              console.warn('[WebRTC] Error adding ICE candidate directly:', e2);
            }
          }
        } else {
          // Remote description is not set yet; queue candidate to prevent InvalidStateError
          if (!pendingCandidatesRef.current.has(senderSocketId)) {
            pendingCandidatesRef.current.set(senderSocketId, []);
          }
          pendingCandidatesRef.current.get(senderSocketId).push(candidateData);
        }
      }
    };

    const onUserJoinedCall = ({ roomId, participant }) => {
      const currentCallRoom = callRoomIdRef.current || callRoomId;
      if (!isInCallRef.current || !currentCallRoom || roomId !== currentCallRoom) return;
      if (!participant || !participant.socketId || participant.socketId === socket.id) return;

      console.log(`[WebRTC] Peer joined call: ${participant.username} (${participant.socketId})`);

      setRemotePeers((prev) => ({
        ...prev,
        [participant.socketId]: {
          ...(prev[participant.socketId] || {}),
          ...participant,
          socketId: participant.socketId,
          username: participant.username || 'User',
          stream: prev[participant.socketId]?.stream || null
        }
      }));

      // Deterministically establish RTCPeerConnection to the new participant
      setupPeerMesh(participant.socketId, participant.username, roomId);
    };

    const onUserLeftCall = ({ roomId, leftUser }) => {
      const currentCallRoom = callRoomIdRef.current || callRoomId;
      if (currentCallRoom && roomId !== currentCallRoom) return;
      if (leftUser?.socketId) {
        removePeer(leftUser.socketId);
      }
    };

    const onUserCallMediaStateChanged = ({ roomId, participant }) => {
      const currentCallRoom = callRoomIdRef.current || callRoomId;
      if (currentCallRoom && roomId !== currentCallRoom) return;

      setRemotePeers((prev) => {
        if (!prev[participant.socketId]) return prev;
        return {
          ...prev,
          [participant.socketId]: {
            ...prev[participant.socketId],
            ...participant
          }
        };
      });
    };

    const onCallEnded = ({ roomId }) => {
      const currentCallRoom = callRoomIdRef.current;
      if (isInCallRef.current && currentCallRoom && roomId === currentCallRoom) {
        leaveCall();
      }
    };

    const handleBeforeUnload = () => {
      const activeCallRoom = callRoomIdRef.current;
      if (isInCallRef.current && activeCallRoom && socket) {
        try {
          socket.emit('leave-call', { roomId: activeCallRoom });
        } catch (e) {}
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    socket.on('call-signal', onCallSignal);
    socket.on('user-joined-call', onUserJoinedCall);
    socket.on('user-left-call', onUserLeftCall);
    socket.on('user-call-media-state-changed', onUserCallMediaStateChanged);
    socket.on('call-ended', onCallEnded);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      socket.off('call-signal', onCallSignal);
      socket.off('user-joined-call', onUserJoinedCall);
      socket.off('user-left-call', onUserLeftCall);
      socket.off('user-call-media-state-changed', onUserCallMediaStateChanged);
      socket.off('call-ended', onCallEnded);
    };
  }, [socket, callRoomId, setupPeerMesh, createPeerConnection, removePeer, leaveCall]);

  return {
    isInCall,
    callRoomId,
    localStream,
    remotePeers,
    isMuted,
    isVideoOn,
    isScreenSharing,
    isSpeakingSelf,
    isMediaE2EEActive,
    devices,
    selectedAudioDevice,
    selectedVideoDevice,
    callDuration,
    startOrJoinCall,
    leaveCall,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    switchDevice
  };
}
