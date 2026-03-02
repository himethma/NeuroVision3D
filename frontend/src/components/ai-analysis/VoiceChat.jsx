import { useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import useVoiceChat from '../../hooks/useVoiceChat';
import VoiceWaveform from './VoiceWaveform';

/**
 * Full-viewport voice call overlay.
 * Replaces the text chat with a voice-focused UI when active.
 * Rendered via React portal to document.body (same pattern as FullScreenChat).
 */
export default function VoiceChat({ isOpen, onClose, sessionId, viewMode }) {
  const {
    status,
    transcript,
    isMuted,
    error,
    analyserNode,
    startCall,
    endCall,
    toggleMute,
  } = useVoiceChat(sessionId, viewMode);

  const transcriptEndRef = useRef(null);

  // Auto-start call when overlay opens
  useEffect(() => {
    if (isOpen && (status === 'idle' || status === 'ended' || status === 'error')) {
      startCall();
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  // Escape key to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClose = useCallback(() => {
    endCall();
    onClose();
  }, [endCall, onClose]);

  if (!isOpen) return null;

  const isActive = status === 'active';
  const isConnecting = status === 'connecting' || status === 'processing';
  const isEnded = status === 'ended';
  const isError = status === 'error';

  const modeLabel = viewMode === 'radiologist' ? 'Radiologist Assistant' : 'Patient Assistant';

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900 text-white flex flex-col overflow-hidden font-display">
      {/* Header */}
      <div className="flex-none flex items-center justify-between px-6 py-4 bg-slate-800/80 border-b border-slate-700/50 backdrop-blur-sm">
        <div className="flex items-center gap-4">
          <div className="size-10 rounded-full bg-indigo-500/20 flex items-center justify-center">
            <span className="material-symbols-outlined text-2xl text-indigo-400">record_voice_over</span>
          </div>
          <div>
            <h2 className="text-white text-xl font-bold leading-tight">NeuroVision Voice Copilot</h2>
            <div className="flex items-center gap-2 mt-0.5">
              {isActive && <span className="size-2 bg-green-400 rounded-full animate-pulse" />}
              {isConnecting && <span className="size-2 bg-amber-400 rounded-full animate-pulse" />}
              {isError && <span className="size-2 bg-red-400 rounded-full" />}
              {isEnded && <span className="size-2 bg-slate-500 rounded-full" />}
              <span className="text-slate-400 text-sm font-medium">
                {modeLabel}
                {sessionId ? ` • Session #${sessionId.slice(0, 8)}` : ''}
              </span>
            </div>
          </div>
        </div>
        <button
          className="flex items-center gap-2 px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg border border-red-500/30 transition-colors text-sm font-medium"
          onClick={handleClose}
          type="button"
        >
          <span className="material-symbols-outlined text-[18px]">call_end</span>
          <span>End Call</span>
        </button>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col items-center justify-center gap-6 px-6">
        {/* Waveform visualizer */}
        <div className="flex flex-col items-center gap-4">
          <VoiceWaveform analyserNode={analyserNode} isActive={isActive} />

          {/* Status text */}
          <div className="text-center">
            {isConnecting && status === 'connecting' && (
              <div className="flex items-center gap-2 text-amber-400">
                <span className="material-symbols-outlined text-lg animate-spin">sync</span>
                <span className="text-sm font-medium">Connecting to voice AI...</span>
              </div>
            )}
            {isConnecting && status === 'processing' && (
              <div className="flex items-center gap-2 text-amber-400">
                <span className="material-symbols-outlined text-lg animate-spin">sync</span>
                <span className="text-sm font-medium">Processing medical context...</span>
              </div>
            )}
            {isActive && (
              <div className="flex items-center gap-2 text-green-400">
                <span className="size-2 bg-green-400 rounded-full animate-pulse" />
                <span className="text-sm font-medium">
                  {isMuted ? 'Muted — AI can\'t hear you' : 'Connected — Listening...'}
                </span>
              </div>
            )}
            {isEnded && (
              <span className="text-slate-400 text-sm font-medium">Call ended</span>
            )}
            {isError && error && (
              <div className="flex items-center gap-2 text-red-400 max-w-md">
                <span className="material-symbols-outlined text-lg">error</span>
                <span className="text-sm">{error}</span>
              </div>
            )}
          </div>
        </div>

        {/* Transcript */}
        {transcript && (
          <div className="w-full max-w-2xl max-h-48 overflow-y-auto bg-slate-800/60 rounded-xl border border-slate-700/50 p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="material-symbols-outlined text-sm text-slate-500">subtitles</span>
              <span className="text-xs font-medium text-slate-500 uppercase tracking-wide">AI Transcript</span>
            </div>
            <p className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">
              {transcript}
            </p>
            <div ref={transcriptEndRef} />
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="flex-none flex items-center justify-center gap-6 px-6 py-8">
        {/* Mute button */}
        <button
          className={`size-16 rounded-full flex items-center justify-center transition-all ${
            isMuted
              ? 'bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/30'
              : 'bg-slate-700 hover:bg-slate-600 text-white'
          } ${!isActive ? 'opacity-50 cursor-not-allowed' : ''}`}
          onClick={toggleMute}
          disabled={!isActive}
          type="button"
          title={isMuted ? 'Unmute' : 'Mute'}
        >
          <span className="material-symbols-outlined text-2xl">
            {isMuted ? 'mic_off' : 'mic'}
          </span>
        </button>

        {/* End call button */}
        <button
          className="size-16 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center transition-all shadow-lg shadow-red-500/30"
          onClick={handleClose}
          type="button"
          title="End call"
        >
          <span className="material-symbols-outlined text-2xl">call_end</span>
        </button>
      </div>

      {/* Disclaimer */}
      <div className="flex-none text-center pb-4">
        <p className="text-xs text-slate-600">
          AI voice responses are adjunctive. Final diagnosis requires pathological confirmation.
        </p>
      </div>
    </div>,
    document.body,
  );
}
