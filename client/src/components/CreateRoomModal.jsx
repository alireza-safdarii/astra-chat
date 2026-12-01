import React, { useState } from 'react';
import {
  Plus,
  X,
  Lock,
  Key,
  Globe,
  ShieldCheck,
  Dices,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Smile
} from 'lucide-react';
import { generateRoomKey, exportKeyToBase64 } from '../crypto/cryptoManager';
import { getFieldBorderClass } from '../utils/helpers';

const GROUP_EMOJIS = [
  '🚀', '💬', '🛡️', '⚡', '🌐', '🔒', '🪐', '🔮',
  '💎', '🌟', '🛸', '🎮', '☕', '🎧', '💻', '🔥',
  '🛰️', '👑', '🌈', '🎯', '🦄', '🤖', '🌌', '🍕'
];

const RANDOM_ADJECTIVES = [
  'Cosmic', 'Cyber', 'Astra', 'Quantum', 'Neon', 'Hyper', 'Solar', 'Nova',
  'Apex', 'Vanguard', 'Echo', 'Nexus', 'Phantom', 'Infinite', 'Zenith', 'Shadow'
];

const RANDOM_NOUNS = [
  'Lounge', 'Hub', 'Matrix', 'Sphere', 'HQ', 'Circle', 'Sanctuary', 'Domain',
  'Station', 'Lab', 'Base', 'Oasis', 'Vault', 'Network', 'Sector', 'Chamber'
];

