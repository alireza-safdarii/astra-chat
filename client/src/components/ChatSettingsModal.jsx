import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Shield,
  ShieldCheck,
  Lock,
  Copy,
  Check,
  Users,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  Mic,
  User,
  Activity,
  LogOut,
  Settings,
  Crown,
  Trash2,
  UserX,
  Link2,
  Globe,
  Bell,
  BellOff,
  Plus,
  Clock,
  UserCheck,
  RefreshCw,
  Sparkles,
  Key,
  QrCode,
  AlertTriangle,
  Fingerprint
} from 'lucide-react';
import { getAvatarGradient, getInitials, getUsernameColor, copyToClipboard } from '../utils/helpers';
import { buildInviteLink } from '../crypto/cryptoManager';
import QrCodeBox from './QrCodeBox';

export default function ChatSettingsModal({
  isOpen,
  onClose,
  room,
  users = [],
  currentUsername,
  currentSocketId,
  isAdmin,
  inviteLink,
  base64Key,
  isRoomMuted,
  onToggleMuteRoom,
  darkMode,
  onToggleDarkMode,
  soundEnabled,
  onToggleSound,
  onOpenUsernameModal,
  onOpenDeviceSettings,
  onLeaveRoom,
  onDeleteRoom,
  onKickUser,
  emitWithAck,
  addToast,
  serverIdentityStatus = null
}) {
  const [activeTab, setActiveTab] = useState('info'); // 'info' | 'members' | 'invite'
  const [linkCopied, setLinkCopied] = useState(false);
  const [invites, setInvites] = useState([]);
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [copiedToken, setCopiedToken] = useState(null);
  const [showKey, setShowKey] = useState(false);
  const [showPublicQr, setShowPublicQr] = useState(false);
  const [qrToken, setQrToken] = useState(null);

  const roomId = room?.id;

  // Fetch single-use invites report for private rooms (Admin only)
  const fetchReport = useCallback(async () => {
    if (!roomId || !isOpen || !isAdmin || room.isPublic) return;
    try {
      if (emitWithAck) {
        const res = await emitWithAck('get-invite-report', { roomId });
        if (res && res.success) {
          setInvites(res.invites || []);
        }
      }
    } catch (err) {
      console.warn('Error fetching invite report:', err);
    }
  }, [roomId, isOpen, isAdmin, room?.isPublic, emitWithAck]);

  useEffect(() => {
    if (isOpen) {
      fetchReport();
    } else {
      setCopiedToken(null);
      setLinkCopied(false);
      setShowKey(false);
      setShowPublicQr(false);
      setQrToken(null);
    }
  }, [isOpen, fetchReport]);

  if (!isOpen || !room) return null;

  const gradient = getAvatarGradient(room.name);

  // Copy public invite link
  const handleCopyPublicLink = async () => {
    if (!inviteLink) return;
    const ok = await copyToClipboard(inviteLink);
    if (ok) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2500);
      if (addToast) addToast('Invite link copied to clipboard!', 'success');
    }
  };

  // Generate a single-use invite link for private rooms
  const handleGenerateSingleUseLink = async () => {
    if (!isAdmin || !emitWithAck) return;
    setGeneratingInvite(true);
    try {
      const res = await emitWithAck('create-invite', { roomId });
      if (res && res.success && res.token) {
        const fullLink = buildInviteLink(roomId, base64Key, res.token);
        const ok = await copyToClipboard(fullLink);
        setCopiedToken(res.token);
        setTimeout(() => setCopiedToken(null), 3500);
        if (addToast) {
          addToast(ok ? 'Single-use invite link copied to clipboard!' : 'Single-use invite link generated!', 'success');
        }
        fetchReport();
      } else if (addToast) {
        addToast(res?.message || 'Failed to generate invite.', 'error');
      }
    } catch (e) {
      if (addToast) addToast('Error generating invite link.', 'error');
    } finally {
      setGeneratingInvite(false);
    }
  };

  // Revoke single-use invite link
  const handleRevokeInvite = async (token) => {
    if (!isAdmin || !emitWithAck) return;
    try {
      const res = await emitWithAck('revoke-invite', { roomId, token });
      if (res && res.success) {
        if (addToast) addToast('Invite link revoked successfully.', 'info');
        fetchReport();
      }
    } catch (e) {
      if (addToast) addToast('Error revoking invite.', 'error');
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md animate-fade-in select-none"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-tg-dark-border rounded-3xl shadow-2xl max-w-md w-full p-4 sm:p-6 text-left max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100 dark:border-tg-dark-border shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-tg-blue/10 rounded-xl text-tg-blue">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">
                Chat Settings & Info
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Manage room, members, and invite links
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl active:scale-95 transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Tabs: Info & Settings | Members | Invite Link */}
        <div className="flex p-1 bg-gray-100 dark:bg-tg-dark-panel rounded-2xl my-3 border border-gray-200/60 dark:border-gray-700/60 shrink-0 text-xs font-bold">
          <button
            onClick={() => setActiveTab('info')}
            className={`flex-1 py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'info'
                ? 'bg-white dark:bg-tg-dark text-tg-blue shadow-sm'
                : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>

          <button
            onClick={() => setActiveTab('members')}
            className={`flex-1 py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'members'
                ? 'bg-white dark:bg-tg-dark text-tg-blue shadow-sm'
                : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Members ({users.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('invite')}
            className={`flex-1 py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'invite'
                ? 'bg-white dark:bg-tg-dark text-tg-blue shadow-sm'
                : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Invite Links</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto space-y-3.5 pr-0.5 scrollbar-thin text-xs">
          {activeTab === 'info' && (
            /* TAB 1: Settings & Info */
            <div className="space-y-3 animate-fade-in">
              {/* Room Card Profile */}
              <div className="flex flex-col items-center text-center p-4 bg-gray-50 dark:bg-tg-dark-panel rounded-2xl border border-gray-200/80 dark:border-gray-800">
                <div
                  className={`w-14 h-14 rounded-2xl bg-gradient-to-tr ${gradient} flex items-center justify-center font-bold text-white shadow-md mb-2 ${
                    room.emoji ? 'text-2xl' : 'text-lg'
                  }`}
                >
                  {room.emoji ? <span>{room.emoji}</span> : getInitials(room.name)}
                </div>

                <div className="flex items-center gap-1.5 min-w-0">
                  <h4 className="font-extrabold text-base text-gray-900 dark:text-white truncate max-w-[220px]">
                    {room.name}
                  </h4>
                  {isAdmin && (
                    <span title="You are the Room Administrator">
                      <Crown className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0" />
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap justify-center">
                  {room.isDirect ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center gap-1">
                      <User className="w-3 h-3" />
                      <span>Direct Chat</span>
                    </span>
                  ) : room.isPublic ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Globe className="w-3 h-3" />
                      <span>Public Group</span>
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      <span>Private Group</span>
                    </span>
                  )}

                  <span className="text-[10px] text-gray-500 dark:text-gray-400 font-medium">
                    {users.length} {users.length === 1 ? 'member' : 'members'} online
                  </span>
                </div>

                <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 rounded-xl border border-emerald-500/20">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {room.isDirect && room.keyMode === 'x25519-ecdh'
                      ? 'X25519 ECDH + AES-256-GCM Encrypted'
                      : 'AES-256-GCM End-to-End Encrypted'}
                  </span>
                </div>

                {/* Cryptographic Fingerprints & Server RSA Identity Status */}
                {(room.keyFingerprint || room.safetyNumber || serverIdentityStatus) && (
                  <div className="w-full mt-2.5 space-y-1.5 text-left">
                    {room.safetyNumber && room.isDirect && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-tg-dark-sidebar border border-emerald-500/25">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mb-1">
                          <Fingerprint className="w-3.5 h-3.5" />
                          <span>Direct Chat X25519 Safety Number</span>
                        </div>
                        <div className="font-mono text-[11px] font-bold text-gray-800 dark:text-gray-100 select-all tracking-wide break-all">
                          {room.safetyNumber}
                        </div>
                      </div>
                    )}

                    {room.keyFingerprint && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-gray-800">
                        <div className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 mb-0.5">
                          Room Key SHA-256 Fingerprint
                        </div>
                        <div className="font-mono text-[11px] text-gray-800 dark:text-gray-200 select-all">
                          {room.keyFingerprint}
                        </div>
                      </div>
                    )}

                    {serverIdentityStatus?.mitmAlert ? (
                      <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 flex items-start gap-2 text-[11px]">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>Warning: Server ephemeral RSA-2048 identity key changed during this session!</span>
                      </div>
                    ) : serverIdentityStatus?.verified ? (
                      <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px]">
                        <div className="font-bold flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>Server Ephemeral RSA-2048 Verified</span>
                        </div>
                        {serverIdentityStatus.fingerprint && (
                          <div className="font-mono opacity-80 mt-0.5 select-all truncate">
                            TOFU: {serverIdentityStatus.fingerprint}
                          </div>
                        )}
                      </div>
                    ) : serverIdentityStatus?.mode === 'serverless' ? (
                      <div className="p-2 rounded-xl bg-tg-blue/10 border border-tg-blue/20 text-tg-blue text-[10px] font-medium flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Serverless Edge Relay • Client-only X25519 &amp; AES-256</span>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              {/* Action Rows */}
              <div className="space-y-1.5">
                {/* Mute Room Toggle */}
                {onToggleMuteRoom && (
                  <button
                    onClick={() => onToggleMuteRoom(room.id)}
                    className="w-full p-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-tg-dark-panel flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-all active:scale-98"
                  >
                    <div className="flex items-center gap-2.5">
                      {isRoomMuted ? (
                        <BellOff className="w-4 h-4 text-amber-500" />
                      ) : (
                        <Bell className="w-4 h-4 text-tg-blue" />
                      )}
                      <span className="font-semibold text-gray-800 dark:text-gray-200">
                        Mute Notifications
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        isRoomMuted
                          ? 'bg-amber-500/15 text-amber-500'
                          : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      {isRoomMuted ? 'Muted' : 'Unmuted'}
                    </span>
                  </button>
                )}

                {/* Sound Toggle */}
                <button
                  onClick={onToggleSound}
                  className="w-full p-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-tg-dark-panel flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-all active:scale-98"
                >
                  <div className="flex items-center gap-2.5">
                    {soundEnabled ? (
                      <Volume2 className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <VolumeX className="w-4 h-4 text-rose-500" />
                    )}
                    <span className="font-semibold text-gray-800 dark:text-gray-200">
                      App Sound Effects
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-bold ${
                      soundEnabled ? 'text-emerald-500' : 'text-gray-400'
                    }`}
                  >
                    {soundEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>

                {/* Theme Toggle */}
                <button
                  onClick={onToggleDarkMode}
                  className="w-full p-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-tg-dark-panel flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-all active:scale-98"
                >
                  <div className="flex items-center gap-2.5">
                    {darkMode ? (
                      <Moon className="w-4 h-4 text-indigo-400" />
                    ) : (
                      <Sun className="w-4 h-4 text-amber-500" />
                    )}
                    <span className="font-semibold text-gray-800 dark:text-gray-200">Theme</span>
                  </div>
                  <span className="text-[10px] text-gray-500 dark:text-gray-400 font-medium">
                    {darkMode ? 'Dark Mode' : 'Light Mode'}
                  </span>
                </button>

                {/* Devices */}
                {onOpenDeviceSettings && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenDeviceSettings();
                    }}
                    className="w-full p-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-tg-dark-panel flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-all active:scale-98"
                  >
                    <div className="flex items-center gap-2.5">
                      <Mic className="w-4 h-4 text-tg-blue" />
                      <span className="font-semibold text-gray-800 dark:text-gray-200">
                        Audio & Video Devices
                      </span>
                    </div>
                    <span className="text-[10px] text-gray-400">Configure</span>
                  </button>
                )}
              </div>

              {/* Danger Actions: Leave or Delete Room */}
              <div className="pt-2 flex items-center gap-2">
                {onLeaveRoom && (
                  <button
                    onClick={() => {
                      const msg = room.isDirect
                        ? `Leave direct chat with @${room.targetUser || room.name.replace('@', '')}?`
                        : `Leave room "${room.name}"?`;
                      if (window.confirm(msg)) {
                        onClose();
                        onLeaveRoom();
                      }
                    }}
                    className="flex-1 py-2.5 px-3 rounded-2xl border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 active:scale-98 transition-all font-semibold flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{room.isDirect ? 'Leave Direct Chat' : 'Leave Room'}</span>
                  </button>
                )}

                {isAdmin && onDeleteRoom && (
                  <button
                    onClick={() => {
                      if (window.confirm(`Delete room "${room.name}" for all users permanently?`)) {
                        onClose();
                        onDeleteRoom();
                      }
                    }}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white active:scale-98 transition-all font-semibold flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete Room</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {activeTab === 'members' && (
            /* TAB 2: Members List */
            <div className="space-y-2 animate-fade-in">
              <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 px-1">
                <span>Active Participants ({users.length}):</span>
                {isAdmin && (
                  <span className="text-[10px] text-amber-500 font-semibold flex items-center gap-1">
                    <Crown className="w-3 h-3" />
                    <span>Admin Controls Enabled</span>
                  </span>
                )}
              </div>

              {users.map((u) => {
                const isMe = u.username === currentUsername;
                const userGradient = getAvatarGradient(u.username);
                const userColor = getUsernameColor(u.username);

                return (
                  <div
                    key={u.socketId}
                    className="p-2.5 rounded-2xl bg-gray-50 dark:bg-tg-dark-panel border border-gray-200/70 dark:border-gray-800 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl bg-gradient-to-tr ${userGradient} flex items-center justify-center font-bold text-xs text-white shrink-0`}
                      >
                        {getInitials(u.username)}
                      </div>
                      <div className="truncate">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-bold text-xs truncate"
                            style={{ color: userColor }}
                          >
                            @{u.username}
                          </span>
                          {isMe && (
                            <span className="text-[9px] bg-blue-100 dark:bg-blue-900/40 text-tg-blue px-1.5 py-0.2 rounded-md font-medium">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          {u.isAdmin ? 'Room Administrator' : 'Member'}
                        </div>
                      </div>
                    </div>

                    {!isMe && isAdmin && onKickUser && (
                      <button
                        onClick={() => {
                          if (window.confirm(`Kick user "${u.username}" from this room?`)) {
                            onKickUser(u.socketId);
                          }
                        }}
                        className="py-1 px-2.5 text-[11px] font-bold text-rose-500 bg-rose-500/10 hover:bg-rose-500/20 active:scale-95 rounded-xl transition-all flex items-center gap-1 shrink-0"
                        title={`Kick ${u.username}`}
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Kick</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'invite' && (
            /* TAB 3: Invite Link & Manager */
            <div className="space-y-3.5 animate-fade-in">
              {room.isPublic ? (
                /* Public Room Invite Link */
                <div className="p-4 bg-gray-50 dark:bg-tg-dark-panel rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                      <Globe className="w-4 h-4 text-emerald-500" />
                      <span>Public Invite Link</span>
                    </span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-500/15 px-2 py-0.5 rounded-full">
                      Instant Join
                    </span>
                  </div>

                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Anyone with this link can join this public room immediately with 1 click.
                  </p>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      dir="ltr"
                      value={inviteLink || ''}
                      onClick={(e) => e.target.select()}
                      className="flex-1 bg-white dark:bg-tg-dark-sidebar border border-gray-300 dark:border-gray-700 rounded-xl px-3 py-2 text-xs font-mono text-gray-800 dark:text-gray-200 focus:outline-none select-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPublicQr((prev) => !prev)}
                      disabled={!inviteLink}
                      className={`py-2 px-2.5 rounded-xl font-bold text-xs flex items-center gap-1 transition-all active:scale-95 shrink-0 ${
                        showPublicQr
                          ? 'bg-tg-blue/15 text-tg-blue border border-tg-blue/30'
                          : 'bg-gray-200 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700'
                      }`}
                      title="Toggle offline QR code"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPublicLink}
                      className={`py-2 px-3.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 shrink-0 ${
                        linkCopied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-tg-blue hover:bg-tg-blue-hover text-white shadow-sm'
                      }`}
                    >
                      {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{linkCopied ? 'Copied!' : 'Copy'}</span>
                    </button>
                  </div>

                  {showPublicQr && inviteLink && (
                    <div className="pt-2 flex justify-center">
                      <QrCodeBox
                        url={inviteLink}
                        label="Public Room Invite QR"
                        size={168}
                      />
                    </div>
                  )}
                </div>
              ) : isAdmin ? (
                /* Private Room: Single-Use Invite Generator & Audit Report */
                <div className="space-y-3">
                  <div className="p-3.5 bg-gradient-to-r from-tg-blue/15 to-purple-500/15 border border-tg-blue/30 rounded-2xl flex items-center justify-between">
                    <div>
                      <h5 className="font-bold text-xs text-gray-900 dark:text-white">
                        Single-Use Invite Links
                      </h5>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400">
                        Each link can only be used once by one person.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleGenerateSingleUseLink}
                      disabled={generatingInvite}
                      className="py-1.5 px-3 bg-tg-blue hover:bg-tg-blue-hover active:scale-95 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center gap-1.5 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{generatingInvite ? 'Generating...' : 'New Link'}</span>
                    </button>
                  </div>

                  {/* Audit List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 px-1">
                      <span>Invite Links Audit Report ({invites.length}):</span>
                      <button
                        onClick={fetchReport}
                        className="text-tg-blue hover:underline flex items-center gap-1 text-[10px]"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Refresh</span>
                      </button>
                    </div>

                    {invites.length === 0 ? (
                      <div className="p-6 text-center text-gray-400 bg-gray-50 dark:bg-tg-dark-panel rounded-2xl border border-gray-200/60 dark:border-gray-800">
                        <Link2 className="w-8 h-8 mx-auto mb-1 stroke-1 opacity-50" />
                        <p className="text-xs">No invite links created yet.</p>
                      </div>
                    ) : (
                      invites.map((inv) => {
                        const rowUrl = !inv.isUsed && !inv.isRevoked ? buildInviteLink(roomId, base64Key, inv.token) : '';
                        const isQrOpen = qrToken === inv.token && Boolean(rowUrl);
                        return (
                          <div
                            key={inv.token}
                            className="p-2.5 rounded-2xl bg-gray-50 dark:bg-tg-dark-panel border border-gray-200/70 dark:border-gray-800 text-xs space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-bold text-[11px] text-tg-blue">
                                    #{inv.token.slice(0, 10)}...
                                  </span>
                                  {inv.isUsed ? (
                                    <span className="bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[9px] px-1.5 py-0.2 rounded font-medium">
                                      Used
                                    </span>
                                  ) : inv.isRevoked ? (
                                    <span className="bg-rose-500/15 text-rose-500 text-[9px] px-1.5 py-0.2 rounded font-medium">
                                      Revoked
                                    </span>
                                  ) : (
                                    <span className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[9px] px-1.5 py-0.2 rounded font-bold">
                                      Active (1-Use)
                                    </span>
                                  )}
                                </div>

                                <div className="text-[10px] text-gray-400 mt-0.5">
                                  {inv.isUsed
                                    ? `Used by @${inv.usedBy?.username || 'user'}`
                                    : 'Awaiting recipient'}
                                </div>
                              </div>

                              <div className="flex items-center gap-1">
                                {!inv.isUsed && !inv.isRevoked && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setQrToken((curr) => (curr === inv.token ? null : inv.token))}
                                      className={`p-1.5 rounded-xl transition-colors ${
                                        isQrOpen
                                          ? 'bg-tg-blue/15 text-tg-blue'
                                          : 'text-gray-500 hover:text-tg-blue hover:bg-gray-200/70 dark:hover:bg-gray-800'
                                      }`}
                                      title="Show single-use QR code"
                                    >
                                      <QrCode className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={async () => {
                                        await copyToClipboard(rowUrl);
                                        setCopiedToken(inv.token);
                                        setTimeout(() => setCopiedToken(null), 2500);
                                        if (addToast) addToast('Invite link copied!', 'success');
                                      }}
                                      className="py-1 px-2.5 bg-tg-blue text-white rounded-xl text-[10px] font-bold active:scale-95"
                                    >
                                      {copiedToken === inv.token ? 'Copied!' : 'Copy'}
                                    </button>
                                  </>
                                )}

                                {!inv.isRevoked && (
                                  <button
                                    onClick={() => handleRevokeInvite(inv.token)}
                                    className="p-1 text-gray-400 hover:text-rose-500 rounded-lg transition-colors"
                                    title="Revoke invite"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {isQrOpen && (
                              <div className="pt-1 flex justify-center">
                                <QrCodeBox
                                  url={rowUrl}
                                  label={`1-Use Invite #${inv.token.slice(0, 8)}`}
                                  size={156}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                /* Private room non-admin notice */
                <div className="p-6 text-center bg-gray-50 dark:bg-tg-dark-panel rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2">
                  <Lock className="w-8 h-8 text-amber-500 mx-auto" />
                  <h5 className="font-bold text-xs text-gray-800 dark:text-gray-200">
                    Private Group
                  </h5>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 max-w-xs mx-auto">
                    Only the group administrator can create single-use invite links for this room.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
