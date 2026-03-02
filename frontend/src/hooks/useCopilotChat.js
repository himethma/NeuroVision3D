import { useState, useCallback, useRef } from 'react';
import { sendChatMessage, clearChatHistory as clearChatHistoryApi } from '../services/api';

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

/**
 * Custom hook encapsulating all chat state and SSE streaming communication
 * for the NeuroVision Copilot chat.
 */
export default function useCopilotChat(sessionId, viewMode, llmSettings) {
  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingToolResults, setStreamingToolResults] = useState([]);
  const [error, setError] = useState(null);
  const abortRef = useRef(null);

  const sendMessage = useCallback(async (text, images = []) => {
    if (!text.trim() || !sessionId) return;

    // Abort any in-flight stream
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    // Append user message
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
      );

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(errText || `Chat request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedContent = '';
      const toolResults = [];
      const toolCalls = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop(); // keep incomplete chunk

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
      if (accumulatedContent && isStreaming) {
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
  }, [sessionId, viewMode, llmSettings]);

  const clearHistory = useCallback(async () => {
    if (!sessionId) return;
    try {
      await clearChatHistoryApi(sessionId);
    } catch {
      // ignore cleanup errors
    }
    setMessages([]);
    setStreamingContent('');
    setStreamingToolResults([]);
    setError(null);
  }, [sessionId]);

  return {
    messages,
    isStreaming,
    streamingContent,
    streamingToolResults,
    error,
    sendMessage,
    clearHistory,
  };
}
