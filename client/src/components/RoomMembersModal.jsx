import React, { useState } from 'react';
import { X, Users, Crown, UserX, Copy, Check, Shield, Link2, Lock } from 'lucide-react';
import { getAvatarGradient, getInitials, copyToClipboard, getUsernameColor } from '../utils/helpers';

export default function RoomMembersModal({
  isOpen,
  onClose,
  room,
  users,
  currentSocketId,
  isAdmin,
  onKickUser,
  onOpenInviteManager,
  inviteLink
}) {
  const [copied, setCopied] = useState(false);

  if (!isOpen || !room) return null;

  const handleCopyLink = async () => {
    if (!inviteLink) return;
    const ok = await copyToClipboard(inviteLink);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 text-left max-h-[92dvh] overflow-y-auto scrollbar-thin">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-gray-800 mb-4">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-tg-blue/10 rounded-xl text-tg-blue">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate max-w-[200px]">
                {room.name}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {users.length} active members
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl transition-colors active:scale-95"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Invite Link Box: Public vs Private Room */}
        {room.isPublic ? (
          inviteLink && (
            <div className="mb-4 p-3 bg-gray-50 dark:bg-tg-dark-panel rounded-xl border border-gray-200 dark:border-gray-700/60">
              <div className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Public Invite Link (Includes E2EE Key):</span>
                </span>
                <button
                  onClick={handleCopyLink}
                  className="text-[11px] font-bold text-tg-blue hover:underline flex items-center gap-1"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-500" />
                      <span className="text-emerald-500">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2 mt-1">
                <input
                  type="text"
                  readOnly
                  dir="ltr"
                  value={inviteLink}
                  onClick={(e) => e.target.select()}
                  className="w-full bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-gray-700 dark:text-gray-300 font-mono select-all focus:outline-none"
                />
              </div>

              <p className="text-[10px] text-gray-400 dark:text-gray-400 mt-1.5">
                The encryption key is embedded in the URL fragment (#) and will never be logged on the server.
              </p>
            </div>
          )
        ) : isAdmin ? (
          <div className="mb-4 p-3 bg-gradient-to-r from-tg-blue/10 to-blue-500/10 rounded-xl border border-tg-blue/30 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-tg-blue flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                <span>Single-Use Invites & Report</span>
              </div>
              <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                Generate one-time links & view who joined with each link.
              </p>
            </div>
            <button
              onClick={() => {
                onClose();
                if (onOpenInviteManager) onOpenInviteManager();
              }}
              className="py-1.5 px-3 rounded-xl bg-tg-blue hover:bg-tg-blue-hover text-white text-xs font-semibold shadow-sm active:scale-95 transition-all shrink-0"
            >
              Manage
            </button>
          </div>
        ) : (
          <div className="mb-4 p-2.5 bg-gray-50 dark:bg-tg-dark-panel/60 rounded-xl border border-gray-200 dark:border-gray-800 text-xs text-gray-500 dark:text-gray-400 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Private Group: Only the group admin can create invite links.</span>
          </div>
        )}

        {/* Members List */}
        <div className="space-y-2 max-h-60 overflow-y-auto scrollbar-thin pr-1">
          {users.map((u) => {
            const isMe = u.socketId === currentSocketId;
            const gradient = getAvatarGradient(u.username);

            return (
              <div
                key={u.socketId}
                className="p-2.5 rounded-xl bg-gray-50 dark:bg-tg-dark-panel flex items-center justify-between gap-3 border border-gray-100 dark:border-gray-800"
              >
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <div
                    className={`w-9 h-9 rounded-xl bg-gradient-to-tr ${gradient} flex items-center justify-center font-bold text-xs text-white shrink-0`}
                  >
                    {getInitials(u.username)}
                  </div>
                  <div className="truncate">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-xs font-bold truncate"
                        style={{ color: getUsernameColor(u.username) }}
                      >
                        {u.username}
                      </span>
                      {isMe && (
                        <span className="text-[10px] bg-blue-100 dark:bg-blue-900/40 text-tg-blue px-1.5 py-0.2 rounded font-medium">
                          You
                        </span>
                      )}
                    </div>
                    {u.isAdmin && !room?.isDirect ? (
                      <span className="text-[10px] text-amber-500 font-semibold flex items-center gap-0.5">
                        <Crown className="w-3 h-3" />
                        <span>Room Admin</span>
                      </span>
                    ) : (
                      <span className="text-[10px] text-gray-400">Member</span>
                    )}
                  </div>
                </div>

                {/* Kick Action (Admin only, cannot kick self) */}
                {isAdmin && !isMe && (
                  <button
                    onClick={() => {
                      if (window.confirm(`Are you sure you want to kick "${u.username}" from this room?`)) {
                        onKickUser(room.id, u.socketId);
                      }
                    }}
                    className="py-1 px-2.5 text-rose-500 bg-rose-500/10 hover:bg-rose-500/20 active:scale-95 rounded-lg transition-all text-xs font-semibold flex items-center gap-1"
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

        {/* Footer */}
        <div className="pt-4 border-t border-gray-200 dark:border-gray-800 mt-4 flex justify-end">
          <button
            onClick={onClose}
            className="py-2 px-5 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 text-xs font-semibold rounded-xl transition-all"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
