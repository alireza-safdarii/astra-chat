# 🛡️ Astra Chat | Zero-Database Ephemeral E2EE Web Chat & Adversarial Threat Radar

> **Ephemeral, Zero-Database, High-Security Communication & Real-Time Threat Intelligence Platform.**
> Implemented with **true End-to-End Encryption (AES-256-GCM)**, WebRTC Mesh Audio/Video Calling, P2P Encrypted File Transfers, In-Memory AES-256-GCM Encrypted Log Vault, and a Sentry-inspired **Adversarial Threat Radar & Deception Honeypot**.

---

## 📑 Table of Contents
1. [Overview & Highlights](#-highlights)
2. [Adversarial Threat Radar & Sentry Observability](#-adversarial-threat-radar--observability)
3. [Project Architecture](#-project-architecture)
4. [End-to-End Encryption (E2EE) & Key Exchange](#-e2ee-architecture)
5. [Anti-Brute-Force Deception Honeypot](#-deception-honeypot)
6. [WebRTC Mesh Calls & P2P File Transfers](#-webrtc-calls--p2p-file-transfers)
7. [Getting Started & Quick Setup](#-getting-started)
8. [Automated Security Verification Tests](#-test-suite)

---

## 🌟 Highlights

- **Instant & Frictionless Entry**: No accounts, no email, no phone numbers, no tracking cookies. Simply pick a temporary display username.
- **Zero Database (Strictly In-Memory RAM)**: Rooms, active users, call states, and message buffers reside purely in volatile RAM. Restarting or terminating the server immediately wipes all temporary state.
- **True End-to-End Encryption (E2EE)**:
  - Browser-native **Web Crypto API (SubtleCrypto)** with authenticated **AES-256-GCM**.
  - Dual-engine fallback with **CryptoJS AES-256** for non-secure testing contexts.
  - The server acts solely as a blind transport router for ciphertext envelopes (`iv` + `ciphertext` + `authTag`).
  - Cryptographic sliding-window ring buffer for strict ciphertext replay attack protection.
- **Adversarial Threat Radar & Sentry Observability**:
  - Live security telemetry dashboard accessible via `/astravistababy` (or `Ctrl+Shift+A`).
  - **MITRE ATT&CK Framework Mapping** (Tactics & Techniques e.g., `TA0006 T1110.001`, `TA0040 T1499`).
  - Real-time **Incident Investigation Drawer** with Root Cause Analysis (RCA) and Safe Reproduction `curl` procedures.
  - Server log storage is **100% In-Memory AES-256-GCM Encrypted** (Zero cleartext IPs or payloads in server RAM).
  - One-click **Copy All Logs** or **Copy Individual Incident JSON** to clipboard.
- **10-Strike Deception Honeypot**:
  - Automatically diverts persistent brute-force intruders after 10 attempts into an isolated simulated troll room without exposing attempt counters.
- **P2P WebRTC Audio/Video & File Transfer**:
  - High-definition WebRTC audio/video mesh calls with active speaker pulse indicators.
  - Direct peer-to-peer chunked file transfer via WebRTC DataChannel (zero server bandwidth consumption).
- **Interactive Visual Slider Puzzle Captcha**:
  - Client-side canvas puzzle challenge with cryptographic HMAC-SHA-256 token verification for bot mitigation.

---

## 📂 Project Architecture

```plaintext
astra-chat/
├── package.json               # Root scripts (start, test, build, dev)
├── README.md                  # Comprehensive English documentation
├── test/
│   └── test-e2ee.js           # 25 automated end-to-end cryptographic and functional tests
├── server/
│   ├── package.json           # Server dependencies (Express, Socket.IO, CORS)
│   └── src/
│       ├── config.js          # Port, rate limits (5 msgs/3s), payload limits
│       ├── roomManager.js     # In-memory Room & Call state manager
│       └── server.js          # Express app, static file server & Socket.IO signaling
└── client/
    ├── package.json           # Client dependencies (React, Vite, Tailwind, Lucide)
    ├── vite.config.js         # Vite configuration with API & WebSocket proxy
    ├── tailwind.config.js     # Telegram color palette and dark theme
    ├── index.html             # HTML entry point (LTR, Inter & Vazirmatn fonts)
    └── src/
        ├── main.jsx           # React DOM root
        ├── App.jsx            # Application state orchestrator & Socket.IO routing
        ├── crypto/
        │   └── cryptoManager.js # AES-256-GCM, PBKDF2 passphrase derivation & key management
        ├── hooks/
        │   ├── useSocket.js   # Socket.IO connection & auto-reconnect hook
        │   └── useWebRTC.js   # WebRTC Mesh audio/video call manager & volume analyzer
        ├── utils/
        │   └── helpers.js     # Telegram colors, formatting, copy fallback, sound generator
        ├── webrtc/
        │   ├── webrtcConfig.js       # STUN servers & safe media device wrappers
        │   └── e2eeMediaTransform.js # Insertable streams media encryption wrapper
        └── components/
            ├── Sidebar.jsx            # Rooms sidebar (My Rooms, Explore, Search, System Monitor)
            ├── ChatArea.jsx           # Main chat, reply preview bar, emoji composer & headers
            ├── MessageBubble.jsx      # Message bubbles, sender labels, replies & copy button
            ├── CallModal.jsx          # Telegram-style group video/audio grid & floating pill
            ├── CallBanner.jsx         # Active call notification banner above chat
            ├── DeviceSettingsModal.jsx # Audio & video device selection modal
            ├── CreateRoomModal.jsx    # Room creation modal (Random key vs Passphrase)
            ├── JoinRoomKeyModal.jsx   # Passphrase/Key prompt modal
            ├── RoomMembersModal.jsx   # Members list, admin controls & invite link copy box
            ├── SystemMonitorModal.jsx # Live in-memory RAM & room stats monitor
            ├── UsernameModal.jsx      # Display username selection modal
            ├── EmojiPicker.jsx        # Categorized emoji selector
            └── Toast.jsx              # Status notifications
```

---

## 🔐 E2EE Architecture

```
[Sender Browser]                                   [Node.js Server]                             [Receiver Browser]
       |                                                  |                                              |
       | 1. Generate 256-bit AES-GCM Key                  |                                              |
       |    (Client RAM only)                             |                                              |
       | 2. Create invite URL: #room=...&key=...          |                                              |
       | ----------------- Shared out-of-band via URL Fragment (#) -----------------------------------> |
       |                                                  |                                              |
       | 3. Encrypt: JSON payload (text + replyTo)        |                                              |
       |    Payload -> AES-256-GCM -> { iv, ciphertext }   |                                              |
       |                                                  |                                              |
       | 4. send-message ({ roomId, iv, ciphertext })     |                                              |
       | -----------------------------------------------> |                                              |
       |                                                  | 5. Forward ciphertext envelope               |
       |                                                  | -------------------------------------------> |
       |                                                  |                                              |
       |                                                  |                                              | 6. Decrypt ciphertext
       |                                                  |                                              |    AES-256-GCM(key, iv)
       |                                                  |                                              | 7. Render message bubble
```

---

## 🚀 Getting Started

### 1. Requirements
- Node.js version 18.0.0 or higher.
- Modern browser (Chrome, Edge, Firefox, Brave, Safari).

### 2. Installation
Clone the repository and install root dependencies:
```bash
npm install
```

### 3. Build Client Assets
```bash
npm run build
```

### 4. Start the Application
```bash
npm start
```
By default, the server listens on **`http://localhost:3001`**.

---

## 🧪 Test Suite

Run the automated 25-point verification suite:
```bash
npm test
```
The test suite validates:
1. Server HTTP & WebSocket lifecycle.
2. Client-side WebCrypto 256-bit key generation.
3. Zero-Database memory purity (asserting server RAM never receives plaintext or keys).
4. Real-time message exchange and UTF-8/emoji integrity.
5. End-to-End encrypted **Reply** feature.
6. Anti-spam rate limiting (5 messages / 3s window).
7. WebRTC Mesh signaling (SDP Offer/Answer, ICE candidates).
8. Admin moderation (kick member).
9. Ephemeral garbage collection when room is vacated.
10. Server restart state purge.

---

## 🌐 Production Deployment

To deploy online:
1. **Secure Context Requirement**:
   - Modern browsers require HTTPS to enable camera/microphone (`navigator.mediaDevices`) and native clipboard operations (`navigator.clipboard`).
   - Use a reverse proxy like **Nginx** with Let's Encrypt SSL or **Cloudflare**.

2. **Sample Nginx Reverse Proxy Configuration**:
```nginx
server {
    server_name chat.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    listen 443 ssl http2;
    ssl_certificate /etc/letsencrypt/live/chat.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chat.yourdomain.com/privkey.pem;
}
```

---

## 📄 License
MIT License. Built for secure, private, and ephemeral communication.
