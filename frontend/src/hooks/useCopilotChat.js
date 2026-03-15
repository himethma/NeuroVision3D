import { useState, useCallback, useRef, useEffect } from 'react';
import {
  sendChatMessage,
  clearChatHistory as clearChatHistoryApi,
  getChatConversations,
  getChatConversation,
  deleteChatConversation,
} from '../services/api';

// Hallucination guard: strip fake inline base64 images from LLM text
function stripHallucinatedImages(text) {
  if (!text) return text;
  return text
    .replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g, '')
    .replace(/<img[^>]*src=["']data:image\/[^"']+["'][^>]*\/?>/gi, '')
    .replace(/data:image\/[a-zA-Z+]+;base64,[A-Za-z0-9+/=\s]{50,}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Convert a backend message {role, content, timestamp} to local UI format. */
function backendMsgToLocal(m) {
  return {
    id: crypto.randomUUID(),
    role: m.role,
    content: m.content,
    timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
    images: [],
    toolCalls: [],
    fromHistory: true,
  };
}

/**
 * Custom hook encapsulating all chat state and SSE streaming communication
 * for the NeuroVision Copilot chat.
 *
 * Supports multiple conversations per session. Switching viewMode
 * automatically starts a new conversation.
 */
export default function useCopilotChat(sessionId, viewMode, llmSettings) {
  const [messages, setMessages] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingToolResults, setStreamingToolResults] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [error, setError] = useState(null);

  const abortRef = useRef(null);
  // Track previous viewMode so we can detect actual changes
  const prevViewModeRef = useRef(viewMode);

  // ── Load conversation list ─────────────────────────────────────────────
  const loadConversationList = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await getChatConversations(sessionId);
      setConversations(res.data.conversations || []);
      return res.data.conversations || [];
    } catch {
      return [];
    }
  }, [sessionId]);

  // ── Load a specific conversation's messages ───────────────────────────
  const loadConversation = useCallback(async (convId) => {
    if (!sessionId || !convId) return;
    setIsLoadingHistory(true);
    try {
      const res = await getChatConversation(sessionId, convId);
      const loaded = (res.data.messages || []).map(backendMsgToLocal);
      setMessages(loaded);
      setConversationId(convId);
    } catch {
      setMessages([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [sessionId]);

  // ── On mount / sessionId change: load conversations and pick the right one ─
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    (async () => {
      const convList = await loadConversationList();
      if (cancelled) return;
      // Find the most recent conversation matching the current viewMode
      const match = convList.find((c) => c.mode === viewMode);
      if (match) {
        await loadConversation(match.id);
      } else {
        // No conversation for this mode yet — start fresh
        setMessages([]);
        setConversationId(null);
      }
      prevViewModeRef.current = viewMode;
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // ── Automatically start a new conversation when viewMode changes ───────
  useEffect(() => {
    if (prevViewModeRef.current === viewMode) return;
    prevViewModeRef.current = viewMode;

    // Abort any in-flight stream
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
    setStreamingContent('');
    setStreamingToolResults([]);
    setError(null);

    // Try to find an existing conversation for the new mode
    const match = conversations.find((c) => c.mode === viewMode);
    if (match) {
      loadConversation(match.id);
    } else {
      setMessages([]);
      setConversationId(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  // ── Start a new blank conversation (without deleting old ones) ─────────
  const startNewConversation = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setMessages([]);
    setConversationId(null);
    setStreamingContent('');
    setStreamingToolResults([]);
    setError(null);
  }, []);

  // ── Switch to a different existing conversation ────────────────────────
  const switchConversation = useCallback((convId) => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
    setStreamingContent('');
    setStreamingToolResults([]);
    setError(null);
    loadConversation(convId);
  }, [loadConversation]);

  // ── Delete a conversation ──────────────────────────────────────────────
  const deleteConversation = useCallback(async (convId) => {
    if (!sessionId) return;
    try {
      await deleteChatConversation(sessionId, convId);
    } catch {
      // ignore
    }
    // If we deleted the active conversation, start fresh
    if (convId === conversationId) {
      setMessages([]);
      setConversationId(null);
    }
    // Refresh conversation list
    await loadConversationList();
  }, [sessionId, conversationId, loadConversationList]);

  // ── Send a message ─────────────────────────────────────────────────────
  const sendMessage = useCallback(async (text, images = [], tool = null) => {
    if (!text.trim() || !sessionId) return;

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    const userMsg = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text.trim(),
      timestamp: new Date(),
      images,
      toolCalls: [],
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsStreaming(true);
    setStreamingContent('');
    setStreamingToolResults([]);
    setError(null);

    try {
      const response = await sendChatMessage(
        sessionId,
        text.trim(),
        viewMode,
        llmSettings,
        images,
        tool,
        conversationId,  // may be null — backend will create a new conversation
      );

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(errText || `Chat request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedContent = '';
      let receivedDone = false;
      const toolResults = [];
      const toolCalls = [];
      let resolvedConvId = conversationId;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let data;
          try {
            data = JSON.parse(line.slice(6));
          } catch {
            continue;
          }

          switch (data.type) {
            case 'token':
              accumulatedContent += data.content;
              setStreamingContent(accumulatedContent);
              break;

            case 'tool_call':
              toolCalls.push({ name: data.name, args: data.args });
              break;

            case 'tool_result':
              if (data.result?.image_base64) {
                const img = {
                  plane: data.result.plane,
                  sliceIndex: data.result.slice_index,
                  modality: data.result.modality,
                  base64: data.result.image_base64,
                };
                toolResults.push(img);
                setStreamingToolResults([...toolResults]);
              }
              break;

            case 'done': {
              receivedDone = true;
              // Capture conversation_id from server (handles new conversation creation)
              if (data.conversation_id) {
                resolvedConvId = data.conversation_id;
                setConversationId(data.conversation_id);
              }
              const assistantMsg = {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: stripHallucinatedImages(data.content || accumulatedContent),
                timestamp: new Date(),
                images: toolResults,
                toolCalls,
              };
              setMessages((prev) => [...prev, assistantMsg]);
              setStreamingContent('');
              setStreamingToolResults([]);
              setIsStreaming(false);
              // Refresh conversation list to reflect new/updated conversation
              loadConversationList();
              break;
            }

            case 'error':
              setError(data.message);
              setIsStreaming(false);
              break;
          }
        }
      }

      // Safety fallback: if stream ended without a "done" event
      if (accumulatedContent && !receivedDone) {
        const assistantMsg = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: stripHallucinatedImages(accumulatedContent),
          timestamp: new Date(),
          images: toolResults,
          toolCalls,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        setStreamingContent('');
        setStreamingToolResults([]);
        setIsStreaming(false);
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError(err.message || 'Failed to send message');
        setIsStreaming(false);
      }
    }
  }, [sessionId, viewMode, llmSettings, conversationId, loadConversationList]);

  // ── Clear all conversations ────────────────────────────────────────────
  const clearHistory = useCallback(async () => {
    if (!sessionId) return;
    try {
      await clearChatHistoryApi(sessionId);
    } catch {
      // ignore cleanup errors
    }
    setMessages([]);
    setConversations([]);
    setConversationId(null);
    setStreamingContent('');
    setStreamingToolResults([]);
    setError(null);
  }, [sessionId]);

  // ── Add an external message (used by voice mode) ──────────────────────
  const addExternalMessage = useCallback((msg) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  return {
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
  };
}
