import React from 'react';
import {
  Share2,
  Download,
  X,
  Check,
  File,
  FileText,
  FileArchive,
  FileCode,
  FileAudio,
  FileVideo,
  FileImage,
  RefreshCw,
  Zap,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ShieldCheck,
  Clock,
  Users,
  Lock,
  User,
  MessageSquare,
  Trash2
} from 'lucide-react';
import { formatTime, getUsernameColor, getUsernameStyle } from '../utils/helpers';

// Helper to format bytes into readable units
function formatBytes(bytes) {
  if (!bytes || isNaN(bytes)) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

// Helper to format transfer speed
function formatSpeed(bytesPerSec) {
  if (!bytesPerSec || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
}

// Helper to format remaining time
function formatEta(seconds) {
  if (!seconds || seconds <= 0 || !isFinite(seconds)) return '';
  if (seconds < 60) return `~${Math.ceil(seconds)}s left`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  return `~${m}m ${s}s left`;
}

// Get appropriate file icon based on file name or MIME type
function getFileIcon(fileName, fileType) {
  const ext = (fileName || '').split('.').pop().toLowerCase();
  const type = (fileType || '').toLowerCase();

  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext) || type.startsWith('image/')) {
    return <FileImage className="w-7 h-7 text-purple-500" />;
  }
  if (['mp4', 'mkv', 'webm', 'mov', 'avi', 'flv'].includes(ext) || type.startsWith('video/')) {
    return <FileVideo className="w-7 h-7 text-amber-500" />;
  }
  if (['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'].includes(ext) || type.startsWith('audio/')) {
    return <FileAudio className="w-7 h-7 text-pink-500" />;
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'iso'].includes(ext)) {
    return <FileArchive className="w-7 h-7 text-orange-500" />;
  }
  if (['js', 'jsx', 'ts', 'tsx', 'html', 'css', 'json', 'py', 'c', 'cpp', 'rs', 'go', 'php'].includes(ext)) {
    return <FileCode className="w-7 h-7 text-emerald-500" />;
  }
  if (['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'xls', 'xlsx'].includes(ext) || type.includes('pdf')) {
    return <FileText className="w-7 h-7 text-blue-500" />;
  }
  return <File className="w-7 h-7 text-indigo-500" />;
}

