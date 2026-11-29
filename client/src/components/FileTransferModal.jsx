import React, { useState, useEffect } from 'react';
import { File, Users, Lock, X, Send, ShieldCheck, Zap, AlertTriangle, Wifi } from 'lucide-react';

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

export default function FileTransferModal({
  isOpen,
  file,
  roomUsers = [],
  currentUsername = '',
  isDirectChat = false,
  defaultTargetUser = null,
  onConfirm,
  onClose
}) {
  const eligibleUsers = (roomUsers || []).filter(
    (u) => u.username && u.username.toLowerCase() !== currentUsername.toLowerCase()
  );

  const [scope, setScope] = useState(isDirectChat ? 'user' : 'room'); // 'room' | 'user'
  const [targetUsername, setTargetUsername] = useState(
    () => defaultTargetUser || eligibleUsers[0]?.username || ''
  );

  // Synchronize targetUsername whenever modal opens or eligible room users update
  useEffect(() => {
    if (isOpen) {
      if (isDirectChat) {
        setScope('user');
        if (defaultTargetUser) {
          setTargetUsername(defaultTargetUser);
        }
      } else if (eligibleUsers.length > 0) {
        if (!targetUsername || !eligibleUsers.some((u) => u.username.toLowerCase() === targetUsername.toLowerCase())) {
          setTargetUsername(eligibleUsers[0].username);
        }
      }
    }
  }, [isOpen, isDirectChat, defaultTargetUser, roomUsers]);

  if (!isOpen || !file) return null;

  const handleSend = () => {
    if (scope === 'user') {
      const chosenUsername = (targetUsername || defaultTargetUser || eligibleUsers[0]?.username || '').trim();
      const selectedUserObj = eligibleUsers.find(
        (u) => u.username?.toLowerCase() === chosenUsername?.toLowerCase()
      );
      onConfirm({
        scope: 'user',
        singleUse: true,
        targetUsername: chosenUsername,
        targetSocketId: selectedUserObj?.socketId || null
      });
    } else {
      onConfirm({
        scope: 'room',
        singleUse: false,
        targetUsername: null,
        targetSocketId: null
      });
    }
    onClose();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-in select-none"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-tg-dark-border rounded-3xl shadow-2xl max-w-md w-full p-5 sm:p-6 text-left space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-tg-dark-border">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-tg-blue to-cyan-500 text-white flex items-center justify-center shadow-md shadow-tg-blue/20">
              <Zap className="w-5 h-5 fill-white" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
                Send File Transfer
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                In-Memory Streaming Relay (Zero Disk Storage)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl transition-colors active:scale-95"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selected File Card */}
        <div className="p-3.5 bg-gray-50 dark:bg-tg-dark-panel rounded-2xl border border-gray-200 dark:border-gray-700/80 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-tg-blue/15 text-tg-blue flex items-center justify-center shrink-0">
            <File className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
              {file.name}
            </div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
              {formatBytes(file.size)} • Limit 1 GB
            </div>
          </div>
        </div>

        {/* Mode Selector */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
            Choose Distribution Scope:
          </label>

          {/* Option 1: Everyone in room (Multicast) */}
          {!isDirectChat && (
            <div
              onClick={() => setScope('room')}
              className={`p-3 rounded-2xl border cursor-pointer transition-all ${
                scope === 'room'
                  ? 'bg-cyan-500/10 border-cyan-500 text-cyan-900 dark:text-cyan-200 shadow-sm'
                  : 'bg-white dark:bg-tg-dark-panel/60 border-gray-200 dark:border-gray-700/70 hover:border-gray-300 text-gray-700 dark:text-gray-300'
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name="fileScope"
                  checked={scope === 'room'}
                  onChange={() => setScope('room')}
                  className="mt-1 text-cyan-500 focus:ring-cyan-400 accent-cyan-500 cursor-pointer"
                />
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Users className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>Everyone in this Room (On-Demand Multicast)</span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                    Available to all members in this room. Streams on-demand whenever a member chooses to download.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Option 2: Specific user only (Single-Use One-Time) */}
          <div
            onClick={() => setScope('user')}
            className={`p-3 rounded-2xl border cursor-pointer transition-all ${
              scope === 'user'
                ? 'bg-amber-500/10 border-amber-500 text-amber-900 dark:text-amber-200 shadow-sm'
                : 'bg-white dark:bg-tg-dark-panel/60 border-gray-200 dark:border-gray-700/70 hover:border-gray-300 text-gray-700 dark:text-gray-300'
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name="fileScope"
                checked={scope === 'user'}
                onChange={() => setScope('user')}
                className="mt-1 text-amber-500 focus:ring-amber-400 accent-amber-500 cursor-pointer"
              />
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Specific Member Only (Single-Use One-Time)</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                  Only the chosen member can download. The transfer self-destructs after one single download.
                </p>

                {/* Recipient Dropdown (if user scope selected) */}
                {scope === 'user' && !isDirectChat && (
                  <div className="pt-1.5">
                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                      Select Recipient:
                    </label>
                    {eligibleUsers.length > 0 ? (
                      <select
                        value={targetUsername}
                        onChange={(e) => setTargetUsername(e.target.value)}
                        className="w-full text-xs p-2 bg-white dark:bg-tg-dark-panel border border-gray-300 dark:border-gray-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-400 text-gray-900 dark:text-white"
                      >
                        {eligibleUsers.map((u) => (
                          <option key={u.socketId || u.username} value={u.username}>
                            @{u.username}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-xs text-rose-500 font-medium">
                        No other members currently in this room.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bandwidth Usage & Upload Warning */}
        <div
          className={`p-3 sm:p-3.5 rounded-2xl border transition-all ${
            scope === 'room'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-950 dark:text-amber-100'
              : 'bg-blue-500/10 border-blue-500/30 text-blue-950 dark:text-blue-100'
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-xs mb-1.5">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                scope === 'room' ? 'text-amber-500' : 'text-blue-500'
              }`}
            />
            <span>Sender Upload Bandwidth Notice</span>
          </div>

          {scope === 'room' ? (
            <div className="space-y-1.5 text-[11px] leading-relaxed">
              <p className="opacity-90">
                Data is streamed on-demand directly from your browser when each member accepts:
              </p>
              <div className="bg-white/60 dark:bg-black/30 p-2.5 rounded-xl font-mono text-[11px] space-y-1 border border-amber-500/20">
                <div className="flex items-center justify-between">
                  <span className="text-gray-600 dark:text-gray-300">Per downloading member:</span>
                  <span className="font-bold text-amber-600 dark:text-amber-400">
                    ~{formatBytes(file.size)} upload
                  </span>
                </div>
                {eligibleUsers.length > 1 && (
                  <div className="flex items-center justify-between pt-0.5 border-t border-amber-500/10">
                    <span className="text-gray-600 dark:text-gray-300">
                      If all {eligibleUsers.length} members download:
                    </span>
                    <span className="font-bold text-amber-600 dark:text-amber-400">
                      up to ~{formatBytes(file.size * eligibleUsers.length)}
                    </span>
                  </div>
                )}
              </div>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">
                💡 Tip: Upload data is only consumed when a user actually clicks "Accept".
              </p>
            </div>
          ) : (
            <div className="space-y-1.5 text-[11px] leading-relaxed">
              <p className="opacity-90">
                Single-use one-time transfer: only <strong>@{targetUsername || 'selected user'}</strong> can download.
              </p>
              <div className="bg-white/60 dark:bg-black/30 p-2.5 rounded-xl font-mono text-[11px] flex items-center justify-between border border-blue-500/20">
                <span className="text-gray-600 dark:text-gray-300">Total upload consumed:</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  ~{formatBytes(file.size)} (1x max)
                </span>
              </div>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">
                Transfer self-destructs immediately after 1 download.
              </p>
            </div>
          )}
        </div>

        {/* Security Notice */}
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-[11px] text-blue-700 dark:text-blue-300">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Zero-Disk in RAM. No file bytes are saved to server storage.</span>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-3 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 text-xs font-semibold rounded-xl transition-all active:scale-95"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={scope === 'user' && !isDirectChat && eligibleUsers.length === 0}
            onClick={handleSend}
            className={`flex-1 py-2.5 px-3 text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-1.5 active:scale-95 transition-all text-white ${
              scope === 'room'
                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-600 hover:to-blue-700 shadow-cyan-500/25'
                : 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 shadow-amber-500/25'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send File</span>
          </button>
        </div>
      </div>
    </div>
  );
}
