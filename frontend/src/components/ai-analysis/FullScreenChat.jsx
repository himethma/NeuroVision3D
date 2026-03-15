import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useToast } from '../../context/ToastContext';
import { transcribeAudio } from '../../services/api';
import ChatMessage from './ChatMessage';
import AttachSliceModal from './AttachSliceModal';
import useVoiceModeChat from '../../hooks/useVoiceModeChat';
import VoiceModeIndicator from './VoiceModeIndicator';

function normalizeTranscript(baseText, transcriptText) {
  const base = baseText.trim();
  const transcript = transcriptText.trim();
  if (!base) return transcript;
  if (!transcript) return base;
  return `${base} ${transcript}`;
}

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

function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  const now = new Date();
  const diff = Math.floor((now - date) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Full-viewport chat overlay.
 * Rendered via React portal to document.body.
 */
export default function FullScreenChat({
  isOpen,
  onMinimize,
  onStartVoiceCall,
  messages,
  conversations,
  conversationId,
  isStreaming,
  isLoadingHistory,
  streamingContent,
  streamingToolResults,
  onSendMessage,
  onNewConversation,
  onSwitchConversation,
  onDeleteConversation,
  onClearHistory,
  suggestedQuestions,
  sessionId,
  llmSettings,
  viewMode,
  onAddVoiceMessage,
}) {
  const { addToast } = useToast();
  const [inputValue, setInputValue] = useState('');
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSliceModalOpen, setIsSliceModalOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [selectedTool, setSelectedTool] = useState(null);
  const plusMenuRef = useRef(null);
  const toolsMenuRef = useRef(null);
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
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, []);

  const sendForTranscription = useCallback(async (isFinal = false) => {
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
      const response = await transcribeAudio(samples.buffer, sampleRateRef.current, controller.signal);
      if (!controller.signal.aborted && response?.data?.text) {
        setInputValue(normalizeTranscript(dictationBaseRef.current, response.data.text));
      }
    } catch (err) {
      if (err.name === 'AbortError' || err.name === 'CanceledError') return;
      if (isFinal) addToast('Transcription failed. Please try again.', 'warning', 5000);
    } finally {
      if (pendingRequestRef.current === controller) pendingRequestRef.current = null;
      if (isFinal) setIsTranscribing(false);
    }
  }, [addToast]);

  const disposeAudioRecording = useCallback(() => {
    if (pendingRequestRef.current) { pendingRequestRef.current.abort(); pendingRequestRef.current = null; }
    if (transcriptionIntervalRef.current) { clearInterval(transcriptionIntervalRef.current); transcriptionIntervalRef.current = null; }
    if (processorNodeRef.current) { processorNodeRef.current.disconnect(); processorNodeRef.current.onaudioprocess = null; processorNodeRef.current = null; }
    if (sourceNodeRef.current) { sourceNodeRef.current.disconnect(); sourceNodeRef.current = null; }
    if (gainNodeRef.current) { gainNodeRef.current.disconnect(); gainNodeRef.current = null; }
    if (mediaStreamRef.current) { mediaStreamRef.current.getTracks().forEach((t) => t.stop()); mediaStreamRef.current = null; }
    if (audioContextRef.current) { audioContextRef.current.close().catch(() => {}); audioContextRef.current = null; }
    audioChunksRef.current = [];
    setIsDictating(false);
    setIsTranscribing(false);
  }, []);

  // ── Voice mode (LiveKit) ──────────────────────────────────────────────
  const [voiceStreamingContent, setVoiceStreamingContent] = useState('');
  const [voiceStreamingMessageId, setVoiceStreamingMessageId] = useState(null);

  const handleVoiceUserMessage = useCallback(({ content, timestamp }) => {
    onAddVoiceMessage?.({
      id: crypto.randomUUID(),
      role: 'user',
      content,
      timestamp: timestamp ? new Date(timestamp) : new Date(),
      images: [],
      toolCalls: [],
    });
  }, [onAddVoiceMessage]);

  const handleVoiceAssistantMessage = useCallback(({ content, timestamp, messageId }) => {
    // Clear streaming state
    setVoiceStreamingContent('');
    setVoiceStreamingMessageId(null);
    // Add final message
    onAddVoiceMessage?.({
      id: messageId || crypto.randomUUID(),
      role: 'assistant',
      content,
      timestamp: timestamp ? new Date(timestamp) : new Date(),
      images: [],
      toolCalls: [],
    });
  }, [onAddVoiceMessage]);

  const handleVoiceAssistantStreaming = useCallback(({ content, isFinal, messageId }) => {
    if (isFinal) {
      setVoiceStreamingContent('');
      setVoiceStreamingMessageId(null);
    } else {
      setVoiceStreamingContent(content);
      setVoiceStreamingMessageId(messageId);
    }
  }, []);

  const {
    isActive: isVoiceModeConnected,
    status: voiceModeStatus,
    isMuted: isVoiceModeMuted,
    analyserNode: voiceModeAnalyser,
    toggleVoiceMode,
    toggleMute: toggleVoiceModeMute,
    disconnect: disconnectVoiceMode,
  } = useVoiceModeChat({
    sessionId,
    conversationId,
    viewMode,
    llmSettings,
    onUserMessage: handleVoiceUserMessage,
    onAssistantMessage: handleVoiceAssistantMessage,
    onAssistantStreaming: handleVoiceAssistantStreaming,
  });

  const stopDictation = useCallback(() => {
    if (transcriptionIntervalRef.current) { clearInterval(transcriptionIntervalRef.current); transcriptionIntervalRef.current = null; }
    if (processorNodeRef.current) { processorNodeRef.current.disconnect(); processorNodeRef.current.onaudioprocess = null; processorNodeRef.current = null; }
    if (sourceNodeRef.current) { sourceNodeRef.current.disconnect(); sourceNodeRef.current = null; }
    if (gainNodeRef.current) { gainNodeRef.current.disconnect(); gainNodeRef.current = null; }
    if (mediaStreamRef.current) { mediaStreamRef.current.getTracks().forEach((t) => t.stop()); mediaStreamRef.current = null; }
    if (audioContextRef.current) { audioContextRef.current.close().catch(() => {}); audioContextRef.current = null; }
    setIsDictating(false);
    sendForTranscription(true);
  }, [sendForTranscription]);

  const handleMinimize = useCallback(() => {
    disposeAudioRecording();
    disconnectVoiceMode();
    onMinimize();
  }, [onMinimize, disposeAudioRecording, disconnectVoiceMode]);

  const handleMicClick = useCallback(async () => {
    if (isDictationActive) { stopDictation(); return; }
    if (isStreaming || isTranscribing) { addToast('Please wait for the current operation to finish.', 'info', 4000); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const gain = audioCtx.createGain();
      gain.gain.value = 0;
      audioChunksRef.current = [];
      sampleRateRef.current = audioCtx.sampleRate;
      processor.onaudioprocess = (e) => { audioChunksRef.current.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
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
      transcriptionIntervalRef.current = setInterval(() => { sendForTranscription(false); }, 4000);
    } catch (err) {
      if (err.name === 'NotAllowedError') addToast('Microphone permission was denied.', 'warning', 6000);
      else if (err.name === 'NotFoundError') addToast('No microphone detected.', 'warning', 6000);
      else addToast('Could not start voice dictation.', 'warning', 5000);
    }
  }, [isDictationActive, stopDictation, isStreaming, isTranscribing, addToast, inputValue, sendForTranscription]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        if (isSliceModalOpen) setIsSliceModalOpen(false);
        else handleMinimize();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, handleMinimize, isSliceModalOpen]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target)) {
        setIsPlusMenuOpen(false);
      }
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target)) {
        setIsToolsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, streamingContent, voiceStreamingContent]);
  useEffect(() => { resizeTextarea(); }, [inputValue, resizeTextarea]);
  useEffect(() => { if (!isOpen) { disposeAudioRecording(); disconnectVoiceMode(); } }, [isOpen, disposeAudioRecording, disconnectVoiceMode]);
  useEffect(() => () => { disposeAudioRecording(); }, [disposeAudioRecording]);

  const handleTextareaChange = useCallback((e) => { setInputValue(e.target.value); }, []);

  const handleSubmit = useCallback(() => {
    if ((!inputValue.trim() && attachments.length === 0) || isStreaming || isDictationActive || isTranscribing) return;
    const images = attachments.map((a) => ({ plane: a.plane, sliceIndex: a.sliceIndex, base64: a.base64 }));
    const tool = selectedTool || null;
    onSendMessage(inputValue.trim(), images, tool);
    setInputValue('');
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  }, [inputValue, isStreaming, isDictationActive, isTranscribing, onSendMessage, attachments, selectedTool]);

  const handleAttachSlice = useCallback((attachment) => {
    setAttachments((prev) => [...prev, { ...attachment, id: crypto.randomUUID() }]);
  }, []);

  const handleRemoveAttachment = useCallback((id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleKeyDown = useCallback((e) => {
    if (isDictationActive || isTranscribing) return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
  }, [isDictationActive, isTranscribing, handleSubmit]);

  const handleClearHistory = useCallback(async () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setConfirmClear(false);
    await onClearHistory?.();
  }, [confirmClear, onClearHistory]);

  // Reset confirmation state when sidebar closes
  useEffect(() => { if (!isSidebarOpen) setConfirmClear(false); }, [isSidebarOpen]);

  if (!isOpen) return null;

  const showEmptyState = messages.length === 0 && !isStreaming && !isLoadingHistory;
  const micLabel = isDictationActive ? 'Stop dictation' : 'Start dictation';
  let placeholderText = 'Ask follow-up questions...';
  if (isDictationActive) placeholderText = 'Listening\u2026';
  if (isTranscribing) placeholderText = 'Transcribing\u2026';

  // Active conv info for display
  const activeConv = conversations?.find((c) => c.id === conversationId);

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-50 font-display text-slate-900 flex overflow-hidden">

      {/* ── Conversation Sidebar ── */}
      {isSidebarOpen && (
        <div className="w-72 flex-none flex flex-col bg-white border-r border-slate-200 shadow-lg z-10">
          <div className="flex items-center justify-between px-4 py-4 border-b border-slate-200">
            <h3 className="font-bold text-slate-800 text-sm">Conversations</h3>
            <button
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
              onClick={() => setIsSidebarOpen(false)}
              type="button"
              aria-label="Close sidebar"
            >
              <span className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>

          {/* New Chat button */}
          <div className="p-3 border-b border-slate-100">
            <button
              className="w-full flex items-center gap-2 px-3 py-2 bg-primary/10 hover:bg-primary/20 text-primary rounded-lg text-sm font-semibold transition-colors"
              onClick={() => { onNewConversation?.(); setIsSidebarOpen(false); }}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px]">add_comment</span>
              New Conversation
            </button>
          </div>

          {/* Conversation list */}
          <div className="flex-1 overflow-y-auto py-2">
            {!conversations?.length && (
              <p className="text-xs text-slate-400 text-center mt-8 px-4">No conversations yet</p>
            )}
            {conversations?.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-start gap-2 mx-2 mb-1 px-3 py-2.5 rounded-lg cursor-pointer transition-colors ${
                  conv.id === conversationId
                    ? 'bg-primary/10 text-primary'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
                onClick={() => { onSwitchConversation?.(conv.id); setIsSidebarOpen(false); }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') { onSwitchConversation?.(conv.id); setIsSidebarOpen(false); } }}
              >
                <span className={`material-symbols-outlined text-[18px] mt-0.5 flex-none ${
                  conv.id === conversationId ? 'text-primary' : 'text-slate-400'
                }`}>
                  chat_bubble
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{conv.title || 'Untitled'}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                      conv.mode === 'radiologist'
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}>
                      {conv.mode === 'radiologist' ? 'Radiologist' : 'Patient'}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {formatRelativeTime(conv.created_at)}
                    </span>
                  </div>
                </div>
                <button
                  className="flex-none mt-0.5 p-0.5 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                  onClick={(e) => { e.stopPropagation(); onDeleteConversation?.(conv.id); }}
                  type="button"
                  aria-label="Delete conversation"
                >
                  <span className="material-symbols-outlined text-[16px]">delete</span>
                </button>
              </div>
            ))}
          </div>

          {/* Clear all conversations */}
          <div className="p-3 border-t border-slate-100">
            <button
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                confirmClear
                  ? 'bg-red-500 text-white hover:bg-red-600'
                  : 'bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600'
              }`}
              onClick={handleClearHistory}
              type="button"
            >
              <span className="material-symbols-outlined text-[16px]">
                {confirmClear ? 'warning' : 'delete_sweep'}
              </span>
              {confirmClear ? 'Tap again to confirm' : 'Clear all conversations'}
            </button>
          </div>
        </div>
      )}

      {/* ── Main Chat Area ── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex-none flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200 shadow-sm z-20">
          <div className="flex items-center gap-3">
            {/* Sidebar toggle */}
            <button
              className={`p-2 rounded-lg transition-colors ${isSidebarOpen ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`}
              onClick={() => setIsSidebarOpen((v) => !v)}
              type="button"
              aria-label="Toggle conversation sidebar"
            >
              <span className="material-symbols-outlined text-xl">menu</span>
            </button>
            <div className="size-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-2xl">neurology</span>
            </div>
            <div>
              <h2 className="text-slate-900 text-xl font-bold leading-tight">NeuroVision AI Copilot</h2>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="size-2 bg-green-500 rounded-full animate-pulse" />
                <span className="text-slate-500 text-sm font-medium">
                  Online{sessionId ? ` \u2022 Session #${sessionId.slice(0, 8)}` : ''}
                  {activeConv && (
                    <> &bull; <span className={activeConv.mode === 'radiologist' ? 'text-indigo-600' : 'text-emerald-600'}>
                      {activeConv.mode === 'radiologist' ? 'Radiologist mode' : 'Patient mode'}
                    </span></>
                  )}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              className="flex items-center gap-2 px-3 py-2 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-lg border border-slate-200 transition-colors text-sm font-medium"
              onClick={() => { onNewConversation?.(); }}
              type="button"
              title="Start a new conversation"
            >
              <span className="material-symbols-outlined text-[18px]">add_comment</span>
              <span className="hidden sm:inline">New Chat</span>
            </button>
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

            {/* History loading indicator */}
            {isLoadingHistory && (
              <div className="flex items-center justify-center gap-2 text-slate-400 py-4">
                <span className="material-symbols-outlined text-lg animate-spin">sync</span>
                <span className="text-sm">Loading conversation history…</span>
              </div>
            )}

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
                        onClick={() => { onSendMessage(q, [], selectedTool || null); }}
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

            {/* Currently streaming message (text chat) */}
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

            {/* Currently streaming voice assistant message */}
            {voiceStreamingContent && voiceStreamingMessageId && (
              <ChatMessage
                message={{
                  id: voiceStreamingMessageId,
                  role: 'assistant',
                  content: '',
                  timestamp: null,
                  images: [],
                  toolCalls: [],
                }}
                isStreaming
                streamingContent={voiceStreamingContent}
              />
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Input Area */}
        <div className="flex-none p-4 pb-6 bg-white z-20">
          <div className="max-w-4xl mx-auto w-full relative">
            
            {/* Input Container (Gemini Style) */}
            <div className={`relative bg-slate-50 border transition-all duration-300 ${
              isVoiceModeConnected
                ? 'border-indigo-300 ring-1 ring-indigo-200'
                : isDictationActive
                  ? 'border-primary ring-1 ring-primary'
                  : 'border-slate-300 focus-within:border-slate-400 focus-within:shadow-md'
            } rounded-[24px]`}>

              {isVoiceModeConnected ? (
                /* ── Voice mode active: waveform + controls ── */
                <VoiceModeIndicator
                  analyserNode={voiceModeAnalyser}
                  isActive={isVoiceModeConnected}
                  status={voiceModeStatus}
                  isMuted={isVoiceModeMuted}
                  onStop={disconnectVoiceMode}
                  onMute={toggleVoiceModeMute}
                />
              ) : (
                /* ── Normal text input ── */
                <>
              {/* Top: Attachments inside the input area */}
              {attachments.length > 0 && (
                <div className="flex gap-2 p-3 pb-0 flex-wrap">
                  {attachments.map((att) => (
                    <div key={att.id} className="relative group">
                      <img
                        src={`data:image/png;base64,${att.base64}`}
                        alt={`${att.plane} slice ${att.sliceIndex}`}
                        className="w-14 h-14 rounded-xl border border-slate-200 object-cover shadow-sm bg-white"
                      />
                      <div className="absolute -top-1 -right-1 text-[8px] bg-slate-800 text-white px-1 rounded font-bold uppercase shadow-sm">
                        {att.plane}
                      </div>
                      <button
                        onClick={() => handleRemoveAttachment(att.id)}
                        className="absolute -top-1.5 -left-1.5 size-5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-full flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-all border border-slate-300 shadow-sm"
                        type="button"
                      >
                        <span className="material-symbols-outlined text-[14px]">close</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Middle: Textarea */}
              <div className="px-1 pt-1">
                <textarea
                  ref={textareaRef}
                  className={`w-full bg-transparent border-0 focus:ring-0 focus:outline-none px-4 py-3 text-[15px] placeholder-slate-500 resize-none max-h-[200px] min-h-[52px] ${isDictationActive ? 'text-slate-500' : 'text-slate-900'}`}
                  placeholder={placeholderText}
                  rows={1}
                  value={inputValue}
                  onChange={handleTextareaChange}
                  onKeyDown={handleKeyDown}
                  disabled={isStreaming || isDictationActive || isTranscribing}
                />
              </div>

              {/* Bottom: Actions Bar */}
              <div className="flex items-center justify-between px-3 pb-3">
                {/* Left Actions: Plus and Tools */}
                <div className="flex items-center gap-1 relative">
                  <div ref={plusMenuRef}>
                    <button
                      className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/50 rounded-full transition-colors flex items-center justify-center"
                      title="Attach options"
                      onClick={() => setIsPlusMenuOpen(!isPlusMenuOpen)}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[20px]">add</span>
                    </button>
                    {/* Plus Menu Popover */}
                    {isPlusMenuOpen && (
                      <div className="absolute bottom-[calc(100%+0.5rem)] left-0 min-w-[170px] bg-white rounded-xl shadow-[0_4px_20px_-4px_rgba(0,0,0,0.15)] border border-slate-200 py-1.5 z-50">
                        <button
                          className="w-full text-left px-4 py-2 hover:bg-slate-50 text-sm font-medium text-slate-700 flex items-center gap-2"
                          onClick={() => { setIsSliceModalOpen(true); setIsPlusMenuOpen(false); }}
                          type="button"
                        >
                          <span className="material-symbols-outlined text-[18px] text-primary">add_photo_alternate</span>
                          Attach Slice
                        </button>
                        <button
                          className="w-full text-left px-4 py-2 hover:bg-slate-50 text-sm font-medium text-slate-700 flex items-center gap-2"
                          onClick={() => { setIsPlusMenuOpen(false); }}
                          type="button"
                        >
                          <span className="material-symbols-outlined text-[18px] text-slate-400">topic</span>
                          Reference Report
                        </button>
                      </div>
                    )}
                  </div>
                  
                  <div ref={toolsMenuRef}>
                    <button
                      className="px-3 py-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/50 rounded-full transition-colors flex items-center gap-1.5 text-sm font-medium"
                      title="Select tools"
                      onClick={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[18px]">temp_preferences_custom</span>
                      Tools
                    </button>
                    {/* Tools Menu Popover */}
                    {isToolsMenuOpen && (
                      <div className="absolute bottom-[calc(100%+0.5rem)] left-0 min-w-[240px] bg-white rounded-xl shadow-[0_4px_20px_-4px_rgba(0,0,0,0.15)] border border-slate-200 py-2 z-50">
                        <div className="px-4 py-2 text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 mb-1">
                          Select One Tool
                        </div>
                        <label className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50 cursor-pointer">
                          <span className="text-sm font-medium text-slate-700 flex items-center gap-2">
                            <span className="material-symbols-outlined text-[16px] text-slate-400">layers</span>
                            Solid Segmentation
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedTool((prev) => (prev === 'render_segmented_mri_slice' ? null : 'render_segmented_mri_slice'))}
                            className={`h-4 w-4 rounded-full border flex items-center justify-center transition-colors ${selectedTool === 'render_segmented_mri_slice' ? 'border-primary bg-primary/10' : 'border-slate-300 bg-white'}`}
                            aria-pressed={selectedTool === 'render_segmented_mri_slice'}
                            aria-label="Select Solid Segmentation tool"
                          >
                            {selectedTool === 'render_segmented_mri_slice' && (
                              <span className="h-2 w-2 rounded-full bg-primary" />
                            )}
                          </button>
                        </label>
                        <label className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50 cursor-pointer">
                          <span className="text-sm font-medium text-slate-700 flex items-center gap-2">
                            <span className="material-symbols-outlined text-[16px] text-slate-400">draw</span>
                            Contour Annotation
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedTool((prev) => (prev === 'annotate_mri_slice' ? null : 'annotate_mri_slice'))}
                            className={`h-4 w-4 rounded-full border flex items-center justify-center transition-colors ${selectedTool === 'annotate_mri_slice' ? 'border-primary bg-primary/10' : 'border-slate-300 bg-white'}`}
                            aria-pressed={selectedTool === 'annotate_mri_slice'}
                            aria-label="Select Contour Annotation tool"
                          >
                            {selectedTool === 'annotate_mri_slice' && (
                              <span className="h-2 w-2 rounded-full bg-primary" />
                            )}
                          </button>
                        </label>
                        <div className="px-4 pt-2 pb-1 text-[11px] text-slate-500 border-t border-slate-100 mt-1">
                          {selectedTool ? 'Selected tool will be forced for the next message.' : 'No tool selected. AI decides automatically.'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Actions: Voice Mode, Mic and Send */}
                <div className="flex items-center gap-1">
                  {/* Voice mode toggle */}
                  <button
                    aria-label={isVoiceModeConnected ? 'Stop voice mode' : 'Start voice mode'}
                    className={`p-2.5 transition-colors rounded-full flex items-center justify-center ${
                      voiceModeStatus === 'connecting'
                        ? 'text-amber-500 bg-amber-50 animate-pulse'
                        : 'text-slate-500 hover:text-indigo-600 hover:bg-indigo-50'
                    }`}
                    onClick={toggleVoiceMode}
                    disabled={isStreaming || isDictationActive || isTranscribing}
                    title="Voice mode"
                    type="button"
                  >
                    <span className="material-symbols-outlined text-[20px]">record_voice_over</span>
                  </button>
                  <button
                    aria-label={micLabel}
                    aria-pressed={isDictationActive}
                    className={`p-2.5 transition-colors rounded-full flex items-center justify-center ${
                      isDictationActive
                        ? 'text-red-500 bg-red-50 hover:bg-red-100 animate-pulse'
                        : isTranscribing
                          ? 'text-amber-500 bg-amber-50 disabled cursor-wait'
                          : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/50'
                    }`}
                    onClick={handleMicClick}
                    disabled={isTranscribing}
                    title={isTranscribing ? 'Transcribing...' : micLabel}
                    type="button"
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {isTranscribing ? 'hourglass_top' : 'mic'}
                    </span>
                  </button>
                  <button
                    className={`p-2.5 rounded-full flex items-center justify-center transition-all ${
                      inputValue.trim() || attachments.length > 0
                        ? (isStreaming || isDictationActive || isTranscribing)
                          ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          : 'bg-slate-800 text-white hover:bg-slate-900 shadow-md transform active:scale-95'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                    onClick={handleSubmit}
                    disabled={(!inputValue.trim() && attachments.length === 0) || isStreaming || isDictationActive || isTranscribing}
                    type="button"
                  >
                    <span className="material-symbols-outlined text-[18px] ml-0.5">send</span>
                  </button>
                </div>
              </div>
                </>
              )}
            </div>

            {/* Disclaimer */}
            <div className="text-center mt-3 flex items-center justify-center gap-1.5">
              <span className="material-symbols-outlined text-[12px] text-slate-400">info</span>
              <p className="text-[11px] text-slate-500 font-medium">
                AI responses should be verified by a radiologist. Final diagnosis requires pathological confirmation.
              </p>
            </div>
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
