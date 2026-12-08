/**
 * Astra Serverless Signaling Engine
 * Pure JavaScript MQTT 3.1.1 over Secure WebSocket (WSS)
 * Zero Backend Dependency • Zero Server Cost • 100% Client-Side on GitHub Pages
 * 
 * Works out-of-the-box with global high-availability public brokers:
 * - EMQX Public: wss://broker.emqx.io:8084/mqtt
 * - HiveMQ Public: wss://broker.hivemq.com:8884/mqtt
 * - Mosquitto Public: wss://test.mosquitto.org:8081
 */

import { reportPanelTelemetry } from '../utils/telemetryReporter';

const PUBLIC_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081'
];

const PREFERRED_BROKER_KEY = 'astra_preferred_mqtt_broker';
const WS_CONNECT_TIMEOUT_MS = 4500;
const RATE_LIMIT_MAX_MESSAGES = 5;
const RATE_LIMIT_WINDOW_MS = 3000;
const INBOUND_FLOOD_MAX_MESSAGES = 8;
const MAX_MESSAGE_PAYLOAD_BYTES = 64 * 1024;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

/** Assemble an MQTT binary control/publish packet directly into one Uint8Array (avoids O(N) array spread). */
function buildMqttPacket(headerByte, varHeader, payloadBytes = null) {
  const vhLen = varHeader.length;
  const plLen = payloadBytes ? payloadBytes.length : 0;
  const remLen = vhLen + plLen;
  const remLenBytes = encodeRemainingLength(remLen);
  const packet = new Uint8Array(1 + remLenBytes.length + remLen);
  packet[0] = headerByte;
  let offset = 1;
  for (let i = 0; i < remLenBytes.length; i++) {
    packet[offset++] = remLenBytes[i];
  }
  packet.set(varHeader, offset);
  if (payloadBytes && plLen > 0) {
    packet.set(payloadBytes, offset + vhLen);
  }
  return packet;
}

// Helper: MQTT variable length integer encoder
function encodeRemainingLength(length) {
  const bytes = [];
  do {
    let encodedByte = length % 128;
    length = Math.floor(length / 128);
    if (length > 0) {
      encodedByte |= 128;
    }
    bytes.push(encodedByte);
  } while (length > 0);
  return bytes;
}

// Helper: MQTT variable length integer decoder
function decodeRemainingLength(buf, offset) {
  let multiplier = 1;
  let value = 0;
  let bytesRead = 0;
  let encodedByte;
  do {
    encodedByte = buf[offset + bytesRead];
    value += (encodedByte & 127) * multiplier;
    multiplier *= 128;
    bytesRead++;
    if (multiplier > 128 * 128 * 128) throw new Error('Malformed Remaining Length');
  } while ((encodedByte & 128) !== 0);
  return { value, bytesRead };
}

// Helper: MQTT Topic Wildcard Matcher (+ and #)
function mqttTopicMatches(filter, topic) {
  if (filter === '#' || filter === topic) return true;
  const filterParts = filter.split('/');
  const topicParts = topic.split('/');
  for (let i = 0; i < filterParts.length; i++) {
    const f = filterParts[i];
    if (f === '#') return true;
    if (f === '+') {
      if (i >= topicParts.length) return false;
      continue;
    }
    if (f !== topicParts[i]) return false;
  }
  return filterParts.length === topicParts.length;
}

