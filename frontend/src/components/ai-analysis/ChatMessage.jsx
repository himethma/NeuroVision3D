import { useMemo } from 'react';

/**
 * Hallucination guard: strips fake base64 image data that the LLM
 * may output inline instead of using the render_segmented_mri_slice tool.
 */
const HALLUCINATED_IMG_RE = /!\[[^\]]*\]\(data:image\/[^)]+\)/g;
const RAW_DATA_URI_RE = /data:image\/[a-zA-Z+]+;base64,[A-Za-z0-9+/=\s]{50,}/g;
const HTML_IMG_DATA_URI_RE = /<img[^>]*src=["']data:image\/[^"']+["'][^>]*\/?>/gi;

function stripHallucinatedImages(text) {
  if (!text) return text;
  return text
    .replace(HALLUCINATED_IMG_RE, '')
    .replace(HTML_IMG_DATA_URI_RE, '')
    .replace(RAW_DATA_URI_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Lightweight markdown-ish renderer for LLM output.
 * Handles **bold**, - bullet lists, and newlines.
 */
function renderMarkdown(text) {
  if (!text) return null;
  text = stripHallucinatedImages(text);
  if (!text) return null;

  const lines = text.split('\n');
  const elements = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`ul-${elements.length}`} className="list-disc list-inside space-y-1 my-2">
          {listItems.map((li, i) => (
            <li key={i}>{formatInline(li)}</li>
          ))}
        </ul>
      );
      listItems = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      listItems.push(trimmed.slice(2));
    } else {
      flushList();
      if (trimmed === '') {
        if (elements.length > 0) {
          elements.push(<div key={`br-${i}`} className="h-2" />);
        }
      } else {
        elements.push(
          <p key={`p-${i}`} className="leading-relaxed">
            {formatInline(trimmed)}
          </p>
        );
      }
    }
  }
  flushList();

  return elements;
}

function formatInline(text) {
  // Split on **bold** markers
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function formatTime(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Renders a single chat message (AI or user) matching the Stitch design.
 */
export default function ChatMessage({ message, isStreaming, streamingContent, streamingToolResults }) {
  const isAssistant = message.role === 'assistant';
  const isCurrentlyStreaming = isStreaming && isAssistant;

  const displayContent = isCurrentlyStreaming ? streamingContent : message.content;
  const displayImages = isCurrentlyStreaming
    ? (streamingToolResults || [])
    : (message.images || []);

  const renderedContent = useMemo(() => renderMarkdown(displayContent), [displayContent]);

  if (isAssistant) {
    return (
      <div className="flex gap-5">
        {/* AI Avatar */}
        <div className="size-11 rounded-full bg-gradient-to-br from-primary to-blue-600 flex-none flex items-center justify-center text-white shadow-md shadow-blue-500/20">
          {isCurrentlyStreaming && !displayContent ? (
            <span className="material-symbols-outlined text-xl animate-spin">sync</span>
          ) : (
            <span className="material-symbols-outlined text-xl">smart_toy</span>
          )}
        </div>

        <div className="space-y-2 max-w-4xl flex-1 min-w-0">
          {/* Show bouncing dots while waiting */}
          {isCurrentlyStreaming && !displayContent && (
            <div className="flex items-center gap-2 mt-3 pl-2">
              <span className="size-2.5 bg-slate-300 rounded-full animate-bounce" />
              <span className="size-2.5 bg-slate-300 rounded-full animate-bounce [animation-delay:0.2s]" />
              <span className="size-2.5 bg-slate-300 rounded-full animate-bounce [animation-delay:0.4s]" />
            </div>
          )}

          {/* Message bubble */}
          {displayContent && (
            <div className="bg-white p-6 rounded-2xl rounded-tl-none border border-slate-200 shadow-sm text-slate-800 text-base">
              {renderedContent}

              {/* Inline images from tool results */}
              {displayImages.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
                  {displayImages.map((img, i) => (
                    <div key={i} className="rounded-xl border border-slate-100 overflow-hidden bg-slate-50">
                      <img
                        src={`data:image/png;base64,${img.base64}`}
                        alt={`${img.plane} slice ${img.sliceIndex}`}
                        className="w-full"
                      />
                      <div className="px-3 py-2 text-xs text-slate-500 font-medium capitalize">
                        {img.plane} view — Slice {img.sliceIndex} ({(img.modality || 'flair').toUpperCase()})
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Timestamp */}
          {!isCurrentlyStreaming && message.timestamp && (
            <span className="text-xs text-slate-400 font-medium ml-1">
              {formatTime(message.timestamp)}
            </span>
          )}
        </div>
      </div>
    );
  }

  // User message
  return (
    <div className="flex gap-5 flex-row-reverse">
      {/* User Avatar */}
      <div className="size-11 rounded-full bg-slate-200 flex-none flex items-center justify-center text-slate-600 overflow-hidden border-2 border-white shadow-sm">
        <span className="material-symbols-outlined text-2xl">person</span>
      </div>

      <div className="space-y-2 text-right max-w-3xl">
        {/* Attached slice images */}
        {message.images?.length > 0 && (
          <div className="flex gap-2 justify-end flex-wrap mb-1">
            {message.images.map((img, i) => (
              <div key={i} className="relative rounded-lg overflow-hidden border border-primary/20 shadow-sm">
                <img
                  src={`data:image/png;base64,${img.base64}`}
                  alt={`${img.plane} slice ${img.sliceIndex}`}
                  className="w-20 h-20 object-cover"
                />
                <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-[9px] font-bold text-center py-0.5 uppercase">
                  {img.plane} #{img.sliceIndex}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="bg-primary/5 p-6 rounded-2xl rounded-tr-none border border-primary/20 text-slate-900 text-left inline-block text-base">
          <p className="leading-relaxed">{message.content}</p>
        </div>
        <div className="flex items-center justify-end gap-2 text-xs text-slate-400 font-medium mr-1">
          <span>{formatTime(message.timestamp)}</span>
          <span className="material-symbols-outlined text-[14px]">done_all</span>
        </div>
      </div>
    </div>
  );
}