export default function P2PFileTransferBubble({
  messageId,
  transfer,
  isOwn,
  currentUsername,
  onAccept,
  onDecline,
  onCancel,
  onDelete,
  onStartDirectMessage
}) {
  const {
    transferId,
    fileMeta = {},
    sender = {},
    receiver = {},
    status = 'pending',
    progress = 0,
    transferredBytes = 0,
    totalBytes = fileMeta.size || 0,
    speed = 0,
    etaSeconds = 0,
    downloadUrl,
    errorMessage,
    timestamp = Date.now()
  } = transfer;

  const senderName = sender.username || transfer.sender?.username || 'User';
  const isSender = isOwn || senderName === currentUsername;
  const fileName = fileMeta.name || 'unnamed-file';
  const fileSize = fileMeta.size || totalBytes;

  const usernameStyle = getUsernameStyle(senderName);
  const senderColor = usernameStyle.color;

  const handleDownloadClick = () => {
    if (!downloadUrl) return;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      id={`p2p-${transferId}`}
      className={`group relative flex items-end gap-1.5 my-2 px-3 sm:px-6 transition-colors select-none ${
        isSender ? 'justify-end' : 'justify-start'
      }`}
    >
      <div
        className={`relative w-full max-w-sm sm:max-w-md rounded-2xl p-3 sm:p-4 shadow-md transition-all ${
          isSender
            ? 'bg-tg-dark-bubble-out text-white rounded-br-none border border-blue-500/30'
            : 'bg-white dark:bg-tg-dark-bubble-in text-gray-900 dark:text-gray-100 rounded-bl-none border border-gray-200 dark:border-gray-800'
        }`}
      >
        {/* Top Header: Sender Name & Avatar with Quick Direct Chat Hint */}
        <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-black/5 dark:border-white/10">
          {isSender ? (
            <div className="text-xs font-bold select-text flex items-center gap-1.5">
              <div
                className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 border"
                style={{
                  backgroundColor: usernameStyle.avatarBg,
                  borderColor: usernameStyle.avatarBorder,
                  color: senderColor
                }}
              >
                <User className="w-2.5 h-2.5" />
              </div>
              <span style={{ color: senderColor }}>{senderName}</span>
              <span className="text-[10px] text-blue-200/80 font-normal">(You)</span>
            </div>
          ) : (
            <div
              onClick={(e) => {
                if (onStartDirectMessage) {
                  e.stopPropagation();
                  onStartDirectMessage(senderName);
                }
              }}
              className="text-xs font-bold select-text inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85 group/user transition-all"
              title={`Start private direct chat with @${senderName}`}
            >
              <div
                className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 border group-hover/user:scale-110 transition-transform"
                style={{
                  backgroundColor: usernameStyle.avatarBg,
                  borderColor: usernameStyle.avatarBorder,
                  color: senderColor
                }}
              >
                <User className="w-2.5 h-2.5" />
              </div>
              <span style={{ color: senderColor }}>{senderName}</span>
              {onStartDirectMessage && (
                <span className="text-[9px] text-tg-blue opacity-0 group-hover/user:opacity-100 transition-opacity flex items-center gap-0.5 font-medium ml-0.5">
                  <MessageSquare className="w-2.5 h-2.5" />
                  <span>Direct</span>
                </span>
              )}
            </div>
          )}

          {/* Time & Delete Action */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1 text-[10px] opacity-60">
              <Clock className="w-2.5 h-2.5" />
              <span>{formatTime(timestamp)}</span>
            </div>

            {isSender && onDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(messageId || transferId);
                }}
                className="p-1 -mr-1 text-gray-400 hover:text-rose-500 hover:bg-rose-500/15 rounded-lg transition-colors active:scale-90"
                title="Delete file transfer message"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Header Tag: Scope & Security Badge */}
        <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-white/10 dark:border-gray-700/60">
          {transfer.singleUse ? (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-400">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Single-Use (1x Download)</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-400">
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>Multicast Room File (All Members)</span>
            </div>
          )}
          <div className="flex items-center gap-1 text-[10px] text-emerald-400 font-medium">
            <ShieldCheck className="w-3 h-3" />
            <span>P2P Direct (0 Server MB)</span>
          </div>
        </div>

        {/* File Info Box */}
        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/10 dark:bg-black/25 border border-white/5 dark:border-white/5 mb-3">
          <div className="w-12 h-12 rounded-xl bg-white/10 dark:bg-gray-800/80 flex items-center justify-center shrink-0 shadow-inner">
            {getFileIcon(fileName, fileMeta.type)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-xs sm:text-sm truncate select-text" title={fileName}>
              {fileName}
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-[11px] opacity-80 font-mono">
              <span>{formatBytes(fileSize)}</span>
              <span>•</span>
              <span className="truncate">
                {isSender
                  ? transfer.singleUse
                    ? `Sent to @${transfer.targetUsername || 'Recipient'} (1x)`
                    : 'Shared with Room (Multicast)'
                  : `From @${sender.username || 'User'}`}
              </span>
            </div>
          </div>
        </div>

        {/* Dynamic Status / Actions Area */}

        {/* 1. Pending Acceptance */}
        {status === 'pending' && (
          <div className="space-y-2">
            {isSender ? (
              <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-blue-500/10 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse"></span>
                  <span className="text-[11px] opacity-90">Waiting for peer to accept...</span>
                </div>
                <button
                  onClick={() => onCancel?.(transferId, 'Canceled by sender.')}
                  className="px-2.5 py-1 text-[11px] font-bold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-md transition-all active:scale-95"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] opacity-85 leading-relaxed">
                  Incoming direct P2P transfer (up to 1 GB). Accepts chunks directly into your browser memory.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => onAccept?.(transferId)}
                    className="flex-1 py-2 px-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/20 active:scale-95 transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Accept (P2P Download)</span>
                  </button>
                  <button
                    onClick={() => onDecline?.(transferId)}
                    className="py-2 px-3 bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition-all"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. Connecting State */}
        {status === 'connecting' && (
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 text-xs">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              <span className="text-[11px] font-medium">Connecting WebRTC DataChannel...</span>
            </div>
            <button
              onClick={() => onCancel?.(transferId, 'Canceled while connecting.')}
              className="text-[11px] font-bold text-rose-400 hover:underline"
            >
              Cancel
            </button>
          </div>
        )}

        {/* 3. Transferring State with Progress Bar & Flow Control Stats */}
        {status === 'transferring' && (
          <div className="space-y-2">
            {/* Progress Bar */}
            <div className="w-full bg-black/20 dark:bg-black/40 rounded-full h-2.5 overflow-hidden p-0.5 border border-white/5">
              <div
                className="bg-gradient-to-r from-tg-blue via-cyan-400 to-emerald-400 h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, progress))}%` }}
              />
            </div>

            {/* Live Stats Row */}
            <div className="flex items-center justify-between text-[11px] font-mono opacity-90">
              <span className="font-bold">{progress}%</span>
              <span>
                {formatBytes(transferredBytes)} / {formatBytes(fileSize)}
              </span>
              <span className="text-cyan-400 font-bold">{formatSpeed(speed)}</span>
              {etaSeconds > 0 && <span className="text-[10px] opacity-75">{formatEta(etaSeconds)}</span>}
            </div>

            <div className="flex justify-end pt-0.5">
              <button
                onClick={() => onCancel?.(transferId, 'Transfer aborted by user.')}
                className="text-[11px] font-bold text-rose-400 hover:text-rose-300 hover:underline flex items-center gap-1 active:scale-95"
              >
                <X className="w-3 h-3" />
                <span>Cancel Transfer</span>
              </button>
            </div>
          </div>
        )}

        {/* 4. Completed State */}
        {status === 'completed' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {transfer.singleUse
                  ? 'Transfer Complete (Single-Use Consumed)'
                  : 'Transfer Complete! (100% Direct P2P)'}
              </span>
            </div>

            {!isSender && downloadUrl && (
              <button
                onClick={handleDownloadClick}
                className="w-full py-2.5 px-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20 active:scale-95 transition-all"
              >
                <Download className="w-4 h-4" />
                <span>Save File ({formatBytes(fileSize)})</span>
              </button>
            )}
          </div>
        )}

        {/* 5. Declined State */}
        {status === 'declined' && (
          <div className="flex items-center gap-1.5 p-2 rounded-xl bg-gray-500/10 text-gray-400 text-xs">
            <XCircle className="w-4 h-4 shrink-0 text-gray-400" />
            <span>Transfer was declined by recipient.</span>
          </div>
        )}

        {/* 6. Canceled State */}
        {status === 'canceled' && (
          <div className="flex items-center gap-1.5 p-2 rounded-xl bg-amber-500/10 text-amber-400 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>Transfer canceled: {errorMessage || 'Canceled by peer.'}</span>
          </div>
        )}

        {/* 7. Failed State */}
        {status === 'failed' && (
          <div className="flex items-center gap-1.5 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs">
            <XCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span className="truncate">Error: {errorMessage || 'Connection interrupted.'}</span>
          </div>
        )}
      </div>
    </div>
  );
}
