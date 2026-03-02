import { useState, useRef, useCallback, useEffect } from 'react';
import Recorder from 'opus-recorder';
import encoderPath from 'opus-recorder/dist/encoderWorker.min.js?url';
import { encodeAudioMessage, decodeMessage } from '../lib/voiceProtocol';
import { createDecoderWorker, initDecoder } from '../lib/decoderWorkerSetup';

/**
 * Hook that orchestrates a full-duplex voice call with the Personaplex AI
 * via the NeuroVision backend WebSocket proxy.
 *
 * Combines:
 *  - WebSocket lifecycle (connect / disconnect)
 *  - Opus mic recording  (opus-recorder -> WebSocket)
 *  - Opus decode + AudioWorklet playback (WebSocket -> speaker)
 *  - Real-time text transcript accumulation
 *
 * @param {string} sessionId
 * @param {string} viewMode - 'patient' | 'radiologist'
 */
export default function useVoiceChat(sessionId, viewMode) {
  // ─── State ──────────────────────────────────────────────────────────
  const [status, setStatus] = useState('idle');
  // 'idle' | 'connecting' | 'processing' | 'active' | 'error' | 'ended'
  const [transcript, setTranscript] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState(null);

  // ─── Refs ───────────────────────────────────────────────────────────
  const wsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const workletRef = useRef(null);
  const analyserRef = useRef(null);
  const recorderRef = useRef(null);
  const decoderWorkerRef = useRef(null);
  const isMutedRef = useRef(false);
  const lastMessageTimeRef = useRef(null);
  const inactivityTimerRef = useRef(null);
  const micDurationRef = useRef(0);
  const cleanupCalledRef = useRef(false);

  // Keep the ref in sync with state
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // ─── Cleanup helper ─────────────────────────────────────────────────
  const cleanup = useCallback(() => {
    if (cleanupCalledRef.current) return;
    cleanupCalledRef.current = true;

    if (inactivityTimerRef.current) {
      clearInterval(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }

    if (recorderRef.current) {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
      recorderRef.current = null;
    }

    if (wsRef.current) {
      try { wsRef.current.close(); } catch { /* ignore */ }
      wsRef.current = null;
    }

    if (decoderWorkerRef.current) {
      decoderWorkerRef.current.terminate();
      decoderWorkerRef.current = null;
    }

    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch { /* ignore */ }
      audioCtxRef.current = null;
    }

    workletRef.current = null;
    analyserRef.current = null;
  }, []);

  // ─── Start call ─────────────────────────────────────────────────────
  const startCall = useCallback(async () => {
    if (status !== 'idle' && status !== 'ended' && status !== 'error') return;

    cleanupCalledRef.current = false;
    setError(null);
    setTranscript('');
    setStatus('connecting');
    micDurationRef.current = 0;

    try {
      // 1. AudioContext
      const audioCtx = new AudioContext();
      await audioCtx.resume(); // Required — context may start suspended outside direct user gesture
      audioCtxRef.current = audioCtx;

      // 2. AudioWorklet for playback
      await audioCtx.audioWorklet.addModule('/audio-processor.js');
      const worklet = new AudioWorkletNode(audioCtx, 'neurovision-voice-processor', {
        outputChannelCount: [1],
      });
      worklet.connect(audioCtx.destination);
      workletRef.current = worklet;

      // 3. AnalyserNode for waveform visualization
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      worklet.connect(analyser);
      analyserRef.current = analyser;

      // 4. Decoder worker (Opus -> PCM)
      const decoder = createDecoderWorker();
      decoderWorkerRef.current = decoder;

      decoder.onmessage = (e) => {
        if (!e.data) return;
        const pcm = e.data[0]; // Float32Array
        worklet.port.postMessage({ frame: pcm, type: 'audio', micDuration: micDurationRef.current });
      };

      await initDecoder(decoder, audioCtx.sampleRate);

      // 5. WebSocket to backend proxy
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${location.host}/api/voice/${sessionId}?view_mode=${viewMode}`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;
      lastMessageTimeRef.current = Date.now();

      ws.onopen = () => {
        setStatus('processing'); // Waiting for Personaplex handshake
      };

      ws.onmessage = (event) => {
        lastMessageTimeRef.current = Date.now();
        const msg = decodeMessage(new Uint8Array(event.data));

        switch (msg.type) {
          case 'handshake':
            setStatus('active');
            startMicRecording(audioCtx, ws);
            break;

          case 'audio':
            if (decoder) {
              decoder.postMessage(
                { command: 'decode', pages: msg.data },
                [msg.data.buffer],
              );
            }
            break;

          case 'text':
            setTranscript((prev) => prev + msg.data);
            break;

          case 'error':
            setError(msg.data);
            setStatus('error');
            break;

          default:
            break;
        }
      };

      ws.onerror = () => {
        setError('WebSocket connection failed. Is the voice server running?');
        setStatus('error');
      };

      ws.onclose = () => {
        if (status !== 'error') {
          setStatus('ended');
        }
        cleanup();
      };

      // 6. Inactivity timeout — only applies once the call is active.
      //    During 'processing', the model is loading system prompts and sends nothing.
      inactivityTimerRef.current = setInterval(() => {
        if (lastMessageTimeRef.current && Date.now() - lastMessageTimeRef.current > 10000) {
          // Only timeout if we've already received the handshake
          if (recorderRef.current) {
            cleanup();
            setStatus('ended');
          }
        }
      }, 500);

    } catch (err) {
      setError(err.message || 'Failed to start voice call');
      setStatus('error');
      cleanup();
    }
  }, [sessionId, viewMode, status, cleanup]);

  // ─── Mic recording via opus-recorder ────────────────────────────────
  function startMicRecording(audioCtx, ws) {
    const recorderOptions = {
      encoderPath,
      bufferLength: Math.round(960 * audioCtx.sampleRate / 24000),
      encoderFrameSize: 20,
      encoderSampleRate: 24000,
      maxFramesPerPage: 2,
      numberOfChannels: 1,
      recordingGain: 1,
      resampleQuality: 3,
      encoderComplexity: 0,
      encoderApplication: 2049, // OPUS_APPLICATION_VOIP
      streamPages: true,
      mediaTrackConstraints: {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      },
    };

    const recorder = new Recorder(recorderOptions);
    recorderRef.current = recorder;

    recorder.ondataavailable = (data) => {
      micDurationRef.current = recorder.encodedSamplePosition / 48000;
      if (!isMutedRef.current && ws.readyState === WebSocket.OPEN) {
        ws.send(encodeAudioMessage(new Uint8Array(data)));
      }
    };

    recorder.start();
  }

  // ─── End call ───────────────────────────────────────────────────────
  const endCall = useCallback(() => {
    cleanup();
    setStatus('ended');
  }, [cleanup]);

  // ─── Toggle mute ───────────────────────────────────────────────────
  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  // ─── Cleanup on unmount ─────────────────────────────────────────────
  useEffect(() => () => {
    cleanup();
  }, [cleanup]);

  return {
    status,
    transcript,
    isMuted,
    error,
    analyserNode: analyserRef.current,
    startCall,
    endCall,
    toggleMute,
  };
}
