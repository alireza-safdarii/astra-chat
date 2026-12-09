import React, { useState, useEffect, useRef } from 'react';
import {
  CheckCheck,
  Copy,
  CheckCircle2,
  ShieldAlert,
  Reply,
  UserX,
  Trash2,
  User,
  MessageSquare,
  MoreVertical,
  X,
  Edit2,
  CheckSquare
} from 'lucide-react';
import { getUsernameColor, getUsernameStyle, formatTime, getTextDirection, copyToClipboard } from '../utils/helpers';
import { isSafeImageDataUrl } from '../utils/imageHelper';
import { RichMessageContent } from '../utils/markdownRenderer';

function MessageBubble({
  message,
  isOwn,
  isAdmin,
  isDirectRoom,
  isSelected,
  currentUsername = '',
  searchQuery = '',
  isActiveSearchMatch = false,
  onPreviewImage,
  onToggleSelect,
  onCopy,
  onReply,
  onEdit,
  onDelete,
  onStartDirectMessage,
  onKickUser,
  onJumpToMessage
}) {
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const bubbleRef = useRef(null);
  const menuRef = useRef(null);

  // Close context menu on click outside or escape
  useEffect(() => {
    if (!menuOpen || message.isSystem) return;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen, message.isSystem]);

  // If system message
  if (message.isSystem) {
    return (
      <div className="flex justify-center my-2.5 px-4 animate-fade-in">
        <div className="bg-gray-200/80 dark:bg-tg-dark-panel/80 text-gray-600 dark:text-gray-300 text-xs px-3.5 py-1.5 rounded-full shadow-sm max-w-sm text-center border border-gray-300/40 dark:border-gray-700/50 backdrop-blur-sm">
          {message.text}
        </div>
      </div>
    );
  }

  const handleCopy = async () => {
    if (!message.plaintext) return;
    const ok = await copyToClipboard(message.plaintext);
    if (ok) {
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        setMenuOpen(false);
      }, 800);
      if (onCopy) onCopy();
    }
  };

  // Open menu on desktop right-click
  const handleContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = bubbleRef.current?.getBoundingClientRect();
    const x = Math.min(e.clientX, window.innerWidth - 220);
    const y = Math.min(e.clientY, window.innerHeight - 240);
    setMenuPos({ x, y });
    setConfirmDelete(false);
    setMenuOpen(true);
  };

  // Open menu on mobile tap / click
  const handleBubbleClick = (e) => {
    const isMobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
    if (isMobile) {
      e.stopPropagation();
      const rect = bubbleRef.current?.getBoundingClientRect();
      const x = rect ? Math.min(rect.left + 10, window.innerWidth - 220) : e.clientX;
      const y = rect ? Math.min(rect.bottom + 5, window.innerHeight - 240) : e.clientY;
      setMenuPos({ x, y });
      setConfirmDelete(false);
      setMenuOpen((prev) => !prev);
    }
  };

  const textDir = getTextDirection(message.plaintext || '');
  const usernameStyle = getUsernameStyle(message.sender);
  const senderColor = usernameStyle.color;

  return (
    <div
      id={`msg-${message.id}`}
      className={`group relative flex items-end gap-1.5 my-1.5 px-3 sm:px-6 transition-colors rounded-2xl ${
        isOwn ? 'justify-end' : 'justify-start'
      }`}
    >
      <div
        ref={bubbleRef}
        onContextMenu={handleContextMenu}
        onClick={handleBubbleClick}
        className={`relative max-w-[88%] sm:max-w-[70%] rounded-2xl p-2.5 px-3.5 shadow-sm transition-all cursor-pointer select-text ${
          isSelected ? 'ring-2 ring-tg-blue bg-blue-50 dark:bg-blue-950/40 shadow-md' : ''
        } ${
          isActiveSearchMatch ? 'ring-2 ring-amber-400 shadow-lg shadow-amber-400/20' : ''
        } ${
          message.mentionsMe && !isOwn ? 'ring-1 ring-amber-400/70' : ''
        } ${
          isOwn
            ? 'bg-tg-dark-bubble-out text-white rounded-br-none border border-blue-500/20'
            : 'bg-white dark:bg-tg-dark-bubble-in text-gray-900 dark:text-gray-100 rounded-bl-none border border-gray-200/80 dark:border-gray-800'
        }`}
      >
        {/* Desktop Quick Indicator / Mobile Touch Hint */}
        <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-60 transition-opacity hidden sm:block">
          <MoreVertical className="w-3.5 h-3.5 text-gray-400" />
        </div>

        {/* Sender Name label with distinctive vibrant color and user avatar */}
        {isOwn ? (
          <div className="text-xs font-bold mb-1 select-text flex items-center gap-1.5">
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
            <span style={{ color: senderColor }}>{message.sender}</span>
            <span className="text-[10px] text-blue-200/80 font-normal">(You)</span>
          </div>
        ) : (
          <div
            onClick={(e) => {
              if (onStartDirectMessage) {
                e.stopPropagation();
                onStartDirectMessage(message.sender);
              }
            }}
            className="text-xs font-bold mb-1 select-text inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85 group/user transition-all"
            title={`Start private direct chat with @${message.sender}`}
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
            <span style={{ color: senderColor }}>{message.sender}</span>
            <span className="text-[9px] text-tg-blue opacity-0 group-hover/user:opacity-100 transition-opacity flex items-center gap-0.5 font-medium ml-0.5">
              <MessageSquare className="w-2.5 h-2.5" />
              <span>Direct</span>
            </span>
          </div>
        )}

        {/* Quoted Reply if message was a reply to another message */}
        {message.replyTo && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              const el = document.getElementById(`msg-${message.replyTo.id}`);
              if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                el.classList.add('bg-blue-500/20');
                setTimeout(() => el.classList.remove('bg-blue-500/20'), 1500);
              } else {
                onJumpToMessage?.(message.replyTo.id);
              }
            }}
            className={`mb-1.5 p-1.5 pl-2.5 rounded-lg border-l-2 cursor-pointer transition-colors ${
              isOwn
                ? 'border-blue-300 bg-blue-600/30 text-blue-100 hover:bg-blue-600/50'
                : 'border-tg-blue bg-tg-blue/10 text-tg-blue dark:text-blue-300 hover:bg-tg-blue/20'
            }`}
          >
            <div className="text-[11px] font-bold flex items-center gap-1">
              <Reply className="w-3 h-3 shrink-0" />
              <span style={{ color: getUsernameColor(message.replyTo.sender) }}>
                {message.replyTo.sender}
              </span>
            </div>
            <div className="text-xs truncate opacity-85">{message.replyTo.text}</div>
          </div>
        )}

        {/* Inline E2EE Images */}
        {Array.isArray(message.images) && message.images.length > 0 && (
          <div
            className={`mb-1.5 grid gap-1.5 ${
              message.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
            }`}
          >
            {message.images
              .filter((img) => img && isSafeImageDataUrl(img.dataUrl))
              .map((img, idx) => (
                <button
                  key={img.id || idx}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreviewImage?.(img);
                  }}
                  className="group/img relative overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-black/20 focus:outline-none"
                  title="Click to enlarge encrypted image"
                >
                  <img
                    src={img.dataUrl}
                    alt={img.name || 'Encrypted photo'}
                    loading="lazy"
                    className={`w-full object-cover transition-transform duration-200 group-hover/img:scale-[1.02] ${
                      message.images.length === 1 ? 'max-h-72 rounded-xl' : 'h-32 sm:h-36 rounded-xl'
                    }`}
                  />
                </button>
              ))}
          </div>
        )}

        {/* Message Content (Safe Markdown + Linkify + Syntax-Highlighted Code + @Mentions) */}
        {(message.plaintext || !Array.isArray(message.images) || message.images.length === 0) && (
          <div
            dir={textDir}
            className={`text-sm leading-relaxed whitespace-pre-wrap break-words select-text ${
              textDir === 'ltr' ? 'text-left' : 'text-right'
            }`}
          >
            {message.plaintext !== null && message.plaintext !== undefined ? (
              <RichMessageContent
                text={message.plaintext}
                isOwn={isOwn}
                currentUsername={currentUsername}
                searchQuery={searchQuery}
                onMentionClick={onStartDirectMessage}
              />
            ) : (
              <span className="flex items-center gap-1 text-xs text-rose-400 italic">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                Unable to decrypt message (invalid or missing key)
              </span>
            )}
          </div>
        )}

        {/* Metadata Footer: Timestamp + Status */}
        <div
          className={`flex items-center gap-1 mt-1 text-[11px] ${
            isOwn ? 'justify-end text-blue-200/80' : 'justify-end text-gray-400 dark:text-gray-400'
          }`}
        >
          <span>{formatTime(message.timestamp)}</span>
          {message.isEdited && (
            <span className="text-[10px] opacity-75 font-normal ml-0.5" title="Message edited">
              (edited)
            </span>
          )}
          {isOwn && (
            <span title="Delivered with End-to-End Encryption">
              <CheckCheck className="w-3.5 h-3.5 text-blue-300" />
            </span>
          )}
        </div>
      </div>

      {/* Unified Action Popover Menu (Right-click on desktop, Click on mobile) */}
      {menuOpen && (
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: `${menuPos.y}px`,
            left: `${menuPos.x}px`,
            zIndex: 9999
          }}
          className="w-52 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl p-1.5 flex flex-col gap-1 text-xs text-gray-800 dark:text-gray-100 animate-fade-in backdrop-blur-md select-none"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header info */}
          <div className="px-2.5 py-1 text-[10px] text-gray-400 dark:text-gray-500 font-semibold border-b border-gray-100 dark:border-gray-700/60 flex items-center justify-between">
            <span className="truncate">Message from @{message.sender}</span>
            <button
              onClick={() => setMenuOpen(false)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {/* Copy Option */}
          <button
            onClick={handleCopy}
            className="w-full px-2.5 py-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700/80 active:bg-gray-200 dark:active:bg-gray-700 flex items-center gap-2.5 font-medium transition-colors text-left"
          >
            {copied ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-gray-500 dark:text-gray-400 shrink-0" />
            )}
            <span className="flex-1">{copied ? 'Copied!' : 'Copy Text'}</span>
          </button>

          {/* Select Message Option */}
          {onToggleSelect && (
            <button
              onClick={() => {
                onToggleSelect(message);
                setMenuOpen(false);
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700/80 active:bg-gray-200 dark:active:bg-gray-700 flex items-center gap-2.5 font-medium transition-colors text-left"
            >
              <CheckSquare className="w-4 h-4 text-gray-500 dark:text-gray-400 shrink-0" />
              <span className="flex-1">{isSelected ? 'Deselect Message' : 'Select Message'}</span>
            </button>
          )}

          {/* Edit Message (Author only, plaintext messages) */}
          {isOwn && onEdit && !message.transferId && message.plaintext && (
            <button
              onClick={() => {
                onEdit(message);
                setMenuOpen(false);
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center gap-2.5 font-medium transition-colors text-left"
            >
              <Edit2 className="w-4 h-4 shrink-0" />
              <span className="flex-1">Edit Message</span>
            </button>
          )}

          {/* Reply Option */}
          {onReply && (
            <button
              onClick={() => {
                onReply(message);
                setMenuOpen(false);
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700/80 active:bg-gray-200 dark:active:bg-gray-700 flex items-center gap-2.5 font-medium transition-colors text-left"
            >
              <Reply className="w-4 h-4 text-blue-500 shrink-0" />
              <span className="flex-1">Reply</span>
            </button>
          )}

          {/* Direct Message Option (if other user) */}
          {!isOwn && onStartDirectMessage && (
            <button
              onClick={() => {
                onStartDirectMessage(message.sender);
                setMenuOpen(false);
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700/80 active:bg-gray-200 dark:active:bg-gray-700 flex items-center gap-2.5 font-medium transition-colors text-left text-cyan-600 dark:text-cyan-400"
            >
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span className="flex-1">Direct message @{message.sender}</span>
            </button>
          )}

          {/* Delete for everyone (author only) */}
          {isOwn && onDelete && (
            confirmDelete ? (
              <div className="p-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl text-center space-y-1.5 animate-fade-in">
                <p className="text-[11px] text-rose-600 dark:text-rose-300 font-bold">
                  Delete this message for everyone?
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    onClick={() => {
                      onDelete(message.id);
                      setMenuOpen(false);
                      setConfirmDelete(false);
                    }}
                    className="px-3 py-1 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-bold text-[11px] rounded-lg transition-all"
                  >
                    Yes, Delete
                  </button>
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 text-gray-700 dark:text-gray-300 font-medium text-[11px] rounded-lg transition-all"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setConfirmDelete(true)}
                className="w-full px-2.5 py-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 font-medium transition-colors text-left"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span className="flex-1">Delete for everyone</span>
              </button>
            )
          )}

          {/* Admin Kick User (Group rooms only) */}
          {isAdmin && !isDirectRoom && !isOwn && onKickUser && message.senderSocketId && (
            <button
              onClick={() => {
                if (window.confirm(`Are you sure you want to kick user "${message.sender}" from this room?`)) {
                  onKickUser(message.senderSocketId);
                  setMenuOpen(false);
                }
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 font-medium transition-colors text-left border-t border-gray-100 dark:border-gray-700/60 mt-1"
            >
              <UserX className="w-4 h-4 shrink-0" />
              <span className="flex-1">Kick User</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default React.memo(MessageBubble);
