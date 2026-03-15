import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSessionContext } from '../../context/SessionContext';
import useCopilotChat from '../../hooks/useCopilotChat';
import FullScreenChat from './FullScreenChat';
import VoiceChat from './VoiceChat';

export default function AiAnalysisCopilotAssistant({ onChatboxHeightChange, analysisResult, viewMode }) {
  const { sessionId, llmSettings } = useSessionContext();

  const llm = analysisResult?.llm_analysis;
  const llmOk = llm && !llm.error;

  const suggestedQuestions = useMemo(() => {
    if (!llmOk) return null;
    const questions = viewMode === 'radiologist'
      ? llm.suggested_radiologist_questions
      : llm.suggested_patient_questions;
    return questions?.length ? questions : null;
  }, [llm, llmOk, viewMode]);

  // Chat state
  const {
    messages,
    conversations,
    conversationId,
    isStreaming,
    streamingContent,
    streamingToolResults,
    isLoadingHistory,
    error,
    sendMessage,
    clearHistory,
    startNewConversation,
    switchConversation,
    deleteConversation,
    addExternalMessage,
  } = useCopilotChat(sessionId, viewMode, llmSettings);

  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isVoiceMode, setIsVoiceMode] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const overlayRef = useRef(null);

  // ResizeObserver for parent padding (existing logic)
  useLayoutEffect(() => {
    if (!onChatboxHeightChange || !overlayRef.current) return undefined;

    const node = overlayRef.current;
    const reportHeight = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      onChatboxHeightChange(height);
    };

    reportHeight();

    if (typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver(reportHeight);
    observer.observe(node);
    return () => observer.disconnect();
  }, [onChatboxHeightChange]);

  const handleSend = useCallback(() => {
    if (!inputValue.trim() || isStreaming) return;
    sendMessage(inputValue.trim());
    setInputValue('');
  }, [inputValue, isStreaming, sendMessage]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }, [handleSend]);

  const handleSuggestedClick = useCallback((q) => {
    sendMessage(q);
  }, [sendMessage]);

  // Last assistant message for compact preview
  const lastAssistantMsg = useMemo(
    () => [...messages].reverse().find((m) => m.role === 'assistant'),
    [messages],
  );

  return (
    <>
      <div className="absolute bottom-0 left-0 right-0 p-4 pointer-events-none z-40 transition-all duration-300">
        <div className="absolute inset-0 bg-gradient-to-t from-white via-white/95 to-transparent h-[140%] -top-[40%]" />
        <div className="max-w-4xl mx-auto pointer-events-auto relative z-10" ref={overlayRef}>
          {/* Suggested questions (hidden once messages exist) */}
          {suggestedQuestions && messages.length === 0 && (
            <div className="flex justify-center gap-2 mb-4 flex-wrap">
              {suggestedQuestions.map((q) => (
                <button
                  className="bg-white hover:bg-slate-50 text-slate-600 text-xs px-3 py-1.5 rounded-full border border-slate-200 shadow-sm transition-colors"
                  key={q}
                  onClick={() => handleSuggestedClick(q)}
                  type="button"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* Compact message preview */}
          {(lastAssistantMsg || isStreaming) && (
            <div className="mb-3 max-h-28 overflow-hidden relative">
              <div className="bg-white/80 backdrop-blur-sm rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                {isStreaming && !streamingContent && (
                  <div className="flex items-center gap-2">
                    <span className="size-2 bg-slate-300 rounded-full animate-bounce" />
                    <span className="size-2 bg-slate-300 rounded-full animate-bounce [animation-delay:0.2s]" />
                    <span className="size-2 bg-slate-300 rounded-full animate-bounce [animation-delay:0.4s]" />
                  </div>
                )}
                {isStreaming && streamingContent && (
                  <p className="line-clamp-3 text-slate-600">{streamingContent}</p>
                )}
                {!isStreaming && lastAssistantMsg && (
                  <p className="line-clamp-3 text-slate-600">{lastAssistantMsg.content}</p>
                )}
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-white to-transparent" />
            </div>
          )}

          {/* Error display */}
          {error && (
            <div className="mb-3 flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <span className="material-symbols-outlined text-red-500 text-sm">error</span>
              <span className="text-red-700 text-xs">{error}</span>
            </div>
          )}

          {/* Input box */}
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-xl blur opacity-20 group-hover:opacity-40 transition duration-500" />
            <div className="relative flex flex-col gap-2 bg-white p-3 rounded-xl border border-slate-200 shadow-xl">
              <div className="flex justify-between items-center mb-1 px-1">
                <div className="flex items-center gap-2">
                  <div className="size-2 bg-green-500 rounded-full animate-pulse" />
                  <span className="text-xs font-medium text-slate-500">NeuroVision Copilot</span>
                  {viewMode === 'radiologist' ? (
                    <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-medium">Radiologist Assistant</span>
                  ) : (
                    <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-medium">Patient Assistant</span>
                  )}
                  {messages.length > 0 && (
                    <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full">
                      {messages.length} message{messages.length !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <button
                  className="text-slate-400 hover:text-primary transition-colors"
                  onClick={() => setIsFullScreen(true)}
                  type="button"
                >
                  <span className="material-symbols-outlined text-lg">open_in_full</span>
                </button>
              </div>
              <div className="flex gap-2">
                <div className="flex-1 relative">
                  <input
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-4 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder-slate-400"
                    placeholder="Ask a question about your results..."
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={isStreaming}
                  />
                </div>
                <button
                  className="bg-primary hover:bg-blue-600 text-white rounded-lg px-4 py-2 text-sm font-bold transition-colors flex items-center gap-2 shadow-lg shadow-blue-500/20 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={handleSend}
                  disabled={!inputValue.trim() || isStreaming}
                  type="button"
                >
                  {isStreaming ? (
                    <>
                      <span className="material-symbols-outlined text-sm animate-spin">sync</span>
                    </>
                  ) : (
                    <>
                      <span>Analyze</span>
                      <span className="material-symbols-outlined text-sm">send</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="text-center mt-2">
            <p className="text-[10px] text-slate-400">
              AI insights are adjunctive. Final diagnosis requires pathological confirmation.
            </p>
          </div>
        </div>
      </div>

      {/* Full-screen chat overlay */}
      <FullScreenChat
        isOpen={isFullScreen}
        onMinimize={() => setIsFullScreen(false)}
        onStartVoiceCall={() => { setIsFullScreen(false); setIsVoiceMode(true); }}
        messages={messages}
        conversations={conversations}
        conversationId={conversationId}
        isStreaming={isStreaming}
        isLoadingHistory={isLoadingHistory}
        streamingContent={streamingContent}
        streamingToolResults={streamingToolResults}
        onSendMessage={sendMessage}
        onNewConversation={startNewConversation}
        onSwitchConversation={switchConversation}
        onDeleteConversation={deleteConversation}
        onClearHistory={clearHistory}
        suggestedQuestions={suggestedQuestions}
        sessionId={sessionId}
        llmSettings={llmSettings}
        viewMode={viewMode}
        onAddVoiceMessage={addExternalMessage}
      />

      {/* Voice call overlay */}
      <VoiceChat
        isOpen={isVoiceMode}
        onClose={() => setIsVoiceMode(false)}
        sessionId={sessionId}
        viewMode={viewMode}
      />
    </>
  );
}
