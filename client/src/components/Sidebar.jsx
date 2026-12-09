import React, { useState, useRef, useEffect, useMemo, memo } from 'react';
import {
  MessageSquare,
  Search,
  Plus,
  Compass,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  User,
  Shield,
  Users,
  RefreshCw,
  Phone,
  Video,
  Crown,
  Globe,
  Lock,
  BellOff,
  Bell,
  Send,
  Download,
  HelpCircle
} from 'lucide-react';
import { getAvatarGradient, getInitials, getUsernameColor } from '../utils/helpers';

function Sidebar({
  username,
  currentSocketId,
  onOpenUsernameModal,
  onOpenOnboarding,
  darkMode,
  onToggleDarkMode,
  soundEnabled,
  onToggleSound,
  isConnected,
  isServerless = false,
  joinedRooms,
  activeRoomId,
  onSelectRoom,
  publicRooms,
  onJoinPublicRoom,
  onOpenCreateRoomModal,
  onOpenAdminDashboard,
  onRefreshPublicRooms,
  isMobileChatOpen,
  mutedRooms,
  onToggleMuteRoom
}) {
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'direct' | 'rooms' | 'explore'
  const [searchQuery, setSearchQuery] = useState('');
  const [joiningRoomId, setJoiningRoomId] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(() =>
    typeof window !== 'undefined' ? window._astraDeferredInstallPrompt || null : null
  );

  useEffect(() => {
    const syncInstallPrompt = () => {
      setInstallPrompt(window._astraDeferredInstallPrompt || null);
    };
    const handleInstalled = () => {
      window._astraDeferredInstallPrompt = null;
      setInstallPrompt(null);
    };
    window.addEventListener('astra-pwa-installable', syncInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('astra-pwa-installable', syncInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    const promptEvent = installPrompt || window._astraDeferredInstallPrompt;
    if (!promptEvent || typeof promptEvent.prompt !== 'function') return;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch (_) {
      // Ignore user dismiss errors
    } finally {
      window._astraDeferredInstallPrompt = null;
      setInstallPrompt(null);
    }
  };

  // Swipe gesture detection between tabs
  const touchStartXRef = useRef(null);
  const touchStartYRef = useRef(null);

  const handleTouchStart = (e) => {
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
    const deltaY = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
      const tabs = ['all', 'direct', 'rooms', 'explore'];
      const currentIndex = tabs.indexOf(activeTab);
      if (deltaX < 0) {
        // Swiped left -> Next tab
        if (currentIndex < tabs.length - 1) {
          setActiveTab(tabs[currentIndex + 1]);
        }
      } else {
        // Swiped right -> Prev tab
        if (currentIndex > 0) {
          setActiveTab(tabs[currentIndex - 1]);
        }
      }
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const {
    allRoomsList,
    groupRooms,
    directRooms,
    filteredAllRooms,
    filteredGroupRooms,
    filteredDirectRooms,
    filteredPublicRooms,
    unreadAllCount,
    unreadGroupsCount,
    unreadDirectCount
  } = useMemo(() => {
    const allList = Object.values(joinedRooms || {});
    const groups = [];
    const directs = [];
    let unreadAll = 0;
    let unreadGroups = 0;
    let unreadDirect = 0;

    for (const r of allList) {
      const unread = r.unreadCount || 0;
      unreadAll += unread;
      if (r.info.isDirect) {
        directs.push(r);
        unreadDirect += unread;
      } else {
        groups.push(r);
        unreadGroups += unread;
      }
    }

    const sortedAll = [...allList].sort((a, b) => {
      const lastA = a.messages?.[a.messages.length - 1]?.timestamp || a.info?.createdAt || 0;
      const lastB = b.messages?.[b.messages.length - 1]?.timestamp || b.info?.createdAt || 0;
      return lastB - lastA;
    });

    const matchesQuery = (r, includeTarget) =>
      !normalizedQuery ||
      (r.info.name + (includeTarget ? r.info.targetUser || '' : '')).toLowerCase().includes(normalizedQuery);

    return {
      allRoomsList: allList,
      groupRooms: groups,
      directRooms: directs,
      filteredAllRooms: sortedAll.filter((r) => matchesQuery(r, true)),
      filteredGroupRooms: groups.filter((r) => matchesQuery(r, false)),
      filteredDirectRooms: directs.filter((r) => matchesQuery(r, true)),
      filteredPublicRooms: !normalizedQuery
        ? publicRooms
        : publicRooms.filter((r) => r.name.toLowerCase().includes(normalizedQuery)),
      unreadAllCount: unreadAll,
      unreadGroupsCount: unreadGroups,
      unreadDirectCount: unreadDirect
    };
  }, [joinedRooms, publicRooms, normalizedQuery]);

  const handleJoinClick = async (room) => {
    setJoiningRoomId(room.id);
    try {
      await onJoinPublicRoom(room);
      setActiveTab('rooms');
    } catch (e) {
      console.error(e);
    } finally {
      setJoiningRoomId(null);
    }
  };

  const renderRoomItem = (item) => {
    const { info, messages, unreadCount, users } = item;
    const isActive = info.id === activeRoomId;
    const isMuted = mutedRooms?.includes(info.id);
    const lastMsg = messages[messages.length - 1];
    const gradient = getAvatarGradient(info.name);
    const dmTarget = info.isDirect ? (info.targetUser || info.name.replace('@', '')) : null;

    return (
      <div
        key={info.id}
        onClick={() => onSelectRoom(info.id)}
        className={`w-full p-2.5 rounded-2xl flex items-center gap-3 cursor-pointer transition-all ${
          isActive
            ? 'bg-tg-blue text-white shadow-sm'
            : 'hover:bg-gray-100 dark:hover:bg-tg-dark-panel/80 text-gray-800 dark:text-gray-200'
        }`}
      >
        {/* Room / User Avatar with Emoji or Gradient */}
        <div
          className={`w-12 h-12 rounded-2xl bg-gradient-to-tr ${gradient} flex items-center justify-center font-bold text-white shrink-0 shadow-sm ${
            info.emoji ? 'text-2xl' : 'text-sm'
          }`}
        >
          {info.emoji ? (
            <span>{info.emoji}</span>
          ) : info.isDirect ? (
            <User className="w-5 h-5 text-white" />
          ) : (
            getInitials(info.name)
          )}
        </div>

        {/* Room Details */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <h4
                className="font-bold text-xs truncate"
                style={{ color: dmTarget ? (isActive ? '#ffffff' : getUsernameColor(dmTarget)) : undefined }}
              >
                {info.name}
              </h4>
              {isMuted && (
                <span title="This room is muted">
                  <BellOff className="w-3 h-3 text-amber-400 shrink-0" />
                </span>
              )}
              {info.isDirect ? (
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold flex items-center gap-0.5 shrink-0 ${
                    isActive ? 'bg-white/20 text-white' : 'bg-purple-500/15 text-purple-600 dark:text-purple-400'
                  }`}
                >
                  <User className="w-2.5 h-2.5" />
                  <span>Direct</span>
                </span>
              ) : info.isPublic ? (
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold flex items-center gap-0.5 shrink-0 ${
                    isActive ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  <Globe className="w-2.5 h-2.5" />
                  <span>Public</span>
                </span>
              ) : (
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold flex items-center gap-0.5 shrink-0 ${
                    isActive ? 'bg-white/20 text-white' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>Private</span>
                </span>
              )}
              {((currentSocketId && info.creatorSocketId === currentSocketId) ||
                users?.some((u) => (u.socketId === currentSocketId || u.username === username) && u.isAdmin)) && (
                <span title="You are the Admin of this room">
                  <Crown className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0 drop-shadow-sm" />
                </span>
              )}
            </div>

            {/* Mute toggle button & Online count */}
            <div className="flex items-center gap-1.5 shrink-0 ml-1">
              {onToggleMuteRoom && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMuteRoom(info.id);
                  }}
                  className={`p-1 rounded-lg transition-colors ${
                    isMuted
                      ? 'text-amber-400 hover:bg-amber-500/20'
                      : isActive
                      ? 'text-blue-200 hover:text-white hover:bg-white/10'
                      : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-200/50 dark:hover:bg-gray-700/50'
                  }`}
                  title={isMuted ? 'Unmute notifications' : 'Mute notifications'}
                >
                  {isMuted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5 opacity-60 hover:opacity-100" />}
                </button>
              )}
              <span
                className={`text-[10px] ${
                  isActive ? 'text-blue-100' : 'text-gray-400'
                }`}
              >
                {users.length} online
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <p
              className={`truncate text-[11px] ${
                isActive
                  ? 'text-blue-100'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {lastMsg
                ? lastMsg.isSystem
                  ? lastMsg.text
                  : `${lastMsg.sender}: ${lastMsg.plaintext || '🔒 Encrypted message'}`
                : '🔒 End-to-End Encrypted'}
            </p>

            {unreadCount > 0 && !isActive && (
              <span className="bg-tg-blue text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0">
                {unreadCount}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`w-full md:w-80 lg:w-96 h-full flex flex-col bg-white dark:bg-tg-dark-sidebar border-r border-gray-200 dark:border-tg-dark-border transition-all duration-200 select-none shrink-0 ${
        isMobileChatOpen ? 'hidden md:flex' : 'flex'
      }`}
    >
      {/* Top Header */}
      <div className="p-3 sm:p-3.5 border-b border-gray-200 dark:border-tg-dark-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-gradient-to-tr from-tg-blue to-cyan-500 flex items-center justify-center text-white shadow-md shadow-tg-blue/20 shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-extrabold text-sm sm:text-base text-gray-900 dark:text-white tracking-tight">
                Astra Chat
              </h1>
              <span className="text-[10px] font-bold bg-tg-blue/15 text-tg-blue px-1.5 py-0.5 rounded-md">
                E2EE
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px]">
              {isConnected ? (
                <span className="flex items-center gap-1 text-emerald-500 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  {isServerless ? 'Serverless P2P' : 'Connected'}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-rose-500 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                  Reconnecting...
                </span>
              )}
            </div>
          </div>
        </div>

        {/* User Profile & Action Icons (3 icons placed directly under username) */}
        <div className="flex flex-col items-end gap-1 shrink-0">
          {/* User Profile */}
          <button
            onClick={onOpenUsernameModal}
            className="px-2 py-1 text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-xl transition-all flex items-center gap-1.5 text-xs font-semibold max-w-[120px] sm:max-w-[150px] active:scale-95 shadow-sm"
            title="Change Username"
          >
            <User className="w-3.5 h-3.5 text-tg-blue shrink-0" />
            <span
              className="truncate"
              style={{ color: username ? getUsernameColor(username) : undefined }}
            >
              {username || 'User'}
            </span>
          </button>

          {/* Action icons row under username */}
          <div className="flex items-center gap-1">
            {/* Optional PWA Install Button (only visible when installable) */}
            {installPrompt && (
              <button
                onClick={handleInstallApp}
                className="p-1 text-tg-blue hover:text-tg-blue-hover rounded-lg hover:bg-tg-blue/10 transition-colors active:scale-95"
                title="Install Astra Chat App (PWA)"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Tutorial / Quick Guide */}
            {onOpenOnboarding && (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="p-1 text-gray-500 hover:text-tg-blue dark:text-gray-400 dark:hover:text-tg-blue rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors active:scale-95"
                title="Quick Guide & Tutorial"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Sound Toggle */}
            <button
              onClick={onToggleSound}
              className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors active:scale-95"
              title={soundEnabled ? 'Mute Notifications' : 'Unmute Notifications'}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-gray-400" />}
            </button>

            {/* Dark Mode Toggle */}
            <button
              onClick={onToggleDarkMode}
              className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors active:scale-95"
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Search Input */}
      <div className="p-3">
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search rooms or direct chats..."
            className="w-full pl-9 pr-3 py-2 bg-gray-100 dark:bg-tg-dark-panel border border-transparent focus:border-tg-blue rounded-xl text-xs text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none transition-all"
          />
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5 pointer-events-none" />
        </div>
      </div>

      {/* 4 Tabs: All (leftmost) | Direct | Rooms | Explore (rightmost) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex px-2.5 pb-2 gap-1 border-b border-gray-100 dark:border-tg-dark-border"
      >
        {/* All Chats Tab (Leftmost) */}
        <button
          onClick={() => setActiveTab('all')}
          className={`flex-1 py-1.5 px-1 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
            activeTab === 'all'
              ? 'bg-tg-blue text-white shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
          }`}
        >
          <span>All</span>
          {unreadAllCount > 0 ? (
            <span className="bg-tg-blue text-white text-[9px] px-1 py-0.2 rounded-full font-bold">
              {unreadAllCount}
            </span>
          ) : (
            <span className="text-[10px] opacity-75">({allRoomsList.length})</span>
          )}
        </button>

        {/* Direct Messages Tab */}
        <button
          onClick={() => setActiveTab('direct')}
          className={`flex-1 py-1.5 px-1 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
            activeTab === 'direct'
              ? 'bg-tg-blue text-white shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
          }`}
        >
          <span>Direct</span>
          {unreadDirectCount > 0 ? (
            <span className="bg-purple-500 text-white text-[9px] px-1 py-0.2 rounded-full font-bold">
              {unreadDirectCount}
            </span>
          ) : (
            <span className="text-[10px] opacity-75">({directRooms.length})</span>
          )}
        </button>

        {/* Rooms Tab */}
        <button
          onClick={() => setActiveTab('rooms')}
          className={`flex-1 py-1.5 px-1 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
            activeTab === 'rooms'
              ? 'bg-tg-blue text-white shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
          }`}
        >
          <span>Rooms</span>
          {unreadGroupsCount > 0 ? (
            <span className="bg-rose-500 text-white text-[9px] px-1 py-0.2 rounded-full font-bold">
              {unreadGroupsCount}
            </span>
          ) : (
            <span className="text-[10px] opacity-75">({groupRooms.length})</span>
          )}
        </button>

        {/* Explore Tab (Right) */}
        <button
          onClick={() => {
            setActiveTab('explore');
            if (onRefreshPublicRooms) onRefreshPublicRooms();
          }}
          className={`flex-1 py-1.5 px-1 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
            activeTab === 'explore'
              ? 'bg-tg-blue text-white shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
          }`}
        >
          <span>Explore</span>
          <span className="text-[10px] opacity-75">({publicRooms.length})</span>
        </button>
      </div>

      {/* List Content with Touch Swipe Support */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto min-h-0 p-2 space-y-1 scrollbar-thin"
      >
        {activeTab === 'all' ? (
          /* All Active Chats (Group Rooms + Direct Chats sorted by activity) */
          filteredAllRooms.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 sm:py-12 text-center px-4 text-gray-400">
              <MessageSquare className="w-10 h-10 mb-2 stroke-1 opacity-50" />
              <p className="text-xs font-medium">No active chats yet.</p>
              <p className="text-[11px] text-gray-400 mt-1">
                Create a room, start a direct message, or explore public chats.
              </p>
            </div>
          ) : (
            filteredAllRooms.map(renderRoomItem)
          )
        ) : activeTab === 'rooms' ? (
          /* Group Rooms */
          filteredGroupRooms.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 sm:py-12 text-center px-4 text-gray-400">
              <MessageSquare className="w-10 h-10 mb-2 stroke-1 opacity-50" />
              <p className="text-xs font-medium">You haven't joined any rooms yet.</p>
              <p className="text-[11px] text-gray-400 mt-1">
                Create a new room or discover public chats from Explore.
              </p>
            </div>
          ) : (
            filteredGroupRooms.map(renderRoomItem)
          )
        ) : activeTab === 'direct' ? (
          /* Direct Messages */
          filteredDirectRooms.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 sm:py-12 text-center px-4 text-gray-400">
              <User className="w-10 h-10 mb-2 stroke-1 opacity-50" />
              <p className="text-xs font-medium">No direct messages yet.</p>
              <p className="text-[11px] text-gray-400 mt-1 max-w-xs">
                Click on any user's avatar or username in a group to start a private 1-on-1 encrypted chat.
              </p>
            </div>
          ) : (
            filteredDirectRooms.map(renderRoomItem)
          )
        ) : (
          /* Explore Tab */
          <>
            <div className="flex items-center justify-between px-2 py-1 mb-1 text-[11px] text-gray-500 dark:text-gray-400">
              <span>Public Active Rooms (Instant 1-Click Join):</span>
              <button
                onClick={onRefreshPublicRooms}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md flex items-center gap-1 text-tg-blue transition-colors"
                title="Refresh rooms"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>

            {filteredPublicRooms.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 sm:py-12 text-center px-4 text-gray-400">
                <Compass className="w-10 h-10 mb-2 stroke-1 opacity-50" />
                <p className="text-xs font-medium">No public rooms found.</p>
                <p className="text-[11px] text-gray-400 mt-1">Be the first to create one!</p>
              </div>
            ) : (
              filteredPublicRooms.map((room) => {
                const isAlreadyJoined = Boolean(joinedRooms[room.id]);
                const gradient = getAvatarGradient(room.name);
                const isJoining = joiningRoomId === room.id;

                return (
                  <div
                    key={room.id}
                    className="p-3 rounded-2xl bg-gray-50 dark:bg-tg-dark-panel/60 border border-gray-200/60 dark:border-gray-800/80 flex items-center justify-between gap-3 hover:border-tg-blue/40 transition-all"
                  >
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      <div
                        className={`w-10 h-10 rounded-xl bg-gradient-to-tr ${gradient} flex items-center justify-center font-bold text-white shrink-0 ${
                          room.emoji ? 'text-xl' : 'text-xs'
                        }`}
                      >
                        {room.emoji ? <span>{room.emoji}</span> : getInitials(room.name)}
                      </div>
                      <div className="truncate">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h4 className="font-bold text-xs text-gray-900 dark:text-white truncate">
                            {room.name}
                          </h4>
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5 shrink-0">
                            <Globe className="w-2.5 h-2.5" />
                            <span>Public</span>
                          </span>
                          {currentSocketId && room.creatorSocketId === currentSocketId && (
                            <span title="You created this room">
                              <Crown className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0 drop-shadow-sm" />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <div className="flex items-center gap-1 text-[10px] text-gray-500 dark:text-gray-400">
                            <Users className="w-3 h-3 text-emerald-500" />
                            <span>{room.userCount} online</span>
                          </div>
                          {room.activeCall && (
                            <span className="flex items-center gap-1 text-[10px] text-emerald-500 font-semibold animate-pulse">
                              {room.activeCall.isVideo ? <Video className="w-3 h-3" /> : <Phone className="w-3 h-3" />}
                              <span>Active Call</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        if (isAlreadyJoined) {
                          onSelectRoom(room.id);
                          setActiveTab('rooms');
                        } else {
                          handleJoinClick(room);
                        }
                      }}
                      disabled={isJoining}
                      className={`py-1.5 px-3 rounded-xl text-xs font-semibold shrink-0 transition-all ${
                        isAlreadyJoined
                          ? 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300'
                          : 'bg-tg-blue hover:bg-tg-blue-hover text-white shadow-sm'
                      }`}
                    >
                      {isJoining ? 'Joining...' : isAlreadyJoined ? 'Open' : 'Join'}
                    </button>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>

      {/* Create Room Bottom Action */}
      <div className="p-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 dark:border-tg-dark-border shrink-0 z-20 bg-white dark:bg-tg-dark-sidebar shadow-lg">
        <button
          type="button"
          onClick={onOpenCreateRoomModal}
          className="w-full py-3 px-4 bg-tg-blue hover:bg-tg-blue-hover active:bg-blue-600 text-white font-semibold text-xs sm:text-sm rounded-xl shadow-md shadow-tg-blue/20 transition-all flex items-center justify-center gap-2 active:scale-98 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Room</span>
        </button>
      </div>
    </div>
  );
}

export default memo(Sidebar);
