import React, { useState, useEffect } from 'react';
import { User, ShieldCheck, ArrowRight, X, Dices, ShieldAlert, CheckCircle2 } from 'lucide-react';
import TermsAndPrivacyModal from './TermsAndPrivacyModal';
import PuzzleCaptcha from './PuzzleCaptcha';
import { getFieldBorderClass } from '../utils/helpers';

const RANDOM_ADJECTIVES = [
  'Astra', 'Cyber', 'Nova', 'Shadow', 'Ghost', 'Pixel', 'Nexus', 'Echo',
  'Solar', 'Viper', 'Phantom', 'Cosmic', 'Turbo', 'Neon', 'Quantum', 'Apex',
  'Zenith', 'Iron', 'Hyper', 'Swift'
];

const RANDOM_NOUNS = [
  'Falcon', 'Wolf', 'Blade', 'Runner', 'Knight', 'Specter', 'Vanguard',
  'Seeker', 'Hunter', 'Pilot', 'Rider', 'Sentinel', 'Striker', 'Cipher', 'Hawk'
];

export default function UsernameModal({ isOpen, currentUsername, onSave, onClose, isInitial = false }) {
  const [username, setUsername] = useState(currentUsername || '');
  const [captchaToken, setCaptchaToken] = useState('');
  const [sessionToken, setSessionToken] = useState(() => sessionStorage.getItem('astra_session_token') || '');
  const [isVerified, setIsVerified] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(!isInitial);
  const [showPolicyModal, setShowPolicyModal] = useState(null); // 'tos' | 'privacy' | null
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({
    username: false,
    captcha: false,
    terms: false
  });

  // Reset state when modal opens
  useEffect(() => {
    if (!isOpen) return;

    setError('');
    setFieldErrors({ username: false, captcha: false, terms: false });
    // If not initial, or already have session token, user is already verified
    const savedToken = sessionStorage.getItem('astra_session_token');
    if (!isInitial || savedToken) {
      setIsVerified(true);
      if (savedToken) setSessionToken(savedToken);
    } else {
      setIsVerified(false);
      setCaptchaToken('');
    }

    if (isInitial) {
      setAgreedToTerms(false);
    }
  }, [isOpen, isInitial]);

  const handleGenerateRandomName = () => {
    const adj = RANDOM_ADJECTIVES[Math.floor(Math.random() * RANDOM_ADJECTIVES.length)];
    const noun = RANDOM_NOUNS[Math.floor(Math.random() * RANDOM_NOUNS.length)];
    const num = Math.floor(Math.random() * 90) + 10;
    const generated = `${adj}${noun}_${num}`;
    setUsername(generated.slice(0, 20));
    setFieldErrors((prev) => ({ ...prev, username: false }));
    setError('');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = username.trim();
    const hasUsernameErr = !trimmed || trimmed.length < 3 || trimmed.length > 20;
    const hasCaptchaErr = !isVerified;
    const hasTermsErr = !agreedToTerms;

    if (hasUsernameErr || hasCaptchaErr || hasTermsErr) {
      setFieldErrors({
        username: hasUsernameErr,
        captcha: hasCaptchaErr,
        terms: hasTermsErr
      });
      if (!trimmed) {
        setError('Please choose a username.');
      } else if (trimmed.length < 3) {
        setError('Username must be at least 3 characters.');
      } else if (trimmed.length > 20) {
        setError('Username cannot exceed 20 characters.');
      } else if (hasCaptchaErr) {
        setError('Please complete the visual puzzle verification.');
      } else {
        setError('Please agree to the Terms of Service and Privacy Policy to proceed.');
      }
      return;
    }

    setFieldErrors({ username: false, captcha: false, terms: false });
    onSave(trimmed, captchaToken, sessionToken);
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isInitial && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-in select-none"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-tg-dark-border rounded-3xl shadow-2xl max-w-md w-full p-5 sm:p-7 text-left max-h-[92dvh] overflow-y-auto scrollbar-thin">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-200 dark:border-tg-dark-border mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-tg-blue to-purple-600 text-white flex items-center justify-center shadow-md shadow-tg-blue/20">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                {isInitial ? 'Enter Astra Chat' : 'Change Username'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Ephemeral Zero-Database Identity
              </p>
            </div>
          </div>
          {!isInitial && onClose && (
            <button
              onClick={onClose}
              className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl transition-colors active:scale-95"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Username Input with Random Generator */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                Choose username (3-20 characters): <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={handleGenerateRandomName}
                className="text-xs font-bold text-tg-blue hover:underline flex items-center gap-1 active:scale-95 transition-transform"
                title="Generate Random Name"
              >
                <Dices className="w-3.5 h-3.5" />
                <span>Random Name</span>
              </button>
            </div>

            <div className="relative">
              <input
                type="text"
                aria-required="true"
                aria-invalid={fieldErrors.username ? 'true' : 'false'}
                autoFocus
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (fieldErrors.username) setFieldErrors((prev) => ({ ...prev, username: false }));
                  if (error) setError('');
                }}
                placeholder="e.g. AstraFalcon_42"
                maxLength={20}
                className={`w-full px-4 py-2.5 sm:py-3 pr-14 border rounded-2xl text-base sm:text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 transition-all ${getFieldBorderClass(
                  fieldErrors.username,
                  'bg-gray-50 dark:bg-tg-dark-panel border-gray-300 dark:border-gray-700 focus:ring-tg-blue'
                )}`}
              />
              <span className={`absolute right-3 top-3 text-[11px] font-mono ${
                username.length >= 18 ? 'text-amber-500 font-bold' : 'text-gray-400'
              }`}>
                {username.length}/20
              </span>
            </div>
          </div>

          {/* Interactive Visual Slider Puzzle Captcha */}
          <div className="space-y-1.5">
            <PuzzleCaptcha
              isVerified={isVerified}
              hasError={fieldErrors.captcha}
              onVerify={(vToken, sToken) => {
                setCaptchaToken(vToken);
                if (sToken) setSessionToken(sToken);
                setIsVerified(true);
                setFieldErrors((prev) => ({ ...prev, captcha: false }));
                setError('');
              }}
            />
          </div>

          {/* Mandatory Terms of Service & Privacy Policy Agreement */}
          <div
            className={`p-3 rounded-2xl border transition-colors ${getFieldBorderClass(
              fieldErrors.terms,
              'bg-gray-50 dark:bg-tg-dark-panel/90 border-gray-200 dark:border-gray-700/70'
            )}`}
          >
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={agreedToTerms}
                onChange={(e) => {
                  setAgreedToTerms(e.target.checked);
                  if (fieldErrors.terms) setFieldErrors((prev) => ({ ...prev, terms: false }));
                  if (error) setError('');
                }}
                className="mt-0.5 w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-tg-blue focus:ring-tg-blue accent-tg-blue cursor-pointer shrink-0"
              />
              <span className="text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
                I agree to the{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowPolicyModal('tos');
                  }}
                  className="text-tg-blue font-bold hover:underline inline underline-offset-2"
                >
                  Terms of Service
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowPolicyModal('privacy');
                  }}
                  className="text-tg-blue font-bold hover:underline inline underline-offset-2"
                >
                  Privacy Policy
                </button>
              </span>
            </label>
          </div>

          {error && (
            <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs animate-shake">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="bg-blue-50 dark:bg-tg-blue/10 rounded-2xl p-3 flex items-start gap-2 text-xs text-tg-blue">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Your session is 100% ephemeral in RAM. All chats are end-to-end encrypted (AES-256-GCM).
            </span>
          </div>

          <div className="flex items-center gap-2 pt-1">
            {!isInitial && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-3 px-4 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 font-semibold rounded-2xl transition-all active:scale-98"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className={`flex-1 py-3 px-4 font-semibold rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 active:scale-98 cursor-pointer ${
                isVerified && agreedToTerms
                  ? 'bg-gradient-to-r from-tg-blue to-blue-600 hover:from-tg-blue-hover hover:to-blue-700 text-white shadow-tg-blue/25'
                  : 'bg-gradient-to-r from-tg-blue/80 to-blue-600/80 hover:from-tg-blue hover:to-blue-700 text-white shadow-tg-blue/15'
              }`}
            >
              <span>{isInitial ? 'Enter Astra Chat' : 'Save'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>

      <TermsAndPrivacyModal
        isOpen={Boolean(showPolicyModal)}
        initialTab={showPolicyModal || 'tos'}
        onClose={() => setShowPolicyModal(null)}
      />
    </div>
  );
}
