/**
 * Decoder worker utilities for Personaplex Opus audio decoding.
 * Ported from personaplex/client/src/decoder/decoderWorker.ts
 *
 * Uses the opus-recorder decoderWorker.min.js file (copied to public/assets/)
 * to decode incoming Opus audio from the Personaplex server into PCM Float32.
 */

/**
 * Minimal valid Ogg BOS page with OpusHead header (mono, 48 kHz).
 * Sending this to the decoder worker triggers its internal init()
 * so that subsequent decode commands work immediately.
 */
function createWarmupBosPage() {
  const opusHead = new Uint8Array([
    0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, // "OpusHead"
    0x01,       // Version 1
    0x01,       // 1 channel (mono)
    0x38, 0x01, // Pre-skip: 312 samples (little-endian)
    0x80, 0xbb, 0x00, 0x00, // Sample rate: 48000 Hz (little-endian)
    0x00, 0x00, // Output gain: 0
    0x00,       // Channel mapping: 0 (mono/stereo)
  ]);

  const pageHeader = new Uint8Array([
    0x4f, 0x67, 0x67, 0x53, // "OggS"
    0x00,       // Version 0
    0x02,       // BOS flag
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, // Granule: 0
    0x01, 0x00, 0x00, 0x00, // Stream serial: 1
    0x00, 0x00, 0x00, 0x00, // Page sequence: 0
    0x00, 0x00, 0x00, 0x00, // CRC (decoder ignores)
    0x01,       // 1 segment
    0x13,       // Segment size: 19 bytes (OpusHead)
  ]);

  const bosPage = new Uint8Array(pageHeader.length + opusHead.length);
  bosPage.set(pageHeader, 0);
  bosPage.set(opusHead, pageHeader.length);
  return bosPage;
}

/**
 * Create a fresh decoder worker backed by the Opus WASM decoder.
 * @returns {Worker}
 */
export function createDecoderWorker() {
  return new Worker('/assets/decoderWorker.min.js');
}

/**
 * Send init + warmup commands to a decoder worker.
 * Resolves after the worker has had time to load WASM and process the BOS page.
 *
 * @param {Worker} worker
 * @param {number} audioContextSampleRate - The AudioContext's sample rate (e.g. 48000)
 * @returns {Promise<void>}
 */
export function initDecoder(worker, audioContextSampleRate) {
  return new Promise((resolve) => {
    worker.postMessage({
      command: 'init',
      bufferLength: 960 * audioContextSampleRate / 24000,
      decoderSampleRate: 24000,
      outputBufferSampleRate: audioContextSampleRate,
      resampleQuality: 0,
    });

    // Send warmup BOS page after a short delay to let init() finish
    setTimeout(() => {
      worker.postMessage({
        command: 'decode',
        pages: createWarmupBosPage(),
      });
    }, 100);

    // Allow time for WASM load + init + BOS processing
    setTimeout(resolve, 1000);
  });
}