export default function CreateRoomModal({ isOpen, onClose, onCreateRoom }) {
  const [selectedEmoji, setSelectedEmoji] = useState(() => {
    return GROUP_EMOJIS[Math.floor(Math.random() * GROUP_EMOJIS.length)];
  });
  const [roomName, setRoomName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [cryptoMode, setCryptoMode] = useState('random'); // 'random' | 'passphrase'
  const [passphrase, setPassphrase] = useState('');
  const [showEmojiRow, setShowEmojiRow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({ roomName: false, passphrase: false });

  if (!isOpen) return null;

  const handleRandomName = () => {
    const adj = RANDOM_ADJECTIVES[Math.floor(Math.random() * RANDOM_ADJECTIVES.length)];
    const noun = RANDOM_NOUNS[Math.floor(Math.random() * RANDOM_NOUNS.length)];
    setRoomName(`${adj} ${noun}`);
    setFieldErrors((prev) => ({ ...prev, roomName: false }));
    setError('');
  };

  const handleRandomEmoji = () => {
    const rand = GROUP_EMOJIS[Math.floor(Math.random() * GROUP_EMOJIS.length)];
    setSelectedEmoji(rand);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = roomName.trim();
    const hasRoomNameErr = !trimmed;
    const hasPassphraseErr = cryptoMode === 'passphrase' && passphrase.trim().length < 4;

    if (hasRoomNameErr || hasPassphraseErr) {
      setFieldErrors({ roomName: hasRoomNameErr, passphrase: hasPassphraseErr });
      if (hasPassphraseErr) {
        setShowAdvanced(true);
      }
      setError(
        hasRoomNameErr
          ? 'Please enter a room name.'
          : 'Passphrase must be at least 4 characters.'
      );
      return;
    }

    setLoading(true);
    setError('');
    setFieldErrors({ roomName: false, passphrase: false });

    try {
      let keyObj;
      let base64Key;

      if (cryptoMode === 'random') {
        keyObj = await generateRoomKey();
        base64Key = await exportKeyToBase64(keyObj);
      } else {
        keyObj = null;
        base64Key = null;
      }

      await onCreateRoom({
        name: trimmed,
        emoji: selectedEmoji || '💬',
        isPublic,
        cryptoMode,
        passphrase: passphrase.trim(),
        preGeneratedKey: keyObj,
        preGeneratedBase64: base64Key
      });

      // Reset
      setRoomName('');
      setPassphrase('');
      setFieldErrors({ roomName: false, passphrase: false });
      setShowAdvanced(false);
      onClose();
    } catch (err) {
      setError(err.message || 'Error creating room.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md animate-fade-in select-none"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-tg-dark-border rounded-3xl shadow-2xl max-w-md w-full p-5 sm:p-6 text-left max-h-[92dvh] overflow-y-auto scrollbar-thin">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-200 dark:border-tg-dark-border mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-tg-blue to-purple-600 text-white flex items-center justify-center shadow-md shadow-tg-blue/20">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                Create New Group
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                End-to-End Encrypted & Ephemeral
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

        {error && (
          <div className="mb-4 p-3 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Room Name with Emoji Icon and Random Button */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                Group Icon & Name: <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={handleRandomName}
                className="text-xs font-bold text-tg-blue hover:underline flex items-center gap-1 active:scale-95 transition-transform"
                title="Generate Random Name"
              >
                <Dices className="w-3.5 h-3.5" />
                <span>Random Name</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Emoji Icon Button */}
              <button
                type="button"
                onClick={() => setShowEmojiRow(!showEmojiRow)}
                className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-tg-dark-panel border border-gray-300 dark:border-gray-700 flex items-center justify-center text-2xl hover:scale-105 active:scale-95 transition-transform shrink-0 shadow-sm"
                title="Click to choose icon emoji"
              >
                {selectedEmoji}
              </button>

              {/* Name Input */}
              <div className="flex-1 relative">
                <input
                  type="text"
                  aria-required="true"
                  aria-invalid={fieldErrors.roomName ? 'true' : 'false'}
                  autoFocus
                  value={roomName}
                  onChange={(e) => {
                    setRoomName(e.target.value);
                    if (fieldErrors.roomName) setFieldErrors((prev) => ({ ...prev, roomName: false }));
                    if (error) setError('');
                  }}
                  placeholder="e.g. CyberSecurity Discussions"
                  maxLength={50}
                  className={`w-full px-4 py-3 border rounded-2xl text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 text-base sm:text-sm transition-all ${getFieldBorderClass(
                    fieldErrors.roomName,
                    'bg-gray-50 dark:bg-tg-dark-panel border-gray-300 dark:border-gray-700 focus:ring-tg-blue'
                  )}`}
                />
              </div>
            </div>

            {/* Quick Emoji Selection Grid */}
            {showEmojiRow && (
              <div className="mt-2.5 p-3 bg-gray-50 dark:bg-tg-dark-panel/90 rounded-2xl border border-gray-200 dark:border-gray-700/60 animate-fade-in">
                <div className="flex items-center justify-between mb-2 text-xs font-semibold text-gray-600 dark:text-gray-400">
                  <span>Pick a Group Icon:</span>
                  <button
                    type="button"
                    onClick={handleRandomEmoji}
                    className="text-tg-blue hover:underline flex items-center gap-1 text-[11px]"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Random Emoji</span>
                  </button>
                </div>
                <div className="grid grid-cols-8 gap-1.5 text-center">
                  {GROUP_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setSelectedEmoji(emoji);
                        setShowEmojiRow(false);
                      }}
                      className={`h-9 rounded-xl flex items-center justify-center text-lg hover:bg-white dark:hover:bg-gray-800 transition-all ${
                        selectedEmoji === emoji ? 'bg-tg-blue/20 ring-2 ring-tg-blue' : ''
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Public vs Private Selector (Prominent under name) */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
              Group Type (Visibility):
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${
                  isPublic
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-2 ring-emerald-500/30 font-bold'
                    : 'border-gray-200 dark:border-gray-700/80 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs mb-1">
                  <Globe className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Public Group</span>
                </div>
                <span className="text-[11px] text-gray-500 dark:text-gray-400 font-normal">
                  Discoverable in Explore. Anyone can join with 1 click without restrictions.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${
                  !isPublic
                    ? 'border-purple-500 bg-purple-500/10 text-purple-600 dark:text-purple-400 ring-2 ring-purple-500/30 font-bold'
                    : 'border-gray-200 dark:border-gray-700/80 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs mb-1">
                  <Lock className="w-4 h-4 text-purple-500 shrink-0" />
                  <span>Private Group</span>
                </div>
                <span className="text-[11px] text-gray-500 dark:text-gray-400 font-normal">
                  Hidden from public lobby. Accessible only via single-use invite link from Admin.
                </span>
              </button>
            </div>
          </div>

          {/* Collapsible Advanced Options Toggle */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full py-2 px-3 bg-gray-100 dark:bg-tg-dark-panel rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700/80 transition-all flex items-center justify-between"
            >
              <div className="flex items-center gap-2">
                <Key className="w-3.5 h-3.5 text-tg-blue" />
                <span>Advanced Options (Encryption & Passphrase)</span>
              </div>
              {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {/* Expanded Advanced Options */}
            {showAdvanced && (
              <div className="mt-2.5 p-3.5 bg-gray-50 dark:bg-tg-dark-panel rounded-2xl border border-gray-200 dark:border-gray-700/70 space-y-3 animate-fade-in">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    Encryption Key Mode:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCryptoMode('random');
                        setFieldErrors((prev) => ({ ...prev, passphrase: false }));
                      }}
                      className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                        cryptoMode === 'random'
                          ? 'border-tg-blue bg-tg-blue/15 text-tg-blue font-bold'
                          : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <div className="font-semibold">Random 256-bit Key</div>
                      <div className="text-[10px] text-gray-400">Auto-embedded in invite URL</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCryptoMode('passphrase')}
                      className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                        cryptoMode === 'passphrase'
                          ? 'border-tg-blue bg-tg-blue/15 text-tg-blue font-bold'
                          : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <div className="font-semibold">Custom Passphrase</div>
                      <div className="text-[10px] text-gray-400">Derived via PBKDF2</div>
                    </button>
                  </div>
                </div>

                {cryptoMode === 'passphrase' && (
                  <div className="animate-fade-in">
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      Room Passphrase: <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="password"
                      aria-required="true"
                      aria-invalid={fieldErrors.passphrase ? 'true' : 'false'}
                      value={passphrase}
                      onChange={(e) => {
                        setPassphrase(e.target.value);
                        if (fieldErrors.passphrase) setFieldErrors((prev) => ({ ...prev, passphrase: false }));
                        if (error) setError('');
                      }}
                      placeholder="At least 4 characters"
                      className={`w-full px-3 py-2 border rounded-xl text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 transition-all ${getFieldBorderClass(
                        fieldErrors.passphrase,
                        'bg-white dark:bg-tg-dark-sidebar border-gray-300 dark:border-gray-700 focus:ring-tg-blue'
                      )}`}
                    />
                    <p className="text-[10px] text-gray-400 mt-1">
                      Passphrase is used strictly client-side to generate AES-256 keys and is never sent to the server.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Zero Database Security Guarantee */}
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-500/20 rounded-2xl p-3 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
            <span>
              All messages are encrypted with AES-256-GCM. When the last user leaves, all RAM data is wiped permanently.
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 py-3 px-4 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 font-semibold rounded-2xl transition-all active:scale-98"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-3 px-4 bg-gradient-to-r from-tg-blue to-blue-600 hover:from-tg-blue-hover hover:to-blue-700 text-white font-semibold rounded-2xl shadow-lg shadow-tg-blue/25 transition-all flex items-center justify-center gap-2 active:scale-98"
            >
              <span>{loading ? 'Creating...' : 'Create Group'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
