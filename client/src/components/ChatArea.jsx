import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Shield,
  Users,
  Copy,
  LogOut,
  Smile,
  Send,
  Lock,
  ChevronDown,
  Check,
  ShieldCheck,
  Sparkles,
  Phone,
  PhoneCall,
  Reply,
  X,
  Settings,
  Crown,
  Link2,
  Globe,
  User,
  ShieldBan,
  Bell,
  BellOff,
  Paperclip,
  Trash2,
  Edit2
} from 'lucide-react';
import MessageBubble from './MessageBubble';
import EmojiPicker from './EmojiPicker';
import CallBanner from './CallBanner';
import ChatSettingsModal from './ChatSettingsModal';
import P2PFileTransferBubble from './P2PFileTransferBubble';
import FileTransferModal from './FileTransferModal';
import { getAvatarGradient, getInitials, copyToClipboard, getUsernameColor, getFieldBorderClass } from '../utils/helpers';

export default function ChatArea({
  room,
  users,
  messages,
  currentUsername,
  currentSocketId,
  isAdmin,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onStartDirectMessage,
  onToggleBlockUser,
  isUserBlocked,
  isRoomMuted,
  onToggleMuteRoom,
  onLeaveRoom,
  onDeleteRoom,
  onKickUser,
  onOpenMembersModal,
  onOpenInviteManager,
  onBackToSidebar,
  inviteLink,
  base64Key,
  emitWithAck,
  addToast,
  typingUsers,
  onTyping,
  activeCall,
  isInCurrentRoomCall,
  onStartCall,
  onOpenCallModal,
  darkMode,
  onToggleDarkMode,
  soundEnabled,
  onToggleSound,
  onOpenUsernameModal,
  onOpenDeviceSettings,
  onSendP2PFile,
  p2pTransfers = {},
  onAcceptP2PFile,
  onDeclineP2PFile,
  onCancelP2PFile,
  spamCooldownSeconds = 0
}) {
  const [inputText, setInputText] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);

  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  // Swipe right gesture to exit chat view
  const chatTouchStartXRef = useRef(null);
  const chatTouchStartYRef = useRef(null);

  const handleChatTouchStart = (e) => {
    chatTouchStartXRef.current = e.touches[0].clientX;
    chatTouchStartYRef.current = e.touches[0].clientY;
  };

  const handleChatTouchEnd = (e) => {
    if (chatTouchStartXRef.current === null || chatTouchStartYRef.current === null) return;
    const deltaX = e.changedTouches[0].clientX - chatTouchStartXRef.current;
    const deltaY = e.changedTouches[0].clientY - chatTouchStartYRef.current;
    chatTouchStartXRef.current = null;
    chatTouchStartYRef.current = null;

    if (deltaX > 60 && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
      if (selectedMessage) {
        setSelectedMessage(null);
        return;
      }
      onBackToSidebar?.();
    }
  };

  // Selection handlers
  const handleToggleSelect = (msg) => {
    setSelectedMessage((prev) => (prev?.id === msg.id ? null : msg));
  };

  const handleCopySelected = async () => {
    if (!selectedMessage?.plaintext) return;
    const ok = await copyToClipboard(selectedMessage.plaintext);
    if (ok) {
      addToast?.('Message copied to clipboard!', 'success');
      setSelectedMessage(null);
    }
  };

  const handleDeleteSelected = () => {
    if (!selectedMessage) return;
    const isOwn =
      (selectedMessage.senderSocketId && selectedMessage.senderSocketId === currentSocketId) ||
      (selectedMessage.sender && currentUsername && selectedMessage.sender.toLowerCase() === currentUsername.toLowerCase());

    if (!isOwn) {
      addToast?.('You can only delete your own messages.', 'error');
      return;
    }

    if (window.confirm('Delete this message for everyone?')) {
      onDeleteMessage?.(selectedMessage.id);
      setSelectedMessage(null);
    }
  };

  // Editing handlers
  const handleStartEdit = (msg) => {
    setEditingMessage(msg);
    setInputText(msg.plaintext || '');
    setReplyingTo(null);
    setSelectedMessage(null);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  // Handle P2P File selection with 1 GB limit enforcement
  const handleFileSelected = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const MAX_1GB = 1024 * 1024 * 1024; // 1 GB in bytes
    if (file.size > MAX_1GB) {
      addToast?.(
        `File size exceeds 1 GB limit! Selected file is ${(file.size / (1024 * 1024 * 1024)).toFixed(2)} GB.`,
        'error'
      );
      return;
    }

    if (file.size === 0) {
      addToast?.('Cannot send empty files (0 bytes).', 'error');
      return;
    }

    setPendingFile(file);
  };

  // Auto scroll to bottom
  const scrollToBottom = (behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  useEffect(() => {
    scrollToBottom('auto');
  }, [messages?.length]);

  // Handle scroll detection
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    const isUp = scrollHeight - scrollTop - clientHeight > 120;
    setShowScrollDown(isUp);
  };

  // Handle text input change & typing trigger
  const handleInputChange = (e) => {
    setInputText(e.target.value);

    // Auto resize textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }

    // Trigger typing event
    if (onTyping) {
      onTyping(true);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        onTyping(false);
      }, 1500);
    }
  };

  // Handle send or edit message
  const handleSend = async () => {
    const trimmed = inputText.trim();
    if (!trimmed) return;

    if (spamCooldownSeconds > 0) {
      addToast?.(`Anti-spam cooldown: please wait ${spamCooldownSeconds}s.`, 'error');
      return;
    }

    const replySnapshot = replyingTo;

    if (editingMessage) {
      onEditMessage?.(editingMessage.id, trimmed);
      setEditingMessage(null);
    } else {
      setReplyingTo(null);
    }

    setInputText('');
    setShowEmojiPicker(false);

    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    if (onTyping) {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      onTyping(false);
    }

    if (!editingMessage) {
      const sent = await onSendMessage(trimmed, replySnapshot);
      if (sent === false) {
        setInputText((curr) => curr || trimmed);
        if (replySnapshot) setReplyingTo((curr) => curr || replySnapshot);
      }
    }
  };

  // Keyboard events: Mobile Enter inserts newline natively; Desktop Enter sends, Shift/Ctrl+Enter inserts newline
  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      const isMobile = typeof navigator !== 'undefined' && (
        /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
        ('maxTouchPoints' in navigator && navigator.maxTouchPoints > 2 && window.innerWidth <= 768)
      );

      if (isMobile) {
        // Mobile keyboard: Enter inserts a newline natively (no preventDefault, no handleSend)
        return;
      }

      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        // Ctrl+Enter, Cmd+Enter, or Shift+Enter on desktop: Insert newline at cursor
        e.preventDefault();
        const start = e.target.selectionStart ?? inputText.length;
        const end = e.target.selectionEnd ?? inputText.length;
        const newText = inputText.substring(0, start) + '\n' + inputText.substring(end);
        setInputText(newText);
        setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = textareaRef.current.selectionEnd = start + 1;
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
          }
        }, 0);
      } else {
        // Plain Enter: send message immediately
        e.preventDefault();
        handleSend();
      }
    }
  };

  // Global Esc key listener: exit chat view (back to sidebar / empty state) without leaving room
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (e.key === 'Escape') {
        // 1. If any modal or popup is open, close it first
        if (showSettingsModal) {
          setShowSettingsModal(false);
          return;
        }
        if (showEmojiPicker) {
          setShowEmojiPicker(false);
          return;
        }
        if (pendingFile) {
          setPendingFile(null);
          return;
        }
        if (selectedMessage) {
          setSelectedMessage(null);
          return;
        }
        if (editingMessage) {
          setEditingMessage(null);
          setInputText('');
          return;
        }
        if (replyingTo) {
          setReplyingTo(null);
          return;
        }

        // 2. Blur textarea if focused
        if (document.activeElement === textareaRef.current) {
          textareaRef.current?.blur();
        }

        // 3. Exit the chat view to sidebar / empty screen without leaving the room
        onBackToSidebar?.();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [showSettingsModal, showEmojiPicker, pendingFile, replyingTo, onBackToSidebar]);

  // Insert emoji
  const handleSelectEmoji = (emoji) => {
    setInputText((prev) => prev + emoji);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const handleCopyLink = async () => {
    if (!inviteLink) return;
    const ok = await copyToClipboard(inviteLink);
    if (ok) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const handleReplyMessage = (msg) => {
    setReplyingTo({
      id: msg.id,
      sender: msg.sender,
      text: msg.plaintext ? msg.plaintext.slice(0, 80) : 'Encrypted message'
    });
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  // If no room is selected, show empty state (hidden on mobile, visible on desktop)
  if (!room) {
    return (
      <div className="hidden md:flex flex-1 h-full flex-col items-center justify-center p-6 bg-gray-50 dark:bg-tg-dark text-center select-none">
        <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-tg-blue/20 to-cyan-500/20 text-tg-blue flex items-center justify-center mb-6 shadow-inner">
          <Shield className="w-10 h-10 stroke-[1.5]" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
          Welcome to Astra Chat
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md leading-relaxed mb-6">
          Select a room from the left sidebar or click "Create Room" to start an ephemeral, end-to-end encrypted conversation.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-lg w-full text-left">
          <div className="p-3 bg-white dark:bg-tg-dark-panel rounded-2xl border border-gray-200/80 dark:border-gray-800 shadow-sm">
            <div className="text-emerald-500 font-bold text-xs mb-1 flex items-center gap-1">
              <ShieldCheck className="w-4 h-4" />
              <span>Zero Database</span>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              No data is ever stored on disk or database. All state lives strictly in volatile RAM.
            </p>
          </div>

          <div className="p-3 bg-white dark:bg-tg-dark-panel rounded-2xl border border-gray-200/80 dark:border-gray-800 shadow-sm">
            <div className="text-tg-blue font-bold text-xs mb-1 flex items-center gap-1">
              <Lock className="w-4 h-4" />
              <span>E2EE Enabled</span>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Messages are encrypted with AES-256-GCM in your browser. The server is completely blind.
            </p>
          </div>

          <div className="p-3 bg-white dark:bg-tg-dark-panel rounded-2xl border border-gray-200/80 dark:border-gray-800 shadow-sm">
            <div className="text-purple-500 font-bold text-xs mb-1 flex items-center gap-1">
              <Sparkles className="w-4 h-4" />
              <span>Secret Invite Link</span>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Keys reside exclusively inside the URL Hash (#) fragment and are never sent over HTTP/WSS.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const gradient = getAvatarGradient(room.name);
  const activeTypingList = typingUsers.filter((u) => u !== currentUsername);

  return (
    <div
      onTouchStart={handleChatTouchStart}
      onTouchEnd={handleChatTouchEnd}
      className="flex-1 h-full flex flex-col bg-gray-100 dark:bg-tg-dark relative overflow-hidden"
    >
      {/* Top Header Bar */}
      <div className="h-16 px-2.5 sm:px-4 bg-white dark:bg-tg-dark-sidebar border-b border-gray-200 dark:border-tg-dark-border flex items-center justify-between z-10 shadow-sm shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          {/* Mobile Back Button */}
          <button
            onClick={onBackToSidebar}
            className="md:hidden p-2 -ml-1 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition-colors active:scale-95 shrink-0"
            title="Back to room list"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Room Header Info (Click to view room details & settings) */}
          <div
            onClick={() => setShowSettingsModal(true)}
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 cursor-pointer hover:opacity-85 transition-opacity"
            title="Click to view room details & settings"
          >
            {/* Room Avatar with Emoji */}
            <div
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr ${gradient} flex items-center justify-center font-bold text-white shrink-0 shadow-sm ${
                room.emoji ? 'text-xl' : 'text-xs sm:text-sm'
              }`}
            >
              {room.emoji ? <span>{room.emoji}</span> : getInitials(room.name)}
            </div>

            {/* Room Title & Online Subtitle */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white truncate max-w-[110px] sm:max-w-xs">
                  {room.name}
                </h2>
                {room.isDirect ? (
                  <span className="inline-flex items-center gap-1 text-[10px] bg-purple-500/15 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                    <User className="w-2.5 h-2.5" />
                    <span>Direct</span>
                  </span>
                ) : room.isPublic ? (
                  <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                    <Globe className="w-2.5 h-2.5" />
                    <span>Public</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Private</span>
                  </span>
                )}
                {isAdmin && !room?.isDirect && (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-md font-bold shrink-0 shadow-sm"
                    title="You are the Admin of this room"
                  >
                    <Crown className="w-3 h-3 fill-amber-400 text-amber-500" />
                    <span>Admin</span>
                  </span>
                )}
                <span
                  className="hidden sm:inline-flex items-center gap-1 text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-full font-medium shrink-0"
                  title="End-to-End Encryption (AES-256-GCM) is Active"
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>AES-256</span>
                </span>
              </div>
              <div className="text-[11px] sm:text-xs text-tg-blue flex items-center gap-1 truncate">
                <span>{room.isDirect ? (users.length > 1 ? 'online' : 'offline') : `${users.length} online`}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons in Header */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          {/* Call Actions */}
          {activeCall && activeCall.participantCount > 0 ? (
            <button
              onClick={isInCurrentRoomCall ? onOpenCallModal : () => onStartCall(false)}
              className="py-1.5 px-2 sm:px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all animate-pulse active:scale-95"
              title="Join active group call"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isInCurrentRoomCall ? 'View Call' : 'Join Call'}</span>
            </button>
          ) : (
            <button
              onClick={() => onStartCall(false)}
              className="p-2 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl transition-colors active:scale-95"
              title="Start Call"
            >
              <Phone className="w-4 h-4" />
            </button>
          )}

          {/* Mute / Unmute Room action */}
          {room && onToggleMuteRoom && (
            <button
              onClick={() => onToggleMuteRoom(room.id)}
              className={`p-2 rounded-xl transition-all active:scale-95 ${
                isRoomMuted
                  ? 'bg-amber-500/15 text-amber-500 hover:bg-amber-500/25 border border-amber-500/30'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-tg-dark-panel'
              }`}
              title={isRoomMuted ? 'Unmute notifications' : 'Mute notifications'}
            >
              {isRoomMuted ? <BellOff className="w-4 h-4 text-amber-500" /> : <Bell className="w-4 h-4" />}
            </button>
          )}

          {/* Direct Message: Block / Unblock User action */}
          {room?.isDirect && onToggleBlockUser && (
            <button
              onClick={() => onToggleBlockUser(room.targetUser)}
              className={`py-1.5 px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 ${
                isUserBlocked
                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm'
                  : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20'
              }`}
              title={isUserBlocked ? `Unblock @${room.targetUser}` : `Block @${room.targetUser}`}
            >
              <ShieldBan className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isUserBlocked ? 'Unblock' : 'Block'}</span>
            </button>
          )}

          {/* Consolidated Settings (Gear Icon) */}
          <button
            onClick={() => setShowSettingsModal(true)}
            className="p-2 text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-tg-dark-panel hover:bg-gray-200 dark:hover:bg-gray-700/80 rounded-xl transition-colors active:scale-95"
            title="Settings & Details"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* Leave Room Button - Only shown in Group Rooms; in Direct Chats it is accessible inside Settings Gear */}
          {!room?.isDirect && (
            <button
              onClick={onLeaveRoom}
              className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors active:scale-95"
              title="Leave this room"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Active Call Banner */}
      <CallBanner
        activeCall={activeCall}
        isInCurrentCall={isInCurrentRoomCall}
        onJoinCall={() => onStartCall(false)}
        onOpenCallModal={onOpenCallModal}
      />

      {/* Selected Message Toolbar (Copy or Delete own message) */}
      {selectedMessage && (
        <div className="p-2 sm:p-2.5 bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3 text-xs animate-fade-in shadow-xs shrink-0 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-gray-800 dark:text-gray-100 truncate">
              Selected message from <span className="text-tg-blue">@{selectedMessage.sender}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Copy Button */}
            <button
              onClick={handleCopySelected}
              className="px-2.5 py-1 bg-white dark:bg-gray-700 hover:bg-gray-50 text-gray-700 dark:text-gray-200 rounded-xl font-semibold flex items-center gap-1.5 shadow-xs active:scale-95 transition-all cursor-pointer"
              title="Copy text"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>

            {/* Delete Button (Active only if author, otherwise disabled) */}
            {(() => {
              const isOwn =
                (selectedMessage.senderSocketId && selectedMessage.senderSocketId === currentSocketId) ||
                (selectedMessage.sender && currentUsername && selectedMessage.sender.toLowerCase() === currentUsername.toLowerCase());
              return (
                <button
                  onClick={isOwn ? handleDeleteSelected : undefined}
                  disabled={!isOwn}
                  className={`px-2.5 py-1 rounded-xl font-semibold flex items-center gap-1.5 transition-all ${
                    isOwn
                      ? 'bg-rose-500 hover:bg-rose-600 active:scale-95 text-white shadow-xs cursor-pointer'
                      : 'bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 cursor-not-allowed opacity-50'
                  }`}
                  title={isOwn ? 'Delete your message for everyone' : 'You can only delete your own messages'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              );
            })()}

            {/* Close Selection */}
            <button
              onClick={() => setSelectedMessage(null)}
              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg"
              title="Deselect"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto py-4 space-y-1 relative scrollbar-thin"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 50%, rgba(36, 129, 204, 0.02) 0%, transparent 60%)'
        }}
      >
        {/* Security E2EE pill at the start of conversation */}
        <div className="flex justify-center my-3 px-4">
          <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs px-4 py-2 rounded-2xl flex items-center gap-2 max-w-md text-center backdrop-blur-sm shadow-sm">
            <Lock className="w-4 h-4 shrink-0 text-emerald-500" />
            <span>
              Messages in this room are end-to-end encrypted with <strong>AES-256-GCM</strong>. The server cannot inspect message contents.
            </span>
          </div>
        </div>

        {/* Blocked User Warning */}
        {isUserBlocked && (
          <div className="flex justify-center my-3 px-4">
            <div className="bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs px-4 py-2.5 rounded-2xl flex items-center gap-2 max-w-md text-center">
              <ShieldBan className="w-4 h-4 shrink-0" />
              <span>You have blocked @{room.targetUser}. Unblock to send and receive messages.</span>
            </div>
          </div>
        )}

        {/* Message Bubbles & P2P File Transfers */}
        {messages.map((msg) => {
          if (msg.isP2PFile) {
            const transfer = (p2pTransfers && p2pTransfers[msg.transferId]) || {
              transferId: msg.transferId,
              roomId: room.id,
              fileMeta: msg.fileMeta,
              sender: { username: msg.sender, socketId: msg.senderSocketId },
              receiver: msg.receiver || null,
              status: msg.status || 'pending',
              scope: msg.scope || 'room',
              singleUse: Boolean(msg.singleUse),
              targetUsername: msg.targetUsername || null,
              progress: 0,
              timestamp: msg.timestamp
            };

            return (
              <P2PFileTransferBubble
                key={msg.id || msg.transferId}
                messageId={msg.id || msg.transferId}
                transfer={transfer}
                isOwn={msg.sender === currentUsername}
                currentUsername={currentUsername}
                onAccept={(id) => onAcceptP2PFile?.(id, transfer)}
                onDecline={onDeclineP2PFile}
                onCancel={onCancelP2PFile}
                onDelete={onDeleteMessage}
                onStartDirectMessage={onStartDirectMessage}
              />
            );
          }

          const isOwn = msg.sender === currentUsername;
          return (
            <MessageBubble
              key={msg.id}
              message={msg}
              isOwn={isOwn}
              isAdmin={isAdmin}
              isDirectRoom={Boolean(room?.isDirect)}
              isSelected={selectedMessage?.id === msg.id}
              onToggleSelect={handleToggleSelect}
              onReply={handleReplyMessage}
              onEdit={handleStartEdit}
              onDelete={onDeleteMessage}
              onStartDirectMessage={onStartDirectMessage}
              onKickUser={onKickUser}
            />
          );
        })}

        {/* Typing indicator bubble */}
        {activeTypingList.length > 0 && (
          <div className="flex items-center gap-2 px-6 py-1.5 animate-fade-in">
            <div className="bg-white dark:bg-tg-dark-panel border border-gray-200 dark:border-gray-800 rounded-full px-3 py-1 flex items-center gap-2 shadow-sm">
              <span className="flex gap-1 items-center">
                <span className="w-1.5 h-1.5 rounded-full bg-tg-blue animate-bounce"></span>
                <span className="w-1.5 h-1.5 rounded-full bg-tg-blue animate-bounce [animation-delay:0.2s]"></span>
                <span className="w-1.5 h-1.5 rounded-full bg-tg-blue animate-bounce [animation-delay:0.4s]"></span>
              </span>
              <span className="text-[11px] text-gray-500 dark:text-gray-400">
                {activeTypingList.map((u, i) => (
                  <span key={u}>
                    <strong style={{ color: getUsernameColor(u) }}>@{u}</strong>
                    {i < activeTypingList.length - 1 ? ', ' : ''}
                  </span>
                ))}{' '}
                typing...
              </span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Floating Scroll Down button */}
      {showScrollDown && (
        <button
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-20 right-6 z-20 w-10 h-10 rounded-full bg-white dark:bg-tg-dark-panel text-gray-700 dark:text-gray-200 shadow-lg border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-50 dark:hover:bg-gray-700 transition-all active:scale-95 animate-fade-in"
          title="Scroll to bottom"
        >
          <ChevronDown className="w-5 h-5 text-tg-blue" />
        </button>
      )}

      {/* Emoji Picker Popover */}
      <EmojiPicker
        isOpen={showEmojiPicker}
        onClose={() => setShowEmojiPicker(false)}
        onSelectEmoji={handleSelectEmoji}
      />

      {/* Message Composer Input Area */}
      <div className="p-2 sm:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-tg-dark-sidebar border-t border-gray-200 dark:border-tg-dark-border z-20 shrink-0">
        {/* Reply preview bar */}
        {replyingTo && (
          <div className="flex items-center justify-between bg-gray-100 dark:bg-tg-dark-panel rounded-xl px-3 py-1.5 sm:px-3.5 sm:py-2 mb-2 border-l-4 border-tg-blue animate-fade-in max-w-4xl mx-auto shadow-sm">
            <div className="flex items-center gap-2 overflow-hidden">
              <Reply className="w-4 h-4 text-tg-blue shrink-0" />
              <div className="truncate text-xs">
                <span
                  className="font-bold block"
                  style={{ color: getUsernameColor(replyingTo.sender) }}
                >
                  @{replyingTo.sender}
                </span>
                <span className="text-gray-600 dark:text-gray-300 truncate block text-[11px]">{replyingTo.text}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg shrink-0 transition-colors"
              title="Cancel reply"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Editing Message Banner */}
        {editingMessage && (
          <div className="flex items-center justify-between bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-1.5 sm:px-3.5 sm:py-2 mb-2 border-l-4 border-amber-500 animate-fade-in max-w-4xl mx-auto shadow-sm">
            <div className="flex items-center gap-2 overflow-hidden text-xs">
              <Edit2 className="w-4 h-4 text-amber-500 shrink-0" />
              <div className="truncate">
                <span className="font-bold text-amber-600 dark:text-amber-400">Editing message: </span>
                <span className="text-gray-700 dark:text-gray-300 italic">{editingMessage.plaintext}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMessage(null);
                setInputText('');
              }}
              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg shrink-0 transition-colors"
              title="Cancel editing"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {spamCooldownSeconds > 0 && (
          <div className="flex items-center justify-between bg-rose-500/10 border border-rose-500/30 text-rose-500 rounded-xl px-3 py-1.5 mb-2 max-w-4xl mx-auto text-xs font-medium animate-fade-in">
            <span className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Anti-spam cooldown active — wait {spamCooldownSeconds}s before sending again.</span>
            </span>
          </div>
        )}

        <div className="flex items-end gap-1.5 sm:gap-2 max-w-4xl mx-auto">
          {/* P2P File Attachment Trigger (Max 1 GB - Zero Server Storage) */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={Boolean(isUserBlocked)}
            className="p-2.5 min-w-[42px] min-h-[42px] rounded-xl text-gray-500 hover:text-tg-blue dark:text-gray-400 dark:hover:text-tg-blue hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0 flex items-center justify-center active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Send File via P2P (Max 1 GB • Direct WebRTC • Zero Server Storage)"
          >
            <Paperclip className="w-5 h-5" />
          </button>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelected}
            className="hidden"
          />

          {/* Emoji Trigger */}
          <button
            type="button"
            onClick={() => setShowEmojiPicker(!showEmojiPicker)}
            className={`p-2.5 min-w-[42px] min-h-[42px] rounded-xl transition-colors shrink-0 flex items-center justify-center active:scale-95 ${
              showEmojiPicker
                ? 'bg-tg-blue text-white'
                : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            title="Insert emoji"
          >
            <Smile className="w-5 h-5" />
          </button>

          {/* Textarea Input */}
          <div
            className={`flex-1 rounded-2xl border transition-all px-3 py-2 flex items-center min-h-[42px] ${getFieldBorderClass(
              spamCooldownSeconds > 0,
              'bg-gray-100 dark:bg-tg-dark-panel border-transparent focus-within:border-tg-blue'
            )}`}
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputText}
              maxLength={2000}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              disabled={Boolean(isUserBlocked)}
              placeholder={isUserBlocked ? "You have blocked this user." : "Write a message (max 2000 chars)..."}
              className="w-full bg-transparent text-base sm:text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none resize-none max-h-32 scrollbar-none leading-normal disabled:opacity-50 disabled:cursor-not-allowed"
            />
            {inputText.length > 50 && (
              <span className={`text-[10px] ml-1 shrink-0 font-mono ${inputText.length > 1800 ? 'text-rose-500 font-bold' : 'text-gray-400'}`}>
                {inputText.length}/2000
              </span>
            )}
          </div>

          {/* Send Button */}
          <button
            type="button"
            onClick={handleSend}
            disabled={!inputText.trim() || Boolean(isUserBlocked) || spamCooldownSeconds > 0}
            className={`p-2.5 min-w-[42px] min-h-[42px] rounded-xl transition-all shrink-0 flex items-center justify-center ${
              inputText.trim() && !isUserBlocked && spamCooldownSeconds === 0
                ? 'bg-tg-blue hover:bg-tg-blue-hover text-white shadow-md active:scale-95'
                : 'bg-gray-200 dark:bg-tg-dark-panel text-gray-400 dark:text-gray-600 cursor-not-allowed'
            }`}
            title={spamCooldownSeconds > 0 ? `Wait ${spamCooldownSeconds}s (anti-spam)` : 'Send message'}
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* File Transfer Scope Modal */}
      <FileTransferModal
        isOpen={Boolean(pendingFile)}
        file={pendingFile}
        roomUsers={users || []}
        currentUsername={currentUsername}
        isDirectChat={Boolean(room?.isDirect)}
        defaultTargetUser={room?.isDirect ? (room?.targetUser || room?.info?.targetUser || (room?.id?.startsWith('dm-') ? room.id.slice(3).split('-').find(u => u.toLowerCase() !== (currentUsername || '').toLowerCase()) : null)) : null}
        onConfirm={(options) => {
          if (onSendP2PFile && pendingFile) {
            onSendP2PFile(pendingFile, options);
          }
          setPendingFile(null);
        }}
        onClose={() => setPendingFile(null)}
      />

      {/* Chat Settings & Info Modal */}
      <ChatSettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        room={room}
        users={users}
        currentUsername={currentUsername}
        currentSocketId={currentSocketId}
        isAdmin={isAdmin}
        inviteLink={inviteLink}
        base64Key={base64Key}
        isRoomMuted={isRoomMuted}
        onToggleMuteRoom={onToggleMuteRoom}
        darkMode={darkMode}
        onToggleDarkMode={onToggleDarkMode}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onOpenUsernameModal={onOpenUsernameModal}
        onOpenDeviceSettings={onOpenDeviceSettings}
        onLeaveRoom={onLeaveRoom}
        onDeleteRoom={onDeleteRoom}
        onKickUser={onKickUser}
        emitWithAck={emitWithAck}
        addToast={addToast}
      />
    </div>
  );
}
