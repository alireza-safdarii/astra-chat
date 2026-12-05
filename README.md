<div align="center">

# 🛡️ Astra Chat • آسترا چت

**Zero-Database Ephemeral End-to-End Encrypted Web Messenger • پیام‌رسان وب رمزنگاری‌شده سرتاسری بدون دیتابیس**

[![Live App](https://img.shields.io/badge/Live_App-chat.alirezasafdari.ir-10b981?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chat.alirezasafdari.ir/)
[![Direct Chat](https://img.shields.io/badge/Open_Chat-%23chat-6366f1?style=for-the-badge&logo=rocket&logoColor=white)](https://chat.alirezasafdari.ir/#chat)
[![E2EE Crypto](https://img.shields.io/badge/Crypto-AES--256--GCM_%7C_X25519_%7C_ChaCha20-059669?style=for-the-badge&logo=letsencrypt&logoColor=white)](#)
[![WebRTC P2P](https://img.shields.io/badge/WebRTC_P2P-HD_Calls_%26_1GB_Files-3b82f6?style=for-the-badge&logo=webrtc&logoColor=white)](#)
[![Zero Database](https://img.shields.io/badge/Architecture-Zero--Database_%7C_In--RAM-64748b?style=for-the-badge&logo=cloudflareworkers&logoColor=white)](#)
[![PWA Ready](https://img.shields.io/badge/PWA_Ready-Offline_QR_%26_Installable-8b5cf6?style=for-the-badge&logo=pwa&logoColor=white)](#)

**[🇮🇷 نسخه فارسی (Persian)](#persian-docs)** &nbsp;|&nbsp; **[🇬🇧 English Documentation](#english-docs)**

</div>

---

<a id="persian-docs"></a>
<div dir="rtl">

## 🛡️ آسترا چت (مستندات فارسی)

**Astra Chat** یک پیام‌رسان تحت وب متن‌باز، رایگان و **کاملاً بدون دیتابیس (Zero-Database)** است که با تمرکز بر حداکثر حریم خصوصی ساخته شده است. تمام کلیدها و پیام‌ها داخل مرورگر کاربر رمزنگاری می‌شوند، گفتگوها صرفاً در حافظه موقت (**RAM**) قرار می‌گیرند و با خروج آخرین عضو یا پس از **۳۰ دقیقه عدم فعالیت** به‌طور کامل پاک می‌شوند.

> 🚀 **آدرس نسخه آنلاین (بدون نیاز به نصب یا ثبت‌نام):**
> هم‌اکنون از طریق **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** یا لینک مستقیم چت **[https://chat.alirezasafdari.ir/#chat](https://chat.alirezasafdari.ir/#chat)** وارد شوید، یک نام موقت انتخاب کنید و گفتگوی رمزنگاری‌شده خود را آغاز کنید.

---

### 🧩 دیاگرام گرافیکی معماری رمزنگاری

```mermaid
flowchart LR
    A["مرورگر فرستنده"] -->|"1. رمزنگاری AES-256-GCM یا X25519 ECDH"| B["بسته رمزنگاری‌شده (حداکثر 64KB)"]
    B -->|"2. انتقال از طریق Socket.IO یا MQTT WSS"| C["رله کور بدون کلید (Blind Relay)"]
    C -->|"3. ارسال صرفاً متن رمز و IV"| D["مرورگر گیرنده"]
    D -->|"4. بررسی Replay IV و رمزگشایی در RAM"| E["نمایش Markdown، تصویر فشرده و منشن"]
    A -.->|"کلید اتاق داخل #hash یا QR آفلاین (بدون عبور از سرور)"| D
```

---

### ✨ ویژگی‌ها و امکانات کلیدی

* **🔐 رمزنگاری واقعی سرتاسری (`AES-256-GCM`):** تمام پیام‌ها، پاسخ‌ها و تصاویر درون مرورگر فرستنده با **Web Crypto API** (همراه با موتور پشتیبان `@noble/ciphers` برای سازگاری کامل روی همه مرورگرها) رمزنگاری می‌شوند و فقط متن رمز از شبکه عبور می‌کند.
* **🔑 تبادل کلید `X25519 ECDH` و شماره امنیت در چت خصوصی:** در گفتگوهای دونفره (Direct Messages)، هر نشست جفت‌کلید موقت **X25519** در RAM می‌سازد و کلید مشترک اختصاصی همراه با **Safety Number** متقارن محاسبه می‌شود.
* **🛡️ احراز هویت سرور و محافظت ضد Replay:** پشتیبانی از چالش **RSA-2048** و پین اثرانگشت (`TOFU Pinning`) در حالت سرور اختصاصی برای مقابله با حملات میانی (MITM)، به‌علاوه حافظه حلقه‌ای IV جهت جلوگیری از بازپخش پیام‌های تکراری.
* **🖼️ پیست مستقیم (`Ctrl+V`)، Drag-and-Drop و نمایشگر تصویر (Lightbox):** تصاویر را مستقیم داخل چت پیست یا رها کنید تا با حفظ سقف `64 KB` در مرورگر فشرده و به‌شکل رمزنگاری‌شده ارسال شوند (با فیلتر امنیتی ضد XSS و مسدودسازی لینک تصویر خارجی).
* **✍️ Markdown امن، Linkify، بلاک کد و منشن `@`:** نمایش لینک‌ها، **بولد**، *ایتالیک*، ~~خط‌خورده~~، کد خطی و چندخطی بدون `dangerouslySetInnerHTML`، همراه با پیشنهاد خودکار `@username` و جستجوی سریع متن پیام‌ها در RAM (`Ctrl+F`).
* **📱 تولید QR Code آفلاین و نصب به‌عنوان اپلیکیشن (PWA):** ساخت کد QR لینک‌های دعوت عمومی و یک‌بارمصرف کاملاً درون مرورگر با `qrcode` (بدون خروج کلید از مرورگر) و قابلیت نصب روی موبایل و دسکتاپ.
* **🎥 تماس صوتی و تصویری WebRTC همراه با رمزنگاری فریم `ChaCha20`:** تماس گروهی با نمایش گوینده فعال و رمزنگاری فریم‌های مدیا روی مرورگرهای پشتیبانی‌کننده (`Encoded Insertable Streams`).
* **📁 انتقال فایل مستقیم P2P تا ۱ گیگابایت:** ارسال فایل با حجم بالا مستقیماً میان مرورگرها از بستر **WebRTC DataChannel** (با قابلیت ارسال برای گروه یا گیرنده مشخص و دانلود یک‌بارمصرف) بدون اشغال فضا یا پهنای باند سرور.
* **⚡ ضداسپم و تایید هویت موقت:** محدودیت نرخ پیام (**۵ پیام در هر ۳ ثانیه**)، پازل تصویری کشیدنی / چالش Proof-of-Work و پاک‌سازی خودکار نشست پس از ۳۰ دقیقه بیکاری.

---

### 📊 مشخصات فنی و لایه‌های امنیتی

| بخش سیستم | فناوری / استاندارد | جزئیات امنیتی و محدودیت‌ها |
| :--- | :--- | :--- |
| **رمزنگاری پیام‌ها** | `AES-256-GCM` + `12-byte CSPRNG IV` | کلید فقط در RAM مرورگر نگهداری می‌شود (بدون `localStorage`) |
| **چت خصوصی (DM)** | `X25519 ECDH` + `SHA-256 KDF` | کلید مشترک اختصاصی + `Safety Number` متقارن |
| **تماس صوتی/تصویری** | `WebRTC Mesh` + `ChaCha20` | رمزنگاری فریم‌های صوتی و تصویری در سمت کلاینت |
| **اتاق‌های رمزدار** | `PBKDF2-HMAC-SHA256` (`100,000` دور) | استخراج کلید از گذرواژه داخل مرورگر |
| **پاک‌سازی خودکار** | تایمر ۳۰ دقیقه‌ای عدم فعالیت | حذف کلیدها و نشست در کلاینت و رله هنگام بیکاری یا خروج |
| **ضداسپم و سقف بسته** | `5 Messages / 3 Seconds` · `Max 64 KB` | حداکثر `2,000` کاراکتر متن و تا `3` تصویر فشرده در هر پیام |
| **انتقال فایل P2P** | `WebRTC DataChannel` | انتقال مستقیم تا **۱ گیگابایت** بدون ذخیره در سرور |

---

### 📡 مقایسه دو حالت اتصال (Dual-Mode Transport)

| ویژگی | حالت Serverless Edge (نسخه آنلاین) | حالت سرور اختصاصی (Self-Hosted Node.js) |
| :--- | :--- | :--- |
| **پروتکل انتقال** | `MQTT 3.1.1 over WSS` (EMQX, HiveMQ, Mosquitto) | `Express` + `Socket.IO` |
| **محیط اجرا** | [chat.alirezasafdari.ir](https://chat.alirezasafdari.ir/) / Cloudflare Workers / GitHub Pages | `http://localhost:3001` یا VPS شخصی |
| **تایید ضدربات** | چالش `Proof-of-Work` سمت کلاینت | پازل تصویری با امضای `HMAC-SHA-256` |
| **امنیت انتقال** | رله غیرمتمرکز کاملاً کور نسبت به کلیدها | چالش `RSA-2048` + `TOFU Pinning` |

---

### 📖 راهنمای گام‌به‌گام استفاده

1. **ورود فوری بدون ثبت‌نام:** وارد **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** شوید و روی **Open Astra Chat** کلیک کنید؛ یک نام موقت (`۳` تا `۲۰` کاراکتر) انتخاب کرده و تایید امنیتی را انجام دهید.
2. **ساخت اتاق یا شروع چت خصوصی:** از دکمه **Create New Room** یک اتاق عمومی (`Public`)، خصوصی با لینک دعوت **یک‌بارمصرف** (`Private`) یا رمزدار (`Passphrase`) بسازید و لینک یا **QR Code آفلاین** آن را برای مخاطب بفرستید.
3. **ارسال پیام، تصویر، فایل و تماس:** متن با **Markdown**، کد و منشن `@username` بفرستید؛ عکس را مستقیم پیست (`Ctrl+V`) یا Drag & Drop کنید؛ برای فایل تا **۱ گیگابایت** از گیره کاغذ (`Paperclip`) جهت انتقال مستقیم P2P استفاده کنید و از آیکون تلفن تماس WebRTC بگیرید.

---

### 🛠️ راه‌اندازی شخصی (Self-Hosted) و اجرای تست‌ها

```bash
# ۱. دریافت سورس از مخزن
git clone https://github.com/alireza-safdarii/astra-chat.git
cd astra-chat

# ۲. نصب وابستگی‌های کلاینت و سرور
npm run install:all

# ۳. بیلد نسخه نهایی کلاینت
npm run build

# ۴. اجرای سرور روی http://localhost:3001
npm start
```

```bash
# اجرای محیط توسعه (در دو ترمینال مجزا)
npm run dev:server
npm run dev:client

# اجرای تست کدک MQTT
node test/test-mqtt-parser.js

# دیپلوی نسخه استاتیک روی Cloudflare Workers
npx wrangler deploy
```

---

### ❓ سوالات متداول (FAQ)

**آیا پیام‌ها، کلیدها یا فایل‌ها جایی ذخیره می‌شوند؟**
خیر؛ هیچ دیتابیس یا ذخیره‌سازی دیسکی وجود ندارد. تمام وضعیت در RAM است، کلیدهای اتاق داخل `#fragment` باقی می‌مانند و با خروج اعضا یا گذشت ۳۰ دقیقه عدم فعالیت پاک می‌شوند.

**چطور لینک دعوت یک‌بارمصرف در گروه‌های خصوصی عمل می‌کند؟**
هر لینک دعوت خصوصی تنها برای ورود یک کاربر معتبر است و پس از استفاده باطل می‌شود؛ مدیر گروه همچنین می‌تواند لینک‌های استفاده‌نشده را دستی ابطال (`Revoke`) کند.

**آیا بدون سرور Node.js هم کار می‌کند؟**
بله؛ نسخه آنلاین روی **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** به‌طور کامل روی بستر استاتیک با سیگنالینگ `Serverless MQTT over WSS` اجرا می‌شود و تمام رمزنگاری‌ها درون مرورگر کاربر انجام می‌گردد.

</div>

---

<a id="english-docs"></a>
<div dir="ltr">

## 🌍 Astra Chat (English Documentation)

**Astra Chat** is an open-source, **zero-database, in-RAM ephemeral E2EE web messenger** engineered for privacy-first communication. Encryption keys and plaintext never leave the user's browser, room state resides strictly in volatile memory, and inactive sessions automatically wipe after **30 minutes**.

> 🚀 **Live Web App (No account, phone number, or install required):**
> Open **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** or jump directly to **[https://chat.alirezasafdari.ir/#chat](https://chat.alirezasafdari.ir/#chat)**, pick a temporary display name, and start chatting end-to-end encrypted in seconds.

---

### 🧩 Cryptographic Flow Diagram

```mermaid
flowchart LR
    A["Sender Browser"] -->|"1. Encrypt with AES-256-GCM or X25519 ECDH"| B["Ciphertext Envelope (Max 64KB)"]
    B -->|"2. Relay via Socket.IO or MQTT WSS"| C["Blind Zero-Knowledge Relay"]
    C -->|"3. Forward ciphertext and IV only"| D["Receiver Browser"]
    D -->|"4. Replay check (IV) and decrypt in RAM"| E["Render Markdown, Inline Images & Mentions"]
    A -.->|"Room key inside URL #hash or local QR (never hits relay)"| D
```

---

### ✨ Key Features

* **🔐 Multi-Layer End-to-End Encryption (`AES-256-GCM`):** Encrypts messages, replies, and inline images locally using native **Web Crypto API** with an automatic `@noble/ciphers` fallback for full cross-browser compatibility.
* **🔑 Ephemeral `X25519 ECDH` & Safety Numbers for DMs:** Generates volatile RAM-only **X25519** session keypairs and derives per-pair shared keys alongside symmetric **Safety Numbers** for 1-on-1 private verification.
* **🛡️ Server Identity Proof & Replay Guard:** Supports challenge-response **RSA-2048** server verification with RAM **TOFU pinning** in self-hosted mode against MITM key swaps, plus an in-memory sliding ring buffer of seen IVs to block ciphertext replay attacks.
* **🖼️ Direct Image Paste (`Ctrl+V`), Drag-and-Drop & Lightbox:** Compress raster images (`png`, `jpeg`, `webp`, `gif`) client-side to fit safely within the `64 KB` encrypted envelope cap while blocking SVG XSS and remote image IP leaks.
* **✍️ XSS-Safe Markdown, Linkify, Code Blocks & `@mentions`:** Pure React AST rendering (`zero dangerouslySetInnerHTML`), `@username` autocomplete with keyboard navigation, and pure in-RAM decrypted chat search (`Ctrl+F` / `Cmd+F`).
* **📱 Offline Local Invite QR Codes & Installable PWA:** Renders invite QR codes completely client-side via `qrcode` (keeping `#fragment` keys strictly out of external APIs) and installs cleanly as a Progressive Web App.
* **🎥 WebRTC Mesh Voice/Video Calls with `ChaCha20` Frame E2EE:** Multi-participant audio/video calling with active speaker detection and optional `chacha20` media frame encryption over Encoded Insertable Streams.
* **📁 Direct WebRTC P2P File Sharing (Up to 1 GB):** Transfers files peer-to-peer over WebRTC DataChannels with room-wide, targeted, or single-use delivery and zero server storage or relay bandwidth.
* **⚡ Anti-Spam & Bot Mitigation:** Enforces sliding-window rate limits (**5 messages / 3 seconds**), puzzle/Proof-of-Work verification, and automatic 30-minute idle RAM cleanup.

---

### 📊 Security & Cryptographic Specifications

| Layer | Technology / Algorithm | Scope & Enforcement |
| :--- | :--- | :--- |
| **Room Messaging** | `AES-256-GCM` + `12-byte CSPRNG IV` | Browser RAM only (never persisted to `localStorage`) |
| **Direct Messages (DM)** | `X25519 ECDH` + `SHA-256 KDF` | Per-pair shared secret + symmetric `Safety Number` |
| **Voice / Video Calls** | `WebRTC Mesh` + `ChaCha20` | Client-side frame payload encryption |
| **Passphrase Rooms** | `PBKDF2-HMAC-SHA256` (`100,000` rounds) | Passphrase key derivation in client browser |
| **Idle Purge** | `30-Minute Inactivity Timeout` | Clears keys and session state in browser RAM & relay |
| **Rate & Payload Caps** | `5 msgs / 3s` · `Max 64 KB` · `2,000 chars` | Up to `3` inline compressed images per message |
| **P2P File Transfer** | `WebRTC DataChannel` | Direct browser-to-browser transfer up to **1 GB** |

---

### 📡 Dual-Mode Transport Comparison

| Capability | Serverless Edge Mode (Live App) | Self-Hosted Node.js Mode |
| :--- | :--- | :--- |
| **Signaling Transport** | `MQTT 3.1.1 over WSS` (`EMQX`, `HiveMQ`, `Mosquitto`) | `Express` + `Socket.IO` |
| **Deployment Target** | [chat.alirezasafdari.ir](https://chat.alirezasafdari.ir/) / Cloudflare Workers / GitHub Pages | `http://localhost:3001` or private VPS |
| **Anti-Bot Verification** | Client-side `Proof-of-Work` challenge | `HMAC-SHA-256` visual slider puzzle |
| **Transport Verification** | Zero-knowledge decentralized relay | Ephemeral `RSA-2048` challenge + `TOFU Pinning` |

---

### 📖 Step-by-Step Usage Guide

1. **Instant Ephemeral Entry:** Visit **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)**, click **Open Astra Chat**, pick a temporary username (`3–20` characters), and complete the verification check.
2. **Create Rooms or Direct Chats:** Click **Create New Room** to spin up a discoverable **Public** room, a hidden **Private** room with **single-use invite tokens**, or a **Passphrase** room, then share the `#fragment` invite URL or local offline **QR Code**.
3. **Rich Chat, Media & Calls:** Format messages with Markdown/code/mentions, search locally with `Ctrl+F`, paste or drop images inline, use the paperclip button for **1 GB direct P2P files**, or launch an E2EE WebRTC group call from the room header.

---

### 🛠️ Self-Hosted Setup & Tests

```bash
# 1. Clone the repository
git clone https://github.com/alireza-safdarii/astra-chat.git
cd astra-chat

# 2. Install client and server dependencies
npm run install:all

# 3. Build client production bundle
npm run build

# 4. Start Express + Socket.IO server on http://localhost:3001
npm start
```

```bash
# Development mode (run in two terminals)
npm run dev:server
npm run dev:client

# Run MQTT packet codec unit tests
node test/test-mqtt-parser.js

# Deploy static edge bundle via Cloudflare Workers
npx wrangler deploy
```

---

### ❓ Frequently Asked Questions (FAQ)

**Are messages, encryption keys, IP addresses, or files stored on disk?**
No. There is zero database and zero disk logging. Room keys stay inside client RAM and `#fragment` URLs, and inactive sessions automatically wipe after 30 minutes or when members leave.

**How do single-use invites protect private rooms?**
In private rooms, every generated invite link works for one recipient only and can be audited or revoked immediately by the room creator.

**Does Astra Chat work without running a Node.js backend?**
Yes. Static deployments such as **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** automatically switch to `Serverless MQTT over WSS` while performing all encryption, QR generation, and WebRTC P2P transfers inside the browser.

---

### 🤝 Contributing & License

Pull requests, issue reports, and security audits are welcome. If you find Astra Chat useful, please give the repository a **Star ⭐**.

📄 Licensed under the **MIT License**.

</div>
