import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Link2,
  Plus,
  Copy,
  Check,
  Shield,
  Clock,
  UserCheck,
  Trash2,
  RefreshCw,
  AlertCircle,
  Sparkles,
  QrCode
} from 'lucide-react';
import { copyToClipboard } from '../utils/helpers';
import { buildInviteLink } from '../crypto/cryptoManager';
import QrCodeBox from './QrCodeBox';

export default function InviteManagerModal({
  isOpen,
  onClose,
  room,
  base64Key,
  isAdmin,
  emitWithAck,
  addToast
}) {
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [copiedToken, setCopiedToken] = useState(null);
  const [latestLink, setLatestLink] = useState('');
  const [showLatestQr, setShowLatestQr] = useState(false);
  const [activeRowQrToken, setActiveRowQrToken] = useState(null);

  const roomId = room?.id;

  // Fetch invites audit list
  const fetchReport = useCallback(async () => {
    if (!roomId || !isOpen) return;
    setLoading(true);
    try {
      const res = await emitWithAck('get-invite-report', { roomId });
      if (res && res.success) {
        setInvites(res.invites || []);
      } else if (res && res.error) {
        addToast(res.message || 'Could not load invites.', 'error');
      }
    } catch (err) {
      console.warn('Error fetching invite report:', err);
    } finally {
      setLoading(false);
    }
  }, [roomId, isOpen, emitWithAck, addToast]);

  useEffect(() => {
    if (isOpen) {
      fetchReport();
    } else {
      setLatestLink('');
      setCopiedToken(null);
    }
  }, [isOpen, fetchReport]);

  if (!isOpen || !room) return null;

  // Generate a new one-time invite link
  const handleGenerateLink = async () => {
    if (!isAdmin) {
      addToast('Only group administrators can generate invite links.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const res = await emitWithAck('create-invite', { roomId });
      if (res && res.success && res.token) {
        const fullLink = buildInviteLink(roomId, base64Key, res.token);
        setLatestLink(fullLink);

        const ok = await copyToClipboard(fullLink);
        if (ok) {
          setCopiedToken(res.token);
          setTimeout(() => setCopiedToken(null), 3000);
          addToast('One-time invite link generated and copied to clipboard!', 'success');
        } else {
          addToast('One-time invite link generated successfully.', 'success');
        }

        // Refresh report list
        fetchReport();
      } else {
        addToast(res?.message || 'Failed to generate invite link.', 'error');
      }
    } catch (err) {
      addToast(err?.message || 'Failed to generate invite link.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  // Copy specific invite link from list
  const handleCopyExisting = async (token) => {
    const fullLink = buildInviteLink(roomId, base64Key, token);
    const ok = await copyToClipboard(fullLink);
    if (ok) {
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2500);
      addToast('Invite link copied to clipboard.', 'info');
    }
  };

  // Revoke an unused invite link
  const handleRevoke = async (token) => {
    try {
      const res = await emitWithAck('revoke-invite', { roomId, token });
      if (res && res.success) {
        addToast('Invite link revoked.', 'info');
        fetchReport();
      } else {
        addToast(res?.message || 'Failed to revoke invite.', 'error');
      }
    } catch (err) {
      addToast(err?.message || 'Failed to revoke invite.', 'error');
    }
  };

  const formatTimestamp = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) +
      ' (' + d.toLocaleDateString() + ')';
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm animate-fade-in"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-gray-800 rounded-3xl shadow-2xl max-w-lg w-full p-5 sm:p-6 text-left max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-200 dark:border-gray-800 mb-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-tg-blue/10 rounded-2xl text-tg-blue">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <span>Private Group Invites</span>
                <span className="text-[10px] bg-rose-500/10 text-rose-500 border border-rose-500/20 px-2 py-0.5 rounded-full font-semibold">
                  Admin Only
                </span>
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[240px]">
                {room.name}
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

        {/* Security Policy Banner */}
        <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-xs text-amber-600 dark:text-amber-400 mb-4 flex items-start gap-2.5 shrink-0">
          <Shield className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold">Single-Use Security:</span> All invite links generated for this private group are strictly one-time use. Once a member joins with a link, it is permanently consumed and cannot be reused by anyone else.
          </div>
        </div>

        {/* Action: Generate New Link */}
        {isAdmin && (
          <div className="mb-4 shrink-0">
            <button
              onClick={handleGenerateLink}
              disabled={generating}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-tg-blue to-blue-600 hover:from-tg-blue-hover hover:to-blue-700 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-tg-blue/25 flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-50"
            >
              {generating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Generating One-Time Link...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate One-Time Invite Link</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Newly Generated Link Display */}
        {latestLink && (
          <div className="mb-4 p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-xs shrink-0 animate-slide-down">
            <div className="flex items-center justify-between font-semibold text-emerald-600 dark:text-emerald-400 mb-1.5">
              <span className="flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>New Single-Use Link Ready:</span>
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowLatestQr((prev) => !prev)}
                  className="text-gray-700 dark:text-gray-200 hover:text-tg-blue flex items-center gap-1"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{showLatestQr ? 'Hide QR' : 'QR'}</span>
                </button>
                <button
                  onClick={() => handleCopyExisting(latestLink.split('invite=')[1])}
                  className="text-tg-blue hover:underline flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Again</span>
                </button>
              </div>
            </div>
            <input
              type="text"
              readOnly
              dir="ltr"
              value={latestLink}
              onClick={(e) => e.target.select()}
              className="w-full bg-white dark:bg-tg-dark-panel border border-emerald-500/30 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 dark:text-gray-200 font-mono select-all focus:outline-none"
            />
            {showLatestQr && (
              <div className="mt-3 flex justify-center">
                <QrCodeBox
                  url={latestLink}
                  label="One-Time Invite QR Code"
                  size={160}
                />
              </div>
            )}
          </div>
        )}

        {/* Audit Report Header */}
        <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100 dark:border-gray-800/80 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800 dark:text-gray-200">
            <Clock className="w-3.5 h-3.5 text-tg-blue" />
            <span>Invite Links Audit Report ({invites.length})</span>
          </div>
          <button
            onClick={fetchReport}
            disabled={loading}
            className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg transition-colors"
            title="Refresh list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Audit Report List */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
          {invites.length === 0 ? (
            <div className="text-center py-8 text-gray-400 text-xs">
              No invite links generated yet for this private room.
            </div>
          ) : (
            invites.map((inv) => {
              const isUsed = inv.isUsed;
              const isRevoked = inv.isRevoked;
              const isCopied = copiedToken === inv.token;

              return (
                <div
                  key={inv.token}
                  className={`p-3 rounded-2xl border transition-all ${
                    isUsed
                      ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/40'
                      : isRevoked
                      ? 'bg-gray-50 dark:bg-tg-dark-panel/40 border-gray-200 dark:border-gray-800 opacity-60'
                      : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-gray-800 dark:text-gray-200">
                        Token #{inv.token.slice(0, 8)}...
                      </span>
                      {isUsed ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                          Consumed
                        </span>
                      ) : isRevoked ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-200 dark:bg-gray-800 text-gray-500">
                          Revoked
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 animate-pulse">
                          Active (Unused)
                        </span>
                      )}
                    </div>

                    {/* Actions for unused link */}
                    {!isUsed && !isRevoked && isAdmin && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveRowQrToken((curr) => (curr === inv.token ? null : inv.token))}
                          className={`p-1.5 rounded-lg border transition-all active:scale-95 ${
                            activeRowQrToken === inv.token
                              ? 'bg-tg-blue/15 border-tg-blue/30 text-tg-blue'
                              : 'bg-white dark:bg-tg-dark-sidebar border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-tg-blue'
                          }`}
                          title="Show QR Code"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleCopyExisting(inv.token)}
                          className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-gray-700 text-tg-blue hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center gap-1 transition-all active:scale-95"
                          title="Copy Link"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span className="text-emerald-500">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          onClick={() => handleRevoke(inv.token)}
                          className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-all active:scale-95"
                          title="Revoke Link"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {activeRowQrToken === inv.token && !isUsed && !isRevoked && (
                    <div className="my-2 flex justify-center">
                      <QrCodeBox
                        url={buildInviteLink(roomId, base64Key, inv.token)}
                        label={`1-Use Invite #${inv.token.slice(0, 8)}`}
                        size={148}
                      />
                    </div>
                  )}

                  {/* Audit Details */}
                  <div className="text-[11px] text-gray-500 dark:text-gray-400 space-y-0.5">
                    <div>
                      Created: {formatTimestamp(inv.createdAt)}
                    </div>
                    {isUsed && inv.usedBy && (
                      <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-medium mt-1">
                        <UserCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Joined Member: <strong className="font-bold underline">{inv.usedBy.username}</strong>
                        </span>
                        {inv.usedAt && (
                          <span className="text-[10px] opacity-75">
                            at {formatTimestamp(inv.usedAt)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
