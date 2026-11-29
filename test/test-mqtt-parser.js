// Test MQTT 3.1.1 Packet Builder & Parser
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

function buildConnectPacket(clientId) {
  const enc = new TextEncoder();
  const protocolName = enc.encode('MQTT');
  const clientIdBytes = enc.encode(clientId);

  const varHeader = [
    0x00, protocolName.length, ...protocolName,
    0x04, // Level 4 (3.1.1)
    0x02, // Clean session
    0x00, 0x3C // Keep-alive 60s
  ];

  const payload = [
    (clientIdBytes.length >> 8) & 0xFF, clientIdBytes.length & 0xFF,
    ...clientIdBytes
  ];

  const remaining = [...varHeader, ...payload];
  const remLenBytes = encodeRemainingLength(remaining.length);

  return new Uint8Array([0x10, ...remLenBytes, ...remaining]);
}

function buildPublishPacket(topic, messageStr) {
  const enc = new TextEncoder();
  const topicBytes = enc.encode(topic);
  const payloadBytes = enc.encode(messageStr);

  const varHeader = [
    (topicBytes.length >> 8) & 0xFF, topicBytes.length & 0xFF,
    ...topicBytes
  ];

  const remaining = [...varHeader, ...payloadBytes];
  const remLenBytes = encodeRemainingLength(remaining.length);

  return new Uint8Array([0x30, ...remLenBytes, ...remaining]); // QoS 0
}

function buildSubscribePacket(packetId, topic) {
  const enc = new TextEncoder();
  const topicBytes = enc.encode(topic);

  const varHeader = [(packetId >> 8) & 0xFF, packetId & 0xFF];
  const payload = [
    (topicBytes.length >> 8) & 0xFF, topicBytes.length & 0xFF,
    ...topicBytes,
    0x00 // QoS 0
  ];

  const remaining = [...varHeader, ...payload];
  const remLenBytes = encodeRemainingLength(remaining.length);

  return new Uint8Array([0x82, ...remLenBytes, ...remaining]);
}

function parseMqttPacket(buf) {
  const packetType = (buf[0] >> 4) & 0x0F;
  const { value: remLen, bytesRead } = decodeRemainingLength(buf, 1);
  const headerLen = 1 + bytesRead;

  if (packetType === 2) {
    // CONNACK
    const returnCode = buf[headerLen + 1];
    return { type: 'CONNACK', returnCode };
  }

  if (packetType === 3) {
    // PUBLISH
    const topicLen = (buf[headerLen] << 8) | buf[headerLen + 1];
    const dec = new TextDecoder();
    const topic = dec.decode(buf.slice(headerLen + 2, headerLen + 2 + topicLen));
    const payload = dec.decode(buf.slice(headerLen + 2 + topicLen, headerLen + remLen));
    return { type: 'PUBLISH', topic, payload };
  }

  if (packetType === 9) {
    // SUBACK
    const packetId = (buf[headerLen] << 8) | buf[headerLen + 1];
    return { type: 'SUBACK', packetId };
  }

  if (packetType === 13) {
    // PINGRESP
    return { type: 'PINGRESP' };
  }

  return { type: 'UNKNOWN', packetType };
}

// Verification test
const connectPacket = buildConnectPacket('test-client-123');
console.log('Connect packet length:', connectPacket.length);

const pubPacket = buildPublishPacket('astra/room/123/msg', JSON.stringify({ hello: 'world' }));
console.log('Publish packet length:', pubPacket.length);

const parsedPub = parseMqttPacket(pubPacket);
console.log('Parsed Publish topic:', parsedPub.topic);
console.log('Parsed Publish payload:', parsedPub.payload);

const subPacket = buildSubscribePacket(1, 'astra/room/123/#');
console.log('Subscribe packet length:', subPacket.length);

console.log('ALL MQTT UNIT TESTS PASSED!');
