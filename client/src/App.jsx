import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useSocket } from './hooks/useSocket';
import { useWebRTC } from './hooks/useWebRTC';
import { useP2PFileTransfer } from './hooks/useP2PFileTransfer';
import Sidebar from './components/Sidebar';
import ChatArea from './components/ChatArea';
import UsernameModal from './components/UsernameModal';
import InactivityBanner from './components/InactivityBanner';
import Toast from './components/Toast';

const CreateRoomModal = React.lazy(() => import('./components/CreateRoomModal'));
const RoomMembersModal = React.lazy(() => import('./components/RoomMembersModal'));
const JoinRoomKeyModal = React.lazy(() => import('./components/JoinRoomKeyModal'));
const CallModal = React.lazy(() => import('./components/CallModal'));
const DeviceSettingsModal = React.lazy(() => import('./components/DeviceSettingsModal'));
const InviteManagerModal = React.lazy(() => import('./components/InviteManagerModal'));
const AdminDashboardModal = React.lazy(() => import('./components/AdminDashboardModal'));
const OnboardingModal = React.lazy(() => import('./components/OnboardingModal'));
import {
  setRoomKey,
  getRoomKey,
  hasRoomKey,
  removeRoomKey,
  clearAllRoomKeys,
  buildInviteLink,
  parseHashInvite,
  importKeyFromBase64,
  encryptMessage,
  decryptMessage,
  deriveKeyFromPassphrase,
  exportKeyToBase64,
  getOrCreateSessionEcdhKeyPair,
  deriveEcdhSharedAesKey,
  computeKeyFingerprint,
  computePairSafetyNumber,
  verifyServerIdentityChallenge,
  isReplayDetected,
  recordSeenIV
} from './crypto/cryptoManager';
import {
  playNotificationSound,
  showBrowserNotification,
  requestNotificationPermission,
  getUsernameColor
} from './utils/helpers';
import { isSafeImageDataUrl, MAX_INLINE_IMAGES_PER_MSG } from './utils/imageHelper';
import { extractMentionedUsernames } from './utils/markdownRenderer';

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const WARNING_THRESHOLD_SECONDS = 5 * 60; // 5 minutes countdown warning (300 seconds)
const MAX_ROOM_MESSAGES = 100;
const MAX_SESSION_MESSAGES_PER_ROOM = 40;
const MAX_SESSION_IMAGE_MESSAGES_PER_ROOM = 4;
const EMPTY_ARRAY = [];

const appendBoundedMessage = (messages = [], nextMsg, limit = MAX_ROOM_MESSAGES) => {
  const list = Array.isArray(messages) ? messages : [];
  if (list.length < limit) {
    return [...list, nextMsg];
  }
  return [...list.slice(list.length - limit + 1), nextMsg];
};

const compactMessagesForSession = (messages = []) => {
  const recent = Array.isArray(messages)
    ? messages.slice(-MAX_SESSION_MESSAGES_PER_ROOM)
    : [];
  // Keep inline base64 images only for the newest messages so sessionStorage stays fast and bounded
  const cutoffIdx = Math.max(0, recent.length - MAX_SESSION_IMAGE_MESSAGES_PER_ROOM);
  return recent.map((m, idx) => {
    if (idx < cutoffIdx && Array.isArray(m?.images) && m.images.length > 0) {
      return {
        ...m,
        images: [],
        plaintext: m.plaintext || `[${m.images.length} image(s) omitted on reload]`
      };
    }
    return m;
  });
};

const saveSessionToStorage = (rooms, activeId, user) => {
  try {
    if (user) {
      localStorage.setItem('telecrypt_username', user);
      sessionStorage.setItem('telecrypt_username', user);
    }
    // Room keys and message history are NEVER saved to localStorage (Zero-Disk Ephemeral)
    // For single-tab reload survival, store bounded ephemeral state in sessionStorage only
    if (rooms && typeof rooms === 'object') {
      const serializable = {};
      for (const [id, r] of Object.entries(rooms)) {
        serializable[id] = {
          info: r.info ? { ...r.info, activeCall: null } : r.info,
          base64Key: r.base64Key,
          users: (r.users || []).slice(0, 100),
          messages: compactMessagesForSession(r.messages),
          unreadCount: r.unreadCount || 0
        };
      }
      sessionStorage.setItem('telecrypt_ephemeral_rooms', JSON.stringify(serializable));
      // Clean up legacy insecure storage if present
      localStorage.removeItem('telecrypt_joined_rooms');
    }
    if (activeId) {
      sessionStorage.setItem('telecrypt_active_room_id', activeId);
    } else {
      sessionStorage.removeItem('telecrypt_active_room_id');
      localStorage.removeItem('telecrypt_active_room_id');
    }
  } catch (e) {
    console.warn('Failed to save ephemeral session state:', e);
  }
};

const loadSessionFromStorage = () => {
  try {
    // Clean up legacy insecure key stores if any were stored in past sessions
    localStorage.removeItem('telecrypt_joined_rooms');

    const lastActiveStr =
      localStorage.getItem('telecrypt_last_active') ||
      sessionStorage.getItem('telecrypt_last_active');

    if (lastActiveStr) {
      const idle = Date.now() - Number(lastActiveStr);
      if (idle >= INACTIVITY_TIMEOUT_MS) {
        localStorage.removeItem('telecrypt_username');
        localStorage.removeItem('telecrypt_active_room_id');
        localStorage.removeItem('telecrypt_last_active');
        localStorage.setItem('telecrypt_session_cleared', String(Date.now()));
        sessionStorage.clear();
        return { username: '', rooms: {}, activeId: null, lastActive: Date.now(), expired: true };
      }
    }

    const user =
      sessionStorage.getItem('telecrypt_username') ||
      localStorage.getItem('telecrypt_username') ||
      '';
    const activeId = sessionStorage.getItem('telecrypt_active_room_id') || null;
    const rawRooms = sessionStorage.getItem('telecrypt_ephemeral_rooms');

    let rooms = {};
    if (rawRooms) {
      const parsed = JSON.parse(rawRooms);
      for (const [id, r] of Object.entries(parsed || {})) {
        rooms[id] = {
          ...r,
          info: r?.info ? { ...r.info, activeCall: null } : r?.info
        };
      }
    }
    return {
      username: user,
      rooms,
      activeId,
      lastActive: lastActiveStr ? Number(lastActiveStr) : Date.now(),
      expired: false
    };
  } catch (e) {
    return { username: '', rooms: {}, activeId: null, lastActive: Date.now(), expired: false };
  }
};

