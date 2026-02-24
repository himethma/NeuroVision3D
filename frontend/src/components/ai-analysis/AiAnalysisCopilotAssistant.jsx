import { useLayoutEffect, useMemo, useRef } from 'react';

export default function AiAnalysisCopilotAssistant({ onChatboxHeightChange, analysisResult, viewMode }) {
  const llm = analysisResult?.llm_analysis;
  const llmOk = llm && !llm.error;

  const suggestedQuestions = useMemo(() => {
    if (!llmOk) return null;
    const questions = viewMode === 'radiologist'
      ? llm.suggested_radiologist_questions
      : llm.suggested_patient_questions;
    return questions?.length ? questions : null;
  }, [llm, llmOk, viewMode]);
  const overlayRef = useRef(null);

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

  return (
    <div className="absolute bottom-0 left-0 right-0 p-4 pointer-events-none z-40 transition-all duration-300">
      <div className="absolute inset-0 bg-gradient-to-t from-white via-white/95 to-transparent h-[140%] -top-[40%]" />
      <div className="max-w-4xl mx-auto pointer-events-auto relative z-10" ref={overlayRef}>
        {suggestedQuestions && (
          <div className="flex justify-center gap-2 mb-4 flex-wrap">
            {suggestedQuestions.map((q) => (
              <button
                className="bg-white hover:bg-slate-50 text-slate-600 text-xs px-3 py-1.5 rounded-full border border-slate-200 shadow-sm transition-colors"
                key={q}
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <div className="relative group">
          <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-xl blur opacity-20 group-hover:opacity-40 transition duration-500" />
          <div className="relative flex flex-col gap-2 bg-white p-3 rounded-xl border border-slate-200 shadow-xl">
            <div className="flex justify-between items-center mb-1 px-1">
              <div className="flex items-center gap-2">
                <div className="size-2 bg-green-500 rounded-full animate-pulse" />
                <span className="text-xs font-medium text-slate-500">NeuroScout Copilot</span>
                <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 rounded">Patient Assistant</span>
              </div>
              <button className="text-slate-400 hover:text-primary transition-colors" type="button">
                <span className="material-symbols-outlined text-lg">open_in_full</span>
              </button>
            </div>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <input
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-4 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder-slate-400"
                  placeholder="Ask a question about your results..."
                  type="text"
                />
              </div>
              <button className="bg-primary hover:bg-blue-600 text-white rounded-lg px-4 py-2 text-sm font-bold transition-colors flex items-center gap-2 shadow-lg shadow-blue-500/20 whitespace-nowrap">
                <span>Analyze</span>
                <span className="material-symbols-outlined text-sm">send</span>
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
  );
}
