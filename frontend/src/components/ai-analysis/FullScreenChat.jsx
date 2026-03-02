import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useToast } from '../../context/ToastContext';
import ChatMessage from './ChatMessage';
import AttachSliceModal from './AttachSliceModal';

function normalizeTranscript(baseText, transcriptText) {
  const base = baseText.trim();
  const transcript = transcriptText.trim();

  if (!base) return transcript;
  if (!transcript) return base;
  return `${base} ${transcript}`;
}

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function isSpeechRecognitionContextValid() {
  if (typeof window === 'undefined') return false;
  return window.isSecureContext;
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
  const [isSliceModalOpen, setIsSliceModalOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const recognitionRef = useRef(null);
  const dictationBaseRef = useRef('');
  const finalTranscriptRef = useRef('');
  const manualStopRef = useRef(false);
  const isDictationActive = isDictating;

  const resizeTextarea = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, []);

  const clearRecognitionHandlers = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
  }, []);

  const disposeRecognition = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    manualStopRef.current = true;

    try {
      recognition.abort();
    } catch {
      // ignore cleanup errors
    }

    clearRecognitionHandlers();
    recognitionRef.current = null;
    manualStopRef.current = false;
  }, [clearRecognitionHandlers]);

  const stopDictation = useCallback((forceAbort = false) => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      setIsDictating(false);
      manualStopRef.current = false;
      return;
    }

    manualStopRef.current = true;
    setIsDictating(false);

    try {
      if (forceAbort) {
        recognition.abort();
      } else {
        recognition.stop();
      }
    } catch {
      clearRecognitionHandlers();
      recognitionRef.current = null;
      manualStopRef.current = false;
    }

    if (forceAbort) {
      clearRecognitionHandlers();
      recognitionRef.current = null;
      manualStopRef.current = false;
    }
  }, [clearRecognitionHandlers]);

  const handleMinimize = useCallback(() => {
    stopDictation(true);
    onMinimize();
  }, [onMinimize, stopDictation]);

  const handleMicClick = useCallback(() => {
    if (isDictationActive) {
      stopDictation();
      return;
    }

    if (isStreaming) {
      addToast('Wait for the current AI response to finish before starting dictation.', 'info', 4000);
      return;
    }

    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) {
      addToast('Voice dictation is not supported in this browser. Use Chrome or Edge.', 'warning', 6000);
      return;
    }

    if (!isSpeechRecognitionContextValid()) {
      addToast('Voice dictation requires a secure context. Open this app on HTTPS or localhost.', 'warning', 7000);
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      addToast('You appear offline. Voice dictation in Chrome/Edge requires an internet connection.', 'warning', 7000);
      return;
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

    dictationBaseRef.current = inputValue;
    finalTranscriptRef.current = '';
    manualStopRef.current = false;
    recognitionRef.current = recognition;

    recognition.onresult = (event) => {
      let interimTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const chunk = result?.[0]?.transcript?.trim();
        if (!chunk) continue;

        if (result.isFinal) {
          finalTranscriptRef.current = [finalTranscriptRef.current, chunk]
            .filter(Boolean)
            .join(' ')
            .trim();
        } else {
          interimTranscript = [interimTranscript, chunk]
            .filter(Boolean)
            .join(' ')
            .trim();
        }
      }

      const mergedTranscript = [finalTranscriptRef.current, interimTranscript]
        .filter(Boolean)
        .join(' ')
        .trim();
      setInputValue(normalizeTranscript(dictationBaseRef.current, mergedTranscript));
    };

    recognition.onerror = (event) => {
      const intentionalStop = manualStopRef.current;
      if (intentionalStop && event.error === 'aborted') return;

      if (!intentionalStop) {
        switch (event.error) {
          case 'not-allowed':
          case 'service-not-allowed':
            addToast('Microphone permission was denied. Enable microphone access to use dictation.', 'warning', 6000);
            break;
          case 'audio-capture':
            addToast('No microphone was detected. Connect a microphone and try again.', 'warning', 6000);
            break;
          case 'no-speech':
            addToast('No speech was detected. Try speaking a bit louder and closer to the microphone.', 'info', 5000);
            break;
          case 'network':
            addToast('Dictation network error. Browser speech service is unreachable. Check VPN/firewall/proxy/ad-blockers. (localhost over HTTP is valid.)', 'warning', 7000);
            break;
          default:
            addToast('Voice dictation failed. Please try again.', 'warning', 5000);
        }
      }
    };

    recognition.onend = () => {
      setIsDictating(false);
      manualStopRef.current = false;
      clearRecognitionHandlers();
      recognitionRef.current = null;
    };

    try {
      recognition.start();
      setIsDictating(true);
    } catch {
      clearRecognitionHandlers();
      recognitionRef.current = null;
      manualStopRef.current = false;
      setIsDictating(false);
      addToast('Could not start voice dictation. Please try again.', 'warning', 5000);
    }
  }, [
    isDictationActive,
    stopDictation,
    isStreaming,
    addToast,
    inputValue,
    clearRecognitionHandlers,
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

  // Stop active browser recognition when overlay closes.
  useEffect(() => {
    if (!isOpen) {
      disposeRecognition();
    }
  }, [isOpen, disposeRecognition]);

  // Cleanup on unmount.
  useEffect(() => () => {
    disposeRecognition();
  }, [disposeRecognition]);

  const handleTextareaChange = useCallback((e) => {
    setInputValue(e.target.value);
  }, []);

  const handleSubmit = useCallback(() => {
    if (!inputValue.trim() || isStreaming || isDictationActive) return;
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
  }, [inputValue, isStreaming, isDictationActive, onSendMessage, attachments]);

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
    if (isDictationActive) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }, [isDictationActive, handleSubmit]);

  if (!isOpen) return null;

  const showEmptyState = messages.length === 0 && !isStreaming;
  const micLabel = isDictationActive ? 'Stop dictation' : 'Start dictation';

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
                Online{sessionId ? ` • Context: Session #${sessionId.slice(0, 8)}` : ''}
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
                    : 'text-slate-400 hover:text-primary hover:bg-slate-50'
                }`}
                onClick={handleMicClick}
                title={micLabel}
                type="button"
              >
                <span className={`material-symbols-outlined text-2xl ${isDictationActive ? 'animate-pulse' : ''}`}>mic</span>
              </button>
              <textarea
                ref={textareaRef}
                className="flex-1 bg-transparent border-0 focus:ring-0 focus:outline-none p-3.5 text-lg text-slate-900 placeholder-slate-400 resize-none max-h-40 min-h-[64px]"
                placeholder={isDictationActive ? 'Listening…' : 'Ask follow-up questions...'}
                rows={1}
                value={inputValue}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                disabled={isStreaming || isDictationActive}
              />
              <button
                className="bg-primary hover:bg-blue-600 text-white rounded-xl px-8 py-3.5 text-base font-bold transition-all flex items-center gap-2 shadow-lg shadow-primary/30 hover:shadow-primary/40 mb-1 flex-none transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={handleSubmit}
                disabled={!inputValue.trim() || isStreaming || isDictationActive}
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
