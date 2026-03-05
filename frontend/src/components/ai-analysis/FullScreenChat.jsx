import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useToast } from '../../context/ToastContext';
import { transcribeAudio } from '../../services/api';
import ChatMessage from './ChatMessage';
import AttachSliceModal from './AttachSliceModal';

function normalizeTranscript(baseText, transcriptText) {
  const base = baseText.trim();
  const transcript = transcriptText.trim();

  if (!base) return transcript;
  if (!transcript) return base;
  return `${base} ${transcript}`;
}

/**
 * Concatenate an array of Float32Arrays into a single Float32Array.
 */
function concatFloat32Arrays(chunks) {
  if (chunks.length === 0) return new Float32Array(0);
  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/**
 * Full-viewport chat overlay matching the Stitch design.
 * Rendered via React portal to document.body.
 */
export default function FullScreenChat({
  isOpen,
  onMinimize,
  onStartVoiceCall,
  messages,
  isStreaming,
  streamingContent,
  streamingToolResults,
  onSendMessage,
  suggestedQuestions,
  sessionId,
}) {
  const { addToast } = useToast();
  const [inputValue, setInputValue] = useState('');
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSliceModalOpen, setIsSliceModalOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  // MedASR audio recording refs
  const audioContextRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const processorNodeRef = useRef(null);
  const gainNodeRef = useRef(null);
  const audioChunksRef = useRef([]);
  const sampleRateRef = useRef(48000);
  const dictationBaseRef = useRef('');
  const transcriptionIntervalRef = useRef(null);
  const pendingRequestRef = useRef(null);

  const isDictationActive = isDictating;

  const resizeTextarea = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, []);

  // ── Send accumulated audio to MedASR backend for transcription ──────────
  const sendForTranscription = useCallback(async (isFinal = false) => {
    // Cancel any in-flight interim request
    if (pendingRequestRef.current) {
      pendingRequestRef.current.abort();
      pendingRequestRef.current = null;
    }

    const samples = concatFloat32Arrays(audioChunksRef.current);
    if (samples.length === 0) {
      if (isFinal) setIsTranscribing(false);
      return;
    }

    const controller = new AbortController();
    pendingRequestRef.current = controller;

    try {
      if (isFinal) setIsTranscribing(true);
      const response = await transcribeAudio(
        samples.buffer,
        sampleRateRef.current,
        controller.signal,
      );

      if (!controller.signal.aborted && response?.data?.text) {
        setInputValue(normalizeTranscript(dictationBaseRef.current, response.data.text));
      }
    } catch (err) {
      if (err.name === 'AbortError' || err.name === 'CanceledError') return;
      if (isFinal) {
        addToast('Transcription failed. Please try again.', 'warning', 5000);
      }
    } finally {
      if (pendingRequestRef.current === controller) {
        pendingRequestRef.current = null;
      }
      if (isFinal) setIsTranscribing(false);
    }
  }, [addToast]);

  // ── Tear down audio nodes without triggering a final transcription ──────
  const disposeAudioRecording = useCallback(() => {
    if (pendingRequestRef.current) {
      pendingRequestRef.current.abort();
      pendingRequestRef.current = null;
    }

    if (transcriptionIntervalRef.current) {
      clearInterval(transcriptionIntervalRef.current);
      transcriptionIntervalRef.current = null;
    }

    if (processorNodeRef.current) {
      processorNodeRef.current.disconnect();
      processorNodeRef.current.onaudioprocess = null;
      processorNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (gainNodeRef.current) {
      gainNodeRef.current.disconnect();
      gainNodeRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    audioChunksRef.current = [];
    setIsDictating(false);
    setIsTranscribing(false);
  }, []);

  // ── Stop dictation gracefully and send final audio for transcription ────
  const stopDictation = useCallback(() => {
    if (transcriptionIntervalRef.current) {
      clearInterval(transcriptionIntervalRef.current);
      transcriptionIntervalRef.current = null;
    }

    if (processorNodeRef.current) {
      processorNodeRef.current.disconnect();
      processorNodeRef.current.onaudioprocess = null;
      processorNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (gainNodeRef.current) {
      gainNodeRef.current.disconnect();
      gainNodeRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    setIsDictating(false);

    // Fire final transcription (uses sampleRateRef + audioChunksRef which are still populated)
    sendForTranscription(true);
  }, [sendForTranscription]);

  const handleMinimize = useCallback(() => {
    disposeAudioRecording();
    onMinimize();
  }, [onMinimize, disposeAudioRecording]);

  // ── Mic button: start / stop MedASR-backed dictation ────────────────────
  const handleMicClick = useCallback(async () => {
    if (isDictationActive) {
      stopDictation();
      return;
    }

    if (isStreaming || isTranscribing) {
      addToast('Please wait for the current operation to finish.', 'info', 4000);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      // ScriptProcessorNode needs to be connected to destination to fire,
      // so route through a zero-gain node to keep speakers silent.
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const gain = audioCtx.createGain();
      gain.gain.value = 0;

      audioChunksRef.current = [];
      sampleRateRef.current = audioCtx.sampleRate;

      processor.onaudioprocess = (e) => {
        const channelData = e.inputBuffer.getChannelData(0);
        audioChunksRef.current.push(new Float32Array(channelData));
      };

      source.connect(processor);
      processor.connect(gain);
      gain.connect(audioCtx.destination);

      audioContextRef.current = audioCtx;
      mediaStreamRef.current = stream;
      sourceNodeRef.current = source;
      processorNodeRef.current = processor;
      gainNodeRef.current = gain;
      dictationBaseRef.current = inputValue;

      setIsDictating(true);

      // Periodically send accumulated audio for interim transcription
      transcriptionIntervalRef.current = setInterval(() => {
        sendForTranscription(false);
      }, 4000);
    } catch (err) {
      if (err.name === 'NotAllowedError') {
        addToast('Microphone permission was denied. Enable microphone access to use dictation.', 'warning', 6000);
      } else if (err.name === 'NotFoundError') {
        addToast('No microphone was detected. Connect a microphone and try again.', 'warning', 6000);
      } else {
        addToast('Could not start voice dictation. Please try again.', 'warning', 5000);
      }
    }
  }, [
    isDictationActive,
    stopDictation,
    isStreaming,
    isTranscribing,
    addToast,
    inputValue,
    sendForTranscription,
  ]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        if (isSliceModalOpen) {
          setIsSliceModalOpen(false);
        } else {
          handleMinimize();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, handleMinimize, isSliceModalOpen]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  // Auto-resize textarea for keyboard and programmatic updates.
  useEffect(() => {
    resizeTextarea();
  }, [inputValue, resizeTextarea]);

  // Stop active recording when overlay closes.
  useEffect(() => {
    if (!isOpen) {
      disposeAudioRecording();
    }
  }, [isOpen, disposeAudioRecording]);

  // Cleanup on unmount.
  useEffect(() => () => {
    disposeAudioRecording();
  }, [disposeAudioRecording]);

  const handleTextareaChange = useCallback((e) => {
    setInputValue(e.target.value);
  }, []);

  const handleSubmit = useCallback(() => {
    if (!inputValue.trim() || isStreaming || isDictationActive || isTranscribing) return;
    const images = attachments.map((a) => ({
      plane: a.plane,
      sliceIndex: a.sliceIndex,
      base64: a.base64,
    }));
    onSendMessage(inputValue.trim(), images);
    setInputValue('');
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [inputValue, isStreaming, isDictationActive, isTranscribing, onSendMessage, attachments]);

  const handleAttachSlice = useCallback((attachment) => {
    setAttachments((prev) => [
      ...prev,
      { ...attachment, id: crypto.randomUUID() },
    ]);
  }, []);

  const handleRemoveAttachment = useCallback((id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleKeyDown = useCallback((e) => {
    if (isDictationActive || isTranscribing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }, [isDictationActive, isTranscribing, handleSubmit]);

  if (!isOpen) return null;

  const showEmptyState = messages.length === 0 && !isStreaming;
  const micLabel = isDictationActive ? 'Stop dictation' : 'Start dictation';

  let placeholderText = 'Ask follow-up questions...';
  if (isDictationActive) placeholderText = 'Listening\u2026';
  if (isTranscribing) placeholderText = 'Transcribing\u2026';

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-50 font-display text-slate-900 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex-none flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200 shadow-sm z-20">
        <div className="flex items-center gap-4">
          <div className="size-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-2xl">neurology</span>
          </div>
          <div>
            <h2 className="text-slate-900 text-xl font-bold leading-tight">NeuroVision AI Copilot</h2>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="size-2 bg-green-500 rounded-full animate-pulse" />
              <span className="text-slate-500 text-sm font-medium">
                Online{sessionId ? ` \u2022 Context: Session #${sessionId.slice(0, 8)}` : ''}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            className="flex items-center gap-2 px-4 py-2 bg-green-50 hover:bg-green-100 text-green-700 rounded-lg border border-green-200 transition-colors text-sm font-medium"
            onClick={onStartVoiceCall}
            type="button"
          >
            <span className="material-symbols-outlined text-[18px]">call</span>
            <span>Voice Call</span>
          </button>
          <button
            className="flex items-center gap-2 px-4 py-2 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-lg border border-slate-200 transition-colors text-sm font-medium"
            onClick={handleMinimize}
            type="button"
          >
            <span className="material-symbols-outlined text-[18px]">dock_to_bottom</span>
            <span>Minimize</span>
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-8 bg-slate-50">
        <div className="max-w-5xl mx-auto w-full space-y-8">
          {/* Empty state */}
          {showEmptyState && (
            <div className="flex flex-col items-center justify-center h-full min-h-[300px] text-center">
              <div className="size-16 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-4">
                <span className="material-symbols-outlined text-3xl">smart_toy</span>
              </div>
              <h3 className="text-lg font-bold text-slate-900 mb-2">NeuroVision AI Copilot</h3>
              <p className="text-slate-500 text-sm max-w-md mb-6">
                Ask questions about your brain tumor analysis results. I can help interpret findings, explain medical terms, and generate annotated MRI views.
              </p>
              {suggestedQuestions?.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2">
                  {suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      className="bg-white hover:bg-slate-50 text-slate-600 text-sm px-4 py-2 rounded-full border border-slate-200 shadow-sm transition-colors"
                      onClick={() => {
                        onSendMessage(q);
                      }}
                      type="button"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Rendered messages */}
          {messages.map((msg) => (
            <ChatMessage key={msg.id} message={msg} />
          ))}

          {/* Currently streaming message */}
          {isStreaming && (
            <ChatMessage
              message={{
                id: 'streaming',
                role: 'assistant',
                content: '',
                timestamp: null,
                images: [],
                toolCalls: [],
              }}
              isStreaming
              streamingContent={streamingContent}
              streamingToolResults={streamingToolResults}
            />
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input Area */}
      <div className="flex-none p-6 pb-8 bg-white border-t border-slate-200 shadow-[0_-4px_20px_-5px_rgba(0,0,0,0.05)] z-20">
        <div className="max-w-4xl mx-auto w-full relative">
          {/* Action pills floating above input */}
          <div className="absolute -top-14 left-0 flex gap-3">
            <button
              className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-slate-50 text-slate-600 text-sm font-bold rounded-full border border-slate-200 shadow-sm transition-all hover:shadow-md"
              onClick={() => setIsSliceModalOpen(true)}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px] text-primary">add_photo_alternate</span>
              Attach Slice
            </button>
            <button
              className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-slate-50 text-slate-600 text-sm font-bold rounded-full border border-slate-200 shadow-sm transition-all hover:shadow-md"
              type="button"
            >
              <span className="material-symbols-outlined text-[18px] text-primary">topic</span>
              Reference Report
            </button>
          </div>

          {/* Attachment thumbnails */}
          {attachments.length > 0 && (
            <div className="flex gap-2 mb-3 flex-wrap">
              {attachments.map((att) => (
                <div key={att.id} className="relative group">
                  <img
                    src={`data:image/png;base64,${att.base64}`}
                    alt={`${att.plane} slice ${att.sliceIndex}`}
                    className="w-16 h-16 rounded-lg border border-slate-200 object-cover shadow-sm"
                  />
                  <div className="absolute -top-1 -right-1 text-[9px] bg-primary text-white px-1 rounded font-bold uppercase">
                    {att.plane}
                  </div>
                  <button
                    onClick={() => handleRemoveAttachment(att.id)}
                    className="absolute -top-2 -left-2 size-5 bg-red-500 text-white rounded-full flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                    type="button"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Input with gradient glow */}
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-2xl blur opacity-20 group-focus-within:opacity-40 transition duration-500" />
            <div className="relative flex gap-4 bg-white p-2 pr-3 rounded-2xl border border-slate-200 shadow-sm items-end">
              <button
                aria-label={micLabel}
                aria-pressed={isDictationActive}
                className={`p-3 transition-colors rounded-xl flex-none ${
                  isDictationActive
                    ? 'text-red-600 bg-red-50 hover:bg-red-100'
                    : isTranscribing
                      ? 'text-amber-600 bg-amber-50 cursor-wait'
                      : 'text-slate-400 hover:text-primary hover:bg-slate-50'
                }`}
                onClick={handleMicClick}
                disabled={isTranscribing}
                title={isTranscribing ? 'Transcribing...' : micLabel}
                type="button"
              >
                <span className={`material-symbols-outlined text-2xl ${isDictationActive ? 'animate-pulse' : ''}`}>
                  {isTranscribing ? 'hourglass_top' : 'mic'}
                </span>
              </button>
              <textarea
                ref={textareaRef}
                className={`flex-1 bg-transparent border-0 focus:ring-0 focus:outline-none p-3.5 text-lg placeholder-slate-400 resize-none max-h-40 min-h-[64px] ${isDictationActive ? 'text-slate-400' : 'text-slate-900'}`}
                placeholder={placeholderText}
                rows={1}
                value={inputValue}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                disabled={isStreaming || isDictationActive || isTranscribing}
              />
              <button
                className="bg-primary hover:bg-blue-600 text-white rounded-xl px-8 py-3.5 text-base font-bold transition-all flex items-center gap-2 shadow-lg shadow-primary/30 hover:shadow-primary/40 mb-1 flex-none transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={handleSubmit}
                disabled={!inputValue.trim() || isStreaming || isDictationActive || isTranscribing}
                type="button"
              >
                <span>Ask AI</span>
                <span className="material-symbols-outlined text-lg">send</span>
              </button>
            </div>
          </div>

          {/* Disclaimer */}
          <div className="text-center mt-3 flex items-center justify-center gap-2">
            <span className="material-symbols-outlined text-[14px] text-slate-400">info</span>
            <p className="text-xs text-slate-400 font-medium">
              AI responses should be verified by a radiologist. Final diagnosis requires pathological confirmation.
            </p>
          </div>
        </div>
      </div>

      {/* Attach Slice Modal */}
      <AttachSliceModal
        isOpen={isSliceModalOpen}
        onClose={() => setIsSliceModalOpen(false)}
        onAttach={handleAttachSlice}
        sessionId={sessionId}
      />
    </div>,
    document.body,
  );
}
