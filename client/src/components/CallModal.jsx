import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  PhoneOff,
  Maximize2,
  Minimize2,
  Settings,
  Shield,
  Users,
  ChevronDown,
  Volume2
} from 'lucide-react';
import { getAvatarGradient, getInitials } from '../utils/helpers';
import DeviceSettingsModal from './DeviceSettingsModal';

// Dedicated persistent audio player for each remote participant
// Off-screen styling ensures iOS Safari and mobile Chrome do not suspend playback (unlike display:none)
function RemoteAudioPlayer({ stream }) {
  const audioRef = useRef(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !stream) return;

    const playAudio = () => {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.play().catch((err) => {
        console.warn('Audio play waiting for user interaction:', err);
      });
    };

    playAudio();

    stream.addEventListener('addtrack', playAudio);
    stream.addEventListener('removetrack', playAudio);

    return () => {
      stream.removeEventListener('addtrack', playAudio);
      stream.removeEventListener('removetrack', playAudio);
    };
  }, [stream]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      style={{
        position: 'fixed',
        top: '-9999px',
        left: '-9999px',
        width: '1px',
        height: '1px',
        opacity: 0.01,
        pointerEvents: 'none'
      }}
    />
  );
}

// Helper component to bind MediaStream to <video> element reliably
function VideoRenderer({
  stream,
  muted = true,
  isSpeaking = false,
  username,
  isVideoOn,
  isScreenSharing
}) {
  const videoRef = useRef(null);
  const [hasLiveVideoTrack, setHasLiveVideoTrack] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !stream) {
      setHasLiveVideoTrack(false);
      return;
    }

    const syncTracks = () => {
      const vTracks = stream.getVideoTracks();
      const hasLive = vTracks.length > 0 && vTracks.some((t) => t.readyState === 'live' && t.enabled !== false);
      setHasLiveVideoTrack(hasLive);

      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (hasLive || isVideoOn || isScreenSharing) {
        el.play().catch((e) => {
          console.warn('Video play caught:', e);
        });
      }
    };

    syncTracks();

    stream.addEventListener('addtrack', syncTracks);
    stream.addEventListener('removetrack', syncTracks);

    const vTracks = stream.getVideoTracks();
    vTracks.forEach((t) => {
      t.addEventListener('mute', syncTracks);
      t.addEventListener('unmute', syncTracks);
      t.addEventListener('ended', syncTracks);
    });

    return () => {
      stream.removeEventListener('addtrack', syncTracks);
      stream.removeEventListener('removetrack', syncTracks);
      vTracks.forEach((t) => {
        t.removeEventListener('mute', syncTracks);
        t.removeEventListener('unmute', syncTracks);
        t.removeEventListener('ended', syncTracks);
      });
    };
  }, [stream, isVideoOn, isScreenSharing]);

  const hasActiveVideo =
    (Boolean(isVideoOn) || Boolean(isScreenSharing) || hasLiveVideoTrack) &&
    Boolean(stream && stream.getVideoTracks().length > 0 && stream.getVideoTracks().some((t) => t.readyState === 'live'));

  const gradient = getAvatarGradient(username);

  return (
    <div className="relative w-full h-full bg-gray-900 rounded-2xl overflow-hidden flex items-center justify-center border border-gray-800 shadow-inner group">
      {/* Video display */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className={`w-full h-full ${
          isScreenSharing ? 'object-contain bg-black' : 'object-cover'
        } transition-opacity duration-300 ${
          hasActiveVideo ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'
        }`}
      />

      {/* Avatar display when video is OFF */}
      {!hasActiveVideo && (
        <div className="flex flex-col items-center justify-center">
          <div className="relative">
            {/* Animated speaking pulse rings */}
            {isSpeaking && (
              <>
                <span className="absolute -inset-3 rounded-full bg-emerald-500/30 animate-ping"></span>
                <span className="absolute -inset-1.5 rounded-full bg-emerald-500/40 animate-pulse"></span>
              </>
            )}
            <div
              className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gradient-to-tr ${gradient} flex items-center justify-center text-white text-2xl font-bold shadow-xl relative z-10 transition-transform ${
                isSpeaking ? 'scale-105 ring-4 ring-emerald-400' : ''
              }`}
            >
              {getInitials(username)}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Name & Status overlay */}
      <div className="absolute bottom-2.5 right-2.5 left-2.5 flex items-center justify-between pointer-events-none">
        <div className="bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 shadow-md">
          <span>{username}</span>
          {isScreenSharing && (
            <span className="text-[10px] bg-tg-blue px-1.5 py-0.2 rounded font-normal">
              Screen Share
            </span>
          )}
        </div>

        {/* Mic status indicator */}
        <div
          className={`p-1.5 rounded-lg backdrop-blur-md shadow-md ${
            isSpeaking
              ? 'bg-emerald-500/80 text-white animate-pulse'
              : 'bg-black/60 text-gray-300'
          }`}
        >
          {isSpeaking ? <Volume2 className="w-3.5 h-3.5 text-white" /> : <Mic className="w-3.5 h-3.5" />}
        </div>
      </div>
    </div>
  );
}

export default function CallModal({
  isOpen,
  isMinimized,
  onToggleMinimize,
  roomName,
  localStream,
  remotePeers,
  currentUsername,
  isMuted,
  isVideoOn,
  isScreenSharing,
  isSpeakingSelf,
  isMediaE2EEActive = false,
  callDuration,
  onToggleAudio,
  onToggleVideo,
  onToggleScreenShare,
  onLeaveCall,
  devices,
  selectedAudioDevice,
  selectedVideoDevice,
  onSelectAudioDevice,
  onSelectVideoDevice
}) {
  const [showSettings, setShowSettings] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef(null);

  // Global audio/video playback unlocker for mobile browser autoplay policies
  useEffect(() => {
    if (!isOpen) return;

    const unlockMedia = () => {
      document.querySelectorAll('audio').forEach((a) => {
        if (a.paused && a.srcObject) {
          a.play().catch(() => {});
        }
      });
      document.querySelectorAll('video').forEach((v) => {
        if (v.paused && v.srcObject) {
          v.play().catch(() => {});
        }
      });
    };

    window.addEventListener('click', unlockMedia);
    window.addEventListener('touchstart', unlockMedia);
    return () => {
      window.removeEventListener('click', unlockMedia);
      window.removeEventListener('touchstart', unlockMedia);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // Format call duration MM:SS
  const formatDuration = (secs) => {
    const mins = Math.floor(secs / 60)
      .toString()
      .padStart(2, '0');
    const rem = (secs % 60).toString().padStart(2, '0');
    return `${mins}:${rem}`;
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  const remotePeerList = Object.values(remotePeers);
  const totalParticipants = 1 + remotePeerList.length;

  // Grid column calculation based on participant count
  const getGridColsClass = () => {
    if (totalParticipants === 1) return 'grid-cols-1 max-w-xl mx-auto';
    if (totalParticipants === 2) return 'grid-cols-1 sm:grid-cols-2';
    if (totalParticipants <= 4) return 'grid-cols-2';
    return 'grid-cols-2 sm:grid-cols-3';
  };

  return (
    <>
      {/* Persistent Audio Elements for Remote Peers (kept alive regardless of minimize state) */}
      <div
        className="pointer-events-none"
        style={{
          position: 'fixed',
          top: '-9999px',
          left: '-9999px',
          width: '1px',
          height: '1px',
          overflow: 'hidden'
        }}
        aria-hidden="true"
      >
        {remotePeerList.map((peer) =>
          peer.stream ? (
            <RemoteAudioPlayer key={`audio-${peer.socketId}`} stream={peer.stream} />
          ) : null
        )}
      </div>

      {isMinimized ? (
        /* Minimized Floating Pill View (allows simultaneous chatting) */
        <div className="fixed bottom-20 left-3 right-3 sm:left-auto sm:right-6 z-40 bg-gray-900/95 border border-gray-700/80 text-white rounded-2xl shadow-2xl p-2.5 flex items-center justify-between sm:justify-start gap-2 sm:gap-3 backdrop-blur-md animate-slide-down select-none">
          <button
            onClick={onToggleMinimize}
            className="flex items-center gap-2 text-left hover:opacity-90 min-w-0"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping shrink-0"></span>
            <div className="truncate">
              <div className="text-xs font-bold leading-tight truncate max-w-[120px] sm:max-w-[140px]">
                {roomName}
              </div>
              <div className="text-[11px] text-emerald-400 font-mono">
                {formatDuration(callDuration)}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 border-l border-gray-700 pl-2 shrink-0">
            {/* Mute button */}
            <button
              onClick={onToggleAudio}
              className={`p-2 rounded-xl transition-all active:scale-95 ${
                isMuted
                  ? 'bg-rose-600 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-gray-200'
              }`}
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            {/* Maximize back */}
            <button
              onClick={onToggleMinimize}
              className="p-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 active:scale-95"
              title="Maximize call"
            >
              <Maximize2 className="w-4 h-4" />
            </button>

            {/* End Call */}
            <button
              onClick={onLeaveCall}
              className="p-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-md active:scale-95"
              title="Leave call"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        /* Full Call Modal View */
        <div
          ref={containerRef}
          className="fixed inset-0 z-50 flex flex-col bg-tg-dark/95 backdrop-blur-xl animate-fade-in select-none"
        >
          {/* Device Settings Modal */}
          <DeviceSettingsModal
            isOpen={showSettings}
            onClose={() => setShowSettings(false)}
            devices={devices}
            selectedAudioDevice={selectedAudioDevice}
            selectedVideoDevice={selectedVideoDevice}
            onSelectAudioDevice={onSelectAudioDevice}
            onSelectVideoDevice={onSelectVideoDevice}
          />

          {/* Top Header */}
          <div className="h-16 px-4 sm:px-6 bg-black/40 border-b border-gray-800 flex items-center justify-between z-10 shrink-0">
            <div className="flex items-center gap-3">
              <div className="text-left">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-white truncate max-w-xs">
                    {roomName}
                  </h2>
                  <span
                    className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-medium border ${
                      isMediaE2EEActive
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                    }`}
                    title={
                      isMediaE2EEActive
                        ? 'Application-layer ChaCha20 media frame encryption + DTLS-SRTP active'
                        : 'Direct P2P DTLS-SRTP WebRTC encryption'
                    }
                  >
                    <Shield className="w-3 h-3" />
                    <span>{isMediaE2EEActive ? 'ChaCha20 Frame-E2EE' : 'WebRTC E2EE'}</span>
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-400">
                  <span className="font-mono text-emerald-400 font-semibold">
                    {formatDuration(callDuration)}
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Users className="w-3 h-3 text-tg-blue" />
                    <span>{totalParticipants} in call</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Top actions */}
            <div className="flex items-center gap-1 sm:gap-2">
              {/* Settings */}
              <button
                onClick={() => setShowSettings(true)}
                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
                title="Device settings"
              >
                <Settings className="w-5 h-5" />
              </button>

              {/* Minimize (View Chat) */}
              <button
                onClick={onToggleMinimize}
                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all flex items-center gap-1 text-xs"
                title="Minimize call to view messages"
              >
                <ChevronDown className="w-5 h-5" />
                <span className="hidden sm:inline">View Chat</span>
              </button>

              {/* Fullscreen */}
              <button
                onClick={toggleFullscreen}
                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              >
                {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Main Grid Area */}
          <div className="flex-1 p-4 overflow-y-auto flex items-center justify-center">
            <div className={`grid ${getGridColsClass()} gap-3 w-full h-full max-h-[75vh]`}>
              {/* Local User Tile */}
              <VideoRenderer
                stream={localStream}
                muted={true}
                isSpeaking={isSpeakingSelf}
                username={`${currentUsername} (You)`}
                isVideoOn={isVideoOn}
                isScreenSharing={isScreenSharing}
              />

              {/* Remote Peers Tiles */}
              {remotePeerList.map((peer) => (
                <VideoRenderer
                  key={peer.socketId}
                  stream={peer.stream}
                  muted={true}
                  isSpeaking={peer.isSpeaking}
                  username={peer.username}
                  isVideoOn={peer.isVideoOn}
                  isScreenSharing={peer.isScreenSharing}
                />
              ))}
            </div>
          </div>

          {/* Bottom Call Control Bar */}
          <div className="h-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-black/50 border-t border-gray-800 flex items-center justify-center gap-2.5 sm:gap-4 px-4 shrink-0">
            {/* Toggle Microphone */}
            <button
              onClick={onToggleAudio}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shadow-lg transition-all active:scale-95 ${
                isMuted
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {/* Toggle Camera (Voice to Video transition) */}
            <button
              onClick={onToggleVideo}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shadow-lg transition-all active:scale-95 ${
                isVideoOn
                  ? 'bg-tg-blue hover:bg-tg-blue-hover text-white shadow-tg-blue/30'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              title={isVideoOn ? 'Turn off camera' : 'Turn on camera'}
            >
              {isVideoOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
            </button>

            {/* Toggle Screen Share */}
            <button
              onClick={onToggleScreenShare}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shadow-lg transition-all active:scale-95 ${
                isScreenSharing
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              title={isScreenSharing ? 'Stop screen sharing' : 'Share screen'}
            >
              <ScreenShare className="w-5 h-5" />
            </button>

            {/* Leave / End Call Button */}
            <button
              onClick={onLeaveCall}
              className="w-13 sm:w-14 h-11 sm:h-12 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-xl shadow-rose-600/30 transition-all active:scale-95"
              title="Leave call"
            >
              <PhoneOff className="w-5 sm:w-6 h-5 sm:h-6" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
