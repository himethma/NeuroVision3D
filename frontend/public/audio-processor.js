/**
 * AudioWorklet processor for Personaplex voice playback.
 * Ported from personaplex/client/src/audio-processor.ts
 *
 * Buffers decoded PCM audio frames received via postMessage and outputs
 * them at the AudioContext's sample rate. Includes dynamic buffer sizing,
 * packet dropping when falling behind, and fade-in/fade-out to avoid clicks.
 */

/* global sampleRate, currentFrame, currentTime, registerProcessor, AudioWorkletProcessor */

function asMs(samples) {
  return (samples * 1000 / sampleRate).toFixed(1);
}

function asSamples(ms) {
  return Math.round(ms * sampleRate / 1000);
}

class NeuroVisionVoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    // Buffer parameters (in samples)
    const frameSize = asSamples(80);
    this.initialBufferSamples = 1 * frameSize;
    this.partialBufferSamples = asSamples(10);
    this.maxBufferSamples = asSamples(10);

    // Adaptive increments
    this.partialBufferIncrement = asSamples(5);
    this.maxPartialWithIncrements = asSamples(80);
    this.maxBufferSamplesIncrement = asSamples(5);
    this.maxMaxBufferWithIncrements = asSamples(80);

    this.initState();

    this.port.onmessage = (event) => {
      if (event.data.type === 'reset') {
        this.initState();
        return;
      }

      const frame = event.data.frame;
      this.frames.push(frame);

      if (this.currentSamples() >= this.initialBufferSamples && !this.started) {
        this.start();
      }

      // Drop packets if buffer is too large
      if (this.currentSamples() >= this.totalMaxBufferSamples()) {
        const target = this.initialBufferSamples + this.partialBufferSamples;
        while (this.currentSamples() > target) {
          const first = this.frames[0];
          let toRemove = this.currentSamples() - target;
          toRemove = Math.min(first.length - this.offsetInFirstBuffer, toRemove);
          this.offsetInFirstBuffer += toRemove;
          this.timeInStream += toRemove / sampleRate;
          if (this.offsetInFirstBuffer === first.length) {
            this.frames.shift();
            this.offsetInFirstBuffer = 0;
          }
        }
        this.maxBufferSamples += this.maxBufferSamplesIncrement;
        this.maxBufferSamples = Math.min(this.maxMaxBufferWithIncrements, this.maxBufferSamples);
      }

      // Report stats back to main thread
      this.port.postMessage({
        totalAudioPlayed: this.totalAudioPlayed,
        actualAudioPlayed: this.actualAudioPlayed,
        delay: event.data.micDuration - this.timeInStream,
        minDelay: this.minDelay,
        maxDelay: this.maxDelay,
      });
    };
  }

  initState() {
    this.frames = [];
    this.offsetInFirstBuffer = 0;
    this.firstOut = false;
    this.remainingPartialBufferSamples = 0;
    this.timeInStream = 0;
    this.started = false;

    // Metrics
    this.totalAudioPlayed = 0;
    this.actualAudioPlayed = 0;
    this.maxDelay = 0;
    this.minDelay = 2000;

    // Reset adaptive buffer params
    this.partialBufferSamples = asSamples(10);
    this.maxBufferSamples = asSamples(10);
  }

  totalMaxBufferSamples() {
    return this.maxBufferSamples + this.partialBufferSamples + this.initialBufferSamples;
  }

  currentSamples() {
    let samples = 0;
    for (let k = 0; k < this.frames.length; k++) {
      samples += this.frames[k].length;
    }
    samples -= this.offsetInFirstBuffer;
    return samples;
  }

  start() {
    this.started = true;
    this.remainingPartialBufferSamples = this.partialBufferSamples;
    this.firstOut = true;
  }

  canPlay() {
    return this.started && this.frames.length > 0 && this.remainingPartialBufferSamples <= 0;
  }

  process(_inputs, outputs) {
    if (this.canPlay()) {
      const delay = this.currentSamples() / sampleRate;
      this.maxDelay = Math.max(this.maxDelay, delay);
      this.minDelay = Math.min(this.minDelay, delay);
    }

    const output = outputs[0][0];

    if (!this.canPlay()) {
      if (this.actualAudioPlayed > 0) {
        this.totalAudioPlayed += output.length / sampleRate;
      }
      this.remainingPartialBufferSamples -= output.length;
      return true;
    }

    let outIdx = 0;
    while (outIdx < output.length && this.frames.length) {
      const first = this.frames[0];
      const toCopy = Math.min(first.length - this.offsetInFirstBuffer, output.length - outIdx);
      output.set(first.subarray(this.offsetInFirstBuffer, this.offsetInFirstBuffer + toCopy), outIdx);
      this.offsetInFirstBuffer += toCopy;
      outIdx += toCopy;
      if (this.offsetInFirstBuffer === first.length) {
        this.offsetInFirstBuffer = 0;
        this.frames.shift();
      }
    }

    // Fade-in on first output to avoid click
    if (this.firstOut) {
      this.firstOut = false;
      for (let i = 0; i < outIdx; i++) {
        output[i] *= i / outIdx;
      }
    }

    // Ran out of buffer — fade-out and wait to refill
    if (outIdx < output.length) {
      this.partialBufferSamples += this.partialBufferIncrement;
      this.partialBufferSamples = Math.min(this.partialBufferSamples, this.maxPartialWithIncrements);
      this.started = false;
      for (let i = 0; i < outIdx; i++) {
        output[i] *= (outIdx - i) / outIdx;
      }
    }

    this.totalAudioPlayed += output.length / sampleRate;
    this.actualAudioPlayed += outIdx / sampleRate;
    this.timeInStream += outIdx / sampleRate;
    return true;
  }
}

registerProcessor('neurovision-voice-processor', NeuroVisionVoiceProcessor);
