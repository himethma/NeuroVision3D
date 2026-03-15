import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  createLocalAudioTrack,
} from 'livekit-client';
import { getVoiceChatToken } from '../services/api';

/**
 * Hook for in-chat voice mode using LiveKit.
 *
 * Manages the LiveKit room connection, local mic track, remote agent audio,
 * and data-channel messages used to sync voice interactions as chat bubbles.
 *
 * @param {Object} params
 * @param {string}   params.sessionId
 * @param {string}   params.conversationId
 * @param {string}   params.viewMode
 * @param {Object}   params.llmSettings
 * @param {function} params.onUserMessage       – ({content, timestamp}) when STT produces final user text
 * @param {function} params.onAssistantMessage   – ({content, timestamp}) when agent finishes speaking
 * @param {function} params.onConversationId     – (convId) if a new conversation was created
 */
export default function useVoiceModeChat({
  sessionId,
  conversationId,
  viewMode,
  llmSettings,
  onUserMessage,
  onAssistantMessage,
  onConversationId,
}) {
  const [isActive, setIsActive] = useState(false);
  const [status, setStatus] = useState('idle');
  // 'idle' | 'connecting' | 'connected' | 'error'
  const [error, setError] = useState(null);
  const [isMuted, setIsMuted] = useState(false);

  const roomRef = useRef(null);
  const localTrackRef = useRef(null);
  const analyserRef = useRef(null);
  const audioContextRef = useRef(null);

  // Stable callback refs so Room event handlers don't go stale.
  const onUserMessageRef = useRef(onUserMessage);
  const onAssistantMessageRef = useRef(onAssistantMessage);
  useEffect(() => { onUserMessageRef.current = onUserMessage; }, [onUserMessage]);
  useEffect(() => { onAssistantMessageRef.current = onAssistantMessage; }, [onAssistantMessage]);

  // ── Data channel handler ────────────────────────────────────────────
  const handleDataReceived = useCallback((payload, participant) => {
    // Only process messages from the agent (not ourself)
    if (participant?.identity?.startsWith('user-')) return;

    try {
      const msg = JSON.parse(new TextDecoder().decode(payload));
      switch (msg.type) {
        case 'voice_user_message':
          onUserMessageRef.current?.({ content: msg.content, timestamp: msg.timestamp });
          break;
        case 'voice_assistant_message':
          onAssistantMessageRef.current?.({ content: msg.content, timestamp: msg.timestamp });
          break;
      }
    } catch {
      // ignore non-JSON data
    }
  }, []);

  // ── Connect ─────────────────────────────────────────────────────────
  const connect = useCallback(async () => {
    if (!sessionId) return;
    setStatus('connecting');
    setError(null);

    try {
      const tokenRes = await getVoiceChatToken(sessionId, {
        view_mode: viewMode,
        conversation_id: conversationId || null,
        llm_settings: llmSettings,
      });

      const { token, url, conversation_id: resolvedConvId } = tokenRes.data;

      if (resolvedConvId && resolvedConvId !== conversationId) {
        onConversationId?.(resolvedConvId);
      }

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });

      room.on(RoomEvent.DataReceived, handleDataReceived);

      room.on(RoomEvent.Disconnected, () => {
        setStatus('idle');
        setIsActive(false);
      });

      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) {
          const el = track.attach();
          el.id = 'voice-mode-agent-audio';
          document.body.appendChild(el);
        }
      });

      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((el) => el.remove());
      });

      await room.connect(url, token);
      roomRef.current = room;

      // Publish local mic
      const localTrack = await createLocalAudioTrack({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      await room.localParticipant.publishTrack(localTrack);
      localTrackRef.current = localTrack;

      // AnalyserNode for waveform visualisation
      const audioCtx = new AudioContext();
      const stream = new MediaStream([localTrack.mediaStreamTrack]);
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;
      audioContextRef.current = audioCtx;

      setStatus('connected');
      setIsActive(true);
    } catch (err) {
      setError(err.message || 'Failed to start voice mode');
      setStatus('error');
      setIsActive(false);
    }
  }, [sessionId, conversationId, viewMode, llmSettings, handleDataReceived, onConversationId]);

  // ── Disconnect ──────────────────────────────────────────────────────
  const disconnect = useCallback(() => {
    const agentAudio = document.getElementById('voice-mode-agent-audio');
    if (agentAudio) agentAudio.remove();

    if (localTrackRef.current) {
      localTrackRef.current.stop();
      localTrackRef.current = null;
    }

    if (roomRef.current) {
      roomRef.current.disconnect();
      roomRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    analyserRef.current = null;
    setIsActive(false);
    setStatus('idle');
    setIsMuted(false);
  }, []);

  // ── Toggle ──────────────────────────────────────────────────────────
  const toggleVoiceMode = useCallback(() => {
    if (isActive) disconnect();
    else connect();
  }, [isActive, connect, disconnect]);

  // ── Mute ────────────────────────────────────────────────────────────
  const toggleMute = useCallback(() => {
    if (!localTrackRef.current) return;
    const next = !isMuted;
    if (next) localTrackRef.current.mute();
    else localTrackRef.current.unmute();
    setIsMuted(next);
  }, [isMuted]);

  // Cleanup on unmount
  useEffect(() => () => disconnect(), [disconnect]);

  return {
    isActive,
    status,
    error,
    isMuted,
    analyserNode: analyserRef.current,
    toggleVoiceMode,
    toggleMute,
    disconnect,
  };
}