export default function App() {
  const initialSessionRef = useRef(null);
  if (initialSessionRef.current === null) {
    initialSessionRef.current = loadSessionFromStorage();
  }
  const { socket, isConnected, socketId, isServerless, emitWithAck } = useSocket();

  // WebRTC Voice & Video Call State
  const {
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
  } = useWebRTC(socket, emitWithAck);

  const isInCallRef = useRef(isInCall);
  isInCallRef.current = isInCall;
  const callRoomIdRef = useRef(callRoomId);
  callRoomIdRef.current = callRoomId;

  const [showCallModal, setShowCallModal] = useState(false);
  const [isCallModalMinimized, setIsCallModalMinimized] = useState(false);

  // User identity (ephemeral session)
  const [username, setUsername] = useState(() => initialSessionRef.current.username);
  const [hasSavedUsername, setHasSavedUsername] = useState(() => Boolean(initialSessionRef.current.username));
  const [showUsernameModal, setShowUsernameModal] = useState(!initialSessionRef.current.username);

  // Theme & Preferences
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('telecrypt_theme');
    return saved ? saved === 'dark' : true; // Default dark Telegram mode
  });
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Rooms and Chat state
  // joinedRooms: { [roomId]: { info: {}, key: CryptoKey, base64Key: string, users: [], messages: [], unreadCount: 0 } }
  const [joinedRooms, setJoinedRooms] = useState(() => initialSessionRef.current.rooms || {});
  const [activeRoomId, setActiveRoomId] = useState(() => initialSessionRef.current.activeId || null);
  const [publicRooms, setPublicRooms] = useState([]);
  const [typingMap, setTypingMap] = useState({}); // { [roomId]: string[] }
  const [serverIdentityStatus, setServerIdentityStatus] = useState(null);
  const peerEcdhKeysRef = useRef(new Map()); // usernameLower -> Base64 X25519 pubkey

  const cacheUsersEcdhKeys = useCallback((usersList = []) => {
    if (!Array.isArray(usersList)) return;
    for (const u of usersList) {
      if (u?.username && u?.ecdhPubKey) {
        peerEcdhKeysRef.current.set(u.username.trim().toLowerCase(), u.ecdhPubKey);
      }
    }
  }, []);

  // Modals & Popups
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [showInviteManagerModal, setShowInviteManagerModal] = useState(false);
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const [showDeviceSettingsModal, setShowDeviceSettingsModal] = useState(false);
  const [joinKeyRoom, setJoinKeyRoom] = useState(null); // room object to ask key for
  const [toasts, setToasts] = useState([]);

  // Pending hash invite room to join after username is entered
  const pendingHashInviteRef = useRef(null);

  // Fresh refs to prevent stale closures and redundant socket reconnects
  const joinedRoomsRef = useRef(joinedRooms);
  useEffect(() => {
    joinedRoomsRef.current = joinedRooms;
  }, [joinedRooms]);

  const activeRoomIdRef = useRef(activeRoomId);
  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const usernameRef = useRef(username);
  useEffect(() => {
    usernameRef.current = username;
  }, [username]);

  const joiningRoomsRef = useRef(new Set());
  const recentMsgTimestampsRef = useRef([]);
  const spamToastAtRef = useRef(0);
  const lastTypingEmitRef = useRef({ roomId: null, isTyping: false, sentAt: 0 });
  const [spamCooldownUntil, setSpamCooldownUntil] = useState(0);
  const spamCooldownUntilRef = useRef(0);
  spamCooldownUntilRef.current = spamCooldownUntil;
  const socketIdRef = useRef(socketId);
  socketIdRef.current = socketId;
  const [spamCooldownSeconds, setSpamCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!spamCooldownUntil) {
      setSpamCooldownSeconds(0);
      return;
    }
    const updateRemaining = () => {
      const remMs = spamCooldownUntil - Date.now();
      if (remMs <= 0) {
        setSpamCooldownUntil(0);
        setSpamCooldownSeconds(0);
      } else {
        setSpamCooldownSeconds(Math.ceil(remMs / 1000));
      }
    };
    updateRemaining();
    const timer = setInterval(updateRemaining, 250);
    return () => clearInterval(timer);
  }, [spamCooldownUntil]);

  // Add toast helper
  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random().toString(36).substring(2, 6);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // WebRTC P2P File Transfer Hook (Direct DataChannel, 1 GB limit, backpressure)
  const {
    transfers: p2pTransfers,
    startFileTransfer,
    acceptFileTransfer,
    declineFileTransfer,
    cancelFileTransfer
  } = useP2PFileTransfer({
    socket,
    username,
    addToast
  });

  // Handler to initiate a direct P2P or In-Memory Multicast file transfer offer
  const handleSendP2PFile = useCallback(async (file, options = {}) => {
    const roomId = activeRoomIdRef.current;
    if (!roomId) return;
    const roomData = joinedRoomsRef.current[roomId];
    if (!roomData) return;
    const senderUsername = usernameRef.current;

    try {
      let targetSocketId = options.targetSocketId || null;
      let targetUsername = options.targetUsername || null;
      let scope = options.scope || (roomData.info.isDirect ? 'user' : 'room');
      let singleUse = options.singleUse ?? Boolean(roomData.info.isDirect);

      if (roomData.info.isDirect && !targetUsername) {
        targetUsername = roomData.info.targetUser || roomData.info.name.replace('@', '');
        const recipientUser = roomData.users?.find(
          (u) => u.username?.toLowerCase() === targetUsername?.toLowerCase()
        );
        targetSocketId = recipientUser?.socketId || null;
        scope = 'user';
        singleUse = true;
      }

      const transferRecord = await startFileTransfer({
        roomId,
        file,
        targetSocketId,
        targetUsername,
        scope,
        singleUse
      });

      // Inject the P2P transfer message into the active room's messages list
      const p2pMessage = {
        id: transferRecord.transferId,
        sender: senderUsername,
        senderSocketId: socketIdRef.current || socket?.id,
        timestamp: Date.now(),
        isP2PFile: true,
        transferId: transferRecord.transferId,
        fileMeta: transferRecord.fileMeta,
        scope,
        singleUse,
        targetUsername
      };

      setJoinedRooms((prev) => {
        const curRoom = prev[roomId];
        if (!curRoom) return prev;
        return {
          ...prev,
          [roomId]: {
            ...curRoom,
            messages: [...curRoom.messages, p2pMessage]
          }
        };
      });

      addToast(`Direct P2P file offer created for "${file.name}" (Max 1 GB).`, 'info');
    } catch (err) {
      addToast(err.message || 'Error initiating file transfer.', 'error');
    }
  }, [startFileTransfer, socket, addToast]);

  // Sync dark mode class
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('telecrypt_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('telecrypt_theme', 'light');
    }
  }, [darkMode]);

  // Restore CryptoKey instances from restored sessionStorage rooms
  useEffect(() => {
    const restoreKeys = async () => {
      const initialRooms = initialSessionRef.current?.rooms;
      if (!initialRooms) return;
      for (const [rId, rData] of Object.entries(initialRooms)) {
        if (rData.base64Key && !hasRoomKey(rId)) {
          try {
            const cryptoKey = await importKeyFromBase64(rData.base64Key);
            setRoomKey(rId, cryptoKey);
            setJoinedRooms((prev) => {
              if (prev[rId]) {
                return { ...prev, [rId]: { ...prev[rId], key: cryptoKey } };
              }
              return prev;
            });
          } catch (e) {
            console.warn('Failed to restore crypto key for room:', rId, e);
          }
        }
      }
    };
    restoreKeys();
  }, []);

  // Debounce sessionStorage writes to avoid synchronous JSON serialization jank on every message/event
  useEffect(() => {
    const timerId = setTimeout(() => {
      saveSessionToStorage(joinedRooms, activeRoomId, username);
    }, 500);
    return () => clearTimeout(timerId);
  }, [joinedRooms, activeRoomId, username]);

  // Flush latest ephemeral session state synchronously right before tab reload/close
  useEffect(() => {
    const flushOnUnload = () => {
      saveSessionToStorage(joinedRoomsRef.current, activeRoomIdRef.current, usernameRef.current);
    };
    window.addEventListener('pagehide', flushOnUnload);
    window.addEventListener('beforeunload', flushOnUnload);
    return () => {
      window.removeEventListener('pagehide', flushOnUnload);
      window.removeEventListener('beforeunload', flushOnUnload);
    };
  }, []);

  // Inactivity tracking (30 minutes timeout with 5-minute countdown alert)
  const lastActivityRef = useRef(initialSessionRef.current?.lastActive || Date.now());
  const lastInteractionCheckRef = useRef(0);
  const lastActivityWriteRef = useRef(0);
  const lastActivityPingRef = useRef(0);
  const isWipingRef = useRef(false);
  const [countdownSeconds, setCountdownSeconds] = useState(null);
  const countdownSecondsRef = useRef(null);
  countdownSecondsRef.current = countdownSeconds;
  const inactivityNotifSentRef = useRef(false);

  // Onboarding modal state (shown once after username registration)
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);

  // Blocked users list (persisted in localStorage for cross-tab sync)
  const [blockedUsers, setBlockedUsers] = useState(() => {
    try {
      const saved =
        localStorage.getItem('astra_blocked_users') ||
        sessionStorage.getItem('astra_blocked_users');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const blockedUsersRef = useRef(blockedUsers);
  useEffect(() => {
    blockedUsersRef.current = blockedUsers;
  }, [blockedUsers]);

  const handleToggleBlockUser = useCallback((targetUsername) => {
    if (!targetUsername) return;
    setBlockedUsers((prev) => {
      const isBlocked = prev.includes(targetUsername);
      let updated;
      if (isBlocked) {
        updated = prev.filter((u) => u !== targetUsername);
        addToast(`Unblocked @${targetUsername}`, 'info');
      } else {
        updated = [...prev, targetUsername];
        addToast(`Blocked @${targetUsername}`, 'error');
      }
      localStorage.setItem('astra_blocked_users', JSON.stringify(updated));
      return updated;
    });
  }, [addToast]);

  // Muted rooms list (groups, channels, DMs)
  const [mutedRooms, setMutedRooms] = useState(() => {
    try {
      const saved = localStorage.getItem('astra_muted_rooms');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const mutedRoomsRef = useRef(mutedRooms);
  useEffect(() => {
    mutedRoomsRef.current = mutedRooms;
  }, [mutedRooms]);

  const handleToggleMuteRoom = useCallback((targetRoomId) => {
    if (!targetRoomId) return;
    setMutedRooms((prev) => {
      const isMuted = prev.includes(targetRoomId);
      const updated = isMuted
        ? prev.filter((id) => id !== targetRoomId)
        : [...prev, targetRoomId];
      localStorage.setItem('astra_muted_rooms', JSON.stringify(updated));
      const roomName = joinedRoomsRef.current[targetRoomId]?.info?.name || 'Room';
      if (isMuted) {
        addToast(`Notifications unmuted for "${roomName}".`, 'info');
      } else {
        addToast(`"${roomName}" muted.`, 'info');
      }
      return updated;
    });
  }, [addToast]);

  const handleInactivityWipe = useCallback(() => {
    if (isWipingRef.current) return;
    isWipingRef.current = true;

    try {
      if (isInCall) {
        leaveCall();
        setShowCallModal(false);
        setIsCallModalMinimized(false);
      }

      // Terminate server / MQTT session & clear global online presence
      emitWithAck('logout-session', { reason: 'inactivity_timeout' }).catch(() => {
        const currentRooms = Object.keys(joinedRoomsRef.current);
        for (const rId of currentRooms) {
          emitWithAck('leave-room', { roomId: rId }).catch(() => {});
        }
      });

      // Clear crypto keys and rate limiter state
      clearAllRoomKeys();
      recentMsgTimestampsRef.current = [];
      setSpamCooldownUntil(0);

      // Clear local storage and broadcast to all browser tabs
      localStorage.removeItem('telecrypt_username');
      localStorage.removeItem('telecrypt_joined_rooms');
      localStorage.removeItem('telecrypt_active_room_id');
      localStorage.removeItem('telecrypt_last_active');
      localStorage.setItem('telecrypt_session_cleared', String(Date.now()));
      sessionStorage.clear();

      // Reset React state
      setJoinedRooms({});
      setActiveRoomId(null);
      setUsername('');
      setHasSavedUsername(false);
      setShowUsernameModal(true);
      setCountdownSeconds(null);
      inactivityNotifSentRef.current = false;

      addToast('Session wiped due to 30 minutes of inactivity.', 'info');
    } finally {
      setTimeout(() => {
        isWipingRef.current = false;
      }, 500);
    }
  }, [emitWithAck, addToast, isInCall, leaveCall]);

  const handleInactivityWipeRef = useRef(handleInactivityWipe);
  useEffect(() => {
    handleInactivityWipeRef.current = handleInactivityWipe;
  }, [handleInactivityWipe]);

  const resetActivity = useCallback(() => {
    const now = Date.now();
    // Throttle high-frequency events (mousemove/scroll) before hitting synchronous localStorage
    if (now - lastInteractionCheckRef.current < 1000 && countdownSecondsRef.current === null) {
      return;
    }
    lastInteractionCheckRef.current = now;

    const hasActiveSession = Boolean(usernameRef.current || Object.keys(joinedRoomsRef.current).length > 0);
    const storedLast = hasActiveSession
      ? Number(localStorage.getItem('telecrypt_last_active') || lastActivityRef.current || now)
      : now;

    // Crucial: if session already exceeded 30 minutes while backgrounded/closed, wipe immediately on wakeup instead of resetting!
    if (hasActiveSession && storedLast > 0 && now - storedLast >= INACTIVITY_TIMEOUT_MS) {
      handleInactivityWipeRef.current?.();
      return;
    }

    lastActivityRef.current = now;
    if (hasActiveSession && now - lastActivityWriteRef.current > 2000) {
      lastActivityWriteRef.current = now;
      localStorage.setItem('telecrypt_last_active', String(now));
      sessionStorage.setItem('telecrypt_last_active', String(now));
    }
    if (hasActiveSession && now - lastActivityPingRef.current > 30000) {
      lastActivityPingRef.current = now;
      emitWithAck('activity-ping', {}).catch(() => {});
    }
    if (countdownSecondsRef.current !== null) {
      setCountdownSeconds(null);
    }
    inactivityNotifSentRef.current = false;
  }, [emitWithAck]);

  // Synchronize state across all open browser tabs
  useEffect(() => {
    const handleStorageEvent = (e) => {
      if (e.key === 'telecrypt_session_cleared') {
        // Another tab wiped or ended session
        clearAllRoomKeys();
        setJoinedRooms({});
        setActiveRoomId(null);
        setUsername('');
        setHasSavedUsername(false);
        setShowUsernameModal(true);
        setCountdownSeconds(null);
      } else if (e.key === 'telecrypt_last_active') {
        // Activity detected in another tab -> reset timer here too
        if (e.newValue) {
          lastActivityRef.current = Number(e.newValue);
          setCountdownSeconds(null);
          inactivityNotifSentRef.current = false;
        }
      } else if (e.key === 'astra_muted_rooms') {
        if (e.newValue) {
          try {
            setMutedRooms(JSON.parse(e.newValue));
          } catch (err) {}
        }
      } else if (e.key === 'astra_blocked_users') {
        if (e.newValue) {
          try {
            setBlockedUsers(JSON.parse(e.newValue));
          } catch (err) {}
        }
      } else if (e.key === 'telecrypt_username') {
        if (e.newValue && e.newValue !== usernameRef.current) {
          setUsername(e.newValue);
          setShowUsernameModal(false);
        }
      }
    };

    window.addEventListener('storage', handleStorageEvent);
    return () => window.removeEventListener('storage', handleStorageEvent);
  }, []);

  useEffect(() => {
    let pollTimeoutId = null;
    let isDisposed = false;

    const scheduleNextCheck = (remainingSecs = Infinity) => {
      if (isDisposed) return;
      if (pollTimeoutId) clearTimeout(pollTimeoutId);
      const delayMs = remainingSecs <= WARNING_THRESHOLD_SECONDS + 15 ? 1000 : 5000;
      pollTimeoutId = setTimeout(checkExpiration, delayMs);
    };

    const checkExpiration = () => {
      if (!usernameRef.current && Object.keys(joinedRoomsRef.current).length === 0) {
        if (countdownSecondsRef.current !== null) setCountdownSeconds(null);
        scheduleNextCheck(Infinity);
        return;
      }

      const storedLast = Number(localStorage.getItem('telecrypt_last_active') || lastActivityRef.current || 0);
      const effectiveLast = storedLast > 0 ? Math.max(storedLast, lastActivityRef.current) : lastActivityRef.current;
      const idleMs = Date.now() - effectiveLast;
      const remainingMs = INACTIVITY_TIMEOUT_MS - idleMs;
      const remainingSecs = Math.max(0, Math.floor(remainingMs / 1000));

      if (remainingSecs <= 0) {
        if (countdownSecondsRef.current !== null) setCountdownSeconds(null);
        handleInactivityWipeRef.current?.();
      } else if (remainingSecs <= WARNING_THRESHOLD_SECONDS) {
        // Last 5 minutes: show countdown warning banner & send browser notification!
        setCountdownSeconds(remainingSecs);

        if (!inactivityNotifSentRef.current) {
          inactivityNotifSentRef.current = true;
          const notif = showBrowserNotification('Astra Chat | Inactivity Warning', {
            body: 'Your session will expire in 5 minutes due to inactivity. Click to stay active.',
            tag: 'astra-inactivity-warning'
          });
          if (notif) {
            notif.onclick = () => {
              window.focus();
              resetActivity();
            };
          }
        }
      } else {
        if (countdownSecondsRef.current !== null) setCountdownSeconds(null);
        inactivityNotifSentRef.current = false;
      }

      scheduleNextCheck(remainingSecs);
    };

    const handleUserInteraction = () => resetActivity();
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkExpiration();
      }
    };

    const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    for (const ev of events) {
      window.addEventListener(ev, handleUserInteraction, { passive: true });
    }
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    checkExpiration();

    return () => {
      isDisposed = true;
      for (const ev of events) {
        window.removeEventListener(ev, handleUserInteraction);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (pollTimeoutId) clearTimeout(pollTimeoutId);
    };
  }, [resetActivity]);

  // Helper to decrypt message payload (handles text, safe E2EE inline images, and replyTo)
  const decryptPayload = async (key, iv, ciphertext) => {
    if (!key) return { text: null, images: [], replyTo: null };
    try {
      const decrypted = await decryptMessage(key, iv, ciphertext);
      if (!decrypted) return { text: null, images: [], replyTo: null };

      try {
        const parsed = JSON.parse(decrypted);
        if (parsed && typeof parsed === 'object' && (parsed.text !== undefined || Array.isArray(parsed.images))) {
          const safeImages = Array.isArray(parsed.images)
            ? parsed.images
                .filter((img) => img && isSafeImageDataUrl(img.dataUrl))
                .slice(0, MAX_INLINE_IMAGES_PER_MSG)
            : [];
          return {
            text: typeof parsed.text === 'string' ? parsed.text : '',
            images: safeImages,
            replyTo: parsed.replyTo || null
          };
        }
      } catch (e) {
        // Plain text legacy message
      }
      return { text: decrypted, images: [], replyTo: null };
    } catch (err) {
      return { text: null, images: [], replyTo: null };
    }
  };

  // Handle Username save
  const handleSaveUsername = async (newUsername, verificationToken, sessionToken) => {
    const now = Date.now();
    lastActivityRef.current = now;
    lastActivityWriteRef.current = now;
    localStorage.setItem('telecrypt_last_active', String(now));
    sessionStorage.setItem('telecrypt_last_active', String(now));

    setUsername(newUsername);
    setHasSavedUsername(true);
    localStorage.setItem('telecrypt_username', newUsername);
    sessionStorage.setItem('telecrypt_username', newUsername);
    setShowUsernameModal(false);

    // Prompt for notification permission on initial entry (tutorial opens via lobby icon on demand)
    requestNotificationPermission().catch(() => {});

    if (socket && socket.connected) {
      try {
        const sToken = sessionToken || sessionStorage.getItem('astra_session_token');
        const ecdhPair = getOrCreateSessionEcdhKeyPair();
        await emitWithAck('set-username', {
          username: newUsername,
          verificationToken,
          sessionToken: sToken,
          ecdhPubKey: ecdhPair.publicKeyBase64
        });
      } catch (err) {
        console.error(err);
      }
    }

    // If there was a pending invite link from URL Hash or explore, join now!
    if (pendingHashInviteRef.current) {
      const { roomId, key, inviteToken } = pendingHashInviteRef.current;
      pendingHashInviteRef.current = null;
      joinRoomWithKey(roomId, key, newUsername, inviteToken);
    }
  };

  // Join a room with an already known key (Base64 string or CryptoKey object)
  const joinRoomWithKey = async (roomId, keyInput, user = username, inviteToken = null) => {
    if (!user) {
      pendingHashInviteRef.current = { roomId, key: keyInput, inviteToken };
      setShowUsernameModal(true);
      return;
    }

    // If room is already joined in state, simply switch active room!
    if (joinedRoomsRef.current[roomId]) {
      setActiveRoomId(roomId);
      return;
    }

    // Prevent concurrent duplicate joins
    if (joiningRoomsRef.current.has(roomId)) {
      return;
    }
    joiningRoomsRef.current.add(roomId);

    try {
      let cryptoKey = null;
      let base64Key = null;

      if (keyInput) {
        if (typeof keyInput === 'string') {
          base64Key = keyInput;
          cryptoKey = await importKeyFromBase64(keyInput);
        } else if (keyInput.type || keyInput.isFallback) {
          cryptoKey = keyInput;
          base64Key = await exportKeyToBase64(keyInput);
        }
      } else if (hasRoomKey(roomId)) {
        cryptoKey = getRoomKey(roomId);
        base64Key = await exportKeyToBase64(cryptoKey);
      }

      if (cryptoKey) {
        setRoomKey(roomId, cryptoKey);
      }

      const res = await emitWithAck('join-room', { roomId, username: user, inviteToken });

      // Auto import public key if joining a public room without pre-specified key
      if (!cryptoKey && res.room?.publicKey) {
        try {
          cryptoKey = await importKeyFromBase64(res.room.publicKey);
          base64Key = res.room.publicKey;
          setRoomKey(roomId, cryptoKey);
        } catch (e) {
          console.warn('[JoinRoom] Failed to import public key:', e);
        }
      }

      // Decrypt any recent messages that were cached in memory on the server
      const decryptedMessages = [];
      if (res.recentMessages && cryptoKey) {
        for (const msg of res.recentMessages) {
          const { text, images, replyTo } = await decryptPayload(cryptoKey, msg.iv, msg.ciphertext);
          decryptedMessages.push({
            id: msg.id,
            sender: msg.sender,
            timestamp: msg.timestamp,
            plaintext: text,
            images,
            replyTo,
            isEdited: Boolean(msg.isEdited),
            editedAt: msg.editedAt,
            isSystem: false
          });
        }
      }

      const usersList = res.users || res.room?.users || res.room?.members || [];
      cacheUsersEcdhKeys(usersList);
      const roomKeyFingerprint = cryptoKey ? await computeKeyFingerprint(cryptoKey) : null;

      setJoinedRooms((prev) => ({
        ...prev,
        [roomId]: {
          info: { ...res.room, keyFingerprint: roomKeyFingerprint },
          key: cryptoKey,
          base64Key,
          users: usersList,
          messages: decryptedMessages.slice(-100),
          unreadCount: 0
        }
      }));

      setActiveRoomId(roomId);
      addToast(`Joined room "${res.room.name}" successfully.`, 'success');

      // Clear the invite hash from URL so it doesn't re-trigger on hashchange/reload
      if (window.location.hash.includes(roomId)) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch (err) {
      addToast(err.message || 'Error joining room.', 'error');
    } finally {
      joiningRoomsRef.current.delete(roomId);
    }
  };

  // Check URL Hash and Path for secret invite link or secret admin portal (/astravistababy)
  useEffect(() => {
    const checkHash = () => {
      const hash = (window.location.hash || '').toLowerCase();
      const path = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
      if (
        hash === '#astravistababy' ||
        path === '/astravistababy' ||
        hash === '#admin' ||
        path === '/admin'
      ) {
        setShowAdminDashboard(true);
        return;
      }
      const invite = parseHashInvite();
      if (invite && invite.roomId) {
        if (joinedRoomsRef.current[invite.roomId]) {
          setActiveRoomId(invite.roomId);
          return;
        }
        if (username) {
          joinRoomWithKey(invite.roomId, invite.key, username, invite.inviteToken);
        } else {
          pendingHashInviteRef.current = invite;
          setShowUsernameModal(true);
        }
      }
    };

    const handleAdminHotkey = (e) => {
      // Robust key check across US/Persian/International keyboard layouts
      const isKeyA = e.code === 'KeyA' || e.key?.toLowerCase() === 'a' || e.key === 'ش' || e.key === 'A';
      const hasModifiers = (e.ctrlKey || e.metaKey) && (e.shiftKey || e.altKey);

      if (hasModifiers && isKeyA) {
        e.preventDefault();
        e.stopPropagation();
        setShowAdminDashboard((prev) => !prev);
      }
    };

    checkHash();
    window.addEventListener('hashchange', checkHash);
    window.addEventListener('popstate', checkHash);
    window.addEventListener('keydown', handleAdminHotkey, true);
    return () => {
      window.removeEventListener('hashchange', checkHash);
      window.removeEventListener('popstate', checkHash);
      window.removeEventListener('keydown', handleAdminHotkey, true);
    };
  }, [username]);

  // Socket Connection and Reconnection logic
  useEffect(() => {
    if (!socket) return;

    const fetchPublicRooms = async () => {
      try {
        const rooms = await emitWithAck('get-public-rooms');
        if (Array.isArray(rooms)) {
          setPublicRooms(rooms);
          return;
        }
      } catch (e) {
        // Fallback to REST endpoint
      }
      try {
        if (window.location.hostname.endsWith('github.io')) return;
        const res = await fetch('/api/rooms');
        if (!res.ok) return;
        const rooms = await res.json();
        if (Array.isArray(rooms)) {
          setPublicRooms(rooms);
        }
      } catch (err) {}
    };

    const onConnect = async () => {
      const ecdhPair = getOrCreateSessionEcdhKeyPair();

      if (!isServerless && !socket?.isServerless) {
        try {
          const nonceArr = new Uint8Array(16);
          if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
            window.crypto.getRandomValues(nonceArr);
          }
          const nonceHex = Array.from(nonceArr).map((b) => b.toString(16).padStart(2, '0')).join('') || String(Date.now());
          const idRes = await emitWithAck('server-identity-challenge', { nonce: nonceHex });
          if (idRes && idRes.success) {
            const check = await verifyServerIdentityChallenge(idRes, nonceHex);
            setServerIdentityStatus({ ...check, isServerless: false });
            if (check.mitmAlert) {
              addToast(check.reason, 'error');
            }
          }
        } catch (e) {}
      } else {
        setServerIdentityStatus({
          verified: true,
          isServerless: true,
          fingerprint: await computeKeyFingerprint(ecdhPair.publicKeyBytes)
        });
      }

      const currentU = usernameRef.current;
      if (currentU) {
        try {
          const sToken = sessionStorage.getItem('astra_session_token');
          await emitWithAck('set-username', {
            username: currentU,
            sessionToken: sToken,
            ecdhPubKey: ecdhPair.publicKeyBase64
          });
        } catch (e) {}
      }

      // Re-register all joined rooms on the server so this socket joins all room channels
      const currentRooms = Object.keys(joinedRoomsRef.current);
      for (const rId of currentRooms) {
        try {
          const rData = joinedRoomsRef.current[rId];
          await emitWithAck('join-room', {
            roomId: rId,
            username: currentU,
            inviteToken: null,
            isRejoin: true,
            name: rData?.info?.name,
            emoji: rData?.info?.emoji,
            isPublic: rData?.info?.isPublic,
            isDirect: rData?.info?.isDirect || rData?.isDirect,
            targetUser: rData?.info?.targetUser,
            hasPassphrase: rData?.info?.hasPassphrase,
            publicKey: rData?.base64Key || rData?.info?.publicKey
          });
        } catch (e) {
          console.warn('Rejoin failed for room:', rId, e);
        }
      }

      await fetchPublicRooms();
    };

    const onPublicRoomsUpdated = (rooms) => {
      setPublicRooms(rooms || []);
    };

    const onUserJoined = ({ roomId, user, users }) => {
      cacheUsersEcdhKeys([user, ...(users || [])]);
      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;

        // Deduplication: prevent duplicate user-joined message if user is already in the room
        const alreadyExists = roomData.users.some((u) => u.socketId === user.socketId);
        if (alreadyExists) {
          return {
            ...prev,
            [roomId]: {
              ...roomData,
              users: users || roomData.users
            }
          };
        }

        const systemMsg = {
          id: `sys-${Date.now()}-${Math.random()}`,
          isSystem: true,
          text: `"${user.username}" joined the room.`
        };

        return {
          ...prev,
          [roomId]: {
            ...roomData,
            users: users || [...roomData.users, user],
            messages: appendBoundedMessage(roomData.messages, systemMsg)
          }
        };
      });
    };

    const onUserLeft = ({ roomId, leavingUser, newAdmin, remainingUsers }) => {
      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;

        let msgs = [...roomData.messages];
        if (leavingUser) {
          msgs = appendBoundedMessage(msgs, {
            id: `sys-left-${Date.now()}`,
            isSystem: true,
            text: `"${leavingUser.username}" left the room.`
          });
        }
        if (newAdmin) {
          const isMeNewAdmin = newAdmin.socketId === socketId;
          msgs = appendBoundedMessage(msgs, {
            id: `sys-admin-${Date.now()}`,
            isSystem: true,
            text: isMeNewAdmin
              ? '👑 You are now the room administrator.'
              : `👑 "${newAdmin.username}" is now the room administrator.`
          });
        }

        let updatedActiveCall = roomData.info?.activeCall || null;
        if (updatedActiveCall && leavingUser) {
          const remainingCallParticipants = (updatedActiveCall.participants || []).filter(
            (p) => p.socketId !== leavingUser.socketId && p.username !== leavingUser.username
          );
          if (remainingCallParticipants.length === 0 || roomData.info?.isDirect) {
            updatedActiveCall = null;
          } else {
            updatedActiveCall = {
              ...updatedActiveCall,
              participants: remainingCallParticipants
            };
          }
        }

        return {
          ...prev,
          [roomId]: {
            ...roomData,
            info: {
              ...roomData.info,
              activeCall: updatedActiveCall
            },
            users: remainingUsers || roomData.users.filter((u) => u.socketId !== leavingUser?.socketId),
            messages: msgs
          }
        };
      });
    };

    const onUserKicked = ({ roomId, kickedUser, remainingUsers }) => {
      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;

        return {
          ...prev,
          [roomId]: {
            ...roomData,
            users: remainingUsers || roomData.users.filter((u) => u.socketId !== kickedUser.socketId),
            messages: appendBoundedMessage(roomData.messages, {
              id: `sys-kick-${Date.now()}`,
              isSystem: true,
              text: `"${kickedUser.username}" was removed by administrator.`
            })
          }
        };
      });
    };

    const onKickedFromRoom = ({ roomId, reason }) => {
      addToast(reason || 'You were removed from the room.', 'error');
      setJoinedRooms((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      removeRoomKey(roomId);
      if (activeRoomId === roomId) {
        setActiveRoomId(null);
      }
    };

    const onRoomDeleted = ({ roomId, roomName, message }) => {
      removeRoomKey(roomId);
      setJoinedRooms((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      if (activeRoomId === roomId) {
        setActiveRoomId(null);
      }
      addToast(message || `Room "${roomName}" was deleted by the administrator.`, 'error');
    };

    const onNewMessage = async (envelope) => {
      const { id, roomId, iv, ciphertext, timestamp, senderEcdhPubKey, recipientEcdhPubKey, cryptoVersion } = envelope;
      const sender = typeof envelope.sender === 'object' && envelope.sender !== null
        ? (envelope.sender.username || 'Anonymous')
        : (envelope.sender || 'Anonymous');

      // Cache peer's ephemeral X25519 pubkey if carried on envelope
      if (sender && senderEcdhPubKey && sender.toLowerCase() !== (usernameRef.current || '').toLowerCase()) {
        peerEcdhKeysRef.current.set(sender.trim().toLowerCase(), senderEcdhPubKey);
      }

      // Ignore incoming messages from blocked users
      if (blockedUsersRef.current.includes(sender)) {
        return;
      }

      // Deduplicate identical message ID before Replay Guard
      const existingRoom = joinedRoomsRef.current[roomId];
      if (existingRoom?.messages?.some((m) => m.id === id)) {
        return;
      }

      // Replay Attack Protection (in-memory IV ring buffer)
      const replayKey = `${roomId}:${iv}`;
      if (iv && isReplayDetected(replayKey)) {
        console.warn(`[Security] Dropped replayed ciphertext IV in room ${roomId}`);
        return;
      }
      if (iv) {
        recordSeenIV(replayKey);
      }

      // Auto-accept incoming direct message room
      if (roomId.startsWith('dm-') && !joinedRoomsRef.current[roomId]) {
        const myName = usernameRef.current;
        if (myName && sender !== myName) {
          try {
            const myEcdh = getOrCreateSessionEcdhKeyPair();
            let dmCryptoKey = null;
            let keyMode = 'legacy-fallback';
            let peerPub = senderEcdhPubKey || peerEcdhKeysRef.current.get(sender.trim().toLowerCase()) || null;
            let safetyNumber = null;

            if (cryptoVersion === 'x25519-ecdh-v1' && peerPub) {
              dmCryptoKey = await deriveEcdhSharedAesKey(peerPub, roomId);
              keyMode = 'x25519-ecdh';
              safetyNumber = computePairSafetyNumber(myEcdh.publicKeyBase64, peerPub);
            } else {
              const sortedPair = [myName.toLowerCase(), sender.toLowerCase()].sort();
              const dmPassphrase = `astra-dm-e2ee-${sortedPair.join('-')}`;
              dmCryptoKey = await deriveKeyFromPassphrase(dmPassphrase, roomId);
            }

            const base64Key = await exportKeyToBase64(dmCryptoKey);
            const keyFingerprint = await computeKeyFingerprint(dmCryptoKey);
            setRoomKey(roomId, dmCryptoKey);

            const result = await decryptPayload(dmCryptoKey, iv, ciphertext);
            const newMsg = {
              id,
              sender,
              senderSocketId: envelope.senderSocketId,
              timestamp,
              plaintext: result.text,
              images: result.images || [],
              replyTo: result.replyTo,
              isSystem: false
            };

            const dmRoomInfo = {
              id: roomId,
              name: `@${sender}`,
              isPublic: false,
              isDirect: true,
              targetUser: sender,
              keyMode,
              peerEcdhPubKey: peerPub,
              safetyNumber,
              keyFingerprint
            };

            setJoinedRooms((prev) => ({
              ...prev,
              [roomId]: {
                info: dmRoomInfo,
                key: dmCryptoKey,
                base64Key,
                users: [
                  { username: sender, ecdhPubKey: peerPub, isAdmin: false },
                  { username: myName, ecdhPubKey: myEcdh.publicKeyBase64, isAdmin: false }
                ],
                messages: [newMsg],
                unreadCount: 1
              }
            }));

            // Sync socket room membership on server
            emitWithAck('join-room', {
              roomId,
              username: myName,
              isDirect: true,
              targetUser: sender
            }).catch(() => {});

            const isMuted = mutedRoomsRef.current.includes(roomId);
            if (!isMuted) {
              if (soundEnabledRef.current) {
                playNotificationSound();
              }
              const previewText = result.text
                ? (result.text.length > 80 ? result.text.slice(0, 80) + '...' : result.text)
                : (result.images?.length ? '📷 Sent an encrypted image' : '🔒 New direct message');
              const notif = showBrowserNotification(`@${sender} (Direct)`, {
                body: previewText,
                tag: `astra-msg-${roomId}-${id}`
              });
              if (notif) {
                notif.onclick = () => {
                  window.focus();
                  setActiveRoomId(roomId);
                };
              }
            }
            return;
          } catch (e) {
            console.warn('Failed auto-accepting DM:', e);
          }
        }
      }

      let roomSnapshot = joinedRoomsRef.current[roomId];
      let key = getRoomKey(roomId) || roomSnapshot?.key;
      let dmUpgradePatch = null;

      // Dynamic X25519 ECDH key resolution / rotation handling for Direct Messages
      if (roomId.startsWith('dm-') && cryptoVersion === 'x25519-ecdh-v1') {
        const myNameLower = (usernameRef.current || '').toLowerCase();
        const isSelfEcho = sender.toLowerCase() === myNameLower;
        const ecdhPeerPub = isSelfEcho ? recipientEcdhPubKey : senderEcdhPubKey;
        if (ecdhPeerPub) {
          const alreadySynced =
            key &&
            roomSnapshot?.info?.keyMode === 'x25519-ecdh' &&
            roomSnapshot?.info?.peerEcdhPubKey === ecdhPeerPub;
          if (!alreadySynced) {
            try {
              const derivedKey = await deriveEcdhSharedAesKey(ecdhPeerPub, roomId);
              key = derivedKey;
              setRoomKey(roomId, derivedKey);
              const myEcdh = getOrCreateSessionEcdhKeyPair();
              dmUpgradePatch = {
                key: derivedKey,
                base64Key: await exportKeyToBase64(derivedKey),
                keyMode: 'x25519-ecdh',
                peerEcdhPubKey: ecdhPeerPub,
                safetyNumber: computePairSafetyNumber(myEcdh.publicKeyBase64, ecdhPeerPub),
                keyFingerprint: await computeKeyFingerprint(derivedKey)
              };
            } catch (e) {
              console.warn('[ECDH] Failed deriving dynamic DM key:', e);
            }
          }
        }
      }

      let text = null;
      let images = [];
      let replyTo = null;

      if (key) {
        const result = await decryptPayload(key, iv, ciphertext);
        text = result.text;
        images = result.images || [];
        replyTo = result.replyTo;
      }

      const mentionsMe = Boolean(
        usernameRef.current &&
        text &&
        extractMentionedUsernames(text).some((u) => u.toLowerCase() === usernameRef.current.toLowerCase())
      );

      const newMsg = {
        id,
        sender,
        senderSocketId: envelope.senderSocketId,
        timestamp,
        plaintext: text,
        images,
        replyTo,
        mentionsMe,
        isSystem: false
      };

      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;
        if (roomData.messages.some((m) => m.id === id)) return prev;

        const isCurrentActive = activeRoomIdRef.current === roomId;
        const updatedMessages = appendBoundedMessage(roomData.messages, newMsg);

        return {
          ...prev,
          [roomId]: {
            ...roomData,
            ...(dmUpgradePatch ? { key: dmUpgradePatch.key, base64Key: dmUpgradePatch.base64Key } : {}),
            info: dmUpgradePatch
              ? {
                  ...roomData.info,
                  keyMode: dmUpgradePatch.keyMode,
                  peerEcdhPubKey: dmUpgradePatch.peerEcdhPubKey,
                  safetyNumber: dmUpgradePatch.safetyNumber,
                  keyFingerprint: dmUpgradePatch.keyFingerprint
                }
              : roomData.info,
            messages: updatedMessages,
            unreadCount: isCurrentActive ? 0 : roomData.unreadCount + 1
          }
        };
      });

      // Notifications & Sound for incoming message (extra highlight when @mentioned)
      if (sender !== usernameRef.current) {
        const isMuted = mutedRoomsRef.current.includes(roomId);
        if (!isMuted || mentionsMe) {
          if (soundEnabledRef.current || mentionsMe) {
            playNotificationSound();
          }

          const roomInfo = joinedRoomsRef.current[roomId]?.info;
          const roomTitle = mentionsMe
            ? `🔔 @${sender} mentioned you in ${roomInfo?.name || 'Astra Chat'}`
            : roomInfo?.isDirect
            ? `@${sender}`
            : `${sender} (${roomInfo?.name || 'Astra Chat'})`;
          const bodyPreview = text
            ? (text.length > 80 ? text.slice(0, 80) + '...' : text)
            : (images.length > 0 ? '📷 Sent an encrypted image' : '🔒 New encrypted message');

          const notif = showBrowserNotification(roomTitle, {
            body: bodyPreview,
            tag: `astra-msg-${roomId}-${id}`
          });
          if (notif) {
            notif.onclick = () => {
              window.focus();
              setActiveRoomId(roomId);
            };
          }
        }
      }
    };

    const onMessageDeleted = ({ roomId, messageId }) => {
      cancelFileTransfer?.(messageId, 'Message was deleted.');

      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;
        return {
          ...prev,
          [roomId]: {
            ...roomData,
            messages: roomData.messages.filter((m) => m.id !== messageId && m.transferId !== messageId)
          }
        };
      });
    };

    const onMessageEdited = async ({ roomId, messageId, iv, ciphertext, editedAt }) => {
      const key = getRoomKey(roomId) || joinedRoomsRef.current[roomId]?.key;
      let text = null;
      if (key && iv && ciphertext) {
        try {
          const res = await decryptPayload(key, iv, ciphertext);
          text = res.text;
        } catch (e) {
          console.warn('[MessageEdit] Decrypt error:', e);
        }
      }

      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;
        const updatedMessages = roomData.messages.map((m) => {
          if (m.id === messageId) {
            return {
              ...m,
              plaintext: text || m.plaintext,
              isEdited: true,
              editedAt: editedAt || Date.now()
            };
          }
          return m;
        });

        return {
          ...prev,
          [roomId]: {
            ...roomData,
            messages: updatedMessages
          }
        };
      });
    };

    const onUserTyping = ({ roomId, username: typingUser, isTyping }) => {
      setTypingMap((prev) => {
        const currentList = prev[roomId] || [];
        if (isTyping) {
          if (currentList.includes(typingUser)) return prev;
          return { ...prev, [roomId]: [...currentList, typingUser] };
        } else {
          if (!currentList.includes(typingUser)) return prev;
          return { ...prev, [roomId]: currentList.filter((u) => u !== typingUser) };
        }
      });
    };

    const onCallStarted = ({ roomId, call }) => {
      let didStartNew = false;
      setJoinedRooms((prev) => {
        let roomData = prev[roomId];
        if (!roomData) {
          if (roomId && roomId.startsWith('dm-')) {
            const parts = roomId.slice(3).split('-');
            const partner = parts.find((p) => p.toLowerCase() !== (username || '').toLowerCase()) || 'User';
            roomData = {
              info: {
                id: roomId,
                name: `@${partner}`,
                isPublic: false,
                isDirect: true,
                targetUser: partner,
                activeCall: call
              },
              key: null,
              base64Key: null,
              users: [],
              messages: [],
              unreadCount: 0
            };
          } else {
            return prev;
          }
        }
        const alreadyActive = Boolean(roomData.info?.activeCall);
        if (!alreadyActive) didStartNew = true;
        return {
          ...prev,
          [roomId]: {
            ...roomData,
            info: { ...roomData.info, activeCall: call },
            messages: alreadyActive
              ? (roomData.messages || [])
              : [
                  ...(roomData.messages || []),
                  {
                    id: `sys-call-start-${Date.now()}`,
                    isSystem: true,
                    text: '📞 Voice/Video call started in this conversation.'
                  }
                ]
          }
        };
      });
      if (didStartNew) {
        addToast('A call has started in this conversation.', 'info');
        if (soundEnabledRef.current) playNotificationSound();
      }
    };

    const onCallEnded = ({ roomId }) => {
      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData || !roomData.info?.activeCall) return prev;
        const msgs = roomData.messages || [];
        const lastMsg = msgs[msgs.length - 1];
        const alreadyLoggedEnd = lastMsg?.isSystem && lastMsg?.text === '🔴 Call ended.';
        return {
          ...prev,
          [roomId]: {
            ...roomData,
            info: { ...roomData.info, activeCall: null },
            messages: alreadyLoggedEnd
              ? msgs
              : [
                  ...msgs,
                  {
                    id: `sys-call-end-${Date.now()}`,
                    isSystem: true,
                    text: '🔴 Call ended.'
                  }
                ]
          }
        };
      });
    };

    const onUserJoinedCall = ({ roomId, participant }) => {
      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;
        const currentActiveCall = roomData.info?.activeCall || { participantCount: 0, participants: [] };
        const currentParts = currentActiveCall.participants || [];
        const exists = currentParts.some((p) => p.socketId === participant.socketId);
        const updatedParts = exists ? currentParts : [...currentParts, participant];
        return {
          ...prev,
          [roomId]: {
            ...roomData,
            info: {
              ...roomData.info,
              activeCall: {
                ...currentActiveCall,
                participantCount: updatedParts.length,
                participants: updatedParts
              }
            }
          }
        };
      });
    };

    const onUserLeftCall = ({ roomId, leftUser, remainingParticipants }) => {
      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData || !roomData.info?.activeCall) return prev;
        const updatedParticipants = remainingParticipants ||
          (roomData.info.activeCall.participants || []).filter(
            (p) =>
              p.socketId !== leftUser?.socketId &&
              (!leftUser?.username || p.username !== leftUser.username)
          );
        return {
          ...prev,
          [roomId]: {
            ...roomData,
            info: {
              ...roomData.info,
              activeCall: updatedParticipants.length === 0
                ? null
                : {
                    ...roomData.info.activeCall,
                    participantCount: updatedParticipants.length,
                    participants: updatedParticipants
                  }
            }
          }
        };
      });
    };

    const onIncomingFileOffer = (payload) => {
      const { transferId, roomId, fileMeta, sender } = payload;
      if (!socket || sender.socketId === socket.id) return;

      const p2pMessage = {
        id: transferId,
        sender: sender.username,
        senderSocketId: sender.socketId,
        timestamp: payload.timestamp || Date.now(),
        isP2PFile: true,
        transferId,
        fileMeta,
        scope: payload.scope || 'room',
        singleUse: Boolean(payload.singleUse),
        targetUsername: payload.targetUsername || null
      };

      setJoinedRooms((prev) => {
        const roomData = prev[roomId];
        if (!roomData) return prev;
        if (roomData.messages.some((m) => m.id === transferId || m.transferId === transferId)) {
          return prev;
        }
        return {
          ...prev,
          [roomId]: {
            ...roomData,
            messages: appendBoundedMessage(roomData.messages, p2pMessage),
            unreadCount: activeRoomIdRef.current === roomId ? 0 : roomData.unreadCount + 1
          }
        };
      });

      if (!mutedRoomsRef.current.includes(roomId)) {
        if (soundEnabledRef.current) {
          playNotificationSound();
        }
        showBrowserNotification(`@${sender.username} offered a P2P file`, {
          body: `${fileMeta.name} (${(fileMeta.size / (1024 * 1024)).toFixed(1)} MB)`,
          tag: `astra-file-${transferId}`
        });
      }
    };

    const onSessionExpired = () => {
      handleInactivityWipeRef.current?.();
    };

    if (socket.connected) {
      onConnect();
    } else {
      fetchPublicRooms();
    }

    socket.on('connect', onConnect);
    socket.on('public-rooms-updated', onPublicRoomsUpdated);
    socket.on('user-joined', onUserJoined);
    socket.on('user-left', onUserLeft);
    socket.on('user-kicked', onUserKicked);
    socket.on('kicked-from-room', onKickedFromRoom);
    socket.on('room-deleted', onRoomDeleted);
    socket.on('new-message', onNewMessage);
    socket.on('message-deleted', onMessageDeleted);
    socket.on('message-edited', onMessageEdited);
    socket.on('user-typing', onUserTyping);
    socket.on('call-started', onCallStarted);
    socket.on('call-ended', onCallEnded);
    socket.on('user-joined-call', onUserJoinedCall);
    socket.on('user-left-call', onUserLeftCall);
    socket.on('file-transfer-offer', onIncomingFileOffer);
    socket.on('session-expired', onSessionExpired);

    return () => {
      socket.off('connect', onConnect);
      socket.off('public-rooms-updated', onPublicRoomsUpdated);
      socket.off('user-joined', onUserJoined);
      socket.off('user-left', onUserLeft);
      socket.off('user-kicked', onUserKicked);
      socket.off('kicked-from-room', onKickedFromRoom);
      socket.off('room-deleted', onRoomDeleted);
      socket.off('new-message', onNewMessage);
      socket.off('message-deleted', onMessageDeleted);
      socket.off('message-edited', onMessageEdited);
      socket.off('user-typing', onUserTyping);
      socket.off('call-started', onCallStarted);
      socket.off('call-ended', onCallEnded);
      socket.off('user-joined-call', onUserJoinedCall);
      socket.off('user-left-call', onUserLeftCall);
      socket.off('file-transfer-offer', onIncomingFileOffer);
      socket.off('session-expired', onSessionExpired);
    };
  }, [socket]);

  // Handle Create Room
  const handleCreateRoom = async ({
    name,
    emoji,
    isPublic,
    cryptoMode,
    passphrase,
    preGeneratedKey,
    preGeneratedBase64
  }) => {
    if (!username) {
      setShowUsernameModal(true);
      return;
    }

    try {
      const hasPassphrase = cryptoMode === 'passphrase';
      const res = await emitWithAck('create-room', {
        name,
        emoji,
        isPublic,
        hasPassphrase,
        publicKey: isPublic && !hasPassphrase ? preGeneratedBase64 : null,
        username
      });

      const newRoomId = res.room.id;
      let finalKeyObj = preGeneratedKey;
      let finalBase64 = preGeneratedBase64;

      if (cryptoMode === 'passphrase') {
        finalKeyObj = await deriveKeyFromPassphrase(passphrase, newRoomId);
        finalBase64 = null;
      }

      setRoomKey(newRoomId, finalKeyObj);
      const keyFingerprint = finalKeyObj ? await computeKeyFingerprint(finalKeyObj) : null;
      const myEcdh = getOrCreateSessionEcdhKeyPair();

      const creatorUser = res.user || {
        socketId: socket?.id || 'creator',
        username: username || 'User',
        ecdhPubKey: myEcdh.publicKeyBase64,
        isAdmin: true
      };

      setJoinedRooms((prev) => ({
        ...prev,
        [newRoomId]: {
          info: { ...res.room, keyFingerprint },
          key: finalKeyObj,
          base64Key: finalBase64,
          isCreator: true,
          users: [creatorUser],
          messages: [
            {
              id: `sys-create-${Date.now()}`,
              isSystem: true,
              text: `Room "${res.room.name}" created with 256-bit End-to-End Encryption.`
            }
          ],
          unreadCount: 0
        }
      }));

      if (isPublic && res.room) {
        setPublicRooms((prev) => [res.room, ...prev.filter((r) => r.id !== res.room.id)]);
      }

      setActiveRoomId(newRoomId);
      addToast(`Room "${res.room.name}" created successfully.`, 'success');
    } catch (err) {
      addToast(err.message || 'Error creating room.', 'error');
    }
  };

  const joinRoomWithKeyRef = useRef(joinRoomWithKey);
  joinRoomWithKeyRef.current = joinRoomWithKey;

  // Handle Join Public Room from Explore
  const handleJoinPublicRoom = useCallback(async (room) => {
    if (joinedRoomsRef.current[room.id]) {
      setActiveRoomId(room.id);
      return;
    }

    const currentUser = usernameRef.current;

    // 1. If room has a known public key, join directly with 1 click!
    if (room.publicKey) {
      await joinRoomWithKeyRef.current(room.id, room.publicKey, currentUser);
      return;
    }

    // 2. If room requires a passphrase
    if (room.hasPassphrase) {
      setJoinKeyRoom(room);
      return;
    }

    // 3. If client already has the key in memory
    if (hasRoomKey(room.id)) {
      const keyObj = getRoomKey(room.id);
      await joinRoomWithKeyRef.current(room.id, keyObj, currentUser);
      return;
    }

    // Prompt key/passphrase
    setJoinKeyRoom(room);
  }, []);

  // Handle Manual Refresh of Public Rooms
  const handleRefreshPublicRooms = useCallback(async () => {
    try {
      const rooms = await emitWithAck('get-public-rooms');
      if (Array.isArray(rooms)) {
        setPublicRooms(rooms);
        addToast('Explore rooms list refreshed.', 'info');
        return;
      }
    } catch (e) {
      // Fallback to REST endpoint
    }
    try {
      if (window.location.hostname.endsWith('github.io')) return;
      const res = await fetch('/api/rooms');
      if (!res.ok) return;
      const rooms = await res.json();
      if (Array.isArray(rooms)) {
        setPublicRooms(rooms);
        addToast('Explore rooms list refreshed.', 'info');
      }
    } catch (err) {}
  }, [emitWithAck, addToast]);

  // Confirm key from modal
  const handleConfirmRoomKey = useCallback(async (roomId, keyObj, base64) => {
    await joinRoomWithKeyRef.current(roomId, keyObj || base64, usernameRef.current);
  }, []);

  // Handle Leave Room
  const handleLeaveRoom = useCallback(async (roomId = activeRoomIdRef.current) => {
    if (!roomId) return;
    const leavingRoomData = joinedRoomsRef.current[roomId];
    if (isInCallRef.current && callRoomIdRef.current === roomId) {
      await leaveCall();
      setShowCallModal(false);
      setIsCallModalMinimized(false);
    }
    try {
      await emitWithAck('leave-room', { roomId });
      removeRoomKey(roomId);

      if (leavingRoomData?.info?.isPublic && !leavingRoomData?.info?.isDirect) {
        const remainingCount = Math.max(0, (leavingRoomData.users?.length || 1) - 1);
        if (remainingCount === 0) {
          setPublicRooms((prev) =>
            (Array.isArray(prev) ? prev : []).filter((r) => (r.roomId || r.id) !== roomId)
          );
        } else {
          const preservedMeta = {
            id: roomId,
            roomId,
            name: leavingRoomData.info.name,
            emoji: leavingRoomData.info.emoji || '💬',
            isPublic: true,
            isPrivate: false,
            hasPassphrase: Boolean(leavingRoomData.info.hasPassphrase),
            publicKey: leavingRoomData.base64Key || leavingRoomData.info.publicKey || null,
            userCount: remainingCount,
            activeCall: null
          };
          setPublicRooms((prev) => {
            const list = Array.isArray(prev) ? prev : [];
            const idx = list.findIndex((r) => (r.roomId || r.id) === roomId);
            if (idx >= 0) {
              const updated = [...list];
              updated[idx] = { ...updated[idx], ...preservedMeta };
              return updated;
            }
            return [preservedMeta, ...list];
          });
        }
      }

      setJoinedRooms((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });

      if (activeRoomIdRef.current === roomId) {
        const remainingIds = Object.keys(joinedRoomsRef.current).filter((id) => id !== roomId);
        setActiveRoomId(remainingIds.length > 0 ? remainingIds[0] : null);
      }

      addToast('Left room.', 'info');
    } catch (err) {
      addToast(err.message || 'Error leaving room.', 'error');
    }
  }, [emitWithAck, leaveCall, addToast]);

  // Handle Kick User (Admin only)
  const handleKickUser = useCallback(async (roomId, targetSocketId) => {
    try {
      await emitWithAck('kick-user', { roomId, targetSocketId });
      addToast('User removed successfully.', 'success');
    } catch (err) {
      addToast(err.message || 'Error removing user.', 'error');
    }
  }, [emitWithAck, addToast]);

  // Handle Delete / Destroy Room Permanently (Admin only)
  const handleDeleteRoom = useCallback(async (roomId) => {
    if (isInCallRef.current && callRoomIdRef.current === roomId) {
      leaveCall();
      setShowCallModal(false);
      setIsCallModalMinimized(false);
    }
    try {
      await emitWithAck('delete-room', { roomId });
      removeRoomKey(roomId);
      setJoinedRooms((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      setPublicRooms((prev) => prev.filter((r) => (r.id || r.roomId) !== roomId));
      if (activeRoomIdRef.current === roomId) {
        setActiveRoomId(null);
      }
      addToast('Room was permanently deleted.', 'info');
    } catch (err) {
      addToast(err.message || 'Error deleting room.', 'error');
    }
  }, [emitWithAck, leaveCall, addToast]);

  // Lookup helper for peer X25519 ECDH public key (RAM -> active rooms -> online list -> signaling lookup)
  const resolvePeerEcdhPublicKey = useCallback(async (targetUsername) => {
    if (!targetUsername) return null;
    const targetLower = targetUsername.trim().toLowerCase();

    const cached = peerEcdhKeysRef.current.get(targetLower);
    if (cached) return cached;

    for (const r of Object.values(joinedRoomsRef.current || {})) {
      const match = (r?.users || []).find(
        (u) => u?.username?.trim().toLowerCase() === targetLower && u?.ecdhPubKey
      );
      if (match?.ecdhPubKey) {
        peerEcdhKeysRef.current.set(targetLower, match.ecdhPubKey);
        return match.ecdhPubKey;
      }
    }

    if (typeof window !== 'undefined' && Array.isArray(window._astraKnownUsers)) {
      const hit = window._astraKnownUsers.find(
        (u) => u?.username?.trim().toLowerCase() === targetLower && u?.ecdhPubKey
      );
      if (hit?.ecdhPubKey) {
        peerEcdhKeysRef.current.set(targetLower, hit.ecdhPubKey);
        return hit.ecdhPubKey;
      }
    }

    try {
      const res = await emitWithAck('get-peer-key', { targetUsername });
      if (res?.success && res.ecdhPubKey) {
        peerEcdhKeysRef.current.set(targetLower, res.ecdhPubKey);
        return res.ecdhPubKey;
      }
    } catch (e) {}

    return null;
  }, [emitWithAck]);

  // Handle Send Encrypted Message with Anti-Spam + Reply + Inline E2EE Images + X25519 ECDH
  const handleSendMessage = useCallback(async (plaintext = '', replyTo = null, images = []) => {
    const cleanText = typeof plaintext === 'string' ? plaintext.trim() : '';
    const safeImages = Array.isArray(images)
      ? images.filter((img) => img && isSafeImageDataUrl(img.dataUrl)).slice(0, MAX_INLINE_IMAGES_PER_MSG)
      : [];

    const roomId = activeRoomIdRef.current;
    if (!roomId || (!cleanText && safeImages.length === 0)) return false;

    const roomData = joinedRoomsRef.current[roomId];
    if (!roomData) return false;

    const now = Date.now();
    const cooldownUntil = spamCooldownUntilRef.current;
    if (cooldownUntil && now < cooldownUntil) {
      if (now - spamToastAtRef.current > 1500) {
        spamToastAtRef.current = now;
        addToast(
          `Anti-spam: Please wait ${Math.ceil((cooldownUntil - now) / 1000)}s before sending.`,
          'error'
        );
      }
      return false;
    }

    const windowStart = now - 3000;
    recentMsgTimestampsRef.current = recentMsgTimestampsRef.current.filter((t) => t > windowStart);
    if (recentMsgTimestampsRef.current.length >= 5) {
      const waitMs = Math.max(1000, recentMsgTimestampsRef.current[0] + 3000 - now);
      setSpamCooldownUntil(now + waitMs);
      if (now - spamToastAtRef.current > 1500) {
        spamToastAtRef.current = now;
        addToast('Anti-spam: Too many messages sent (max 5 in 3s). Please wait a moment.', 'error');
      }
      return false;
    }

    try {
      let key = roomData.key || getRoomKey(roomId);
      let ecdhEnvelopeMeta = {};

      // Use true X25519 ECDH pairwise key whenever peer's public key is available for Direct Messages
      if (roomData.info?.isDirect || roomId.startsWith('dm-')) {
        const targetName =
          roomData.info?.targetUser ||
          (roomData.info?.name || '').replace(/^@/, '');
        const latestPeerPub =
          (targetName ? await resolvePeerEcdhPublicKey(targetName) : null) ||
          roomData.info?.peerEcdhPubKey ||
          null;

        if (latestPeerPub) {
          const myEcdh = getOrCreateSessionEcdhKeyPair();
          const alreadySynced =
            key &&
            roomData.info?.peerEcdhPubKey === latestPeerPub &&
            roomData.info?.keyMode === 'x25519-ecdh';

          if (!alreadySynced) {
            key = await deriveEcdhSharedAesKey(latestPeerPub, roomId);
            setRoomKey(roomId, key);
            const safetyNumber = computePairSafetyNumber(myEcdh.publicKeyBase64, latestPeerPub);
            const keyFingerprint = await computeKeyFingerprint(key);

            setJoinedRooms((prev) => {
              const cur = prev[roomId];
              if (!cur) return prev;
              return {
                ...prev,
                [roomId]: {
                  ...cur,
                  key,
                  info: {
                    ...cur.info,
                    keyMode: 'x25519-ecdh',
                    peerEcdhPubKey: latestPeerPub,
                    safetyNumber,
                    keyFingerprint
                  }
                }
              };
            });
          }

          ecdhEnvelopeMeta = {
            senderEcdhPubKey: myEcdh.publicKeyBase64,
            recipientEcdhPubKey: latestPeerPub,
            cryptoVersion: 'x25519-ecdh-v1'
          };
        }
      }

      if (!key) {
        throw new Error('Encryption key is not available for this room.');
      }

      // JSON payload containing text, optional inline images, and optional replyTo
      const payloadObj = {
        text: cleanText,
        ...(safeImages.length > 0 ? { images: safeImages } : {}),
        replyTo: replyTo ? { id: replyTo.id, sender: replyTo.sender, text: replyTo.text } : null
      };

      // Web Crypto API AES-256-GCM Encryption before transmission
      const { iv, ciphertext } = await encryptMessage(key, JSON.stringify(payloadObj));

      if (ciphertext.length > 62 * 1024) {
        addToast('Message + attached image size exceeds 64 KB E2EE frame limit. Remove an image or use P2P transfer.', 'error');
        return false;
      }

      recentMsgTimestampsRef.current.push(Date.now());

      const messagePayload = {
        id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        iv,
        ciphertext,
        ...ecdhEnvelopeMeta,
        clientTimestamp: Date.now()
      };

      await emitWithAck('send-message', {
        roomId,
        payload: messagePayload
      });
      return true;
    } catch (err) {
      const errMsg = err?.message || 'Error sending message.';
      if (errMsg.toLowerCase().includes('rate limit') || errMsg.toLowerCase().includes('anti-spam')) {
        setSpamCooldownUntil((prev) => Math.max(prev, Date.now() + 3000));
      }
      addToast(errMsg, 'error');
      return false;
    }
  }, [emitWithAck, resolvePeerEcdhPublicKey, addToast]);

  // Handle Delete Message (Instant local wipe + sync to peers)
  const handleDeleteMessage = useCallback(async (messageId) => {
    const roomId = activeRoomIdRef.current;
    if (!roomId || !messageId) return;

    // 1. Immediately cancel active P2P transfer if applicable
    cancelFileTransfer?.(messageId, 'Deleted by user.');

    // 2. Immediately remove from local state so UI updates instantaneously
    setJoinedRooms((prev) => {
      const roomData = prev[roomId];
      if (!roomData) return prev;
      return {
        ...prev,
        [roomId]: {
          ...roomData,
          messages: (roomData.messages || []).filter(
            (m) => m.id !== messageId && m.transferId !== messageId
          )
        }
      };
    });

    // 3. Notify room & peers to delete
    try {
      await emitWithAck('delete-message', {
        roomId,
        messageId
      });
      addToast('Message deleted.', 'info');
    } catch (err) {
      // Local deletion has already succeeded cleanly
      console.warn('[DeleteMessage] Network sync notice:', err.message);
    }
  }, [cancelFileTransfer, emitWithAck, addToast]);

  // Handle Edit Message (E2EE edit & broadcast to peers)
  const handleEditMessage = useCallback(async (messageId, newPlaintext) => {
    const roomId = activeRoomIdRef.current;
    if (!roomId || !messageId || !newPlaintext.trim()) return;
    const roomData = joinedRoomsRef.current[roomId];
    if (!roomData) return;

    try {
      const key = roomData.key || getRoomKey(roomId);
      if (!key) {
        throw new Error('Encryption key is not available for this room.');
      }

      const existingMsg = (roomData.messages || []).find((m) => m.id === messageId);
      const payloadObj = {
        text: newPlaintext.trim(),
        ...(existingMsg?.images?.length ? { images: existingMsg.images } : {}),
        replyTo: existingMsg?.replyTo || null,
        isEdited: true,
        editedAt: Date.now()
      };

      const { iv, ciphertext } = await encryptMessage(key, JSON.stringify(payloadObj));

      // Update local state immediately
      setJoinedRooms((prev) => {
        const r = prev[roomId];
        if (!r) return prev;
        return {
          ...prev,
          [roomId]: {
            ...r,
            messages: (r.messages || []).map((m) =>
              m.id === messageId
                ? { ...m, plaintext: newPlaintext.trim(), isEdited: true, editedAt: Date.now() }
                : m
            )
          }
        };
      });

      await emitWithAck('edit-message', {
        roomId,
        messageId,
        payload: { iv, ciphertext, clientTimestamp: Date.now() }
      });
      addToast('Message edited.', 'info');
    } catch (err) {
      addToast(err.message || 'Error editing message.', 'error');
    }
  }, [emitWithAck, addToast]);

  // Handle Direct Message (1-on-1 private E2EE chat)
  const handleStartDirectMessage = useCallback(async (targetUsername) => {
    const currentUser = usernameRef.current;
    if (!currentUser || !targetUsername || targetUsername.toLowerCase() === currentUser.toLowerCase()) {
      return;
    }

    // Deterministic DM room ID: e.g. "dm-alice-bob" (sorted alphabetically)
    const sortedPair = [currentUser.toLowerCase(), targetUsername.toLowerCase()].sort();
    const dmRoomId = `dm-${sortedPair.join('-')}`;

    if (joinedRoomsRef.current[dmRoomId]) {
      setActiveRoomId(dmRoomId);
      if (window.innerWidth < 768) {
        window.history.pushState({ chatRoom: dmRoomId }, '');
      }
      return;
    }

    try {
      // Attempt true X25519 ECDH shared key exchange with peer's ephemeral public key
      const myEcdh = getOrCreateSessionEcdhKeyPair();
      const peerPubKey = await resolvePeerEcdhPublicKey(targetUsername);
      let dmCryptoKey = null;
      let keyMode = 'legacy-fallback';
      let safetyNumber = null;

      if (peerPubKey) {
        dmCryptoKey = await deriveEcdhSharedAesKey(peerPubKey, dmRoomId);
        keyMode = 'x25519-ecdh';
        safetyNumber = computePairSafetyNumber(myEcdh.publicKeyBase64, peerPubKey);
      } else {
        const dmPassphrase = `astra-dm-e2ee-${sortedPair.join('-')}`;
        dmCryptoKey = await deriveKeyFromPassphrase(dmPassphrase, dmRoomId);
      }

      const base64Key = await exportKeyToBase64(dmCryptoKey);
      const keyFingerprint = await computeKeyFingerprint(dmCryptoKey);
      setRoomKey(dmRoomId, dmCryptoKey);

      // Join DM room on server (direct 2-person private room)
      const res = await emitWithAck('join-room', {
        roomId: dmRoomId,
        username: currentUser,
        inviteToken: null,
        isRejoin: true,
        isDirect: true,
        targetUser: targetUsername
      });

      const dmRoomInfo = {
        id: dmRoomId,
        name: `@${targetUsername}`,
        isPublic: false,
        isDirect: true,
        targetUser: targetUsername,
        keyMode,
        peerEcdhPubKey: peerPubKey,
        safetyNumber,
        keyFingerprint
      };

      setJoinedRooms((prev) => ({
        ...prev,
        [dmRoomId]: {
          info: dmRoomInfo,
          key: dmCryptoKey,
          base64Key,
          isDirect: true,
          users: res?.users || [
            { socketId: socketIdRef.current, username: currentUser, ecdhPubKey: myEcdh.publicKeyBase64, isAdmin: true },
            { username: targetUsername, ecdhPubKey: peerPubKey, isAdmin: true }
          ],
          messages: [],
          unreadCount: 0
        }
      }));

      setActiveRoomId(dmRoomId);
      if (window.innerWidth < 768) {
        window.history.pushState({ chatRoom: dmRoomId }, '');
      }
      addToast(
        peerPubKey
          ? `X25519 ECDH encrypted chat with @${targetUsername} ready.`
          : `Direct conversation with @${targetUsername} started (ECDH pending peer online).`,
        'success'
      );
    } catch (err) {
      addToast(err.message || 'Error opening direct message.', 'error');
    }
  }, [resolvePeerEcdhPublicKey, emitWithAck, addToast]);

  // Handle Typing notification (throttled outbound while continuous typing is in progress)
  const handleTyping = useCallback((isTyping) => {
    const roomId = activeRoomIdRef.current;
    if (!roomId || !socket) return;
    const now = Date.now();
    const last = lastTypingEmitRef.current;
    if (isTyping && last.roomId === roomId && last.isTyping && now - last.sentAt < 900) {
      return;
    }
    lastTypingEmitRef.current = { roomId, isTyping: Boolean(isTyping), sentAt: now };
    socket.emit('typing', { roomId, isTyping });
  }, [socket]);

  // Handle Start / Join Call
  const handleStartOrJoinCall = useCallback(async (roomId = activeRoomIdRef.current, isVideo = false) => {
    if (!roomId) return;
    let roomData = joinedRoomsRef.current[roomId];
    const currentUser = usernameRef.current;
    if (!roomData && roomId.startsWith('dm-')) {
      const parts = roomId.slice(3).split('-');
      const partner = parts.find((p) => p.toLowerCase() !== (currentUser || '').toLowerCase()) || 'User';
      await handleStartDirectMessage(partner);
      roomData = joinedRoomsRef.current[roomId];
    }
    if (!roomData) return;

    try {
      const cryptoKey = roomData.key || getRoomKey(roomId);
      await startOrJoinCall({
        roomId,
        isVideo,
        username: currentUser,
        cryptoKey
      });
      setShowCallModal(true);
      setIsCallModalMinimized(false);
      addToast('Call connected.', 'success');
    } catch (err) {
      addToast(err.message || 'Error connecting to call. Please grant microphone/camera permissions.', 'error');
    }
  }, [handleStartDirectMessage, startOrJoinCall, addToast]);

  // Active room data
  const currentRoom = activeRoomId ? joinedRooms[activeRoomId] : null;
  const currentRoomUsers = currentRoom?.users || EMPTY_ARRAY;
  const currentRoomMessages = currentRoom?.messages || EMPTY_ARRAY;
  const isDirectChat = Boolean(currentRoom?.isDirect || currentRoom?.info?.isDirect);
  const currentRoomIsAdmin = useMemo(
    () =>
      Boolean(
        isDirectChat ||
          currentRoom?.isCreator ||
          currentRoom?.info?.creatorSocketId === socketId ||
          (currentRoomUsers.length <= 1 && currentRoomUsers.length > 0) ||
          currentRoomUsers.some(
            (u) =>
              u &&
              ((socketId && u.socketId === socketId) ||
                (username && u.username && u.username.toLowerCase() === username.toLowerCase())) &&
              u.isAdmin
          )
      ),
    [isDirectChat, currentRoom?.isCreator, currentRoom?.info?.creatorSocketId, currentRoomUsers, socketId, username]
  );

  // Generate invite link for active room
  const inviteLink = useMemo(
    () =>
      currentRoom
        ? currentRoom.base64Key
          ? buildInviteLink(activeRoomId, currentRoom.base64Key)
          : `${window.location.origin}${window.location.pathname}#room=${activeRoomId}`
        : '',
    [currentRoom, activeRoomId]
  );

  const handleOpenUsernameModal = useCallback(() => setShowUsernameModal(true), []);
  const handleOpenOnboarding = useCallback(() => setShowOnboardingModal(true), []);
  const handleToggleDarkMode = useCallback(() => setDarkMode((prev) => !prev), []);
  const handleToggleSound = useCallback(() => setSoundEnabled((prev) => !prev), []);
  const handleOpenCreateRoomModal = useCallback(() => setShowCreateModal(true), []);
  const handleOpenAdminDashboard = useCallback(() => setShowAdminDashboard(true), []);
  const handleOpenMembersModal = useCallback(() => setShowMembersModal(true), []);
  const handleOpenInviteManager = useCallback(() => setShowInviteManagerModal(true), []);
  const handleOpenDeviceSettings = useCallback(() => setShowDeviceSettingsModal(true), []);
  const handleOpenCallModal = useCallback(() => {
    setShowCallModal(true);
    setIsCallModalMinimized(false);
  }, []);
  const handleSelectRoom = useCallback((id) => {
    setActiveRoomId(id);
    if (window.innerWidth < 768) {
      window.history.pushState({ chatRoom: id }, '');
    }
    setJoinedRooms((prev) => {
      const room = prev[id];
      if (!room || !room.unreadCount) return prev;
      return {
        ...prev,
        [id]: { ...room, unreadCount: 0 }
      };
    });
  }, []);
  const handleBackToSidebar = useCallback(() => {
    setActiveRoomId(null);
    if (window.innerWidth < 768 && window.history.state?.chatRoom) {
      window.history.back();
    }
  }, []);
  const handleLeaveCurrentRoom = useCallback(
    () => handleLeaveRoom(activeRoomIdRef.current),
    [handleLeaveRoom]
  );
  const handleDeleteCurrentRoom = useCallback(
    () => handleDeleteRoom(activeRoomIdRef.current),
    [handleDeleteRoom]
  );
  const handleKickCurrentRoomUser = useCallback(
    (targetSocketId) => handleKickUser(activeRoomIdRef.current, targetSocketId),
    [handleKickUser]
  );
  const handleStartCurrentRoomCall = useCallback(
    (isVideo) => handleStartOrJoinCall(activeRoomIdRef.current, isVideo),
    [handleStartOrJoinCall]
  );

  // Handle mobile browser back button / swipe back gesture
  useEffect(() => {
    const handlePopState = () => {
      if (activeRoomId && window.innerWidth < 768) {
        setActiveRoomId(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeRoomId]);

  return (
    <div className="fixed inset-0 flex w-full h-full overflow-hidden bg-white dark:bg-tg-dark select-none">
      {/* 5-minute Countdown Inactivity Alert */}
      <InactivityBanner remainingSeconds={countdownSeconds} onStayActive={resetActivity} />

      {/* Toast notifications */}
      <Toast toasts={toasts} onDismiss={dismissToast} />

      {/* Sidebar */}
      <Sidebar
        username={username}
        currentSocketId={socketId}
        onOpenUsernameModal={handleOpenUsernameModal}
        onOpenOnboarding={handleOpenOnboarding}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        isConnected={isConnected}
        isServerless={isServerless}
        joinedRooms={joinedRooms}
        activeRoomId={activeRoomId}
        onSelectRoom={handleSelectRoom}
        publicRooms={publicRooms}
        onJoinPublicRoom={handleJoinPublicRoom}
        onOpenCreateRoomModal={handleOpenCreateRoomModal}
        onOpenAdminDashboard={handleOpenAdminDashboard}
        onRefreshPublicRooms={handleRefreshPublicRooms}
        isMobileChatOpen={Boolean(activeRoomId)}
        mutedRooms={mutedRooms}
        onToggleMuteRoom={handleToggleMuteRoom}
      />

      {/* Main Chat Area */}
      <ChatArea
        room={currentRoom?.info}
        users={currentRoomUsers}
        messages={currentRoomMessages}
        currentUsername={username}
        currentSocketId={socketId}
        isAdmin={currentRoomIsAdmin}
        onSendMessage={handleSendMessage}
        onEditMessage={handleEditMessage}
        onDeleteMessage={handleDeleteMessage}
        onStartDirectMessage={handleStartDirectMessage}
        onToggleBlockUser={handleToggleBlockUser}
        isUserBlocked={Boolean(currentRoom?.isDirect && blockedUsers.includes(currentRoom?.info?.targetUser))}
        isRoomMuted={Boolean(activeRoomId && mutedRooms.includes(activeRoomId))}
        onToggleMuteRoom={handleToggleMuteRoom}
        onLeaveRoom={handleLeaveCurrentRoom}
        onDeleteRoom={handleDeleteCurrentRoom}
        onKickUser={handleKickCurrentRoomUser}
        onOpenMembersModal={handleOpenMembersModal}
        onOpenInviteManager={handleOpenInviteManager}
        onBackToSidebar={handleBackToSidebar}
        inviteLink={inviteLink}
        base64Key={currentRoom?.base64Key}
        emitWithAck={emitWithAck}
        addToast={addToast}
        typingUsers={typingMap[activeRoomId] || EMPTY_ARRAY}
        onTyping={handleTyping}
        activeCall={currentRoom?.info?.activeCall}
        isInCurrentRoomCall={isInCall && callRoomId === activeRoomId}
        onStartCall={handleStartCurrentRoomCall}
        onOpenCallModal={handleOpenCallModal}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        onOpenUsernameModal={handleOpenUsernameModal}
        onOpenDeviceSettings={handleOpenDeviceSettings}
        onSendP2PFile={handleSendP2PFile}
        p2pTransfers={p2pTransfers}
        onAcceptP2PFile={acceptFileTransfer}
        onDeclineP2PFile={declineFileTransfer}
        onCancelP2PFile={cancelFileTransfer}
        spamCooldownSeconds={spamCooldownSeconds}
        serverIdentityStatus={serverIdentityStatus}
      />

      {/* Modals & Popups */}
      {showOnboardingModal && (
        <React.Suspense fallback={null}>
          <OnboardingModal
            isOpen={showOnboardingModal}
            onClose={() => {
              setShowOnboardingModal(false);
              localStorage.setItem('astra_onboarding_shown', 'true');
            }}
            username={username}
          />
        </React.Suspense>
      )}

      <UsernameModal
        isOpen={showUsernameModal}
        currentUsername={username}
        onSave={handleSaveUsername}
        onClose={() => setShowUsernameModal(false)}
        isInitial={!hasSavedUsername}
      />

      {showCreateModal && (
        <React.Suspense fallback={null}>
          <CreateRoomModal
            isOpen={showCreateModal}
            onClose={() => setShowCreateModal(false)}
            onCreateRoom={handleCreateRoom}
          />
        </React.Suspense>
      )}

      {showMembersModal && (
        <React.Suspense fallback={null}>
          <RoomMembersModal
            isOpen={showMembersModal}
            onClose={() => setShowMembersModal(false)}
            room={currentRoom?.info}
            users={currentRoomUsers}
            currentSocketId={socketId}
            isAdmin={currentRoomIsAdmin}
            onKickUser={handleKickUser}
            onOpenInviteManager={handleOpenInviteManager}
            inviteLink={inviteLink}
          />
        </React.Suspense>
      )}

      {showInviteManagerModal && (
        <React.Suspense fallback={null}>
          <InviteManagerModal
            isOpen={showInviteManagerModal}
            onClose={() => setShowInviteManagerModal(false)}
            room={currentRoom?.info}
            base64Key={currentRoom?.base64Key}
            isAdmin={currentRoomIsAdmin}
            emitWithAck={emitWithAck}
            addToast={addToast}
          />
        </React.Suspense>
      )}

      {joinKeyRoom && (
        <React.Suspense fallback={null}>
          <JoinRoomKeyModal
            isOpen={Boolean(joinKeyRoom)}
            onClose={() => setJoinKeyRoom(null)}
            room={joinKeyRoom}
            onConfirmKey={handleConfirmRoomKey}
          />
        </React.Suspense>
      )}

      {showAdminDashboard && (
        <React.Suspense fallback={null}>
          <AdminDashboardModal
            isOpen={showAdminDashboard}
            joinedRooms={joinedRooms}
            publicRooms={publicRooms}
            currentUsername={username}
            currentSocketId={socketId}
            isServerless={isServerless}
            onDeleteRoom={handleDeleteRoom}
            onClose={() => {
              setShowAdminDashboard(false);
              const hash = (window.location.hash || '').toLowerCase();
              const path = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
              if (hash === '#astravistababy' || hash === '#admin') {
                window.history.replaceState(null, '', window.location.pathname || '/');
              } else if (path === '/astravistababy' || path === '/admin') {
                window.history.replaceState(null, '', '/');
              }
            }}
          />
        </React.Suspense>
      )}

      {showDeviceSettingsModal && (
        <React.Suspense fallback={null}>
          <DeviceSettingsModal
            isOpen={showDeviceSettingsModal}
            onClose={() => setShowDeviceSettingsModal(false)}
            devices={devices}
            selectedAudioDevice={selectedAudioDevice}
            selectedVideoDevice={selectedVideoDevice}
            onSelectAudioDevice={(id) => switchDevice('audioinput', id)}
            onSelectVideoDevice={(id) => switchDevice('videoinput', id)}
          />
        </React.Suspense>
      )}

      {/* WebRTC Video Call Modal */}
      {isInCall && (
        <React.Suspense fallback={null}>
          <CallModal
            isOpen={isInCall}
            isMinimized={isCallModalMinimized || !showCallModal}
            onToggleMinimize={() => {
              if (!showCallModal) {
                setShowCallModal(true);
                setIsCallModalMinimized(false);
              } else {
                setIsCallModalMinimized(!isCallModalMinimized);
              }
            }}
            roomName={joinedRooms[callRoomId]?.info?.name || 'Call'}
            localStream={localStream}
            remotePeers={remotePeers}
            currentUsername={username}
            isMuted={isMuted}
            isVideoOn={isVideoOn}
            isScreenSharing={isScreenSharing}
            isSpeakingSelf={isSpeakingSelf}
            isMediaE2EEActive={isMediaE2EEActive}
            callDuration={callDuration}
            onToggleAudio={toggleAudio}
            onToggleVideo={toggleVideo}
            onToggleScreenShare={toggleScreenShare}
            onLeaveCall={() => {
              const leavingRoomId = callRoomId;
              leaveCall();
              setShowCallModal(false);
              setIsCallModalMinimized(false);
              if (leavingRoomId) {
                setJoinedRooms((prev) => {
                  const roomData = prev[leavingRoomId];
                  if (!roomData || !roomData.info?.activeCall) return prev;
                  const remaining = (roomData.info.activeCall.participants || []).filter(
                    (p) => p.socketId !== socketId && p.username !== username
                  );
                  const msgs = roomData.messages || [];
                  const lastMsg = msgs[msgs.length - 1];
                  const alreadyLoggedEnd = lastMsg?.isSystem && lastMsg?.text === '🔴 Call ended.';
                  return {
                    ...prev,
                    [leavingRoomId]: {
                      ...roomData,
                      info: {
                        ...roomData.info,
                        activeCall: remaining.length === 0
                          ? null
                          : {
                              ...roomData.info.activeCall,
                              participantCount: remaining.length,
                              participants: remaining
                            }
                      },
                      messages: remaining.length === 0 && !alreadyLoggedEnd
                        ? [
                            ...msgs,
                            {
                              id: `sys-call-end-${Date.now()}`,
                              isSystem: true,
                              text: '🔴 Call ended.'
                            }
                          ]
                        : msgs
                    }
                  };
                });
              }
            }}
            devices={devices}
            selectedAudioDevice={selectedAudioDevice}
            selectedVideoDevice={selectedVideoDevice}
            onSelectAudioDevice={(id) => switchDevice('audioinput', id)}
            onSelectVideoDevice={(id) => switchDevice('videoinput', id)}
          />
        </React.Suspense>
      )}
    </div>
  );
}
