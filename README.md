<div dir="rtl">

# 🛡️ آسترا چت (Astra Chat)

**پیام‌رسان وب رمزنگاری‌شده سرتاسری (End-to-End Encrypted) بدون دیتابیس، همراه با تماس صوتی/تصویری WebRTC، انتقال فایل مستقیم P2P و رادار امنیتی زنده**

[![Live App](https://img.shields.io/badge/Live_App-chat.alirezasafdari.ir-10b981?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chat.alirezasafdari.ir/)
[![Direct Chat](https://img.shields.io/badge/Open_Chat-%23chat-6366f1?style=for-the-badge&logo=rocket&logoColor=white)](https://chat.alirezasafdari.ir/#chat)
[![E2EE Crypto](https://img.shields.io/badge/Crypto-AES--256--GCM_%7C_X25519_%7C_ChaCha20-059669?style=for-the-badge&logo=letsencrypt&logoColor=white)](#)
[![WebRTC P2P](https://img.shields.io/badge/WebRTC_P2P-HD_Calls_%26_1GB_Files-3b82f6?style=for-the-badge&logo=webrtc&logoColor=white)](#)
[![Zero Database](https://img.shields.io/badge/Architecture-Zero--Database_%7C_In--RAM-64748b?style=for-the-badge&logo=cloudflareworkers&logoColor=white)](#)
[![PWA Ready](https://img.shields.io/badge/PWA_Ready-Offline_QR_%26_Installable-8b5cf6?style=for-the-badge&logo=pwa&logoColor=white)](#)

**Astra Chat** یک پیام‌رسان تحت وب متن‌باز، رایگان و **کاملاً بدون دیتابیس (Zero-Database)** است که با تمرکز بر حداکثر حریم خصوصی و امنیت طراحی شده است. تمام کلیدها و پیام‌ها داخل مرورگر کاربر رمزنگاری می‌شوند، گفتگوها فقط در حافظه موقت (**RAM**) نگهداری می‌شوند و با خروج اعضا یا پس از **۳۰ دقیقه عدم فعالیت** به‌طور خودکار پاک می‌گردند.

> 🚀 **ورود فوری بدون ثبت‌نام یا شماره تلفن:** همین الان از طریق **[chat.alirezasafdari.ir](https://chat.alirezasafdari.ir/)** وارد شوید، یک نام نمایشی انتخاب کنید و لینک دعوت امن (همراه با کلید در `#hash` یا کد QR آفلاین) را با مخاطبان خود به اشتراک بگذارید.

---

## 📸 پیش‌نمایش محیط برنامه

| صفحه فرود (Landing Page) | ورود آنی و پازل امنیتی (Identity & Security) |
| :---: | :---: |
| ![صفحه فرود آسترا چت](./screenshots/landing.png) | ![احراز هویت موقت و پازل امنیتی](./screenshots/identity-security.png) |

| پرتال امنیتی و رادار تهدیدات (Sentry Threat Radar) |
| :---: |
| ![رادار تهدیدات و هانی‌پات](./screenshots/sentry-portal.png) |

---

## 🧩 دیاگرام گرافیکی معماری رمزنگاری

```mermaid
flowchart LR
    A["مرورگر فرستنده"] -->|"1. رمزنگاری AES-256-GCM یا X25519 ECDH"| B["بسته رمزنگاری‌شده (حداکثر 64KB)"]
    B -->|"2. ارسال از طریق Socket.IO یا MQTT WSS"| C["رله کور (Zero-Knowledge Relay)"]
    C -->|"3. انتقال فقط متن رمز و IV"| D["مرورگر گیرنده"]
    D -->|"4. بررسی Replay IV و رمزگشایی در RAM"| E["نمایش Markdown، تصویر فشرده و منشن"]
    A -.->|"کلید اتاق داخل #hash یا QR آفلاین (بدون عبور از سرور)"| D
```

---

## ✨ ویژگی‌ها و امکانات کلیدی

* **🔐 رمزنگاری چندلایه واقعی (End-to-End Encryption):** تمام پیام‌ها، تصاویر و پاسخ‌ها پیش از خروج از مرورگر با **AES-256-GCM** (`Web Crypto API` + پشتیبان `@noble/ciphers` در محیط‌های غیرHTTPS) رمزنگاری می‌شوند و سرور یا بروکر هرگز به متن ساده یا کلیدها دسترسی ندارد.
* **🔑 تبادل کلید X25519 ECDH و شماره امنیت (Safety Number) در چت خصوصی:** در گفتگوهای دونفره (Direct Messages)، هر نشست جفت‌کلید موقت **X25519** در RAM تولید می‌کند و کلید مشترک اختصاصی همراه با **Safety Number** متقارن برای اطمینان از عدم شنود میانی محاسبه می‌شود.
* **🛡️ احراز هویت سرور با RSA-2048 و TOFU Pinning:** در حالت سرور اختصاصی، کلاینت از سرور امضای چالش‌محور **RSA-2048** دریافت کرده و اثرانگشت آن را در RAM پین می‌کند تا تغییر مشکوک کلید (حمله MITM) بلافاصله شناسایی شود؛ همچنین حافظه حلقه‌ای IV از حملات **Replay** جلوگیری می‌کند.
* **🖼️ پیست مستقیم (`Ctrl+V`)، Drag-and-Drop و نمایشگر تصویر (Lightbox):** تصاویر را مستقیماً در چت پیست یا رها کنید تا با حفظ سقف امنیتی ۶۴ کیلوبایت در مرورگر فشرده و به‌صورت رمزنگاری‌شده ارسال شوند (با فیلتر سخت‌گیرانه ضد SVG XSS و مسدودسازی لینک تصویر خارجی برای جلوگیری از نشت IP).
* **✍️ Markdown امن، Linkify، بلاک کد و منشن `@`:** رندر کامل لینک‌ها، کد خطی و چندخطی، متن بولد/ایتالیک و نقل‌قول بدون استفاده از `dangerouslySetInnerHTML`، همراه با لیست پیشنهاد خودکار `@username` و جستجوی سریع در پیام‌های رمزگشایی‌شده (`Ctrl+F`).
* **📱 تولید QR Code آفلاین و نصب به‌عنوان اپلیکیشن (PWA):** ساخت کد QR لینک‌های دعوت عمومی و یک‌بارمصرف تماماً داخل مرورگر با پکیج `qrcode` (بدون ارسال `#fragment` کلید به هیچ API بیرونی) و قابلیت نصب روی موبایل و دسکتاپ.
* **🎥 تماس صوتی/تصویری WebRTC همراه با رمزنگاری فریم ChaCha20:** تماس گروهی با نمایش گوینده فعال و رمزنگاری واقعی فریم‌های مدیا با `chacha20` روی مرورگرهای پشتیبانی‌کننده (`Encoded Insertable Streams`).
* **📁 انتقال فایل مستقیم P2P تا ۱ گیگابایت:** ارسال فایل با حجم بالا مستقیماً بین مرورگرها از بستر **WebRTC DataChannel** (پشتیبانی از حالت اتاق یا لینک یک‌بارمصرف) با مصرف صفر ترافیک و فضای دیسک روی سرور.
* **🚨 رادار تهدیدات، ضداسپم و هانی‌پات ۱۰مرحله‌ای (`/astravistababy`):** مجهز به محدودیت ضداسپم (**۵ پیام در هر ۳ ثانیه**)، پازل تصویری HMAC و چالش Proof-of-Work، ثبت لاگ‌های رمزنگاری‌شده با **AES-256-GCM** در RAM، نگاشت **MITRE ATT&CK** و هدایت مهاجمان Brute-Force پس از ۱۰ تلاش ناموفق به اتاق تله فریبنده (Honeypot).

---

## 📊 مشخصات فنی و لایه‌های امنیتی

| بخش سیستم | فناوری / استاندارد استفاده‌شده | محل اجرا و محدودیت امنیتی |
| :--- | :--- | :--- |
| **رمزنگاری پیام‌ها** | `AES-256-GCM` + `12-byte CSPRNG IV` | مرورگر کاربر (بدون ذخیره در `localStorage`) |
| **چت خصوصی (DM)** | `X25519 ECDH` + `SHA-256 KDF` + Safety Number | کلید خصوصی موقت فقط در RAM نشست |
| **تماس صوتی/تصویری** | `WebRTC Mesh` + `ChaCha20` Frame E2EE | رمزنگاری فریم در مرورگر و ارتباط P2P |
| **اتاق رمزدار** | `PBKDF2-HMAC-SHA256` (`100,000` دور) | مشتق‌سازی کلید در سمت کلاینت |
| **پاک‌سازی نشست بیکار** | `Inactivity Timer (30 Minutes)` | پاک‌سازی خودکار کلیدها در RAM کلاینت و سرور |
| **ضداسپم و سقف بسته** | `5 Messages / 3 Seconds` · `Max 64 KB` · `2000 Chars` | اعمال هم‌زمان در سرور و کلاینت Serverless |
| **انتقال فایل مستقیم** | `WebRTC DataChannel` | حداکثر **۱ گیگابایت** به‌صورت P2P مستقیم |
| **احراز هویت پرتال ادمین** | `PBKDF2-SHA-512` (`310,000` دور) + Honeypot | مسیر `/astravistababy` یا کلید `Ctrl+Shift+A` |

---

## 📡 مقایسه دو حالت اتصال (Dual-Mode Transport)

برنامه به‌صورت خودکار محیط اجرا را تشخیص می‌دهد و بهترین روش سیگنالینگ را انتخاب می‌کند:

| ویژگی | حالت Serverless Edge (پیش‌فرض آنلاین) | حالت سرور اختصاصی (Self-Hosted Node.js) |
| :--- | :--- | :--- |
| **بستر ارتباطی** | `MQTT 3.1.1 over WSS` (EMQX, HiveMQ, Mosquitto) | `Express` + `Socket.IO` |
| **آدرس نمونه** | [chat.alirezasafdari.ir](https://chat.alirezasafdari.ir/) / Cloudflare Workers / GitHub Pages | `http://localhost:3001` یا VPS شخصی |
| **کپچای ضدربات** | چالش Proof-of-Work سمت کلاینت | پازل اسلایدر گرافیکی با امضای `HMAC-SHA-256` |
| **تایید هویت سرور** | رله غیرمتمرکز بدون دسترسی به کلیدها | چالش `RSA-2048` + `TOFU Pinning` |

---

## 📖 راهنمای گام‌به‌گام استفاده از برنامه

### گام ۱: ورود با هویت موقت
1. وارد آدرس **[https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)** شوید و روی دکمه **«Open Astra Chat»** کلیک کنید.
2. یک نام کاربری دلخواه (`۳` تا `۲۰` کاراکتر) انتخاب کنید یا از **Random Name** کمک بگیرید، تایید امنیتی را کامل کنید و وارد محیط چت شوید.

### گام ۲: ساخت اتاق امن یا شروع گفتگوی خصوصی (DM)
1. از دکمه **«Create New Room»** اتاق بسازید:
   - **Public Room:** قابل مشاهده در تب `Explore` برای عضویت سریع.
   - **Private Room:** مخفی و محافظت‌شده با لینک دعوت **یک‌بارمصرف** (همراه با گزارش مصرف و امکان ابطال آنی لینک).
   - **Passphrase Protection:** تولید کلید اتاق بر پایه رمز عبور دلخواه با الگوریتم `PBKDF2`.
2. لینک دعوت یا **QR Code آفلاین** را از تب `Invite Links` در تنظیمات اتاق برای دوستانتان ارسال کنید. *(کلید رمزنگاری داخل `#fragment` قرار دارد و اصلاً به سرور ارسال نمی‌شود).*

### گام ۳: چت غنی، ارسال تصویر/فایل و تماس رمزنگاری‌شده
1. برای ارسال متن از **Markdown**، **بلاک کد** و منشن `@username` استفاده کنید؛ برای جستجو در پیام‌ها کلید `Ctrl+F` را بزنید.
2. عکس‌ها را با `Ctrl+V` پیست یا روی صفحه چت رها (Drag & Drop) کنید تا پیش‌نمایش و فشرده‌سازی خودکار E2EE انجام شود؛ برای فایل‌های حجیم تا **۱ گیگابایت** از آیکون گیره (`Paperclip`) جهت ارسال مستقیم P2P استفاده کنید.
3. با زدن آیکون تلفن در هدر اتاق، تماس صوتی/تصویری گروهی WebRTC را آغاز کنید.

---

## 🛠️ راه‌اندازی شخصی (Self-Hosted) و اجرای تست‌ها

اگر می‌خواهید سرور اختصاصی Express + Socket.IO را روی سیستم یا سرور لینوکسی خود بالا بیاورید:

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

<details>
<summary>🧪 اجرای تست‌های امنیتی و واحد + دستورهای توسعه (کلیک کنید)</summary>

```bash
# اجرای هم‌زمان توسعه (دو ترمینال جداگانه)
npm run dev:server
npm run dev:client

# اجرای تست‌های کدک MQTT و تست‌های ضدرخنه/امنیتی (پس از npm run build)
node test/test-mqtt-parser.js
node test/test-adversarial-security.js

# دیپلوی نسخه استاتیک روی Cloudflare Workers Static Assets
npx wrangler deploy
```

</details>

---

## ❓ سوالات متداول (FAQ)

**آیا پیام‌ها، آی‌پی‌ها یا فایل‌ها روی سرور ذخیره می‌شوند؟**
خیر؛ هیچ دیتابیس یا فایل لاگی روی دیسک وجود ندارد. تمام وضعیت اتاق‌ها در RAM نگهداری می‌شود، کلید رمزنگاری در سرور موجود نیست و با خروج آخرین عضو یا گذشت ۳۰ دقیقه عدم فعالیت همه چیز پاک می‌شود.

**اگر یک لینک دعوت یک‌بارمصرف لو برود چه می‌شود؟**
در گروه‌های خصوصی، هر لینک یک‌بارمصرف تنها برای ورود یک نفر معتبر است و بلافاصله با نام کاربری مصرف‌کننده ثبت می‌شود؛ مدیر اتاق هم هر زمان می‌تواند لینک‌های استفاده‌نشده را ابطال (Revoke) کند.

**آیا چت در محیط‌های استاتیک بدون سرور Node.js هم کار می‌کند؟**
بله؛ نسخه آنلاین روی [chat.alirezasafdari.ir](https://chat.alirezasafdari.ir/) به‌صورت خودکار در حالت Serverless MQTT over WSS اجرا می‌شود و تمام رمزنگاری‌ها مستقیماً داخل مرورگر انجام می‌گیرند.

</div>

---

## 🌍 English Summary (For International Developers & GitHub Search)

**Astra Chat** ([https://chat.alirezasafdari.ir/](https://chat.alirezasafdari.ir/)) is a **zero-database, in-RAM ephemeral E2EE web messenger** supporting **WebRTC Mesh audio/video calls**, **direct 1 GB P2P file transfers**, and **dual-mode signaling** (self-hosted Express/Socket.IO + zero-backend Serverless MQTT over WSS).

### Core Architecture & Security Highlights
- **End-to-End Encryption:** `AES-256-GCM` (`Web Crypto` + `@noble/ciphers` fallback), `PBKDF2-SHA-256` passphrase rooms, ephemeral **X25519 ECDH** + **Safety Numbers** for DMs, **ChaCha20** WebRTC frame encryption, ephemeral **RSA-2048** server challenge + RAM TOFU pinning, and CSPRNG IV replay protection.
- **Rich & Safe UI:** Inline E2EE compressed images (SVG XSS & remote image blocking) + Lightbox, pure React AST Markdown/Linkify/Code blocks (`zero dangerouslySetInnerHTML`), `@mention` autocomplete, in-RAM search (`Ctrl+F`), local offline QR invite codes, and installable PWA support.
- **Active Defense & Telemetry (`/astravistababy`):** AES-256-GCM encrypted in-RAM telemetry vault, **MITRE ATT&CK** incident correlation, 5 msgs / 3s anti-spam rate limiter, visual jigsaw / Proof-of-Work verification, and a 10-strike deception honeypot.

### Quick Start
```bash
git clone https://github.com/alireza-safdarii/astra-chat.git && cd astra-chat
npm run install:all && npm run build && npm start
```

---

## 🤝 مشارکت (Contributing)

پیشنهادها، گزارش باگ‌ها و Pull Requestهای شما برای ارتقای امنیت، سرعت و تجربه کاربری بسیار ارزشمند است. اگر این پروژه برایتان مفید بود، با دادن **ستاره (⭐ Star)** از آن حمایت کنید!

📄 منتشرشده تحت مجوز **MIT License**.
