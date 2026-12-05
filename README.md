# Astra Chat

**Ephemeral, Zero-Database, End-to-End Encrypted Web Messenger, WebRTC Voice/Video & P2P File Sharing**

🌐 **Live Web App:** **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** · **[Open Chat Directly](https://chat.alirezasafdari.ir/#chat)** · 📦 **[Repository](https://github.com/alireza-safdarii/astra-chat)**

---

> **Zero accounts. Zero persistent database. Zero plaintext on servers.**
> Astra Chat runs completely in volatile RAM—encrypting messages, inline images, and WebRTC calls inside your browser before anything touches the network, and automatically wiping inactive sessions after 30 minutes.

---

## Table of Contents

- [Live Deployment](#live-deployment)
- [Key Features and Security](#key-features-and-security)
- [Cryptographic Architecture](#cryptographic-architecture)
- [Dual-Mode Transport](#dual-mode-transport)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Cloudflare Workers and Static Edge Deployment](#cloudflare-workers-and-static-edge-deployment)
- [Verification and Security Tests](#verification-and-security-tests)
- [Production and Reverse Proxy Notes](#production-and-reverse-proxy-notes)
- [License](#license)

---

## Live Deployment

Visit **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** in any modern desktop or mobile browser (installable as a **PWA**):

- **Instant Ephemeral Identity:** Pick a display username (`3–20` chars) and complete the local anti-bot verification—no email, phone number, or account registration required.
- **Zero-Server Edge Mode:** Hosted as a static Single-Page Application on **Cloudflare Workers** (`chat.alirezasafdari.ir`), communicating over **MQTT 3.1.1 over Secure WebSockets (WSS)** with client-side E2EE payloads.
- **Self-Host Ready:** Run the included Node.js (`Express` + `Socket.IO`) server on your own VPS, Docker host, or LAN for private infrastructure deployments.

---

## Key Features and Security

### 🔐 Privacy & Ephemeral State
- **Zero-Database Volatile Memory:** No PostgreSQL, MongoDB, SQLite, or disk logs. All server state lives strictly in RAM and vanishes on restart or when the last member leaves a group.
- **30-Minute Inactivity Purge:** Idle user sessions and keys (`INACTIVITY_TIMEOUT_MS`) are automatically wiped across server RAM, MQTT presence, and client memory (`clearAllRoomKeys()`).
- **URL Fragment (`#hash`) Secret Sharing:** Room encryption keys stay strictly inside the URL fragment (`#room=...&key=...`), which RFC 3986 ensures browsers never transmit to servers or HTTP logs.
- **Local Offline QR Invites:** Generates scannable QR codes entirely inside the browser using `qrcode`—zero external QR API calls that could leak secret keys.

### 💬 Rich Messaging & Media
- **Inline E2EE Image Paste & Drag-Drop:** Paste (`Ctrl+V`) or drag-drop raster images (`png`, `jpeg`, `webp`, `gif`) directly into chat; client-side canvas compression fits up to 3 images safely within the `64 KB` encrypted envelope cap while blocking SVG XSS and remote tracking URLs. Includes a full-screen **Image Lightbox** viewer.
- **XSS-Safe Rich Formatting:** Renders links (Linkify), **bold**, *italic*, ~~strikethrough~~, inline `code`, multi-line fenced code blocks, and blockquotes through pure React AST nodes (`markdownRenderer.jsx`) with zero `dangerouslySetInnerHTML` and strict URL protocol filtering.
- **`@mention` Autocomplete & Search:** Type `@` for interactive member suggestions with keyboard navigation, highlighted mentions, and pure in-RAM message search (`Ctrl+F` / `Cmd+F`).
- **One-Time & Public Room Invites:** Create public discoverable rooms, passphrase-protected rooms (`PBKDF2-SHA256`), private rooms with **single-use invite tokens** and revocation audit logs, or 1-on-1 Direct Messages.

### 🎥 WebRTC Calls & 1 GB P2P File Transfers
- **Mesh Audio & Video Calls:** Multi-participant WebRTC voice/video calls with active speaker detection, device selection, and optional **ChaCha20** per-frame E2EE via WebRTC Encoded Insertable Streams (`e2eeMediaTransform.js`).
- **Direct WebRTC DataChannel File Sharing (Up to 1 GB):** Transfers arbitrary files directly peer-to-peer between browsers with zero server disk or relay bandwidth storage.

### 🛡️ Active Defense & Sentry Observability
- **Anti-Spam & Size Guards:** Enforces a sliding-window rate limit (**5 messages / 3 seconds**), max `2,000` characters per message, and a strict **64 KB** ciphertext envelope ceiling on both Socket.IO and MQTT transports.
- **Anti-Bot Verification:** Interactive canvas slider jigsaw verification (Express mode with HMAC token verification) and client-side **Proof-of-Work** challenge (`ProofOfWorkCaptcha.jsx`) for Serverless Edge mode.
- **Adversarial Threat Radar (`/astravistababy` / `#astravistababy`):** Protected admin telemetry portal featuring **AES-256-GCM encrypted in-RAM logs**, **MITRE ATT&CK** incident correlation, and a **10-strike deception honeypot** against brute-force attempts.

---

## Cryptographic Architecture

| Layer | Algorithm / Mechanism | Scope |
| :--- | :--- | :--- |
| **Room Message Encryption** | `AES-256-GCM` (`SubtleCrypto` primary + `@noble/ciphers` universal fallback) with 12-byte CSPRNG IV | All group & room messages |
| **Passphrase Rooms** | `PBKDF2-HMAC-SHA256` (`100,000` iterations) | Password-derived rooms |
| **Direct Messages (DM)** | Ephemeral RAM **X25519 ECDH** + domain-separated `SHA-256` KDF + symmetric **Safety Numbers** | 1-on-1 private chats |
| **WebRTC Media Frames** | **ChaCha20** frame payload encryption (`@noble/ciphers`, 12-byte nonce + frame trailer) | Supported Chromium WebRTC calls |
| **Server Identity Proof** | Ephemeral RAM **RSA-2048** (`RSASSA-PKCS1-v1_5` / `SHA-256`) challenge-response + **TOFU Pinning** | Socket.IO transport anti-MITM |
| **Replay Protection** | In-memory sliding ring buffer (`seenMessageIVs`, up to 1,000 recent IVs) | All incoming encrypted messages |

```text
[Sender Browser]                             [Blind Relay (Express / MQTT)]                      [Receiver Browser]
       |                                                    |                                           |
       | 1. Generate Room AES-256-GCM key or                |                                           |
       |    derive X25519 ECDH shared key in RAM            |                                           |
       | 2. Share invite URL #room=...&key=... locally      |                                           |
       | ---------------- Out-of-band (never hits HTTP/WSS logs) -------------------------------------> |
       |                                                    |                                           |
       | 3. Encrypt JSON ({ text, replyTo, images })        |                                           |
       |    -> { iv, ciphertext, ecdhPubKeys }              |                                           |
       | -------------------------------------------------> | 4. Forward ciphertext (< 64 KB)           |
       |                                                    | ----------------------------------------> |
       |                                                    |                                           | 5. Replay check (IV)
       |                                                    |                                           |    Decrypt & AST render
```

---

## Dual-Mode Transport

Astra Chat automatically adapts between two signaling backends (`client/src/hooks/useSocket.js`):

1. **Self-Hosted Express + Socket.IO Mode:** When a backend responds with JSON on `/api/health`, clients authenticate server identity via ephemeral RSA-2048 challenge-response and signal over Socket.IO.
2. **Serverless Edge Mode (MQTT over WSS):** On static hosts (`chat.alirezasafdari.ir`, `*.workers.dev`, `*.pages.dev`, `*.github.io`, or whenever `/api/health` is absent), clients switch automatically to `ServerlessSignalingTransport` (`client/src/network/serverlessTransport.js`) using public WSS MQTT brokers (`EMQX`, `HiveMQ`, `Mosquitto`) with end-to-end encrypted payloads and Last-Will cleanup.

---

## Project Structure

```plaintext
astra-chat/
├── package.json                        # Root build, install:all, start, dev & test scripts
├── wrangler.jsonc                      # Cloudflare Workers Static Assets & SPA routing config
├── README.md                           # Project documentation
├── .github/workflows/deploy.yml        # GitHub Actions static build & deploy workflow
├── server/
│   ├── package.json                    # Express & Socket.IO backend dependencies
│   └── src/
│       ├── config.js                   # Server ports, 64 KB limit, 5 msgs/3s & 30-min idle config
│       ├── roomManager.js              # In-memory rooms, ECDH keys, single-use invites & ring buffers
│       ├── adminAuth.js                # PBKDF2-SHA-512 auth & 10-strike deception honeypot
│       ├── puzzleCaptcha.js            # HMAC-signed jigsaw captcha generator & verifier
│       └── server.js                   # Express static/API routes, RSA-2048 challenge & Socket.IO server
├── client/
│   ├── package.json                    # React, Vite, Tailwind, @noble/*, qrcode & socket.io-client
│   ├── vite.config.js                  # Chunk-splitting Vite build & dev API/WS proxy
│   ├── index.html                      # PWA metadata & non-blocking font loading
│   ├── public/                         # PWA assets (manifest.webmanifest, sw.js, icon-192/512, svg)
│   └── src/
│       ├── main.jsx                    # Router (Landing vs #chat lazy load), SW registration & boot cleanup
│       ├── App.jsx                     # Core E2EE state orchestrator, DM ECDH, replay guard & calls
│       ├── crypto/cryptoManager.js     # AES-256-GCM, PBKDF2, X25519 ECDH, ChaCha20 KDF & RSA TOFU
│       ├── hooks/
│       │   ├── useSocket.js            # Auto-detecting Socket.IO <-> Serverless MQTT signaling hook
│       │   ├── useWebRTC.js            # WebRTC audio/video mesh & optional media frame E2EE
│       │   └── useP2PFileTransfer.js   # Direct WebRTC DataChannel file transfer (up to 1 GB)
│       ├── network/serverlessTransport.js # Pure-JS MQTT 3.1.1 over WSS signaling transport
│       ├── webrtc/
│       │   ├── webrtcConfig.js         # ICE/STUN servers & safe media device wrappers
│       │   └── e2eeMediaTransform.js   # ChaCha20 per-frame WebRTC Insertable Streams transform
│       ├── utils/
│       │   ├── helpers.js              # Edge host detection, error borders, colors, clipboard & audio
│       │   ├── imageHelper.js          # Canvas E2EE compression & raster-only XSS/IP-leak validator
│       │   ├── markdownRenderer.jsx    # Zero-innerHTML React AST markdown, linkify, code & mentions
│       │   └── puzzleEngine.js         # Client jigsaw puzzle canvas engine
│       └── components/                 # ChatArea, Sidebar, MessageBubble, ImageLightboxModal, QrCodeBox,
│                                       # CallModal, ChatSettingsModal, InviteManagerModal, LandingPage,
│                                       # AdminDashboardModal, ProofOfWorkCaptcha, PuzzleCaptcha, etc.
└── test/
    ├── test-adversarial-security.js    # AES-GCM bit-flip, CSPRNG, PBKDF2, honeypot & header tests
    ├── test-mqtt-parser.js             # Serverless MQTT packet codec unit tests
    ├── test-e2ee.js                    # Legacy Express/Socket.IO E2EE integration test
    ├── test-dm-delivery.js             # Direct Message routing & delivery tests
    ├── test-invite-link.js             # Single-use invite lifecycle tests
    ├── test-multicast-and-singleuse.js # P2P transfer scoping & single-use tests
    ├── test-p2p-file-transfer.js       # WebRTC DataChannel signaling & metadata tests
    ├── test-webrtc-datachannel.js      # P2P DataChannel transfer flow tests
    ├── test-streaming-relay.js         # Relay & streaming resilience tests
    ├── test-independent-download.js    # Independent recipient download tests
    └── test-puzzle-captcha.js          # Captcha generation & HMAC verification tests
```

---

## Getting Started

### 1. Prerequisites
- **Node.js 20+** (recommended; Node 18+ minimum)
- A modern browser (`Chrome`, `Edge`, `Firefox`, `Brave`, or `Safari`)

### 2. Clone & Install Dependencies
```bash
git clone https://github.com/alireza-safdarii/astra-chat.git
cd astra-chat
npm run install:all
```

### 3. Build the Client & Run Production Server
```bash
npm run build
npm start
```
The Express + Socket.IO server starts on **`http://localhost:3001`** (`PORT` and `HOST` can be overridden via environment variables or `server/.env`).

### 4. Local Development Mode (Hot Reload)
Run the backend and Vite client dev server in separate terminals:
```bash
npm run dev:server
npm run dev:client
```
Vite serves the frontend on `http://localhost:5173` and proxies `/api` and `/socket.io` cleanly to `http://localhost:3001`.

---

## Cloudflare Workers and Static Edge Deployment

This repository includes [wrangler.jsonc](./wrangler.jsonc) pre-configured for **Cloudflare Workers with Static Assets** (`Single-Page Application` routing):

- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`
- **Assets directory:** `./client/dist` (`not_found_handling: "single-page-application"`)

Because `client/vite.config.js` uses relative paths (`base: './'`) and code-splits chunks (`manualChunks`), the exact same static build deploys cleanly to **Cloudflare Workers**, **Cloudflare Pages**, or **GitHub Pages** (`.github/workflows/deploy.yml`).

---

## Verification and Security Tests

Run the core unit and adversarial security test suites (build the client first so server SPA checks validate `client/dist/index.html`):

```bash
npm run build
node test/test-mqtt-parser.js
node test/test-adversarial-security.js
```

What these suites validate:
- **Adversarial & Crypto (`test-adversarial-security.js`):** AES-256-GCM auth tag bit-flip rejection, 1,000-sample CSPRNG IV uniqueness, replay detection, `PBKDF2-SHA-512` (`310,000` rounds), 10-strike deception honeypot diversion, OWASP security headers, and protected `/astravistababy` telemetry routes.
- **Serverless MQTT Codec (`test-mqtt-parser.js`):** MQTT `CONNECT`, `PUBLISH`, and `SUBSCRIBE` packet serialization/parsing used by browser WSS signaling.
- **Additional Subsystem Suites:** Individual integration scripts in `test/` cover DM delivery, single-use invite links, puzzle captcha verification, and WebRTC P2P file transfer signaling.

---

## Production and Reverse Proxy Notes

- **HTTPS Required for Full Capabilities:** Browsers require a Secure Context (`https://` or `localhost`) for WebRTC camera/microphone access, `SubtleCrypto`, PWA Service Workers, and modern Clipboard APIs.
- **Self-Hosted Reverse Proxy (Nginx):** Make sure WebSocket upgrade headers are forwarded for `/socket.io`:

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

## License

**MIT License** — Built for ephemeral, zero-database, end-to-end encrypted communication.
