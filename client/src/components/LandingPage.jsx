import React, { useEffect, useState } from 'react';
import './LandingPage.css';

const SETUP_COMMANDS = `git clone https://github.com/alireza-safdarii/astra-chat.git
cd astra-chat
npm install
npm run build
npm start`;

export default function LandingPage({ onEnterChat }) {
  const [copyLabel, setCopyLabel] = useState('Copy commands');
  const canCopy = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.writeText);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash === '#features' || hash === '#setup') {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }, []);

  const handleCopy = async () => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(SETUP_COMMANDS);
      setCopyLabel('Copied');
    } catch {
      setCopyLabel('Select commands to copy');
    }
  };

  const handleSectionScroll = (e, sectionId) => {
    e.preventDefault();
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
      if (window.location.hash !== `#${sectionId}`) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${sectionId}`);
      }
    }
  };

  return (
    <div className="astra-landing">
      <header className="top">
        <nav className="wrap" aria-label="Main navigation">
          <a
            className="brand"
            href="./"
            onClick={(e) => {
              e.preventDefault();
              window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span className="mark" aria-hidden="true">✦</span>
            Astra Chat
          </a>
          <div className="nav-links">
            <a href="#features" onClick={(e) => handleSectionScroll(e, 'features')}>Features</a>
            <a href="#setup" onClick={(e) => handleSectionScroll(e, 'setup')}>Self-host</a>
            <a className="button" href="https://github.com/alireza-safdarii/astra-chat">GitHub</a>
          </div>
        </nav>
      </header>

      <main>
        <section className="hero wrap">
          <div>
            <p className="label">Ephemeral web chat</p>
            <h1>
              Private conversations,<br />
              <span>here for now.</span>
            </h1>
            <p className="lede">
              Pick a display name, share a room invite, and talk in your browser. Astra Chat encrypts messages end to end and keeps room state in memory.
            </p>
            <div className="actions">
              <a
                className="button primary"
                href="#chat"
                onClick={(e) => {
                  e.preventDefault();
                  onEnterChat();
                }}
              >
                Open Astra Chat
              </a>
              <a
                className="button"
                href="#setup"
                onClick={(e) => handleSectionScroll(e, 'setup')}
              >
                Run it yourself
              </a>
            </div>
          </div>

          <figure className="preview">
            <figcaption>Example room</figcaption>
            <div className="chat">
              <div className="chat-head">
                <span className="room-icon" aria-hidden="true">#</span>
                <div>
                  <div className="room">Weekend plans</div>
                  <div className="meta">2 participants</div>
                </div>
              </div>
              <div className="messages">
                <p className="msg">
                  <small>Mira</small>Still up for the night hike?
                </p>
                <p className="msg mine">
                  <small>You</small>Absolutely. I’ll send the route.
                </p>
                <p className="msg">
                  <small>Mira</small>Great, see you at the trailhead.
                </p>
              </div>
              <div className="chat-foot">End-to-end encrypted messages</div>
            </div>
          </figure>
        </section>

        <div className="band">
          <div className="wrap facts">
            <span>No account required</span>
            <span>AES-256-GCM messaging</span>
            <span>In-memory rooms</span>
          </div>
        </div>

        <section className="section wrap" id="features">
          <h2>Inside Astra Chat</h2>
          <div className="features">
            <article className="feature">
              <span className="glyph" aria-hidden="true">◇</span>
              <h3>Browser-side encryption</h3>
              <p>Messages are encrypted in the sender’s browser. The server relays ciphertext for the recipient’s browser to decrypt.</p>
            </article>
            <article className="feature">
              <span className="glyph" aria-hidden="true">≈</span>
              <h3>Voice, video, and files</h3>
              <p>Start group audio or video calls with WebRTC and share files directly via a peer-to-peer data channel.</p>
            </article>
            <article className="feature">
              <span className="glyph" aria-hidden="true">⊙</span>
              <h3>Temporary room state</h3>
              <p>Rooms, active users, and message buffers live in server memory. A server restart clears that state.</p>
            </article>
          </div>
        </section>

        <section className="setup wrap" id="setup">
          <div>
            <h2>Run your own instance.</h2>
            <p>Use Node.js 18 or later to build the client and start the server locally.</p>
            <a className="button" href="https://github.com/alireza-safdarii/astra-chat#-getting-started">Read the setup guide</a>
          </div>

          <div className="terminal">
            <div className="terminal-head">
              <span>Terminal</span>
              <button
                id="copy"
                type="button"
                hidden={!canCopy}
                onClick={handleCopy}
              >
                {copyLabel}
              </button>
            </div>
            <pre><code id="commands">{SETUP_COMMANDS}</code></pre>
            <a
              href="http://localhost:3001"
              onClick={(e) => {
                if (typeof window !== 'undefined' && window.location.hostname === 'localhost' && window.location.port === '3001') {
                  e.preventDefault();
                  onEnterChat();
                }
              }}
            >
              Open localhost:3001
            </a>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap footer-row">
          <span>Astra Chat</span>
          <a href="https://github.com/alireza-safdarii/astra-chat">Source on GitHub</a>
        </div>
      </footer>
    </div>
  );
}
