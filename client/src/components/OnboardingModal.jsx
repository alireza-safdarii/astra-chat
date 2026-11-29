import React, { useState, useEffect } from 'react';
import {
  Shield,
  MousePointer,
  Smartphone,
  Copy,
  Reply,
  Trash2,
  User,
  Bell,
  Clock,
  Sparkles,
  CheckCircle2,
  Lock,
  ArrowRight,
  Monitor
} from 'lucide-react';

export default function OnboardingModal({ isOpen, onClose, username }) {
  const [isMobileDevice, setIsMobileDevice] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches;
  });
  const [activeTab, setActiveTab] = useState(() => (isMobileDevice ? 'mobile' : 'desktop'));

  useEffect(() => {
    const checkDevice = () => {
      const mobile = window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches;
      setIsMobileDevice(mobile);
    };
    window.addEventListener('resize', checkDevice);
    return () => window.removeEventListener('resize', checkDevice);
  }, []);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-lg bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-tg-dark-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Decorative Top Accent */}
        <div className="h-2 bg-gradient-to-r from-tg-blue via-purple-500 to-emerald-400 shrink-0" />

        {/* Header */}
        <div className="p-5 sm:p-6 pb-4 border-b border-gray-100 dark:border-gray-800 text-center shrink-0">
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-gradient-to-tr from-tg-blue/20 to-purple-500/20 text-tg-blue flex items-center justify-center shadow-inner">
            <Sparkles className="w-7 h-7 text-tg-blue animate-pulse" />
          </div>
          <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center justify-center gap-2">
            <span>Welcome to Astra Chat</span>
            <span className="text-xs bg-tg-blue/15 text-tg-blue px-2 py-0.5 rounded-full font-bold">
              Quick Guide
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            Hi <span className="font-bold text-tg-blue">@{username}</span>! Here is a quick overview of how Astra Chat works:
          </p>

          {/* Device Tabs Toggle */}
          <div className="flex items-center justify-center gap-1.5 mt-4 p-1 bg-gray-100 dark:bg-tg-dark-panel rounded-2xl max-w-xs mx-auto border border-gray-200/60 dark:border-gray-700/60 text-xs font-bold">
            <button
              onClick={() => setActiveTab('desktop')}
              className={`flex-1 py-1.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'desktop'
                  ? 'bg-white dark:bg-tg-dark text-tg-blue shadow-sm'
                  : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Desktop (PC/Mac)</span>
            </button>
            <button
              onClick={() => setActiveTab('mobile')}
              className={`flex-1 py-1.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'mobile'
                  ? 'bg-white dark:bg-tg-dark text-tg-blue shadow-sm'
                  : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Mobile Phone</span>
            </button>
          </div>
        </div>

        {/* Scrollable Guide Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3.5 text-xs sm:text-sm scrollbar-thin text-left">
          {activeTab === 'desktop' ? (
            /* Desktop Instructions */
            <div className="space-y-3 animate-fade-in">
              <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/60 dark:border-blue-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <MousePointer className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    🖱️ Right-Click Message Menu
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    <strong>Right-click</strong> on any message bubble to open the action menu: <span className="text-blue-500 font-bold">Copy text</span>, <span className="text-blue-500 font-bold">Reply (quote)</span>, and <span className="text-rose-500 font-bold">Delete for everyone</span>.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    👤 1-Click Direct Messages (DM)
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    Click any user's colorful username or avatar figure in chat to start a private, 1-on-1 end-to-end encrypted direct chat in the new <strong>Direct</strong> tab.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    🔔 Background Notifications & Muting
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    Receive browser desktop notifications for all incoming messages even when in other tabs. Mute individual groups anytime with the bell icon.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    ⏳ Multi-Tab Sync & 30-Minute Inactivity
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    Opening new tabs retains your identity and rooms. If inactive for 25 minutes, a 5-minute countdown alert will prompt you before data is wiped from RAM.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            /* Mobile Instructions */
            <div className="space-y-3 animate-fade-in">
              <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/60 dark:border-blue-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    📱 Tap Any Message for Options
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    On mobile, simply <strong>tap once on any message bubble</strong> to bring up the action menu: <span className="text-blue-500 font-bold">Copy</span>, <span className="text-blue-500 font-bold">Reply</span>, and <span className="text-rose-500 font-bold">Delete for everyone</span>.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    👤 Tap Username to Direct Message
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    Tap any sender's colorful name or avatar figure to immediately jump into a private 1-on-1 encrypted chat with them.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-900/50 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-gray-900 dark:text-white mb-0.5">
                    🔒 Zero-Database & Ephemeral Security
                  </h4>
                  <p className="text-gray-600 dark:text-gray-300 text-xs leading-relaxed">
                    No database, disk, or logs are kept. When you leave or the session expires, all messages vanish permanently from memory.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Action Footer */}
        <div className="p-4 sm:p-5 bg-gray-50 dark:bg-tg-dark border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Setup completed</span>
          </div>

          <button
            onClick={onClose}
            className="py-2.5 px-5 bg-tg-blue hover:bg-blue-600 active:scale-95 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-tg-blue/25 transition-all flex items-center gap-2"
          >
            <span>Got it! Enter Astra Chat</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
