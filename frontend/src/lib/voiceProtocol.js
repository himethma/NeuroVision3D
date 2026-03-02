/**
 * Binary WebSocket message encoder/decoder for Personaplex protocol.
 * Ported from personaplex/client/src/protocol/encoder.ts + types.ts
 *
 * Each WebSocket message starts with a 1-byte type indicator:
 *   0x00  Handshake
 *   0x01  Audio (Opus-compressed)
 *   0x02  Text  (UTF-8, incremental tokens)
 *   0x03  Control (action byte)
 *   0x04  Metadata (JSON)
 *   0x05  Error (UTF-8)
 *   0x06  Ping
 */

export const MSG_HANDSHAKE = 0x00;
export const MSG_AUDIO = 0x01;
export const MSG_TEXT = 0x02;
export const MSG_CONTROL = 0x03;
export const MSG_METADATA = 0x04;
export const MSG_ERROR = 0x05;
export const MSG_PING = 0x06;

/**
 * Wrap raw Opus data with the 0x01 audio header byte.
 * @param {Uint8Array} opusData
 * @returns {Uint8Array}
 */
export function encodeAudioMessage(opusData) {
  const msg = new Uint8Array(1 + opusData.length);
  msg[0] = MSG_AUDIO;
  msg.set(opusData, 1);
  return msg;
}

/**
 * Decode an incoming binary WebSocket message.
 * @param {Uint8Array} data  Raw bytes from the WebSocket frame.
 * @returns {{ type: string, data?: Uint8Array|string, action?: number }}
 */
export function decodeMessage(data) {
  const type = data[0];
  const payload = data.slice(1);

  switch (type) {
    case MSG_HANDSHAKE:
      return { type: 'handshake' };
    case MSG_AUDIO:
      return { type: 'audio', data: payload };
    case MSG_TEXT:
      return { type: 'text', data: new TextDecoder().decode(payload) };
    case MSG_CONTROL:
      return { type: 'control', action: payload[0] };
    case MSG_METADATA:
      return { type: 'metadata', data: JSON.parse(new TextDecoder().decode(payload)) };
    case MSG_ERROR:
      return { type: 'error', data: new TextDecoder().decode(payload) };
    case MSG_PING:
      return { type: 'ping' };
    default:
      return { type: 'unknown', raw: data };
  }
}