export class ServerlessSignalingTransport {
  constructor(customBrokerUrl = null) {
    let preferredBroker = null;
    try {
      preferredBroker = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFERRED_BROKER_KEY) : null;
    } catch {}
    this.brokers = preferredBroker && PUBLIC_BROKERS.includes(preferredBroker)
      ? [preferredBroker, ...PUBLIC_BROKERS.filter((b) => b !== preferredBroker)]
      : PUBLIC_BROKERS;
    this.brokerIndex = 0;
    this.customBrokerUrl = customBrokerUrl;
    this.ws = null;
    this.connectTimeout = null;
    this.id = `peer_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
    this.username = 'Anonymous';
    this.ecdhPubKey = null;
    this.connected = false;
    this.manuallyDisconnected = false;
    this.reconnectTimer = null;
    this.isServerless = true;
    this.eventListeners = new Map(); // event -> Set(callbacks)
    this.subscriptions = new Set();
    this.nextPacketId = 1;
    this.pingInterval = null;
    this.heartbeatInterval = null;
    this.activeRooms = new Map(); // roomId -> { roomData, peers: Map(peerId -> { lastSeen, username }) }
    this.knownPublicRooms = new Map();
    this.lastPublicRoomsSignature = '';
    this.knownOnlineUsers = new Map(); // socketId -> { socketId, username, rooms, lastSeen }
    this.outboundMsgTimestamps = [];
    this.inboundMsgTimestamps = new Map(); // senderSocketId -> number[]

    if (typeof window !== 'undefined') {
      this._unloadHandler = () => this.cleanupBeforeUnload();
      window.addEventListener('pagehide', this._unloadHandler);
      window.addEventListener('beforeunload', this._unloadHandler);
    }

    this.connect();
  }

  /** Sliding-window rate limit check matching server config (5 msgs / 3s). */
  checkSlidingRateLimit(timestamps, limit = RATE_LIMIT_MAX_MESSAGES, windowMs = RATE_LIMIT_WINDOW_MS) {
    const now = Date.now();
    const cutoff = now - windowMs;
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= limit) {
      const retryAfterMs = Math.max(250, timestamps[0] + windowMs - now);
      return { allowed: false, retryAfterMs };
    }
    timestamps.push(now);
    return { allowed: true, retryAfterMs: 0 };
  }

  /** Record anti-spam / resource abuse telemetry for the Serverless Edge Admin Radar & Telegram relay. */
  recordAntiSpamTelemetry(message, roomId = '') {
    reportPanelTelemetry(
      {
        id: `edge_spam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'logical',
        category: 'RESOURCE_ABUSE',
        severity: 'WARNING',
        mitreTactic: 'TA0040 Impact',
        mitreId: 'T1499 (Endpoint Denial of Service)',
        rootCause: 'Client exceeded anti-spam rate limit (5 msgs / 3s) or 64 KB payload threshold.',
        reproduction: 'Send more than 5 encrypted messages within 3 seconds.',
        message,
        sourceIp: 'Browser Edge (Client)',
        actionTaken: 'RATE_LIMITED',
        source: 'serverless-transport',
        context: { roomId }
      },
      { deduplicateByCategory: true, cooldownMs: 12000 }
    );
  }

  /** Validate inbound message size & per-sender rate before dispatching to UI. */
  dispatchInboundMessage(data) {
    if (!data || typeof data !== 'object') return;
    const senderSid = data.senderSocketId || data.sender?.socketId;
    if (senderSid === this.id) return;

    const cipherLen = typeof data.ciphertext === 'string' ? data.ciphertext.length : 0;
    if (cipherLen > MAX_MESSAGE_PAYLOAD_BYTES) return;

    if (senderSid) {
      let bucket = this.inboundMsgTimestamps.get(senderSid);
      if (!bucket) {
        bucket = [];
        this.inboundMsgTimestamps.set(senderSid, bucket);
      }
      const rateCheck = this.checkSlidingRateLimit(bucket, INBOUND_FLOOD_MAX_MESSAGES, RATE_LIMIT_WINDOW_MS);
      if (!rateCheck.allowed) {
        this.recordAntiSpamTelemetry(
          `Blocked inbound message flood from peer ${senderSid}`,
          data.roomId || ''
        );
        return;
      }
    }

    const normalized = {
      ...data,
      sender: typeof data.sender === 'object' && data.sender !== null ? data.sender.username : data.sender,
      senderSocketId: senderSid
    };
    this.emitLocal('new-message', normalized);
  }

  /** Publish updated public room directory metadata (locally + MQTT retained). */
  publishPublicRoomMeta(roomId, meta, userCount) {
    const existing = this.knownPublicRooms.get(roomId) || {};
    const normalized = {
      ...existing,
      id: roomId,
      roomId,
      name: meta?.name || existing.name || roomId,
      emoji: meta?.emoji || existing.emoji || '💬',
      isPrivate: false,
      isPublic: true,
      hasPassphrase: meta?.hasPassphrase !== undefined ? Boolean(meta.hasPassphrase) : Boolean(existing.hasPassphrase),
      publicKey: meta?.publicKey !== undefined ? meta.publicKey : (existing.publicKey || null),
      userCount: Math.max(1, userCount ?? existing.userCount ?? 1),
      createdAt: meta?.createdAt || existing.createdAt || Date.now(),
      lastAnnounced: Date.now()
    };
    this.knownPublicRooms.set(roomId, normalized);
    this.emitLocal('public-rooms-updated', Array.from(this.knownPublicRooms.values()));
    this.publish(`astra/public/rooms/${roomId}`, {
      roomId: normalized.roomId,
      name: normalized.name,
      emoji: normalized.emoji,
      hasPassphrase: normalized.hasPassphrase,
      publicKey: normalized.publicKey,
      userCount: normalized.userCount,
      createdAt: normalized.createdAt,
      lastSeen: Date.now()
    }, true);
  }

  /** Emit public room list to UI only when room ids, titles, passphrases, or counts actually change. */
  emitPublicRoomsIfChanged(force = false) {
    const rooms = Array.from(this.knownPublicRooms.values());
    const signature = rooms
      .map((r) => `${r.roomId}|${r.name}|${r.emoji}|${Boolean(r.hasPassphrase)}|${r.userCount ?? 0}`)
      .sort()
      .join('\n');
    if (!force && signature === this.lastPublicRoomsSignature) {
      return;
    }
    this.lastPublicRoomsSignature = signature;
    this.emitLocal('public-rooms-updated', rooms);
  }

  /** Remove public room from local Explore list and clear broker retained message. */
  clearPublicRoomMeta(roomId) {
    const hadRoom = this.knownPublicRooms.delete(roomId);
    if (hadRoom) {
      this.emitPublicRoomsIfChanged();
    }
    this.publish(`astra/public/rooms/${roomId}`, { roomId, deleted: true });
    this.publish(`astra/public/rooms/${roomId}`, '', true);
  }

  /** Clear this client's global presence locally and delete broker retained topic. */
  clearOnlinePresence() {
    this.knownOnlineUsers.delete(this.id);
    if (typeof window !== 'undefined') {
      window._astraKnownUsers = Array.from(this.knownOnlineUsers.values());
    }
    this.publish(`astra/users/online/${this.id}`, { offline: true, socketId: this.id });
    this.publish(`astra/users/online/${this.id}`, '', true);
  }

  cleanupBeforeUnload() {
    for (const [roomId, room] of this.activeRooms.entries()) {
      this.publish(`astra/room/${roomId}/presence`, {
        type: 'user-left',
        socketId: this.id,
        username: this.username
      });
      const isPublicRoom = !room.roomData?.isPrivate && !room.roomData?.isDirect && !roomId.startsWith('dm-');
      if (isPublicRoom && (room.peers?.size || 0) === 0) {
        this.clearPublicRoomMeta(roomId);
      }
    }
    this.clearOnlinePresence();
  }

  getBrokerUrl() {
    if (this.customBrokerUrl) return this.customBrokerUrl;
    const pool = this.brokers || PUBLIC_BROKERS;
    return pool[this.brokerIndex % pool.length];
  }

  connect() {
    if (this.manuallyDisconnected) return;
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }

    const url = this.getBrokerUrl();
    console.log(`[ServerlessTransport] Connecting to decentralized broker: ${url} (Peer: ${this.id})`);

    try {
      const ws = new WebSocket(url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      // Fail over quickly if a broker TLS/WebSocket handshake hangs on restricted networks
      this.connectTimeout = setTimeout(() => {
        this.connectTimeout = null;
        if (this.manuallyDisconnected || this.ws !== ws || ws.readyState !== WebSocket.CONNECTING) return;
        console.warn(`[ServerlessTransport] Broker connect timeout after ${WS_CONNECT_TIMEOUT_MS}ms at ${url}; trying next broker...`);
        try {
          ws.onclose = null;
          ws.onerror = null;
          ws.close();
        } catch {}
        this.ws = null;
        this.brokerIndex++;
        this.connect();
      }, WS_CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        if (this.manuallyDisconnected || this.ws !== ws) {
          ws?.close();
          return;
        }
        this.sendConnectPacket();
      };

      ws.onmessage = (event) => {
        if (this.manuallyDisconnected || this.ws !== ws) return;
        this.handleSocketData(event.data);
      };

      ws.onclose = () => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        if (this.ws !== ws) return;
        const wasConnected = this.connected;
        this.connected = false;
        this.cleanupTimers();
        if (wasConnected) {
          this.emitLocal('disconnect', 'transport close');
        }
        if (this.manuallyDisconnected) return;
        // Fast failover on never-connected drops; 2.5s backoff if previously connected
        const delayMs = wasConnected ? 2500 : 400;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => {
          if (this.manuallyDisconnected) return;
          this.brokerIndex++;
          this.connect();
        }, delayMs);
      };

      ws.onerror = (err) => {
        if (this.manuallyDisconnected || this.ws !== ws) return;
        console.warn(`[ServerlessTransport] Broker connection error at ${url}:`, err);
        ws?.close();
      };
    } catch (e) {
      if (this.manuallyDisconnected) return;
      console.error('[ServerlessTransport] Failed to initialize WebSocket:', e);
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => {
        if (this.manuallyDisconnected) return;
        this.brokerIndex++;
        this.connect();
      }, 2000);
    }
  }

  sendConnectPacket() {
    const protocolName = TEXT_ENCODER.encode('MQTT');
    const clientIdBytes = TEXT_ENCODER.encode(this.id);
    const willTopicBytes = TEXT_ENCODER.encode(`astra/users/online/${this.id}`);

    const varHeader = new Uint8Array(2 + protocolName.length + 4);
    varHeader[0] = 0x00;
    varHeader[1] = protocolName.length;
    varHeader.set(protocolName, 2);
    const flagsOffset = 2 + protocolName.length;
    varHeader[flagsOffset] = 0x04; // MQTT 3.1.1
    varHeader[flagsOffset + 1] = 0x26; // Clean session (0x02) + Will Flag (0x04) + Will QoS 0 + Will Retain (0x20)
    varHeader[flagsOffset + 2] = 0x00;
    varHeader[flagsOffset + 3] = 0x1E; // Keep-alive 30s

    const payload = new Uint8Array(2 + clientIdBytes.length + 2 + willTopicBytes.length + 2);
    let pos = 0;
    payload[pos++] = (clientIdBytes.length >> 8) & 0xFF;
    payload[pos++] = clientIdBytes.length & 0xFF;
    payload.set(clientIdBytes, pos);
    pos += clientIdBytes.length;
    payload[pos++] = (willTopicBytes.length >> 8) & 0xFF;
    payload[pos++] = willTopicBytes.length & 0xFF;
    payload.set(willTopicBytes, pos);
    pos += willTopicBytes.length;
    payload[pos++] = 0x00;
    payload[pos++] = 0x00;

    this.sendRaw(buildMqttPacket(0x10, varHeader, payload));
  }

  sendRaw(uint8Array) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(uint8Array.buffer);
    }
  }

  publish(topic, messageObj, retain = false) {
    const payloadStr = typeof messageObj === 'string' ? messageObj : JSON.stringify(messageObj);
    const topicBytes = TEXT_ENCODER.encode(topic);
    const payloadBytes = TEXT_ENCODER.encode(payloadStr);

    const varHeader = new Uint8Array(2 + topicBytes.length);
    varHeader[0] = (topicBytes.length >> 8) & 0xFF;
    varHeader[1] = topicBytes.length & 0xFF;
    varHeader.set(topicBytes, 2);

    const headerByte = retain ? 0x31 : 0x30; // QoS 0, optional RETAIN
    this.sendRaw(buildMqttPacket(headerByte, varHeader, payloadBytes));
  }

  sendSubscribePacket(topic) {
    if (!this.connected) return;

    const topicBytes = TEXT_ENCODER.encode(topic);
    const packetId = this.nextPacketId++;

    const varHeader = new Uint8Array([(packetId >> 8) & 0xFF, packetId & 0xFF]);
    const payload = new Uint8Array(2 + topicBytes.length + 1);
    payload[0] = (topicBytes.length >> 8) & 0xFF;
    payload[1] = topicBytes.length & 0xFF;
    payload.set(topicBytes, 2);
    payload[2 + topicBytes.length] = 0x00; // QoS 0

    this.sendRaw(buildMqttPacket(0x82, varHeader, payload));
  }

  subscribe(topic) {
    const already = this.subscriptions.has(topic);
    this.subscriptions.add(topic);
    if (!already && this.connected) {
      this.sendSubscribePacket(topic);
    }
  }

  unsubscribe(topic) {
    this.subscriptions.delete(topic);
    if (!this.connected) return;

    const topicBytes = TEXT_ENCODER.encode(topic);
    const packetId = this.nextPacketId++;

    const varHeader = new Uint8Array([(packetId >> 8) & 0xFF, packetId & 0xFF]);
    const payload = new Uint8Array(2 + topicBytes.length);
    payload[0] = (topicBytes.length >> 8) & 0xFF;
    payload[1] = topicBytes.length & 0xFF;
    payload.set(topicBytes, 2);

    this.sendRaw(buildMqttPacket(0xA2, varHeader, payload));
  }

  handleSocketData(arrayBuffer) {
    const buf = new Uint8Array(arrayBuffer);
    let offset = 0;

    while (offset < buf.length) {
      const packetType = (buf[offset] >> 4) & 0x0F;
      const { value: remLen, bytesRead } = decodeRemainingLength(buf, offset + 1);
      const totalLen = 1 + bytesRead + remLen;
      if (offset + totalLen > buf.length) break;

      const packet = buf.slice(offset, offset + totalLen);
      this.handlePacket(packetType, packet, 1 + bytesRead, remLen);
      offset += totalLen;
    }
  }

  handlePacket(packetType, packet, headerLen, remLen) {
    if (packetType === 2) {
      // CONNACK
      const returnCode = packet[headerLen + 1];
      if (returnCode === 0) {
        this.connected = true;
        try {
          if (typeof localStorage !== 'undefined' && !this.customBrokerUrl) {
            localStorage.setItem(PREFERRED_BROKER_KEY, this.getBrokerUrl());
          }
        } catch {}
        console.log(`[ServerlessTransport] Connected to broker successfully! Peer ID: ${this.id}`);

        // Re-subscribe all topics (always send actual SUBSCRIBE packets on connect!)
        this.subscriptions.add(`astra/peer/${this.id}/#`);
        this.subscriptions.add('astra/public/rooms/#');
        this.subscriptions.add('astra/users/online/#');
        for (const topic of this.subscriptions) {
          this.sendSubscribePacket(topic);
        }

        if (this.username && this.username !== 'Anonymous') {
          this.announceOnlinePresence();
        }

        this.startTimers();
        this.emitLocal('connect');
      } else {
        console.warn(`[ServerlessTransport] Broker connection refused with code: ${returnCode}`);
      }
    } else if (packetType === 3) {
      // PUBLISH
      const topicLen = (packet[headerLen] << 8) | packet[headerLen + 1];
      const topic = TEXT_DECODER.decode(packet.subarray(headerLen + 2, headerLen + 2 + topicLen));
      const payloadStr = TEXT_DECODER.decode(packet.subarray(headerLen + 2 + topicLen, headerLen + remLen));

      try {
        const payload = JSON.parse(payloadStr);
        this.routeInboundMessage(topic, payload);
      } catch (err) {
        // Raw non-JSON payload
        this.routeInboundMessage(topic, payloadStr);
      }
    } else if (packetType === 13) {
      // PINGRESP
    }
  }

  routeInboundMessage(topic, data) {
    // 1. Direct Peer Inbound Messages
    if (topic.startsWith(`astra/peer/${this.id}/`)) {
      const sub = topic.replace(`astra/peer/${this.id}/`, '');
      if (sub === 'call') {
        this.emitLocal('call-signal', data);
      } else if (sub === 'call-events') {
        if (data.type === 'user-already-in-call') {
          const room = this.activeRooms.get(data.roomId);
          if (room) {
            room.activeCallParticipants = room.activeCallParticipants || new Map();
            room.activeCallParticipants.set(data.participant.socketId, data.participant);
          }
          this.emitLocal('user-joined-call', {
            roomId: data.roomId,
            participant: data.participant
          });
        }
      } else if (sub === 'file') {
        if (data.type === 'offer') this.emitLocal('file-transfer-offer', data.payload);
        else if (data.type === 'response') this.emitLocal('file-transfer-response', data.payload);
        else if (data.type === 'signal') this.emitLocal('file-transfer-signal', data.payload);
        else if (data.type === 'cancel') this.emitLocal('file-transfer-cancel', data.payload);
        else if (data.type === 'completed') this.emitLocal('file-transfer-completed', data.payload);
      } else if (sub === 'presence') {
        if (data.type === 'presence-welcome' && data.user) {
          const room = this.activeRooms.get(data.roomId);
          if (room) {
            room.peers.set(data.user.socketId, {
              username: data.user.username,
              ecdhPubKey: data.user.ecdhPubKey || null,
              isHost: Boolean(data.user.isHost),
              lastSeen: Date.now()
            });
            const usersList = [
              { socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isHost: room.roomData.hostId === this.id, isAdmin: room.roomData.hostId === this.id },
              ...Array.from(room.peers.entries()).map(([sid, p]) => ({
                socketId: sid,
                username: p.username,
                ecdhPubKey: p.ecdhPubKey || null,
                isHost: p.isHost,
                isAdmin: p.isHost
              }))
            ];
            this.emitLocal('user-joined', {
              roomId: data.roomId,
              user: data.user,
              users: usersList,
              roomMembers: usersList
            });
            if (data.inCall) {
              room.activeCallParticipants = room.activeCallParticipants || new Map();
              room.activeCallParticipants.set(data.user.socketId, {
                socketId: data.user.socketId,
                username: data.user.username
              });
              const callParts = Array.from(room.activeCallParticipants.values());
              this.emitLocal('call-started', {
                roomId: data.roomId,
                call: { participantCount: callParts.length, participants: callParts }
              });
            }
          }
        }
      } else if (sub === 'dm') {
        this.dispatchInboundMessage(data);
      } else if (sub === 'dm-call') {
        if (data.type === 'call-started') {
          this.emitLocal('call-started', { roomId: data.roomId, call: data.call });
        } else if (data.type === 'call-ended') {
          const room = this.activeRooms.get(data.roomId);
          if (room && room.activeCallParticipants) {
            room.activeCallParticipants.clear();
          }
          this.emitLocal('call-ended', { roomId: data.roomId });
        } else if (data.type === 'user-left-call') {
          this.emitLocal('user-left-call', {
            roomId: data.roomId,
            leftUser: data.leftUser,
            remainingParticipants: data.remainingParticipants
          });
        }
      }
      return;
    }

    // 2. Room Channel Inbound Messages
    if (topic.startsWith('astra/room/')) {
      const parts = topic.split('/');
      const roomId = parts[2];
      const channel = parts[3];

      const room = this.activeRooms.get(roomId);

      if (channel === 'presence') {
        if (data.type === 'user-joined' && data.user) {
          if (data.user.socketId !== this.id) {
            if (room) {
              room.peers.set(data.user.socketId, {
                username: data.user.username,
                ecdhPubKey: data.user.ecdhPubKey || null,
                isHost: Boolean(data.user.isHost),
                lastSeen: Date.now()
              });
              // Send presence welcome back to joining peer
              this.publish(`astra/peer/${data.user.socketId}/presence`, {
                type: 'presence-welcome',
                roomId,
                inCall: this.currentCallRoomId === roomId,
                user: {
                  socketId: this.id,
                  username: this.username,
                  ecdhPubKey: this.ecdhPubKey,
                  isHost: room.roomData.hostId === this.id
                }
              });
              const usersList = [
                { socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isHost: room.roomData.hostId === this.id, isAdmin: room.roomData.hostId === this.id },
                ...Array.from(room.peers.entries()).map(([sid, p]) => ({
                  socketId: sid,
                  username: p.username,
                  ecdhPubKey: p.ecdhPubKey || null,
                  isHost: p.isHost,
                  isAdmin: p.isHost
                }))
              ];
              this.emitLocal('user-joined', {
                roomId,
                user: data.user,
                users: usersList,
                roomMembers: usersList
              });
            }
          }
        } else if (data.type === 'user-left') {
          if (room && room.peers.has(data.socketId)) {
            room.peers.delete(data.socketId);
            const usersList = [
              { socketId: this.id, username: this.username, isHost: room.roomData.hostId === this.id, isAdmin: room.roomData.hostId === this.id },
              ...Array.from(room.peers.entries()).map(([sid, p]) => ({
                socketId: sid,
                username: p.username,
                isHost: p.isHost,
                isAdmin: p.isHost
              }))
            ];
            this.emitLocal('user-left', {
              roomId,
              leavingUser: { socketId: data.socketId, username: data.username },
              remainingUsers: usersList,
              roomMembers: usersList
            });
            if (room.activeCallParticipants?.has(data.socketId)) {
              room.activeCallParticipants.delete(data.socketId);
              const remainingParticipants = Array.from(room.activeCallParticipants.values());
              this.emitLocal('user-left-call', {
                roomId,
                leftUser: { socketId: data.socketId, username: data.username },
                remainingParticipants
              });
              if (remainingParticipants.length === 0) {
                this.emitLocal('call-ended', { roomId });
              }
            }
          }
        }
      } else if (channel === 'messages') {
        this.dispatchInboundMessage(data);
      } else if (channel === 'delete-message') {
        this.emitLocal('message-deleted', data);
      } else if (channel === 'edit-message') {
        this.emitLocal('message-edited', data);
      } else if (channel === 'typing') {
        if (data.senderSocketId !== this.id) {
          this.emitLocal('user-typing', data);
        }
      } else if (channel === 'call-events') {
        if (data.type === 'user-joined-call' && data.participant) {
          if (data.participant.socketId !== this.id) {
            if (room) {
              room.activeCallParticipants = room.activeCallParticipants || new Map();
              room.activeCallParticipants.set(data.participant.socketId, data.participant);

              // If I am currently in this call, inform the new participant that I am here!
              if (this.currentCallRoomId === roomId) {
                this.publish(`astra/peer/${data.participant.socketId}/call-events`, {
                  type: 'user-already-in-call',
                  roomId,
                  participant: {
                    socketId: this.id,
                    username: this.username
                  }
                });
              }
            }
            this.emitLocal('user-joined-call', {
              roomId,
              participant: data.participant
            });
          }
        } else if (data.type === 'user-call-media-state-changed') {
          if (data.participant && data.participant.socketId !== this.id) {
            this.emitLocal('user-call-media-state-changed', {
              roomId,
              participant: data.participant
            });
          }
        } else if (data.type === 'user-left-call') {
          if (data.leftUser?.socketId === this.id) return;
          let remainingParticipants = [];
          if (room && room.activeCallParticipants && data.leftUser) {
            room.activeCallParticipants.delete(data.leftUser.socketId);
            remainingParticipants = Array.from(room.activeCallParticipants.values());
          }
          this.emitLocal('user-left-call', {
            roomId,
            leftUser: data.leftUser,
            remainingParticipants
          });
          if (remainingParticipants.length === 0) {
            this.emitLocal('call-ended', { roomId });
          }
        } else if (data.type === 'call-started') {
          if (data.startedBy !== this.id) {
            this.emitLocal('call-started', data);
          }
        } else if (data.type === 'call-ended') {
          if (data.endedBy !== this.id) {
            if (room && room.activeCallParticipants) {
              room.activeCallParticipants.clear();
            }
            this.emitLocal('call-ended', data);
          }
        }
      } else if (channel === 'file') {
        if (data.sender && data.sender.socketId !== this.id) {
          if (data.type === 'offer') this.emitLocal('file-transfer-offer', data.payload);
          else if (data.type === 'response') this.emitLocal('file-transfer-response', data.payload);
          else if (data.type === 'signal') this.emitLocal('file-transfer-signal', data.payload);
          else if (data.type === 'cancel') this.emitLocal('file-transfer-cancel', data.payload);
          else if (data.type === 'completed') this.emitLocal('file-transfer-completed', data.payload);
        }
      } else if (channel === 'kicked') {
        if (data.targetSocketId === this.id) {
          this.emitLocal('kicked-from-room', data);
        } else {
          this.emitLocal('user-kicked', data);
        }
      } else if (channel === 'deleted') {
        this.emitLocal('room-deleted', data);
      } else if (channel === 'heartbeat') {
        if (room && data.socketId && data.socketId !== this.id) {
          const peer = room.peers.get(data.socketId);
          if (peer) {
            peer.lastSeen = Date.now();
            if (data.ecdhPubKey) peer.ecdhPubKey = data.ecdhPubKey;
          } else {
            room.peers.set(data.socketId, {
              username: data.username,
              ecdhPubKey: data.ecdhPubKey || null,
              isHost: false,
              lastSeen: Date.now()
            });
            this.emitLocal('user-joined', {
              user: { socketId: data.socketId, username: data.username, ecdhPubKey: data.ecdhPubKey || null },
              roomMembers: Array.from(room.peers.entries()).map(([sid, p]) => ({
                socketId: sid,
                username: p.username,
                ecdhPubKey: p.ecdhPubKey || null,
                isHost: p.isHost
              }))
            });
          }

          // Self-healing call participant sync via heartbeat
          if (data.inCall === false && room.activeCallParticipants?.has(data.socketId)) {
            room.activeCallParticipants.delete(data.socketId);
            const remainingParticipants = Array.from(room.activeCallParticipants.values());
            this.emitLocal('user-left-call', {
              roomId,
              leftUser: { socketId: data.socketId, username: data.username },
              remainingParticipants
            });
            if (remainingParticipants.length === 0) {
              this.emitLocal('call-ended', { roomId });
            }
          }
        }
      }
      return;
    }

    // 3. Global Online Users Presence Channel
    if (topic.startsWith('astra/users/online/')) {
      const peerSid = topic.replace('astra/users/online/', '');
      const now = Date.now();
      const remoteTs = Number(data?.lastSeen || 0);
      const isInvalidOrStale =
        !data ||
        typeof data !== 'object' ||
        data.offline ||
        !data.socketId ||
        !data.username ||
        data.username === 'Anonymous' ||
        (data.socketId !== this.id && (!remoteTs || now - remoteTs > 90000));

      if (isInvalidOrStale) {
        this.knownOnlineUsers.delete(peerSid);
        if (data?.socketId) this.knownOnlineUsers.delete(data.socketId);
      } else {
        const existing = this.knownOnlineUsers.get(data.socketId);
        // Only refresh local lastSeen if this peer genuinely published a newer timestamp (not a stale retained replay)
        const isFreshHeartbeat = !existing || existing.remoteLastSeen !== remoteTs;
        this.knownOnlineUsers.set(data.socketId, {
          socketId: data.socketId,
          username: data.username,
          ecdhPubKey: data.ecdhPubKey || existing?.ecdhPubKey || null,
          rooms: Array.isArray(data.rooms) ? data.rooms : [],
          remoteLastSeen: remoteTs || now,
          lastSeen: isFreshHeartbeat ? now : existing.lastSeen
        });
      }
      if (typeof window !== 'undefined') {
        window._astraKnownUsers = Array.from(this.knownOnlineUsers.values());
      }
      return;
    }

    // 4. Public Rooms Channel (supports retained per-room topics & legacy single topic)
    if (topic === 'astra/public/rooms' || topic.startsWith('astra/public/rooms/')) {
      const now = Date.now();
      const roomTs = Number(data?.lastSeen || 0);
      const isEmptyOrDeleted =
        !data ||
        typeof data !== 'object' ||
        data.deleted ||
        (typeof data.userCount === 'number' && data.userCount <= 0) ||
        (roomTs > 0 && now - roomTs > 90000);
      if (isEmptyOrDeleted) {
        const deletedRoomId = data?.roomId || topic.replace('astra/public/rooms/', '');
        if (deletedRoomId && this.knownPublicRooms.has(deletedRoomId)) {
          this.knownPublicRooms.delete(deletedRoomId);
          this.emitPublicRoomsIfChanged();
        }
        return;
      }

      if (data && data.roomId) {
        const existing = this.knownPublicRooms.get(data.roomId) || {};
        this.knownPublicRooms.set(data.roomId, {
          ...existing,
          id: data.roomId,
          roomId: data.roomId,
          name: data.name || existing.name || data.roomId,
          emoji: data.emoji || existing.emoji || '💬',
          isPrivate: false,
          isPublic: true,
          hasPassphrase: data.hasPassphrase !== undefined ? Boolean(data.hasPassphrase) : Boolean(existing.hasPassphrase),
          publicKey: data.publicKey !== undefined ? data.publicKey : (existing.publicKey || null),
          userCount: data.userCount !== undefined ? data.userCount : (existing.userCount ?? 1),
          createdAt: data.createdAt || existing.createdAt || Date.now(),
          lastAnnounced: Date.now()
        });
        this.emitPublicRoomsIfChanged();
      }
    }
  }

  announceOnlinePresence() {
    if (!this.connected || !this.username || this.username === 'Anonymous') return;
    const now = Date.now();
    const payload = {
      socketId: this.id,
      username: this.username,
      ecdhPubKey: this.ecdhPubKey || null,
      rooms: Array.from(this.activeRooms.keys()),
      remoteLastSeen: now,
      lastSeen: now
    };
    this.knownOnlineUsers.set(this.id, payload);
    if (typeof window !== 'undefined') {
      window._astraKnownUsers = Array.from(this.knownOnlineUsers.values());
    }
    this.publish(`astra/users/online/${this.id}`, payload, true);
  }

  startTimers() {
    this.cleanupTimers();

    // 1. MQTT PINGREQ every 15 seconds (matches 30s Keep-Alive)
    this.pingInterval = setInterval(() => {
      if (this.connected) {
        this.sendRaw(new Uint8Array([0xC0, 0x00]));
      }
    }, 15000);

    // 2. Room Presence Heartbeat & Peer Garbage Collector every 10 seconds
    this.heartbeatInterval = setInterval(() => {
      const now = Date.now();

      // Announce online user presence globally
      this.announceOnlinePresence();

      // Garbage collect offline/idle users (> 45s without fresh heartbeat)
      for (const [sid, u] of this.knownOnlineUsers.entries()) {
        if (sid !== this.id && (now - (u.lastSeen || 0) > 45000 || now - (u.remoteLastSeen || u.lastSeen || 0) > 120000)) {
          this.knownOnlineUsers.delete(sid);
        }
      }
      if (typeof window !== 'undefined') {
        window._astraKnownUsers = Array.from(this.knownOnlineUsers.values());
      }

      for (const [roomId, room] of this.activeRooms.entries()) {
        // Send heartbeat with live call membership status & ephemeral X25519 key
        this.publish(`astra/room/${roomId}/heartbeat`, {
          socketId: this.id,
          username: this.username,
          ecdhPubKey: this.ecdhPubKey || null,
          inCall: this.currentCallRoomId === roomId
        });

        // Announce public room periodically (retained so newcomers see it immediately)
        if (!room.roomData.isPrivate) {
          this.publishPublicRoomMeta(roomId, room.roomData, room.peers.size + 1);
        }

        // Garbage collect silent peers (no ping for 35s)
        for (const [peerId, peer] of room.peers.entries()) {
          if (now - peer.lastSeen > 35000) {
            room.peers.delete(peerId);
            this.emitLocal('user-left', {
              user: { socketId: peerId, username: peer.username },
              roomMembers: Array.from(room.peers.entries()).map(([sid, p]) => ({
                socketId: sid,
                username: p.username,
                isHost: p.isHost
              }))
            });

            if (room.activeCallParticipants?.has(peerId)) {
              room.activeCallParticipants.delete(peerId);
              const remainingParticipants = Array.from(room.activeCallParticipants.values());
              this.emitLocal('user-left-call', {
                roomId,
                leftUser: { socketId: peerId, username: peer.username },
                remainingParticipants
              });
              if (remainingParticipants.length === 0) {
                this.emitLocal('call-ended', { roomId });
              }
            }
          }
        }
      }

      // Garbage collect stale un-renewed public rooms (> 35s without heartbeat announcement)
      let publicListPruned = false;
      for (const [pubRoomId, pubMeta] of this.knownPublicRooms.entries()) {
        if (!this.activeRooms.has(pubRoomId) && now - (pubMeta.lastAnnounced || 0) > 35000) {
          this.knownPublicRooms.delete(pubRoomId);
          publicListPruned = true;
        }
      }
      if (publicListPruned) {
        this.emitPublicRoomsIfChanged();
      }

      // Prune expired anti-spam inbound peer timestamp buckets to avoid long-session memory growth
      const staleRateCutoff = now - RATE_LIMIT_WINDOW_MS * 4;
      for (const [sid, timestamps] of this.inboundMsgTimestamps.entries()) {
        if (!timestamps.length || timestamps[timestamps.length - 1] < staleRateCutoff) {
          this.inboundMsgTimestamps.delete(sid);
        }
      }
    }, 10000);
  }

  cleanupTimers() {
    if (this.pingInterval) clearInterval(this.pingInterval);
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
  }

  // Socket.IO Compatibility Layer
  on(event, handler) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event).add(handler);
    return this;
  }

  once(event, handler) {
    const wrapper = (...args) => {
      this.off(event, wrapper);
      handler(...args);
    };
    return this.on(event, wrapper);
  }

  off(event, handler) {
    if (this.eventListeners.has(event)) {
      this.eventListeners.get(event).delete(handler);
    }
    return this;
  }

  emitLocal(event, ...args) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      for (const handler of Array.from(listeners)) {
        try {
          handler(...args);
        } catch (e) {
          console.error(`[ServerlessTransport] Listener error for ${event}:`, e);
        }
      }
    }
  }

  emit(event, data, ackCallback) {
    this.handleEmit(event, data)
      .then((res) => ackCallback?.(res))
      .catch((err) => ackCallback?.({ error: err.message }));
  }

  async handleEmit(event, data = {}) {
    if (event === 'set-username') {
      const nextName = (data.username || '').trim();
      if (data.ecdhPubKey && typeof data.ecdhPubKey === 'string') {
        this.ecdhPubKey = data.ecdhPubKey;
      }
      if (!nextName || nextName === 'Anonymous') {
        this.username = 'Anonymous';
        this.ecdhPubKey = null;
        this.clearOnlinePresence();
      } else {
        this.username = nextName;
        this.announceOnlinePresence();
      }
      return { success: true, username: this.username, ecdhPubKey: this.ecdhPubKey };
    }

    if (event === 'get-peer-key') {
      const targetId = data?.targetSocketId;
      const targetLower = (data?.targetUsername || '').trim().toLowerCase();
      if (targetId && this.knownOnlineUsers.has(targetId)) {
        const u = this.knownOnlineUsers.get(targetId);
        if (u?.ecdhPubKey) {
          return { success: true, socketId: u.socketId, username: u.username, ecdhPubKey: u.ecdhPubKey };
        }
      }
      for (const u of this.knownOnlineUsers.values()) {
        if (u?.username && u.username.trim().toLowerCase() === targetLower && u.ecdhPubKey) {
          return { success: true, socketId: u.socketId, username: u.username, ecdhPubKey: u.ecdhPubKey };
        }
      }
      for (const r of this.activeRooms.values()) {
        for (const [sid, p] of r.peers.entries()) {
          if (p?.username && p.username.trim().toLowerCase() === targetLower && p.ecdhPubKey) {
            return { success: true, socketId: sid, username: p.username, ecdhPubKey: p.ecdhPubKey };
          }
        }
      }
      return { success: false, ecdhPubKey: null };
    }

    if (event === 'logout-session') {
      if (this.currentCallRoomId) {
        await this.handleEmit('leave-call', { roomId: this.currentCallRoomId });
      }
      for (const rId of Array.from(this.activeRooms.keys())) {
        await this.handleEmit('leave-room', { roomId: rId });
      }
      this.username = 'Anonymous';
      this.outboundMsgTimestamps = [];
      this.clearOnlinePresence();
      return { success: true };
    }

    if (event === 'activity-ping') {
      this.announceOnlinePresence();
      return { success: true };
    }

    if (event === 'create-room') {
      const roomId = data.roomId || `room_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const isPublic = data.isPublic !== undefined ? Boolean(data.isPublic) : !Boolean(data.isPrivate);
      const room = {
        id: roomId,
        name: data.name || roomId,
        emoji: data.emoji || '💬',
        isPrivate: !isPublic,
        isPublic,
        hasPassphrase: Boolean(data.hasPassphrase),
        publicKey: data.publicKey || null,
        userCount: 1,
        hostId: this.id,
        createdAt: Date.now(),
        users: [{ socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isAdmin: true, isHost: true }],
        members: [{ socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isAdmin: true, isHost: true }]
      };

      const peersMap = new Map();
      this.activeRooms.set(roomId, { roomData: room, peers: peersMap });

      // Subscribe to room topics
      this.subscribe(`astra/room/${roomId}/#`);

      // Announce join
      this.publish(`astra/room/${roomId}/presence`, {
        type: 'user-joined',
        user: { socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isHost: true, isAdmin: true }
      });

      if (isPublic) {
        this.publishPublicRoomMeta(roomId, room, 1);
      }

      this.announceOnlinePresence();
      const creatorUser = { socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isAdmin: true, isHost: true };
      return { success: true, room, user: creatorUser };
    }

    if (event === 'join-room') {
      const roomId = data.roomId;
      const knownMeta = this.knownPublicRooms.get(roomId);
      let room = this.activeRooms.get(roomId)?.roomData;
      if (!room) {
        const isDirect = Boolean(data.isDirect) || roomId.startsWith('dm-');
        const isPublicRoom = !isDirect && (Boolean(knownMeta) || Boolean(data.isPublic));
        room = {
          id: roomId,
          name: knownMeta?.name || data.name || (isDirect && data.targetUser ? `@${data.targetUser}` : roomId),
          emoji: knownMeta?.emoji || data.emoji || '💬',
          isDirect,
          targetUser: data.targetUser || null,
          isPrivate: isDirect || !isPublicRoom,
          isPublic: isPublicRoom,
          hasPassphrase: Boolean(knownMeta?.hasPassphrase || data.hasPassphrase),
          publicKey: knownMeta?.publicKey || data.publicKey || null,
          hostId: null,
          createdAt: knownMeta?.createdAt || Date.now(),
          members: [{ socketId: this.id, username: this.username, isHost: false, isAdmin: false }]
        };
        this.activeRooms.set(roomId, { roomData: room, peers: new Map() });
      } else {
        if (data.targetUser && !room.targetUser) {
          room.targetUser = data.targetUser;
        }
        if (knownMeta) {
          room.isPublic = !room.isDirect;
          room.isPrivate = Boolean(room.isDirect);
          room.hasPassphrase = Boolean(room.hasPassphrase || knownMeta.hasPassphrase);
          room.publicKey = room.publicKey || knownMeta.publicKey || null;
        }
      }

      this.subscribe(`astra/room/${roomId}/#`);

      // Announce join to peers in this room
      this.publish(`astra/room/${roomId}/presence`, {
        type: 'user-joined',
        user: { socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isHost: false }
      });

      this.announceOnlinePresence();

      const userList = [
        { socketId: this.id, username: this.username, ecdhPubKey: this.ecdhPubKey, isHost: room.hostId === this.id, isAdmin: room.hostId === this.id },
        ...Array.from(this.activeRooms.get(roomId).peers.entries()).map(([sid, p]) => ({
          socketId: sid,
          username: p.username,
          ecdhPubKey: p.ecdhPubKey || null,
          isHost: p.isHost,
          isAdmin: p.isHost || p.isAdmin
        }))
      ];

      if (!room.isPrivate && !room.isDirect && !roomId.startsWith('dm-')) {
        this.publishPublicRoomMeta(roomId, room, userList.length);
      }

      return {
        success: true,
        room: {
          id: roomId,
          name: room.name,
          emoji: room.emoji || '💬',
          isDirect: Boolean(room.isDirect),
          targetUser: room.targetUser || null,
          isPrivate: Boolean(room.isPrivate),
          isPublic: Boolean(room.isPublic ?? !room.isPrivate),
          hasPassphrase: Boolean(room.hasPassphrase),
          publicKey: room.publicKey || knownMeta?.publicKey || null,
          users: userList,
          members: userList
        },
        user: { socketId: this.id, username: this.username, isAdmin: room.hostId === this.id || userList.length <= 1 },
        users: userList,
        isHost: room.hostId === this.id
      };
    }

    if (event === 'leave-room') {
      const { roomId } = data;
      const roomEntry = this.activeRooms.get(roomId);
      const roomData = roomEntry?.roomData;
      const existingMeta = this.knownPublicRooms.get(roomId);
      const isPublicRoom = Boolean(
        !roomData?.isDirect &&
        !roomId.startsWith('dm-') &&
        (roomData?.isPublic || existingMeta || (roomData && !roomData.isPrivate))
      );

      if (this.currentCallRoomId === roomId) {
        await this.handleEmit('leave-call', { roomId });
      }
      this.publish(`astra/room/${roomId}/presence`, {
        type: 'user-left',
        socketId: this.id,
        username: this.username
      });
      this.unsubscribe(`astra/room/${roomId}/#`);
      this.activeRooms.delete(roomId);

      const peerCount = roomEntry?.peers?.size || 0;
      const roomDeleted = peerCount === 0;

      if (isPublicRoom) {
        if (roomDeleted) {
          this.clearPublicRoomMeta(roomId);
        } else {
          this.publishPublicRoomMeta(roomId, roomData || existingMeta, peerCount);
        }
      }

      this.announceOnlinePresence();
      return { success: true, roomDeleted };
    }

    if (event === 'send-message') {
      const { roomId, payload, encryptedData, iv, ephemeralTime } = data;
      const cipherVal = payload?.ciphertext || encryptedData || '';
      if (typeof cipherVal === 'string' && cipherVal.length > MAX_MESSAGE_PAYLOAD_BYTES) {
        return {
          error: 'PAYLOAD_TOO_LARGE',
          message: 'Encrypted payload exceeds 64 KB limit.'
        };
      }

      const rateCheck = this.checkSlidingRateLimit(
        this.outboundMsgTimestamps,
        RATE_LIMIT_MAX_MESSAGES,
        RATE_LIMIT_WINDOW_MS
      );
      if (!rateCheck.allowed) {
        this.recordAntiSpamTelemetry(`Anti-spam rate limit triggered in room ${roomId}`, roomId);
        return {
          error: 'RATE_LIMITED',
          retryAfterMs: rateCheck.retryAfterMs,
          message: 'Anti-spam: Message rate limit exceeded (max 5 msgs / 3s). Please wait a few seconds before sending again.'
        };
      }

      const message = {
        id: payload?.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        roomId,
        sender: this.username || 'Anonymous',
        senderSocketId: this.id,
        iv: payload?.iv || iv,
        ciphertext: payload?.ciphertext || encryptedData,
        ...(payload?.senderEcdhPubKey ? { senderEcdhPubKey: payload.senderEcdhPubKey } : {}),
        ...(payload?.recipientEcdhPubKey ? { recipientEcdhPubKey: payload.recipientEcdhPubKey } : {}),
        ...(payload?.cryptoVersion ? { cryptoVersion: payload.cryptoVersion } : {}),
        ephemeralTime: ephemeralTime || 0,
        timestamp: payload?.clientTimestamp || Date.now()
      };

      this.publish(`astra/room/${roomId}/messages`, message);

      // Direct Message (DM) Delivery: also push directly to target user's personal peer topic
      // so the recipient receives it immediately even if they haven't opened the DM yet!
      if (roomId && roomId.startsWith('dm-')) {
        const roomData = this.activeRooms.get(roomId)?.roomData;
        let targetName = roomData?.targetUser;
        if (!targetName) {
          // Parse dm-<u1>-<u2>
          const parts = roomId.slice(3).split('-');
          const myLower = (this.username || '').toLowerCase();
          targetName = parts.find((p) => p.toLowerCase() !== myLower) || parts[0];
        }
        if (targetName) {
          const targetLower = targetName.toLowerCase();
          const sentToSockets = new Set();
          for (const [sid, u] of this.knownOnlineUsers.entries()) {
            if (sid !== this.id && u.username && u.username.toLowerCase() === targetLower) {
              sentToSockets.add(sid);
              this.publish(`astra/peer/${sid}/dm`, message);
            }
          }
          // Fallback scan of activeRooms peers if not yet in knownOnlineUsers
          for (const r of this.activeRooms.values()) {
            for (const [sid, p] of r.peers.entries()) {
              if (sid !== this.id && !sentToSockets.has(sid) && p.username && p.username.toLowerCase() === targetLower) {
                sentToSockets.add(sid);
                this.publish(`astra/peer/${sid}/dm`, message);
              }
            }
          }
        }
      }

      // Dispatch locally immediately so sender doesn't wait
      this.emitLocal('new-message', message);
      return { success: true, id: message.id, timestamp: message.timestamp };
    }

    if (event === 'delete-message') {
      const { roomId, messageId } = data;
      this.publish(`astra/room/${roomId}/delete-message`, { roomId, messageId });
      this.emitLocal('message-deleted', { roomId, messageId });
      return { success: true };
    }

    if (event === 'edit-message') {
      const { roomId, messageId, payload } = data;
      const editEnvelope = {
        roomId,
        messageId,
        iv: payload?.iv,
        ciphertext: payload?.ciphertext,
        editedAt: Date.now(),
        editor: this.username,
        editorSocketId: this.id
      };
      this.publish(`astra/room/${roomId}/edit-message`, editEnvelope);
      this.emitLocal('message-edited', editEnvelope);
      return { success: true, messageId };
    }

    if (event === 'user-typing') {
      const { roomId, isTyping } = data;
      this.publish(`astra/room/${roomId}/typing`, {
        roomId,
        senderSocketId: this.id,
        username: this.username,
        isTyping
      });
      return { success: true };
    }

    if (event === 'kick-user') {
      const { roomId, targetSocketId } = data;
      this.publish(`astra/room/${roomId}/kicked`, { roomId, targetSocketId });
      return { success: true };
    }

    if (event === 'delete-room') {
      const { roomId } = data;
      this.publish(`astra/room/${roomId}/deleted`, { roomId });
      if (this.knownPublicRooms.has(roomId)) {
        this.clearPublicRoomMeta(roomId);
      }
      this.activeRooms.delete(roomId);
      return { success: true };
    }

    if (event === 'get-public-rooms') {
      return Array.from(this.knownPublicRooms.values());
    }

    // WebRTC Calling Signaling
    if (event === 'join-call') {
      const { roomId } = data;
      this.currentCallRoomId = roomId;

      const participant = { socketId: this.id, username: this.username };
      let room = this.activeRooms.get(roomId);
      if (!room) {
        room = {
          roomData: { id: roomId, name: roomId, isPrivate: true, isPublic: false },
          peers: new Map(),
          activeCallParticipants: new Map()
        };
        this.activeRooms.set(roomId, room);
        this.subscribe(`astra/room/${roomId}/#`);
      }

      room.activeCallParticipants = room.activeCallParticipants || new Map();
      // Remove any stale participant with same username before re-adding
      for (const [pid, p] of room.activeCallParticipants.entries()) {
        if (pid !== this.id && p.username === this.username) {
          room.activeCallParticipants.delete(pid);
        }
      }

      const isNewCall = room.activeCallParticipants.size === 0;
      room.activeCallParticipants.set(this.id, participant);

      const allParticipants = Array.from(room.activeCallParticipants.values());
      const callInfo = { participantCount: allParticipants.length, participants: allParticipants };

      if (isNewCall) {
        this.publish(`astra/room/${roomId}/call-events`, {
          type: 'call-started',
          roomId,
          startedBy: this.id,
          call: callInfo
        });
        this.emitLocal('call-started', { roomId, call: callInfo });

        // If Direct Message call, also notify target user's personal peer topic
        if (roomId && roomId.startsWith('dm-')) {
          const parts = roomId.slice(3).split('-');
          const myLower = (this.username || '').toLowerCase();
          const targetName = room.roomData?.targetUser || parts.find((p) => p.toLowerCase() !== myLower);
          if (targetName) {
            const targetLower = targetName.toLowerCase();
            for (const [sid, u] of this.knownOnlineUsers.entries()) {
              if (sid !== this.id && u.username && u.username.toLowerCase() === targetLower) {
                this.publish(`astra/peer/${sid}/dm-call`, { type: 'call-started', roomId, call: callInfo });
              }
            }
          }
        }
      } else {
        this.emitLocal('user-joined-call', { roomId, participant });
      }

      // Announce to all peers in room
      this.publish(`astra/room/${roomId}/call-events`, {
        type: 'user-joined-call',
        roomId,
        participant
      });

      const existingParticipants = allParticipants.filter((p) => p.socketId !== this.id);

      return {
        success: true,
        participant,
        existingParticipants
      };
    }

    if (event === 'leave-call') {
      const targetRoomId = data?.roomId || this.currentCallRoomId;
      this.currentCallRoomId = null;
      if (!targetRoomId) {
        return { success: true };
      }

      let room = this.activeRooms.get(targetRoomId);
      let remainingParticipants = [];
      const isDirectCall = Boolean(room?.roomData?.isDirect) || targetRoomId.startsWith('dm-');
      if (room && room.activeCallParticipants) {
        if (isDirectCall) {
          room.activeCallParticipants.clear();
          remainingParticipants = [];
        } else {
          room.activeCallParticipants.delete(this.id);
          for (const [pid, p] of room.activeCallParticipants.entries()) {
            if (p.username === this.username) {
              room.activeCallParticipants.delete(pid);
            }
          }
          remainingParticipants = Array.from(room.activeCallParticipants.values());
        }
      }

      const leftUser = { socketId: this.id, username: this.username };
      this.publish(`astra/room/${targetRoomId}/call-events`, {
        type: 'user-left-call',
        roomId: targetRoomId,
        leftUser
      });
      this.emitLocal('user-left-call', { roomId: targetRoomId, leftUser, remainingParticipants });

      if (remainingParticipants.length === 0) {
        this.publish(`astra/room/${targetRoomId}/call-events`, {
          type: 'call-ended',
          roomId: targetRoomId,
          endedBy: this.id
        });
        this.emitLocal('call-ended', { roomId: targetRoomId });

        if (targetRoomId.startsWith('dm-')) {
          const parts = targetRoomId.slice(3).split('-');
          const myLower = (this.username || '').toLowerCase();
          const targetName = room?.roomData?.targetUser || parts.find((p) => p.toLowerCase() !== myLower);
          if (targetName) {
            const targetLower = targetName.toLowerCase();
            for (const [sid, u] of this.knownOnlineUsers.entries()) {
              if (sid !== this.id && u.username && u.username.toLowerCase() === targetLower) {
                this.publish(`astra/peer/${sid}/dm-call`, { type: 'call-ended', roomId: targetRoomId });
              }
            }
          }
        }
      }
      return { success: true };
    }

    if (event === 'update-call-media-state') {
      const { roomId, mediaState } = data;
      this.publish(`astra/room/${roomId}/call-events`, {
        type: 'user-call-media-state-changed',
        roomId,
        participant: {
          socketId: this.id,
          username: this.username,
          ...mediaState
        }
      });
      return { success: true };
    }

    if (event === 'call-signal') {
      const { roomId, targetSocketId, signalData } = data;
      this.publish(`astra/peer/${targetSocketId}/call`, {
        roomId,
        targetSocketId,
        senderSocketId: this.id,
        senderUsername: this.username,
        signalData
      });
      return { success: true };
    }

    // P2P File Transfer Signaling
    if (
      event === 'file-transfer-offer' ||
      event === 'file-transfer-response' ||
      event === 'file-transfer-signal' ||
      event === 'file-transfer-cancel' ||
      event === 'file-transfer-completed'
    ) {
      const targetSocketId = data.targetSocketId;
      const type = event.replace('file-transfer-', '');
      const signalPayload = {
        type,
        payload: {
          ...data,
          sender: { socketId: this.id, username: this.username }
        }
      };

      if (targetSocketId) {
        this.publish(`astra/peer/${targetSocketId}/file`, signalPayload);
      } else if (data.roomId) {
        this.publish(`astra/room/${data.roomId}/file`, signalPayload);
      }
      return { success: true };
    }

    return { success: true };
  }

  disconnect() {
    this.cleanupBeforeUnload();
    if (typeof window !== 'undefined' && this._unloadHandler) {
      window.removeEventListener('pagehide', this._unloadHandler);
      window.removeEventListener('beforeunload', this._unloadHandler);
      this._unloadHandler = null;
    }
    this.manuallyDisconnected = true;
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupTimers();
    this.knownOnlineUsers.clear();
    if (typeof window !== 'undefined') {
      window._astraKnownUsers = [];
    }
    if (this.ws) {
      try {
        // Send MQTT DISCONNECT (0xE0 0x00) after clearing presence cleanly
        this.sendRaw(new Uint8Array([0xE0, 0x00]));
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }
    this.connected = false;
  }
}
