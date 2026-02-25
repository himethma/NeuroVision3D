import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import ChatMessage from './ChatMessage';

/**
 * Full-viewport chat overlay matching the Stitch design.
 * Rendered via React portal to document.body.
 */
export default function FullScreenChat({
  isOpen,
  onClose,
  onMinimize,
  messages,
  isStreaming,
  streamingContent,
  streamingToolResults,
  onSendMessage,
  suggestedQuestions,
  sessionId,
}) {
  const [inputValue, setInputValue] = useState('');
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onMinimize();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onMinimize]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  // Auto-resize textarea
  const handleTextareaChange = useCallback((e) => {
    setInputValue(e.target.value);
    const ta = e.target;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, []);

  const handleSubmit = useCallback(() => {
    if (!inputValue.trim() || isStreaming) return;
    onSendMessage(inputValue.trim());
    setInputValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [inputValue, isStreaming, onSendMessage]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }, [handleSubmit]);

  if (!isOpen) return null;

  const showEmptyState = messages.length === 0 && !isStreaming;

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
            className="flex items-center gap-2 px-4 py-2 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-lg border border-slate-200 transition-colors text-sm font-medium"
            onClick={onMinimize}
            type="button"
          >
            <span className="material-symbols-outlined text-[18px]">dock_to_bottom</span>
            <span>Minimize</span>
          </button>
          <button
            className="flex items-center justify-center size-9 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 border border-red-100 transition-colors"
            onClick={onClose}
            type="button"
          >
            <span className="material-symbols-outlined text-xl">close</span>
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

          {/* Input with gradient glow */}
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-2xl blur opacity-20 group-focus-within:opacity-40 transition duration-500" />
            <div className="relative flex gap-4 bg-white p-2 pr-3 rounded-2xl border border-slate-200 shadow-sm items-end">
              <button
                className="p-3 text-slate-400 hover:text-primary transition-colors rounded-xl hover:bg-slate-50 flex-none"
                type="button"
              >
                <span className="material-symbols-outlined text-2xl">mic</span>
              </button>
              <textarea
                ref={textareaRef}
                className="flex-1 bg-transparent border-0 focus:ring-0 focus:outline-none p-3.5 text-lg text-slate-900 placeholder-slate-400 resize-none max-h-40 min-h-[64px]"
                placeholder="Ask follow-up questions..."
                rows={1}
                value={inputValue}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                disabled={isStreaming}
              />
              <button
                className="bg-primary hover:bg-blue-600 text-white rounded-xl px-8 py-3.5 text-base font-bold transition-all flex items-center gap-2 shadow-lg shadow-primary/30 hover:shadow-primary/40 mb-1 flex-none transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={handleSubmit}
                disabled={!inputValue.trim() || isStreaming}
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
    </div>,
    document.body,
  );
}
