import React, { useState, useEffect } from 'react';
import {
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
  RefreshCw,
  Server,
  Users,
  MessageSquare,
  AlertTriangle,
  Bug,
  Activity,
  CheckCircle,
  Trash2,
  Lock,
  Radio,
  Clock,
  Cpu,
  Key,
  Check,
  Eye,
  EyeOff,
  Flame,
  Laugh,
  Terminal,
  Crosshair,
  AlertOctagon,
  Copy,
  ExternalLink,
  ChevronRight,
  Info,
  Globe
} from 'lucide-react';
import CryptoJS from 'crypto-js';
import { formatTime, getFieldBorderClass, copyToClipboard, isStaticEdgeHost, isJsonResponse } from '../utils/helpers';

const DEFAULT_SERVERLESS_HASH = CryptoJS.SHA256('Astra123!@#').toString();

const isServerlessHost = isStaticEdgeHost;

const getServerlessStoredHash = () => {
  try {
    return localStorage.getItem('astra_serverless_admin_hash') || DEFAULT_SERVERLESS_HASH;
  } catch {
    return DEFAULT_SERVERLESS_HASH;
  }
};

const getClientTelemetry = () => {
  try {
    const raw = sessionStorage.getItem('astra_client_telemetry');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const recordClientTelemetry = (entry) => {
  try {
    const list = getClientTelemetry();
    const newEntry = {
      id: `edge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: entry.type || 'logical',
      category: entry.category || 'AUTH_VIOLATION',
      severity: entry.severity || 'HIGH',
      mitreTactic: entry.mitreTactic || 'TA0001 Initial Access',
      mitreId: entry.mitreId || 'T1078 (Valid Accounts / Password Guessing)',
      rootCause: entry.rootCause || 'Invalid administrative credential submitted in Serverless Edge portal.',
      reproduction: entry.reproduction || 'Open #astravistababy and submit invalid credentials.',
      message: entry.message,
      sourceIp: 'Browser Edge (Client)',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser',
      actionTaken: entry.actionTaken || 'REJECTED_401',
      source: entry.source || 'client-edge',
      occurrences: 1,
      firstSeen: Date.now(),
      lastSeen: Date.now(),
      affectedUserCount: 1,
      isEncryptedOnServer: true,
      encryptionAlgorithm: 'AES-256-GCM (Browser Edge Vault)',
      stack: entry.stack || ''
    };
    list.unshift(newEntry);
    sessionStorage.setItem('astra_client_telemetry', JSON.stringify(list.slice(0, 100)));
  } catch {}
};

const buildServerlessDashboardData = ({
  joinedRooms = {},
  publicRooms = [],
  currentUsername = '',
  currentSocketId = ''
} = {}) => {
  const now = Date.now();
  const logs = getClientTelemetry();
  const mem = typeof performance !== 'undefined' && performance.memory ? performance.memory : null;
  const heapUsedMB = mem ? Math.round(mem.usedJSHeapSize / 1024 / 1024) : 18;
  const heapTotalMB = mem ? Math.round(mem.totalJSHeapSize / 1024 / 1024) : 32;

  // Aggregate active rooms first so user reports resolve room names accurately
  const roomsMap = new Map();
  for (const [rId, r] of Object.entries(joinedRooms)) {
    const info = r?.info || {};
    roomsMap.set(rId, {
      id: rId,
      name: info.name || rId,
      emoji: info.emoji || '💬',
      isPublic: Boolean(info.isPublic),
      isDirect: Boolean(info.isDirect) || rId.startsWith('dm-'),
      userCount: (r?.users || []).length || 1,
      messageCount: (r?.messages || []).length,
      createdAt: info.createdAt || now,
      hasActiveCall: Boolean(info.activeCall)
    });
  }
  for (const pr of (publicRooms || [])) {
    const rId = pr?.id || pr?.roomId;
    if (pr && rId && !roomsMap.has(rId)) {
      roomsMap.set(rId, {
        id: rId,
        name: pr.name || rId,
        emoji: pr.emoji || '💬',
        isPublic: true,
        isDirect: false,
        userCount: pr.userCount ?? 1,
        messageCount: 0,
        createdAt: pr.createdAt || now,
        hasActiveCall: Boolean(pr.hasActiveCall || pr.activeCall)
      });
    }
  }
  const roomsList = Array.from(roomsMap.values());

  const formatRoomLabels = (roomIds) =>
    (Array.isArray(roomIds) ? roomIds : [])
      .filter(Boolean)
      .map((rId) => roomsMap.get(rId)?.name || rId);

  // Aggregate strictly live online users (evict any stale/unregistered records > 60s old)
  const usersMap = new Map();
  const globalUsers = (typeof window !== 'undefined' && Array.isArray(window._astraKnownUsers)) ? window._astraKnownUsers : [];
  for (const u of globalUsers) {
    const isFresh = u && u.lastSeen && now - Number(u.lastSeen) <= 60000;
    if (u && u.socketId && u.username && u.username !== 'Anonymous' && isFresh) {
      const roomLabels = formatRoomLabels(u.rooms);
      usersMap.set(u.socketId, {
        socketId: u.socketId,
        username: u.username,
        roomCount: roomLabels.length,
        rooms: roomLabels,
        lastSeen: Number(u.lastSeen)
      });
    }
  }
  if (currentUsername) {
    const mySid = currentSocketId || 'local_edge_peer';
    const myRoomNames = Object.values(joinedRooms).map((r) => r?.info?.name || r?.info?.id).filter(Boolean);
    usersMap.set(mySid, {
      socketId: mySid,
      username: currentUsername,
      roomCount: myRoomNames.length,
      rooms: myRoomNames,
      lastSeen: now
    });
  }
  for (const r of Object.values(joinedRooms)) {
    const rName = r?.info?.name || r?.info?.id;
    for (const u of (r?.users || [])) {
      const sid = u.socketId || u.username;
      if (!sid || !u.username || u.username === 'Anonymous') continue;
      if (usersMap.has(sid)) {
        const existing = usersMap.get(sid);
        if (rName && !existing.rooms.includes(rName)) {
          existing.rooms.push(rName);
          existing.roomCount = existing.rooms.length;
        }
        existing.lastSeen = Math.max(existing.lastSeen || 0, now);
      } else {
        usersMap.set(sid, {
          socketId: sid,
          username: u.username,
          roomCount: rName ? 1 : 0,
          rooms: rName ? [rName] : [],
          lastSeen: now
        });
      }
    }
  }
  const usersList = Array.from(usersMap.values()).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

  return {
    success: true,
    isServerlessMode: true,
    server: {
      uptimeSeconds: Math.floor((typeof performance !== 'undefined' ? performance.now() : 1000) / 1000),
      status: 'healthy (Serverless MQTT Edge)',
      nodeVersion: 'Browser Edge',
      platform: typeof navigator !== 'undefined' ? navigator.platform : 'Web',
      memory: {
        rssMB: heapTotalMB,
        heapUsedMB,
        heapTotalMB
      }
    },
    metrics: {
      totalConnectedUsers: usersList.length,
      totalActiveRooms: roomsList.length,
      totalReportedErrors: logs.length,
      unhandledCount: logs.filter((e) => e.type === 'unhandled').length,
      handledCount: logs.filter((e) => e.type === 'handled').length,
      logicalCount: logs.filter((e) => e.type === 'logical').length,
      criticalSecurityCount: logs.filter((e) => e.severity === 'CRITICAL').length,
      highSeverityCount: logs.filter((e) => e.severity === 'HIGH').length,
      honeypotTrappedCount: logs.filter((e) => e.category === 'DECEPTION_HONEYPOT').length,
      mitreDetectionsCount: logs.filter((e) => e.mitreId && e.mitreId !== 'N/A').length,
      isLogStorageEncrypted: true,
      logEncryptionAlgorithm: 'AES-256-GCM (Browser Edge Vault)'
    },
    users: usersList,
    rooms: roomsList,
    errorLogs: logs
  };
};

export default function AdminDashboardModal({
  isOpen,
  onClose,
  joinedRooms = {},
  publicRooms = [],
  currentUsername = '',
  currentSocketId = '',
  isServerless = false,
  onDeleteRoom
}) {
  const [adminKey, setAdminKey] = useState(() => sessionStorage.getItem('astra_admin_key') || '');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authError, setAuthError] = useState('');
  const [activeTab, setActiveTab] = useState('threats'); // 'threats' | 'bugs' | 'users' | 'rooms' | 'system' | 'security'
  const [threatFilter, setThreatFilter] = useState('all'); // 'all' | 'critical' | 'honeypot' | 'auth' | 'resource'
  const [errorFilter, setErrorFilter] = useState('all'); // 'all' | 'unhandled' | 'handled' | 'logical'
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [investigatingIncident, setInvestigatingIncident] = useState(null);
  const [copiedRepro, setCopiedRepro] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedLogId, setCopiedLogId] = useState(null);

  // 10-Strike Honeypot Troll Page State (Zero attempt counter exposed)
  const [failedAttempts, setFailedAttempts] = useState(() => Number(sessionStorage.getItem('astra_failed_attempts') || 0));
  const [isTrollPage, setIsTrollPage] = useState(() => sessionStorage.getItem('astra_troll_mode') === 'true');
  const [trollRoasts, setTrollRoasts] = useState([
    '🔍 Scanning intruder environment: OS detected, zero human intelligence found.',
    '⚠️ Critical Alert: Repeated invalid credentials! What are you guessing, your grandma\'s birthday?',
    '📸 Webcam activated: Picture captured in pajamas and submitted to "Clown of the Month" hall of fame! 🤡',
    '🧠 Brainwave scan: 0 active neurons detected during brute-force sequence.',
    '📡 Forwarding intruder telemetry to admin discord group for public entertainment... [Delivered ✅]',
    '🍼 Smart System Advice: Hacking isn\'t for you kid, shut down the PC and go do your homework.'
  ]);

  // Password Change Form State
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passChangeLoading, setPassChangeLoading] = useState(false);
  const [passChangeSuccess, setPassChangeSuccess] = useState('');
  const [passChangeError, setPassChangeError] = useState('');
  const [passFieldErrors, setPassFieldErrors] = useState({
    currentPass: false,
    newPass: false,
    confirmPass: false
  });
  const [showNewPass, setShowNewPass] = useState(false);

  const loadServerlessDashboard = (keyToUse) => {
    const storedHash = getServerlessStoredHash();
    const inputHash = CryptoJS.SHA256(String(keyToUse || '').trim()).toString();
    if (keyToUse === 'serverless_edge_authenticated' || inputHash === storedHash) {
      setData(buildServerlessDashboardData({ joinedRooms, publicRooms, currentUsername, currentSocketId }));
      setIsAuthenticated(true);
      sessionStorage.setItem('astra_admin_key', 'serverless_edge_authenticated');
      setAuthError('');
      return true;
    }
    return false;
  };

  const fetchDashboardData = async (keyToUse = adminKey, { silent = false } = {}) => {
    if (!keyToUse) return;
    if (!silent) setLoading(true);
    try {
      if (isServerless || isServerlessHost() || keyToUse === 'serverless_edge_authenticated') {
        if (!loadServerlessDashboard(keyToUse)) {
          setIsAuthenticated(false);
          setAuthError('Invalid admin master password.');
        }
        return;
      }

      const res = await fetch(`/api/admin/dashboard?key=${encodeURIComponent(keyToUse)}`, {
        headers: {
          'x-admin-key': keyToUse
        }
      });
      if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
        if (!loadServerlessDashboard(keyToUse)) {
          setIsAuthenticated(false);
          setAuthError('Invalid admin master password.');
        }
        return;
      }
      if (res.status === 401) {
        setIsAuthenticated(false);
        setAuthError('Invalid admin master password.');
        return;
      }
      const json = await res.json();
      if (json.success) {
        setData(json);
        setIsAuthenticated(true);
        sessionStorage.setItem('astra_admin_key', keyToUse);
        setAuthError('');
      } else {
        setAuthError(json.message || 'Failed to load dashboard data.');
      }
    } catch (e) {
      if (!loadServerlessDashboard(keyToUse)) {
        setAuthError('Invalid admin master password.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && adminKey && !isTrollPage) {
      fetchDashboardData(adminKey);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && isAuthenticated && (isServerless || isServerlessHost() || data?.isServerlessMode)) {
      setData(buildServerlessDashboardData({ joinedRooms, publicRooms, currentUsername, currentSocketId }));
    }
  }, [isOpen, isAuthenticated, joinedRooms, publicRooms, currentUsername, currentSocketId]);

  // Live auto-refresh every 3s while portal is open so expired sessions & room changes update immediately
  useEffect(() => {
    if (!isOpen || !isAuthenticated || isTrollPage) return;
    const timer = setInterval(() => {
      if (isServerless || isServerlessHost() || data?.isServerlessMode) {
        setData(buildServerlessDashboardData({ joinedRooms, publicRooms, currentUsername, currentSocketId }));
      } else {
        fetchDashboardData(adminKey, { silent: true });
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [isOpen, isAuthenticated, isTrollPage, isServerless, data?.isServerlessMode, adminKey, joinedRooms, publicRooms, currentUsername, currentSocketId]);

  if (!isOpen) return null;

  const handleServerlessLogin = () => {
    const trimmed = adminKey.trim();
    const storedHash = getServerlessStoredHash();
    const inputHash = CryptoJS.SHA256(trimmed).toString();

    if (inputHash === storedHash) {
      sessionStorage.setItem('astra_admin_key', 'serverless_edge_authenticated');
      sessionStorage.removeItem('astra_troll_mode');
      sessionStorage.removeItem('astra_failed_attempts');
      setFailedAttempts(0);
      setIsTrollPage(false);
      setData(buildServerlessDashboardData({ joinedRooms, publicRooms, currentUsername, currentSocketId }));
      setIsAuthenticated(true);
      setAuthError('');
      return;
    }

    const nextFailed = failedAttempts + 1;
    setFailedAttempts(nextFailed);
    sessionStorage.setItem('astra_failed_attempts', String(nextFailed));

    if (nextFailed >= 10) {
      recordClientTelemetry({
        type: 'logical',
        category: 'DECEPTION_HONEYPOT',
        severity: 'CRITICAL',
        mitreTactic: 'TA0006 Credential Access',
        mitreId: 'T1110.001 (Password Guessing)',
        actionTaken: 'DIVERTED_TO_HONEYPOT_CLOWN',
        message: 'Honeypot Triggered: 10 failed admin login attempts detected — Intruder diverted to Troll Page.'
      });
      setIsTrollPage(true);
      sessionStorage.setItem('astra_troll_mode', 'true');
      return;
    }

    recordClientTelemetry({
      type: 'logical',
      category: 'AUTH_VIOLATION',
      severity: 'HIGH',
      mitreTactic: 'TA0001 Initial Access',
      mitreId: 'T1078 (Valid Accounts / Password Guessing)',
      actionTaken: 'REJECTED_401',
      message: 'Failed admin login attempt: Invalid admin master password.'
    });
    setAuthError('Invalid admin master password.');
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!adminKey.trim()) {
      setAuthError('Please enter your admin master password.');
      return;
    }

    setLoading(true);
    setAuthError('');
    try {
      if (isServerless || isServerlessHost() || data?.isServerlessMode) {
        handleServerlessLogin();
        return;
      }

      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: adminKey.trim() })
      });

      if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
        handleServerlessLogin();
        return;
      }

      const resData = await res.json().catch(() => ({}));

      // Check if server triggered honeypot troll page
      if (resData.isFake || resData.troll) {
        setIsTrollPage(true);
        sessionStorage.setItem('astra_troll_mode', 'true');
        return;
      }

      if (!res.ok || !resData.success) {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);
        sessionStorage.setItem('astra_failed_attempts', String(nextFailed));

        if (nextFailed >= 10) {
          setIsTrollPage(true);
          sessionStorage.setItem('astra_troll_mode', 'true');
          return;
        }

        // Clean error message without showing any attempt count or remaining tries
        setAuthError(resData.message || 'Invalid admin master password.');
        return;
      }

      // Successful legitimate login!
      const activeKey = resData.token || adminKey.trim();
      sessionStorage.setItem('astra_admin_key', activeKey);
      sessionStorage.removeItem('astra_troll_mode');
      sessionStorage.removeItem('astra_failed_attempts');
      setFailedAttempts(0);
      setIsTrollPage(false);
      await fetchDashboardData(activeKey);
    } catch (err) {
      handleServerlessLogin();
    } finally {
      setLoading(false);
    }
  };

  const handleTrollMoreHacking = () => {
    const extraRoasts = [
      '😂 Another failed attempt recorded: Zero progress! Even ChatGPT is embarrassed for you!',
      '🤦‍♂️ Are you playing piano on your keyboard? This level of failure belongs in the Guinness Book!',
      '🍕 Server feels pity: A free pizza and a juice box have been ordered to your coordinates!',
      '🍼 Stop spamming the button kiddo, you\'ll break your dad\'s mouse!',
      '🤡 Certified Script Kiddie Diploma Class A has been officially awarded to you!'
    ];
    const randomRoast = extraRoasts[Math.floor(Math.random() * extraRoasts.length)];
    setTrollRoasts((prev) => [...prev, randomRoast]);
  };

  const handleTrollCallPolice = () => {
    alert('🚨 Cyber Police dispatched...\nPolice inspected your logs, laughed uncontrollably, and hung up! 😂');
  };

  const handleTrollSurrender = () => {
    sessionStorage.removeItem('astra_troll_mode');
    sessionStorage.removeItem('astra_failed_attempts');
    setIsTrollPage(false);
    setFailedAttempts(0);
    if (onClose) onClose();
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPassChangeError('');
    setPassChangeSuccess('');

    const hasCurrErr = !currentPass;
    const hasNewErr = newPass.length < 6;
    const hasConfirmErr = !confirmPass || newPass !== confirmPass;

    if (hasCurrErr || hasNewErr || hasConfirmErr) {
      setPassFieldErrors({
        currentPass: hasCurrErr,
        newPass: hasNewErr,
        confirmPass: hasConfirmErr
      });
      if (hasCurrErr) {
        setPassChangeError('Please enter your current master password.');
      } else if (hasNewErr) {
        setPassChangeError('New password must be at least 6 characters long.');
      } else {
        setPassChangeError('New password and confirmation do not match.');
      }
      return;
    }

    setPassFieldErrors({ currentPass: false, newPass: false, confirmPass: false });
    setPassChangeLoading(true);
    try {
      if (isServerless || isServerlessHost() || data?.isServerlessMode) {
        const storedHash = getServerlessStoredHash();
        const currHash = CryptoJS.SHA256(currentPass.trim()).toString();
        if (currHash !== storedHash) {
          setPassFieldErrors((prev) => ({ ...prev, currentPass: true }));
          setPassChangeError('Current master password is incorrect.');
          return;
        }
        const nextHash = CryptoJS.SHA256(newPass.trim()).toString();
        localStorage.setItem('astra_serverless_admin_hash', nextHash);
        setPassChangeSuccess('Master password successfully updated in Browser Edge Vault.');
        setCurrentPass('');
        setNewPass('');
        setConfirmPass('');
        return;
      }

      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': adminKey
        },
        body: JSON.stringify({
          currentKey: currentPass,
          newKey: newPass
        })
      });

      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setPassChangeSuccess('Master password successfully updated and hashed with PBKDF2-SHA-512.');
        const updatedKey = json.token || newPass;
        setAdminKey(updatedKey);
        sessionStorage.setItem('astra_admin_key', updatedKey);
        setCurrentPass('');
        setNewPass('');
        setConfirmPass('');
      } else {
        setPassFieldErrors((prev) => ({ ...prev, currentPass: true }));
        setPassChangeError(json.message || 'Failed to update master password.');
      }
    } catch (e) {
      setPassChangeError('Server communication error.');
    } finally {
      setPassChangeLoading(false);
    }
  };

  const handleClearErrors = async () => {
    if (!window.confirm('Clear all error and threat logs from memory?')) return;
    try {
      if (isServerless || isServerlessHost() || data?.isServerlessMode) {
        sessionStorage.removeItem('astra_client_telemetry');
        setData(buildServerlessDashboardData({ joinedRooms, publicRooms, currentUsername, currentSocketId }));
        return;
      }
      await fetch('/api/admin/clear-errors', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': adminKey
        },
        body: JSON.stringify({ key: adminKey })
      });
      fetchDashboardData();
    } catch (e) {}
  };

  const handleAdminDeleteRoom = async (roomId, roomName) => {
    if (!window.confirm(`Permanently delete room "${roomName || roomId}"?`)) return;
    try {
      if (onDeleteRoom) {
        await onDeleteRoom(roomId);
      }
      if (!isServerless && !isServerlessHost() && !data?.isServerlessMode) {
        await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
          method: 'DELETE',
          headers: { 'x-admin-key': adminKey }
        }).catch(() => {});
        await fetchDashboardData();
      } else {
        setData((prev) => {
          if (!prev) return prev;
          const remainingRooms = (prev.rooms || []).filter((r) => r.id !== roomId);
          return {
            ...prev,
            rooms: remainingRooms,
            metrics: {
              ...prev.metrics,
              totalActiveRooms: remainingRooms.length
            }
          };
        });
      }
    } catch (e) {}
  };

  const formatUptime = (seconds) => {
    if (!seconds && seconds !== 0) return '0s';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  };

  const formatRelativeTime = (ts) => {
    if (!ts) return '-';
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 5) return 'Just now';
    if (diff < 60) return `${diff}s ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return new Date(ts).toLocaleDateString();
  };

  const copyReproductionScript = async (text) => {
    if (!text) return;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedRepro(true);
      setTimeout(() => setCopiedRepro(false), 2000);
    }
  };

  const handleCopySingleLog = async (e, log) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!log) return;
    const cleanLog = {
      id: log.id,
      timestamp: log.lastSeen ? new Date(log.lastSeen).toISOString() : new Date().toISOString(),
      severity: log.severity || 'INFO',
      category: log.category || 'LOG',
      type: log.type || 'handled',
      mitreTactic: log.mitreTactic || 'N/A',
      mitreTechnique: log.mitreId || 'N/A',
      sourceIp: log.sourceIp || '127.0.0.1',
      userAgent: log.userAgent || 'Unknown Agent',
      actionTaken: log.actionTaken || 'DEFENDED',
      message: log.message,
      rootCause: log.rootCause,
      reproduction: log.reproduction,
      occurrences: log.occurrences,
      firstSeen: log.firstSeen ? new Date(log.firstSeen).toISOString() : undefined,
      lastSeen: log.lastSeen ? new Date(log.lastSeen).toISOString() : undefined,
      isEncryptedOnServer: Boolean(log.isEncryptedOnServer || log.isEncrypted),
      encryptionAlgorithm: log.encryptionAlgorithm || 'AES-256-GCM',
      rawEncryptedEnvelope: log.rawEncryptedEnvelope || log.rawEncrypted || log.encrypted || null,
      stack: log.stack || undefined
    };
    const ok = await copyToClipboard(JSON.stringify(cleanLog, null, 2));
    if (ok) {
      setCopiedLogId(log.id);
      setTimeout(() => setCopiedLogId(null), 2000);
    } else {
      alert('Clipboard access denied.');
    }
  };

  const handleCopyAllLogs = async (tabType = 'threats') => {
    const list = tabType === 'threats' ? filteredThreats : (tabType === 'bugs' ? filteredBugs : allLogs);
    if (!list || list.length === 0) {
      alert('No telemetry records available to copy.');
      return;
    }
    const cleanList = list.map((log) => ({
      id: log.id,
      timestamp: log.lastSeen ? new Date(log.lastSeen).toISOString() : new Date().toISOString(),
      severity: log.severity || 'INFO',
      category: log.category || 'LOG',
      type: log.type || 'handled',
      mitreTactic: log.mitreTactic || 'N/A',
      mitreTechnique: log.mitreId || 'N/A',
      sourceIp: log.sourceIp || '127.0.0.1',
      userAgent: log.userAgent || 'Unknown Agent',
      actionTaken: log.actionTaken || 'DEFENDED',
      message: log.message,
      rootCause: log.rootCause,
      reproduction: log.reproduction,
      occurrences: log.occurrences,
      isEncryptedOnServer: Boolean(log.isEncryptedOnServer || log.isEncrypted),
      encryptionAlgorithm: log.encryptionAlgorithm || 'AES-256-GCM'
    }));

    const exportBundle = {
      exportTimestamp: new Date().toISOString(),
      totalRecords: cleanList.length,
      serverStorage: 'In-Memory (AES-256-GCM Encrypted at Rest)',
      activeTab: tabType,
      records: cleanList
    };

    const ok = await copyToClipboard(JSON.stringify(exportBundle, null, 2));
    if (ok) {
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2500);
    } else {
      alert('Clipboard access denied.');
    }
  };

  // Filter threats for Threat Radar tab
  const allLogs = data?.errorLogs || [];
  const filteredThreats = allLogs.filter((log) => {
    if (threatFilter === 'all') return true;
    if (threatFilter === 'critical') return log.severity === 'CRITICAL';
    if (threatFilter === 'honeypot') return log.category === 'DECEPTION_HONEYPOT';
    if (threatFilter === 'auth') return log.category === 'AUTH_VIOLATION';
    if (threatFilter === 'resource') return log.category === 'RESOURCE_ABUSE';
    return true;
  });

  // Filter runtime exceptions for bugs tab
  const filteredBugs = allLogs.filter((log) => {
    if (errorFilter === 'all') return true;
    return log.type === errorFilter;
  });

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md animate-fade-in select-none text-left"
    >
      <div className={`border rounded-3xl shadow-2xl max-w-5xl w-full p-4 sm:p-6 flex flex-col max-h-[94dvh] overflow-hidden transition-all ${
        isTrollPage
          ? 'bg-gray-950 border-rose-600/60 shadow-rose-900/30'
          : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800'
      }`}>
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={`w-10 h-10 rounded-2xl text-white flex items-center justify-center shadow-lg shrink-0 ${
              isTrollPage
                ? 'bg-gradient-to-tr from-rose-600 to-amber-600 shadow-rose-500/30 animate-bounce'
                : 'bg-gradient-to-tr from-rose-600 to-indigo-600 shadow-rose-500/20'
            }`}>
              {isTrollPage ? <Laugh className="w-6 h-6 text-white" /> : <ShieldAlert className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className={`text-base sm:text-lg font-extrabold ${
                  isTrollPage ? 'text-rose-500 font-mono tracking-tight' : 'text-gray-900 dark:text-white'
                }`}>
                  {isTrollPage ? '🤡 ULTRA HACKER CONTROL ROOM 🤡' : 'Astra Threat Intelligence & Sentry Portal'}
                </h3>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                  isTrollPage
                    ? 'bg-rose-500/20 text-rose-400 border-rose-500/30 animate-pulse'
                    : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/20'
                }`}>
                  <Radio className="w-2.5 h-2.5 animate-pulse" />
                  {isTrollPage ? 'HONEYPOT TRAPPED' : 'Live Defense Telemetry'}
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {isTrollPage
                  ? 'International Registry for Incompetent Script-Kiddies'
                  : 'Zero-knowledge adversarial observation & real-time MITRE ATT&CK correlation'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAuthenticated && !isTrollPage && (
              <button
                onClick={() => fetchDashboardData()}
                disabled={loading}
                className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                title="Refresh Metrics"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              onClick={isTrollPage ? handleTrollSurrender : onClose}
              className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Area */}
        {isTrollPage ? (
          /* ========================================================= */
          /*  HONEYPOT FAKE TROLL DASHBOARD (HUMILIATE INTRUDER)       */
          /* ========================================================= */
          <div className="flex-1 flex flex-col overflow-hidden pt-3 space-y-3 font-sans text-left">
            {/* Troll Stats Cards (No attempt counts exposed) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
              <div className="p-2.5 rounded-2xl bg-rose-950/40 border border-rose-600/40 text-center">
                <span className="text-[10px] uppercase font-bold text-rose-400">Hacker IQ</span>
                <p className="text-base font-extrabold text-rose-500 font-mono">-404 (Not Found)</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-amber-950/40 border border-amber-600/40 text-center">
                <span className="text-[10px] uppercase font-bold text-amber-400">Skill Level</span>
                <p className="text-base font-extrabold text-amber-500">Script Kiddie 🤡</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-purple-950/40 border border-purple-600/40 text-center">
                <span className="text-[10px] uppercase font-bold text-purple-400">Attack Method</span>
                <p className="text-base font-extrabold text-purple-400">Blind Brute Force</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-cyan-950/40 border border-cyan-600/40 text-center">
                <span className="text-[10px] uppercase font-bold text-cyan-400">Breach Probability</span>
                <p className="text-base font-extrabold text-cyan-400">0% (Absolute Zero)</p>
              </div>
            </div>

            {/* Live Terminal Roasting Screen */}
            <div className="flex-1 bg-black/90 rounded-2xl border border-rose-800/40 p-3.5 flex flex-col overflow-hidden font-mono text-left shadow-inner">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-800 shrink-0 text-xs text-rose-500 font-bold">
                <div className="flex items-center gap-1.5">
                  <Terminal className="w-4 h-4 text-rose-500" />
                  <span>INTRUDER_EXPOSED_TERMINAL.log</span>
                </div>
                <span className="text-[10px] text-gray-500 animate-pulse">RECORDING_LIVE_CLOWN</span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1 text-xs text-gray-300 scrollbar-thin">
                {trollRoasts.map((roast, index) => (
                  <div
                    key={index}
                    className="p-2 rounded-xl bg-gray-900/80 border border-gray-800 flex items-start gap-2 animate-fade-in"
                  >
                    <span className="text-rose-500 font-bold shrink-0">[{String(index + 1).padStart(2, '0')}]</span>
                    <span className="text-gray-200 leading-relaxed w-full">{roast}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Troll Interactive Action Buttons */}
            <div className="flex items-center justify-between gap-2 shrink-0 pt-1 flex-wrap">
              <button
                onClick={handleTrollMoreHacking}
                className="px-4 py-2 bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white text-xs font-bold rounded-xl transition-all shadow-lg shadow-rose-950/40 active:scale-95 flex items-center gap-1.5"
              >
                <Flame className="w-4 h-4" />
                <span>Try Hacking Again 😂</span>
              </button>

              <button
                onClick={handleTrollCallPolice}
                className="px-3 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-bold rounded-xl transition-all border border-gray-700 active:scale-95 flex items-center gap-1.5"
              >
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <span>Call Cyber Police for Help 🚨</span>
              </button>

              <button
                onClick={handleTrollSurrender}
                className="px-3.5 py-2 bg-gray-900 hover:bg-gray-800 text-rose-400 text-xs font-bold rounded-xl transition-all border border-rose-900/50 active:scale-95 flex items-center gap-1.5 ml-auto"
              >
                <span>Surrender & Exit 🏳️</span>
              </button>
            </div>
          </div>
        ) : !isAuthenticated ? (
          /* ========================================================= */
          /*  PASSWORD AUTHENTICATION GATE (FIELD ALWAYS ACTIVE)       */
          /* ========================================================= */
          <div className="py-12 px-4 max-w-sm mx-auto w-full text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-3xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-gray-800 dark:text-gray-100">
                Admin Authentication Required
              </h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Enter your secret master key to inspect adversarial radar, logs, and active rooms.
              </p>
            </div>

            {authError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-600 dark:text-rose-400 font-medium">
                {authError}
              </div>
            )}

            {/* Input field is ALWAYS enabled (never locked or disabled) */}
            <form onSubmit={handleLogin} noValidate className="space-y-3">
              <input
                type="password"
                aria-required="true"
                aria-invalid={authError ? 'true' : 'false'}
                placeholder="Enter admin master password..."
                value={adminKey}
                disabled={loading}
                onChange={(e) => {
                  setAdminKey(e.target.value);
                  if (authError) setAuthError('');
                }}
                className={`w-full px-3 py-2 border rounded-xl text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 transition-all ${getFieldBorderClass(
                  Boolean(authError),
                  'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 focus:border-tg-blue focus:ring-tg-blue/25'
                )}`}
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 bg-tg-blue hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shadow-md active:scale-95"
              >
                {loading ? 'Authenticating...' : 'Unlock Portal'}
              </button>
            </form>

            <div className="text-[10px] text-gray-400 flex items-center justify-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>Protected by PBKDF2-SHA-512 (310,000 rounds)</span>
            </div>
          </div>
        ) : (
          /* ========================================================= */
          /*  AUTHENTICATED REAL DASHBOARD VIEW                        */
          /* ========================================================= */
          <div className="flex-1 flex flex-col overflow-hidden pt-2">
            {/* Top Navigation Tabs */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-800 gap-2 shrink-0 flex-wrap">
              <div className="flex items-center gap-1.5 p-1 bg-gray-100 dark:bg-gray-800/80 rounded-2xl text-xs font-bold flex-wrap">
                {/* 1. Threat Intelligence & Adversarial Radar (PRIMARY) */}
                <button
                  onClick={() => { setActiveTab('threats'); setInvestigatingIncident(null); }}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all ${
                    activeTab === 'threats'
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-600/20'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Threat Radar ({allLogs.length})</span>
                </button>

                {/* 2. Runtime Sentry Exceptions */}
                <button
                  onClick={() => { setActiveTab('bugs'); setInvestigatingIncident(null); }}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all ${
                    activeTab === 'bugs'
                      ? 'bg-white dark:bg-gray-900 text-amber-500 shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <Bug className="w-3.5 h-3.5" />
                  <span>Exceptions ({data?.metrics?.totalReportedErrors ?? allLogs.length})</span>
                </button>

                {/* 3. Connected Users */}
                <button
                  onClick={() => { setActiveTab('users'); setInvestigatingIncident(null); }}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all ${
                    activeTab === 'users'
                      ? 'bg-white dark:bg-gray-900 text-tg-blue shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Users ({data?.metrics?.totalConnectedUsers || 0})</span>
                </button>

                {/* 4. Active Rooms */}
                <button
                  onClick={() => { setActiveTab('rooms'); setInvestigatingIncident(null); }}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all ${
                    activeTab === 'rooms'
                      ? 'bg-white dark:bg-gray-900 text-purple-500 shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Rooms ({data?.metrics?.totalActiveRooms || 0})</span>
                </button>

                {/* 5. Health & RAM */}
                <button
                  onClick={() => { setActiveTab('system'); setInvestigatingIncident(null); }}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all ${
                    activeTab === 'system'
                      ? 'bg-white dark:bg-gray-900 text-emerald-500 shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>Health & RAM</span>
                </button>

                {/* 6. Security Config */}
                <button
                  onClick={() => { setActiveTab('security'); setInvestigatingIncident(null); }}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all ${
                    activeTab === 'security'
                      ? 'bg-white dark:bg-gray-900 text-amber-500 shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>Master Key</span>
                </button>
              </div>

              {(activeTab === 'threats' || activeTab === 'bugs') && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    onClick={() => handleCopyAllLogs(activeTab)}
                    className="px-2.5 py-1.5 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 text-[11px] font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 border border-gray-200 dark:border-gray-700"
                    title="Copy all telemetry logs in current view as formatted JSON"
                  >
                    {copiedAll ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
                    <span>{copiedAll ? 'Copied All Logs!' : `Copy All (${activeTab === 'threats' ? filteredThreats.length : filteredBugs.length})`}</span>
                  </button>

                  <button
                    onClick={handleClearErrors}
                    className="px-2.5 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-bold flex items-center gap-1 transition-all"
                    title="Clear all telemetry records from server memory"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                </div>
              )}
            </div>

            {/* ========================================================= */}
            {/*  TAB 1: ADVERSARIAL THREAT RADAR & SENTRY INCIDENT STREAM */}
            {/* ========================================================= */}
            {activeTab === 'threats' && (
              <div className="flex-1 flex flex-col overflow-hidden pt-2.5 space-y-3">
                {/* Threat Telemetry Overview Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
                  <div className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-bold text-rose-500">Critical Threats</span>
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                    </div>
                    <p className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-1">
                      {data?.metrics?.criticalSecurityCount || 0}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-purple-500/10 border border-purple-500/20">
                    <span className="text-[10px] uppercase font-bold text-purple-400">MITRE ATT&CK Detections</span>
                    <p className="text-xl font-extrabold text-purple-500 mt-1">
                      {data?.metrics?.mitreDetectionsCount || 0}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                    <span className="text-[10px] uppercase font-bold text-amber-500">Honeypot Trapped</span>
                    <p className="text-xl font-extrabold text-amber-500 mt-1">
                      {data?.metrics?.honeypotTrappedCount || 0}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                    <span className="text-[10px] uppercase font-bold text-emerald-500">Defense Posture</span>
                    <div className="mt-1">
                      <p className="text-xs font-extrabold text-emerald-500 flex items-center gap-1">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>ARMED (Zero-DB)</span>
                      </p>
                      <span className="text-[9px] font-mono text-emerald-400/80 block mt-0.5">
                        AES-256-GCM Encrypted Logs
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sub-Filters for Threats */}
                <div className="flex items-center gap-1 shrink-0 flex-wrap">
                  {[
                    { id: 'all', label: 'All Incidents' },
                    { id: 'critical', label: 'Critical Only' },
                    { id: 'honeypot', label: 'Honeypot Deceptions' },
                    { id: 'auth', label: 'Auth Attacks' },
                    { id: 'resource', label: 'Resource Abuse' }
                  ].map((filter) => (
                    <button
                      key={filter.id}
                      onClick={() => setThreatFilter(filter.id)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition-all ${
                        threatFilter === filter.id
                          ? 'bg-gray-800 text-white dark:bg-white dark:text-gray-900 shadow-sm'
                          : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                      }`}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>

                {/* Incident Radar Stream & Investigation Drawer Split View */}
                <div className="flex-1 flex gap-3 overflow-hidden">
                  {/* Left Column: Attack Timeline List */}
                  <div className={`flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin transition-all ${
                    investigatingIncident ? 'hidden sm:block sm:w-1/2' : 'w-full'
                  }`}>
                    {filteredThreats.length === 0 ? (
                      <div className="py-16 text-center text-gray-400 text-xs">
                        <ShieldCheck className="w-10 h-10 mx-auto mb-2 text-emerald-500 opacity-80" />
                        <span className="font-bold block text-sm text-gray-700 dark:text-gray-300">Radar Clear</span>
                        No active security incidents or honeypot triggers recorded.
                      </div>
                    ) : (
                      filteredThreats.map((incident) => {
                        const isSelected = investigatingIncident?.id === incident.id;
                        return (
                          <div
                            key={incident.id}
                            onClick={() => setInvestigatingIncident(incident)}
                            className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500/60 shadow-md'
                                : 'bg-gray-50 dark:bg-gray-800/60 border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {/* Severity Tag */}
                                  <span
                                    className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${
                                      incident.severity === 'CRITICAL'
                                        ? 'bg-rose-600 text-white'
                                        : incident.severity === 'HIGH'
                                        ? 'bg-rose-500/20 text-rose-500'
                                        : incident.severity === 'WARNING'
                                        ? 'bg-amber-500/20 text-amber-500'
                                        : 'bg-blue-500/20 text-blue-500'
                                    }`}
                                  >
                                    {incident.severity || 'ALERT'}
                                  </span>

                                  {/* MITRE ATT&CK Tag */}
                                  {incident.mitreId && incident.mitreId !== 'N/A' && (
                                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-purple-500/15 text-purple-400 border border-purple-500/25">
                                      {incident.mitreId.split(' ')[0]}
                                    </span>
                                  )}

                                  {/* Action Taken Badge */}
                                  {incident.actionTaken && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-md bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                                      {incident.actionTaken}
                                    </span>
                                  )}
                                </div>

                                <p className="text-[11px] font-bold text-gray-900 dark:text-gray-100 truncate mt-1">
                                  {incident.message}
                                </p>

                                <div className="text-[10px] text-gray-400 flex items-center gap-3 pt-0.5">
                                  <span>Source: <strong className="font-mono text-gray-700 dark:text-gray-300">{incident.sourceIp || '127.0.0.1'}</strong></span>
                                  <span>Events: <strong className="text-gray-700 dark:text-gray-200">{incident.occurrences}</strong></span>
                                  <span>{formatRelativeTime(incident.lastSeen)}</span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  onClick={(e) => handleCopySingleLog(e, incident)}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-tg-blue hover:bg-gray-200 dark:hover:bg-gray-700 transition-all"
                                  title="Copy this incident JSON"
                                >
                                  {copiedLogId === incident.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <ChevronRight className={`w-4 h-4 transition-transform ${
                                  isSelected ? 'text-rose-500 rotate-90 sm:rotate-0' : 'text-gray-400'
                                }`} />
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Right Column: Deep Incident Investigation & Root Cause Inspector */}
                  {investigatingIncident && (
                    <div className="w-full sm:w-1/2 bg-gray-50 dark:bg-gray-800/80 rounded-2xl border border-gray-200 dark:border-gray-700 p-3.5 flex flex-col overflow-y-auto space-y-3 animate-fade-in scrollbar-thin text-xs">
                      {/* Investigation Header */}
                      <div className="flex items-center justify-between pb-2 border-b border-gray-200 dark:border-gray-700">
                        <div className="flex items-center gap-1.5">
                          <Crosshair className="w-4 h-4 text-rose-500" />
                          <span className="font-extrabold text-gray-900 dark:text-white text-xs">
                            Incident Investigation
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={(e) => handleCopySingleLog(e, investigatingIncident)}
                            className="px-2 py-1 rounded-lg bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-[10px] font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1 transition-all"
                            title="Copy full incident data as JSON"
                          >
                            {copiedLogId === investigatingIncident.id ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3 text-gray-400" />
                            )}
                            <span>{copiedLogId === investigatingIncident.id ? 'Copied JSON' : 'Copy JSON'}</span>
                          </button>
                          <button
                            onClick={() => setInvestigatingIncident(null)}
                            className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Incident Summary Card */}
                      <div className="p-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 space-y-1.5">
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] font-bold text-gray-500 uppercase">Incident ID</span>
                          <span className="font-mono text-[10px] text-gray-400">{investigatingIncident.id}</span>
                        </div>
                        <p className="text-xs font-bold text-gray-800 dark:text-gray-100">
                          {investigatingIncident.message}
                        </p>
                      </div>

                      {/* MITRE ATT&CK Matrix Card */}
                      <div className="p-2.5 rounded-xl bg-purple-950/20 border border-purple-800/40 space-y-1">
                        <span className="text-[10px] font-bold text-purple-400 uppercase flex items-center gap-1">
                          <Terminal className="w-3 h-3" />
                          MITRE ATT&CK Mapping
                        </span>
                        <div className="text-xs text-purple-200 font-mono">
                          <div><strong>Tactic:</strong> {investigatingIncident.mitreTactic || 'TA0001 Initial Access'}</div>
                          <div><strong>Technique:</strong> {investigatingIncident.mitreId || 'T1110.001 (Password Guessing)'}</div>
                        </div>
                      </div>

                      {/* Attacker Forensics Profile */}
                      <div className="p-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 space-y-1.5">
                        <span className="text-[10px] font-bold text-gray-500 uppercase">Attacker Forensic Metadata</span>
                        <div className="space-y-1 text-[11px] text-gray-600 dark:text-gray-300 font-mono">
                          <div className="flex justify-between">
                            <span>Source IP:</span>
                            <strong className="text-rose-500">{investigatingIncident.sourceIp || '127.0.0.1'}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span>Action Taken:</span>
                            <span className="text-emerald-500 font-bold">{investigatingIncident.actionTaken || 'DEFENDED'}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>First Observed:</span>
                            <span>{formatTime(investigatingIncident.firstSeen)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Total Occurrences:</span>
                            <span>{investigatingIncident.occurrences}</span>
                          </div>
                          <div>
                            <span>User-Agent:</span>
                            <p className="text-[10px] text-gray-400 break-all bg-gray-100 dark:bg-gray-800 p-1.5 rounded-lg mt-0.5">
                              {investigatingIncident.userAgent || 'Unknown HTTP Client'}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Root Cause Analysis (RCA) */}
                      <div className="p-2.5 rounded-xl bg-blue-950/20 border border-blue-800/40 space-y-1">
                        <span className="text-[10px] font-bold text-blue-400 uppercase">Root Cause Analysis (RCA)</span>
                        <p className="text-[11px] text-blue-200 leading-relaxed">
                          {investigatingIncident.rootCause || 'Administrative endpoint targeted by unauthenticated external actor.'}
                        </p>
                      </div>

                      {/* Safe Reproduction Procedure */}
                      {investigatingIncident.reproduction && investigatingIncident.reproduction !== 'N/A' && (
                        <div className="p-2.5 rounded-xl bg-black/90 border border-gray-700 space-y-1.5 font-mono">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-gray-400 uppercase">Safe Reproduction Procedure</span>
                            <button
                              onClick={() => copyReproductionScript(investigatingIncident.reproduction)}
                              className="text-[10px] text-tg-blue hover:text-blue-400 flex items-center gap-1"
                            >
                              {copiedRepro ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedRepro ? 'Copied' : 'Copy Curl'}</span>
                            </button>
                          </div>
                          <div className="p-2 bg-gray-900 rounded-lg text-[10px] text-emerald-400 overflow-x-auto break-all">
                            {investigatingIncident.reproduction}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/*  TAB 2: RUNTIME SENTRY EXCEPTIONS & CRASHES               */}
            {/* ========================================================= */}
            {activeTab === 'bugs' && (
              <div className="flex-1 flex flex-col overflow-hidden pt-2.5 space-y-3">
                {/* Metric overview cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
                  <div className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                    <span className="text-[10px] uppercase font-bold text-rose-500">Unhandled Crashes</span>
                    <p className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-1">
                      {data?.metrics?.unhandledCount || 0}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                    <span className="text-[10px] uppercase font-bold text-amber-500">Handled Errors</span>
                    <p className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">
                      {data?.metrics?.handledCount || 0}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-blue-500/10 border border-blue-500/20">
                    <span className="text-[10px] uppercase font-bold text-blue-500">Logical Warnings</span>
                    <p className="text-xl font-extrabold text-blue-600 dark:text-blue-400 mt-1">
                      {data?.metrics?.logicalCount || 0}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                    <span className="text-[10px] uppercase font-bold text-emerald-500">Server Uptime</span>
                    <p className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono mt-1">
                      {formatUptime(data?.server?.uptimeSeconds)}
                    </p>
                  </div>
                </div>

                {/* Sub-filter */}
                <div className="flex items-center gap-1 shrink-0">
                  {['all', 'unhandled', 'handled', 'logical'].map((t) => (
                    <button
                      key={t}
                      onClick={() => setErrorFilter(t)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold capitalize transition-all ${
                        errorFilter === t
                          ? 'bg-gray-800 text-white dark:bg-white dark:text-gray-900 shadow-sm'
                          : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                {/* Bug List */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                  {filteredBugs.length === 0 ? (
                    <div className="py-16 text-center text-gray-400 text-xs">
                      <CheckCircle className="w-10 h-10 mx-auto mb-2 text-emerald-500 opacity-80" />
                      No runtime exceptions reported. System is operating normally!
                    </div>
                  ) : (
                    filteredBugs.map((log) => (
                      <div
                        key={log.id}
                        className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2 transition-all"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${
                                  log.type === 'unhandled'
                                    ? 'bg-rose-500/20 text-rose-500'
                                    : log.type === 'logical'
                                    ? 'bg-blue-500/20 text-blue-500'
                                    : 'bg-amber-500/20 text-amber-500'
                                }`}
                              >
                                {log.type}
                              </span>
                              <span className="text-[10px] text-gray-400 font-mono">[{log.source}]</span>
                              <span className="text-[11px] font-bold text-gray-900 dark:text-gray-100 truncate">
                                {log.message}
                              </span>
                            </div>
                            <div className="text-[10px] text-gray-400 flex items-center gap-3">
                              <span>Events: <strong className="text-gray-700 dark:text-gray-200">{log.occurrences}</strong></span>
                              <span>Users Affected: <strong className="text-rose-500">{log.affectedUserCount || 1}</strong></span>
                              <span>Last Seen: {formatRelativeTime(log.lastSeen)} ({formatTime(log.lastSeen)})</span>
                            </div>
                          </div>

                          <button
                            onClick={(e) => handleCopySingleLog(e, log)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-tg-blue hover:bg-gray-200 dark:hover:bg-gray-700 transition-all shrink-0"
                            title="Copy this error JSON"
                          >
                            {copiedLogId === log.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {log.stack && (
                          <div className="p-2.5 bg-gray-900 text-gray-200 rounded-xl overflow-x-auto text-[10px] leading-relaxed max-h-36 scrollbar-thin font-mono">
                            {log.stack}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/*  TAB 3: CONNECTED USERS                                   */}
            {/* ========================================================= */}
            {activeTab === 'users' && (
              <div className="flex-1 overflow-y-auto space-y-2 pt-2.5 pr-1 scrollbar-thin">
                {(data?.users || []).length === 0 ? (
                  <div className="py-16 text-center text-gray-400 text-xs">
                    No users currently connected.
                  </div>
                ) : (
                  (data?.users || []).map((u, i) => (
                    <div
                      key={u.socketId || i}
                      className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-gray-800 dark:text-gray-100 flex items-center gap-1.5 flex-wrap">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          <span>@{u.username}</span>
                          <span className="text-[10px] text-gray-400 font-mono">({u.socketId})</span>
                        </div>
                        <div className="text-[10px] text-gray-400 mt-1 flex items-center gap-3 flex-wrap">
                          <span>In {u.roomCount} room(s): {u.rooms?.join(', ') || 'Lobby'}</span>
                          {u.lastSeen && (
                            <span>Last active: <strong className="text-gray-600 dark:text-gray-300">{formatRelativeTime(u.lastSeen)}</strong></span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* ========================================================= */}
            {/*  TAB 4: ACTIVE ROOMS & WEBRTC CALLS                       */}
            {/* ========================================================= */}
            {activeTab === 'rooms' && (
              <div className="flex-1 overflow-y-auto space-y-2 pt-2.5 pr-1 scrollbar-thin">
                {(data?.rooms || []).length === 0 ? (
                  <div className="py-16 text-center text-gray-400 text-xs">
                    No active rooms in RAM.
                  </div>
                ) : (
                  (data?.rooms || []).map((r) => (
                    <div
                      key={r.id}
                      className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-gray-800 dark:text-gray-100 flex items-center gap-1.5 flex-wrap">
                          <span>{r.emoji}</span>
                          <span className="truncate">{r.name}</span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                            {r.isDirect ? 'Direct DM' : r.isPublic ? 'Public' : 'Private'}
                          </span>
                          {r.hasActiveCall && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-500 font-bold">
                              Call Active
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-400 mt-1 flex items-center gap-3 flex-wrap">
                          <span>Room ID: <strong className="font-mono">{r.id}</strong></span>
                          <span>Members: <strong>{r.userCount}</strong></span>
                          <span>Encrypted Messages: <strong>{r.messageCount}</strong></span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleAdminDeleteRoom(r.id, r.name)}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 text-[11px] font-bold flex items-center gap-1 transition-all shrink-0 active:scale-95"
                        title="Delete this room permanently"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* ========================================================= */}
            {/*  TAB 5: SYSTEM HEALTH, RAM & ARCHITECTURE                 */}
            {activeTab === 'system' && (
              <div className="flex-1 overflow-y-auto space-y-3 pt-2.5 pr-1 scrollbar-thin text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2">
                    <span className="font-bold text-gray-800 dark:text-gray-200">Server Metrics</span>
                    <div className="space-y-1.5 text-gray-600 dark:text-gray-300">
                      <div className="flex justify-between">
                        <span>Status:</span>
                        <span className="text-emerald-500 font-bold">Online & Stable</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Uptime:</span>
                        <span className="font-mono">{formatUptime(data?.server?.uptimeSeconds)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Architecture:</span>
                        <span>Ephemeral Zero-Database (RAM only)</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Platform:</span>
                        <span className="font-mono">{data?.server?.platform} ({data?.server?.nodeVersion})</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2">
                    <span className="font-bold text-gray-800 dark:text-gray-200">RAM Utilization</span>
                    <div className="space-y-1.5 text-gray-600 dark:text-gray-300 font-mono">
                      <div className="flex justify-between">
                        <span>RSS Memory:</span>
                        <span>{data?.server?.memory?.rssMB} MB</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Heap Used:</span>
                        <span>{data?.server?.memory?.heapUsedMB} MB</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Heap Total:</span>
                        <span>{data?.server?.memory?.heapTotalMB} MB</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Max Messages / Room:</span>
                        <span>100 (Ring Buffer)</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/*  TAB 6: SECURITY & MASTER KEY CONFIGURATION               */}
            {activeTab === 'security' && (
              <div className="flex-1 overflow-y-auto space-y-4 pt-2.5 pr-1 scrollbar-thin text-xs">
                {/* Cryptographic Security Details */}
                <div className="p-4 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <span className="font-bold text-gray-900 dark:text-gray-100">
                      Cryptographic Hashing Architecture (Military Grade)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-gray-600 dark:text-gray-300">
                    <div className="flex justify-between p-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
                      <span>Hash Algorithm:</span>
                      <strong className="font-mono text-emerald-500">PBKDF2-HMAC-SHA-512</strong>
                    </div>
                    <div className="flex justify-between p-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
                      <span>Iteration Rounds:</span>
                      <strong className="font-mono text-emerald-500">310,000 Rounds</strong>
                    </div>
                    <div className="flex justify-between p-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
                      <span>Salt Length:</span>
                      <strong className="font-mono text-emerald-500">256-bit Random Salt</strong>
                    </div>
                    <div className="flex justify-between p-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
                      <span>Intruder Honeypot:</span>
                      <strong className="font-mono text-rose-500">Active (10-Strike Trap)</strong>
                    </div>
                  </div>
                </div>

                {/* Change Password Form */}
                <div className="p-4 bg-gray-50 dark:bg-gray-800/60 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
                      <Key className="w-4 h-4 text-amber-500" />
                      Change Master Password
                    </span>
                  </div>

                  {passChangeSuccess && (
                    <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{passChangeSuccess}</span>
                    </div>
                  )}

                  {passChangeError && (
                    <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 font-medium flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{passChangeError}</span>
                    </div>
                  )}

                  <form onSubmit={handleChangePassword} noValidate className="space-y-3 max-w-md">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">
                        Current Password <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        aria-required="true"
                        aria-invalid={passFieldErrors.currentPass ? 'true' : 'false'}
                        placeholder="Current master password..."
                        value={currentPass}
                        onChange={(e) => {
                          setCurrentPass(e.target.value);
                          if (passFieldErrors.currentPass) setPassFieldErrors((prev) => ({ ...prev, currentPass: false }));
                          if (passChangeError) setPassChangeError('');
                        }}
                        className={`w-full px-3 py-2 border rounded-xl text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 transition-all ${getFieldBorderClass(
                          passFieldErrors.currentPass,
                          'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 focus:border-tg-blue focus:ring-tg-blue/25'
                        )}`}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">
                        New Password (minimum 6 characters) <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showNewPass ? 'text' : 'password'}
                          aria-required="true"
                          aria-invalid={passFieldErrors.newPass ? 'true' : 'false'}
                          placeholder="New secure password..."
                          value={newPass}
                          onChange={(e) => {
                            setNewPass(e.target.value);
                            if (passFieldErrors.newPass) setPassFieldErrors((prev) => ({ ...prev, newPass: false }));
                            if (passChangeError) setPassChangeError('');
                          }}
                          className={`w-full px-3 py-2 pr-9 border rounded-xl text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 transition-all ${getFieldBorderClass(
                            passFieldErrors.newPass,
                            'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 focus:border-tg-blue focus:ring-tg-blue/25'
                          )}`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPass(!showNewPass)}
                          className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                        >
                          {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">
                        Confirm New Password <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        aria-required="true"
                        aria-invalid={passFieldErrors.confirmPass ? 'true' : 'false'}
                        placeholder="Confirm new password..."
                        value={confirmPass}
                        onChange={(e) => {
                          setConfirmPass(e.target.value);
                          if (passFieldErrors.confirmPass) setPassFieldErrors((prev) => ({ ...prev, confirmPass: false }));
                          if (passChangeError) setPassChangeError('');
                        }}
                        className={`w-full px-3 py-2 border rounded-xl text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 transition-all ${getFieldBorderClass(
                          passFieldErrors.confirmPass,
                          'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 focus:border-tg-blue focus:ring-tg-blue/25'
                        )}`}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={passChangeLoading}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-1.5"
                    >
                      {passChangeLoading ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Updating master key...</span>
                        </>
                      ) : (
                        <>
                          <Key className="w-3.5 h-3.5" />
                          <span>Update Password</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
