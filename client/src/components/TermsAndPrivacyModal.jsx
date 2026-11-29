import React, { useState } from 'react';
import { Shield, FileText, Lock, X, Check, AlertTriangle, ShieldCheck, EyeOff, ServerOff } from 'lucide-react';

export default function TermsAndPrivacyModal({ isOpen, onClose, initialTab = 'tos' }) {
  const [activeTab, setActiveTab] = useState(initialTab || 'tos');

  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in select-none"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-tg-dark-border rounded-3xl shadow-2xl max-w-2xl w-full p-5 sm:p-7 text-left max-h-[90dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-gray-200 dark:border-tg-dark-border shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-tg-blue to-purple-600 text-white flex items-center justify-center shadow-md shadow-tg-blue/20">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                Terms of Service & Privacy Policy
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Astra Chat Legal, Ethical & Privacy Standards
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

        {/* Tab Switcher */}
        <div className="flex gap-2 pt-4 pb-3 shrink-0">
          <button
            onClick={() => setActiveTab('tos')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              activeTab === 'tos'
                ? 'bg-tg-blue text-white shadow-md shadow-tg-blue/20'
                : 'bg-gray-100 dark:bg-tg-dark-panel text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-800'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Terms of Service</span>
          </button>
          <button
            onClick={() => setActiveTab('privacy')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              activeTab === 'privacy'
                ? 'bg-tg-blue text-white shadow-md shadow-tg-blue/20'
                : 'bg-gray-100 dark:bg-tg-dark-panel text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-800'
            }`}
          >
            <Lock className="w-4 h-4" />
            <span>Privacy Policy</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-4 text-xs sm:text-sm text-gray-700 dark:text-gray-300 scrollbar-thin select-text">
          {activeTab === 'tos' ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-start gap-2.5 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <span className="font-bold">Strict Ethical & Legal Compliance:</span> Astra Chat prohibits any illegal, harmful, or abusive use. Violations result in immediate disconnect and network bans.
                </div>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-tg-blue"></span>
                  1. Acceptance of Terms
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  By accessing or communicating via Astra Chat, you agree to comply with and be legally bound by these Terms of Service. If you do not agree with any part of these terms, you must immediately disconnect and cease all use of Astra Chat.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-tg-blue"></span>
                  2. Lawful and Permitted Use
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  Astra Chat is provided exclusively for lawful, consensual, and ethical private or group communications. You must comply with all applicable local, national, and international laws when using this service.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-rose-600 dark:text-rose-400 mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                  3. Prohibited Activities (Zero Tolerance)
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm mb-2">
                  You agree under no circumstances to utilize Astra Chat to engage in, facilitate, promote, or encourage any of the following:
                </p>
                <ul className="list-disc list-inside space-y-1.5 text-xs text-gray-600 dark:text-gray-300 ml-2">
                  <li>
                    <strong className="text-gray-900 dark:text-white">Child Sexual Abuse or Exploitation:</strong> Any creation, solicitation, possession, or distribution of Child Sexual Abuse Material (CSAM) is strictly prohibited and subject to immediate reporting to law enforcement authorities.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Cyberattacks & Malicious Code:</strong> Distributing computer viruses, trojans, ransomware, phishing links, denial-of-service (DDoS) tools, or attempting unauthorized system intrusion.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Harassment, Threats & Doxxing:</strong> Stalking, extortion, threatening violence, hate speech, or publishing non-consensual private personal records (doxxing).
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Illicit Commerce & Contraband:</strong> Buying, selling, or facilitating transactions for illegal narcotics, weapons, stolen property, or fraudulent credentials.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">Spamming & Denial of Service:</strong> Flooding channels with repetitive automated bot messages, spamming invite links, or attempting to degrade system availability.
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-tg-blue"></span>
                  4. Ephemeral Service & Disclaimer of Warranties
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  Astra Chat is provided on an &quot;AS IS&quot; and &quot;AS AVAILABLE&quot; basis without warranty of any kind. Messages exist solely in volatile computer memory (RAM) and disappear permanently upon session close or server reboot. The service makes no warranty that communications will remain uninterrupted, error-free, or permanently preserved.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-tg-blue"></span>
                  5. User Responsibility
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  You are solely and completely responsible for any messages, media, or data you transmit through Astra Chat. Cryptographic keys generated on your device are not backed up on any server; loss of room keys results in permanent loss of access to encrypted messages.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl flex items-start gap-2.5 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <span className="font-bold">Zero-Database Ephemeral Architecture:</span> We do not log IP addresses, store messages on disk, or maintain persistent user accounts.
                </div>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <ServerOff className="w-4 h-4 text-tg-blue" />
                  1. Zero Database & RAM-Only Operation
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  Astra Chat does not employ any SQL database, NoSQL database, or persistent storage disk for chats or user accounts. All rooms, direct messages, and participant lists exist strictly in volatile server RAM and are completely erased when rooms are closed or the server restarts.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <EyeOff className="w-4 h-4 text-tg-blue" />
                  2. No Personal Data or IP Address Logging
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  We believe in total privacy. We do NOT record, log, or store your IP address, device fingerprints, communication metadata, contact lists, or physical location. No registration, email address, phone number, or password is ever required.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-tg-blue" />
                  3. Client-Side End-to-End Encryption (E2EE)
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  All messages, media files, and payloads are encrypted directly on your local device using industry-standard AES-256-GCM before transmission. The server only relays encrypted ciphertext and never possesses the decryption keys. Audio and video calls connect directly via WebRTC using DTLS-SRTP encryption.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-tg-blue"></span>
                  4. Automated Inactivity & Session Expiration
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  To safeguard against unattended devices, Astra Chat enforces an automatic 30-minute inactivity timeout. Upon 30 minutes of user inactivity or browser closure, all ephemeral local keys and session records are securely wiped.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-gray-900 dark:text-white mb-1.5 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-tg-blue"></span>
                  5. No Third-Party Trackers or Cookies
                </h4>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-xs sm:text-sm">
                  Astra Chat uses no marketing cookies, tracking pixels, or third-party behavioral analytics. Cloudflare Turnstile is utilized solely as an anonymous, privacy-preserving anti-abuse verification to protect the platform from automated spam bots.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-4 border-t border-gray-200 dark:border-tg-dark-border flex justify-end shrink-0">
          <button
            onClick={onClose}
            className="py-2.5 px-6 bg-tg-blue hover:bg-tg-blue-hover text-white font-bold rounded-2xl shadow-md shadow-tg-blue/20 transition-all active:scale-95 text-xs sm:text-sm"
          >
            I Understand & Close
          </button>
        </div>
      </div>
    </div>
  );
}
