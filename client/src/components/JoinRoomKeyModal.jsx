import React, { useState } from 'react';
import { Key, X, Lock, ShieldCheck } from 'lucide-react';
import { importKeyFromBase64, deriveKeyFromPassphrase } from '../crypto/cryptoManager';
import { getFieldBorderClass } from '../utils/helpers';

export default function JoinRoomKeyModal({ isOpen, onClose, room, onConfirmKey }) {
  const [method, setMethod] = useState(() => (room?.hasPassphrase ? 'passphrase' : 'key'));
  const [passphrase, setPassphrase] = useState('');
  const [rawKey, setRawKey] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({ passphrase: false, rawKey: false });
  const [loading, setLoading] = useState(false);

  if (!isOpen || !room) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFieldErrors({ passphrase: false, rawKey: false });
    setLoading(true);

    try {
      let keyObj;
      let base64;

      if (method === 'passphrase') {
        if (!passphrase.trim()) {
          setFieldErrors({ passphrase: true, rawKey: false });
          throw new Error('Please enter the room passphrase.');
        }
        keyObj = await deriveKeyFromPassphrase(passphrase.trim(), room.id);
        base64 = null;
      } else {
        const cleanKey = rawKey.trim();
        if (!cleanKey) {
          setFieldErrors({ passphrase: false, rawKey: true });
          throw new Error('Please enter the 256-bit key or full invite link.');
        }

        // Extract key if user pasted the entire invite link
        let extractedKey = cleanKey;
        if (cleanKey.includes('key=')) {
          const match = cleanKey.match(/key=([^&]+)/);
          if (match) extractedKey = decodeURIComponent(match[1]);
        }

        keyObj = await importKeyFromBase64(extractedKey);
        base64 = extractedKey;
      }

      await onConfirmKey(room.id, keyObj, base64);
      onClose();
    } catch (err) {
      setFieldErrors({
        passphrase: method === 'passphrase',
        rawKey: method === 'key'
      });
      setError(err.message || 'Invalid key or passphrase.');
    } finally {
      setLoading(false);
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
        <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-gray-800 mb-4">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-tg-blue/10 rounded-xl text-tg-blue">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate max-w-[200px]">Join {room.name}</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">E2EE Decryption Key Required</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl transition-colors active:scale-95">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMethod('passphrase');
                setError('');
                setFieldErrors({ passphrase: false, rawKey: false });
              }}
              className={`p-2.5 rounded-xl border text-center text-xs font-medium transition-all ${
                method === 'passphrase'
                  ? 'border-tg-blue bg-tg-blue/10 text-tg-blue'
                  : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
              }`}
            >
              Room Passphrase
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod('key');
                setError('');
                setFieldErrors({ passphrase: false, rawKey: false });
              }}
              className={`p-2.5 rounded-xl border text-center text-xs font-medium transition-all ${
                method === 'key'
                  ? 'border-tg-blue bg-tg-blue/10 text-tg-blue'
                  : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
              }`}
            >
              Key or Invite Link
            </button>
          </div>

          {method === 'passphrase' ? (
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Room Passphrase: <span className="text-rose-500">*</span>
              </label>
              <input
                type="password"
                aria-required="true"
                aria-invalid={fieldErrors.passphrase ? 'true' : 'false'}
                autoFocus
                value={passphrase}
                onChange={(e) => {
                  setPassphrase(e.target.value);
                  if (fieldErrors.passphrase) setFieldErrors((prev) => ({ ...prev, passphrase: false }));
                  if (error) setError('');
                }}
                placeholder="Passphrase defined by creator"
                className={`w-full px-4 py-2.5 border rounded-xl text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 text-base sm:text-sm transition-all ${getFieldBorderClass(
                  fieldErrors.passphrase,
                  'bg-gray-50 dark:bg-tg-dark-panel border-gray-300 dark:border-gray-700 focus:ring-tg-blue'
                )}`}
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                256-bit Key (or full invite link): <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                aria-required="true"
                aria-invalid={fieldErrors.rawKey ? 'true' : 'false'}
                autoFocus
                dir="ltr"
                value={rawKey}
                onChange={(e) => {
                  setRawKey(e.target.value);
                  if (fieldErrors.rawKey) setFieldErrors((prev) => ({ ...prev, rawKey: false }));
                  if (error) setError('');
                }}
                placeholder="Base64 Key or Invite Link..."
                className={`w-full px-4 py-2.5 border rounded-xl text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 text-base sm:text-xs font-mono transition-all ${getFieldBorderClass(
                  fieldErrors.rawKey,
                  'bg-gray-50 dark:bg-tg-dark-panel border-gray-300 dark:border-gray-700 focus:ring-tg-blue'
                )}`}
              />
            </div>
          )}

          <div className="bg-blue-50 dark:bg-tg-blue/10 rounded-xl p-2.5 flex items-start gap-2 text-[11px] text-tg-blue">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              The key is used solely inside your browser for message decryption and is never sent to the server.
            </span>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 py-2.5 px-4 border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 text-xs font-medium rounded-xl transition-all"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 px-4 bg-tg-blue hover:bg-tg-blue-hover text-white text-xs font-medium rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5"
            >
              {loading ? 'Decrypting...' : 'Confirm & Join'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
