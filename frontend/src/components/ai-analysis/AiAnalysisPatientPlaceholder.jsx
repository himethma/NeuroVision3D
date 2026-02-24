import { useCallback, useMemo, useState } from 'react';
import AiAnalysisCopilotAssistant from './AiAnalysisCopilotAssistant';
import { getGradeAndConfidence, formatTumorType } from './llmHelpers';

const modeButtonClass = (isActive) =>
  `flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-3 text-xs font-medium transition-colors ${
    isActive
      ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
      : 'text-slate-500 hover:text-slate-900 border border-transparent'
  }`;

function fmtComma(v) {
  if (v == null) return '—';
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtDec(v, d = 1) {
  if (v == null) return '—';
  return Number(v).toFixed(d);
}

function buildQuickStats(bc, llm) {
  const morph = bc?.morphology;
  const het = bc?.heterogeneity;
  const { grade, confidence } = getGradeAndConfidence(llm);
  const llmOk = llm && !llm.error;
  return [
    {
      label: 'Volume',
      icon: 'square',
      iconClass: 'my-2 p-2 bg-blue-50 text-blue-600 rounded-full',
      value: morph ? fmtComma(morph.volume_mm3) : '—',
      unit: 'mm³',
    },
    {
      label: 'Max Diameter',
      icon: 'straighten',
      iconClass: 'my-2 p-2 bg-indigo-50 text-indigo-600 rounded-full',
      value: morph ? fmtDec(morph.max_diameter_mm, 1) : '—',
      unit: 'mm',
    },
    {
      label: 'Internal Structure',
      icon: 'texture',
      iconClass: 'my-2 p-2 bg-purple-50 text-purple-600 rounded-full',
      value: het?.label === 'heterogeneous' ? 'Mixed' : het?.label === 'homogeneous' ? 'Uniform' : '—',
      unit: het?.label ? het.label.charAt(0).toUpperCase() + het.label.slice(1) : '—',
    },
    {
      label: 'Tumor Type',
      icon: 'category',
      iconClass: 'my-2 p-2 bg-amber-50 text-amber-600 rounded-full',
      value: llmOk ? formatTumorType(llm.tumor_classification?.tumor_type) : '—',
      unit: 'AI Classification',
    },
    {
      label: 'Predicted Grade',
      icon: 'warning',
      iconClass: 'my-2 p-2 bg-rose-50 text-rose-600 rounded-full',
      value: grade || '—',
      valueClass: 'text-xl font-bold text-rose-600',
      unit: grade ? 'AI Assessment' : '—',
    },
    {
      label: 'AI Confidence',
      icon: 'verified',
      iconClass: 'my-2 p-2 bg-emerald-50 text-emerald-600 rounded-full',
      value: confidence != null ? `${(confidence * 100).toFixed(1)}%` : '—',
      valueClass: 'text-xl font-bold text-emerald-600',
      unit: 'Accuracy',
    },
  ];
}

const FALLBACK_NEXT_STEPS = [
  'Schedule Neurosurgical Consultation',
  'Arrange Functional MRI',
  'Obtain Oncology Referral',
];

const FALLBACK_QUESTIONS = [
  "Can you explain what 'Grade IV' means for my specific situation and treatment options?",
  'Is the location in the frontal lobe accessible for surgery, and what are the risks?',
  'What is the timeline for seeing a specialist and starting treatment?',
  'Are there any activities I should avoid while waiting for treatment?',
  'What are the potential side effects of the recommended surgery?',
];

export default function AiAnalysisPatientPlaceholder({ viewMode, setViewMode, analysisResult }) {
  const bc = analysisResult?.backend_computations;
  const llm = analysisResult?.llm_analysis;
  const llmOk = llm && !llm.error;

  const quickStats = useMemo(() => buildQuickStats(bc, llm), [bc, llm]);

  const { confidence } = useMemo(() => getGradeAndConfidence(llm), [llm]);
  const confPct = confidence != null ? (confidence * 100).toFixed(1) : null;

  const nextSteps = useMemo(() => {
    if (llmOk && llm.recommended_next_steps_patient?.length) {
      return llm.recommended_next_steps_patient;
    }
    return FALLBACK_NEXT_STEPS;
  }, [llm, llmOk]);

  const doctorQuestions = useMemo(() => {
    if (llmOk && llm.suggested_patient_questions?.length) {
      return llm.suggested_patient_questions;
    }
    return FALLBACK_QUESTIONS;
  }, [llm, llmOk]);

  const [copilotInsetPx, setCopilotInsetPx] = useState(176);
  const handleChatboxHeightChange = useCallback((height) => {
    const nextInset = Math.max(160, height + 8);
    setCopilotInsetPx((prev) => (prev === nextInset ? prev : nextInset));
  }, []);

  return (
    <>
      <div
        className="flex-1 overflow-y-auto p-4 lg:p-6 [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb:hover]:bg-slate-400"
        style={{ paddingBottom: `calc(${copilotInsetPx}px + env(safe-area-inset-bottom))` }}
      >
        <div className="max-w-[1600px] mx-auto w-full">
          <div className="flex flex-col md:flex-row justify-between items-start mb-8 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="bg-emerald-50 text-emerald-700 text-xs font-bold px-3 py-1 rounded-full border border-emerald-200 uppercase tracking-wider flex items-center gap-1 w-fit">
                  <span className="material-symbols-outlined text-sm">verified_user</span>
                  Patient Friendly View
                </span>
                <span className="text-slate-500 text-xs font-mono bg-white px-2 py-0.5 rounded border border-slate-200">
                  ID: PT-2024-8832
                </span>
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 mb-1">Diagnostic Assessment</h1>
              <p className="text-slate-500 text-sm">
                Simplified summary of your MRI scan results powered by AI.
              </p>
            </div>
            <div className="flex h-9 items-center justify-center rounded-lg bg-slate-100 p-1 border border-slate-200">
              <button
                className={modeButtonClass(viewMode === 'patient')}
                onClick={() => setViewMode('patient')}
                type="button"
              >
                <span className="truncate">Patient Mode</span>
              </button>
              <button
                className={modeButtonClass(viewMode === 'radiologist')}
                onClick={() => setViewMode('radiologist')}
                type="button"
              >
                <span className="truncate">Radiologist Mode</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-8">
            <div className="col-span-12">
              <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">monitoring</span>
                Quick Stats
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                {quickStats.map((stat) => (
                  <div
                    className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center text-center hover:shadow-md transition-shadow"
                    key={stat.label}
                  >
                    <span className="text-xs text-slate-500 uppercase tracking-wide font-medium">
                      {stat.label}
                    </span>
                    <div className={stat.iconClass}>
                      <span className="material-symbols-outlined">{stat.icon}</span>
                    </div>
                    <span className={stat.valueClass || 'text-xl font-bold text-slate-800'}>{stat.value}</span>
                    <span className="text-[10px] text-slate-400">{stat.unit}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="col-span-12 lg:col-span-8 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 px-6 py-4 border-b border-blue-100 flex justify-between items-center">
                  <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary">psychology_alt</span>
                    Scan Summary
                  </h3>
                </div>
                <div className="p-6 md:p-8 space-y-6">
                  <div className="prose prose-slate max-w-none">
                    {llmOk && llm.reports?.layperson_summary ? (
                      <p className="text-lg text-slate-800 leading-relaxed font-normal">
                        {llm.reports.layperson_summary}
                      </p>
                    ) : (
                      <>
                        <p className="text-lg text-slate-800 leading-relaxed font-normal">
                          The MRI scan has identified a specific area of concern in the <strong>left frontal lobe</strong>{' '}
                          of the brain.
                        </p>
                        <p className="text-slate-800 leading-relaxed mt-4 font-normal">
                          Think of the brain like a house with different rooms for different functions. The scan shows a
                          "localized growth" in the front-left room, which helps control movement and speech. This growth
                          is roughly the size of a <strong>{bc?.morphology ? `walnut (${fmtDec(bc.morphology.max_diameter_mm / 10, 1)} cm)` : 'walnut'}</strong>.
                        </p>
                      </>
                    )}
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-5 mt-6">
                      <h4 className="font-bold text-slate-800 mb-3 flex items-center gap-2">
                        <span className="material-symbols-outlined text-slate-400">help</span>
                        Confidence Levels
                      </h4>
                      <p className="text-sm text-slate-600 mb-3">
                        Our AI system is highly confident in this assessment based on thousands of similar cases.
                      </p>
                      <div className="flex items-center gap-4">
                        <div className="flex-1 h-3 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full" style={{ width: confPct ? `${confPct}%` : '0%' }} />
                        </div>
                        <span className="text-sm font-bold text-emerald-600">{confPct ? `${confPct}% Certainty` : '— Certainty'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <h3 className="font-bold text-slate-800 text-lg mb-4 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">analytics</span>
                  Detailed Insights
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Precise Location</p>
                        <p className="text-sm font-bold text-slate-800">{llmOk && llm.tumor_location ? `${llm.tumor_location.hemisphere || '—'} Hemisphere, ${llm.tumor_location.lobe || '—'} Lobe` : '—'}</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">location_on</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Depth</p>
                        <p className="text-sm font-bold text-slate-800">{llmOk ? (llm.tumor_location?.depth || '—') : '—'}</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">layers</span>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Brain Shift</p>
                        <p className="text-sm font-bold text-slate-800">{llmOk && llm.anatomical_context?.midline_shift_mm != null ? `${llm.anatomical_context.midline_shift_mm} mm` : '—'}</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">compare_arrows</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Surface Area Involvement</p>
                        <p className="text-sm font-bold text-slate-800">{bc?.morphology ? fmtComma(bc.morphology.surface_area_mm2) + ' mm²' : '—'}</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">grid_on</span>
                    </div>
                  </div>
                  <div className="col-span-1 md:col-span-2 mt-2">
                    <div className="p-3 bg-amber-50 rounded-lg border border-amber-100 flex items-center justify-between">
                      <div>
                        <p className="text-xs text-amber-800 font-medium mb-1">
                          Proximity to Key Structures (Ventricles)
                        </p>
                      </div>
                      <span className="text-sm font-bold text-amber-900">{llmOk && llm.anatomical_context?.proximity_to_ventricles_mm != null ? `${llm.anatomical_context.proximity_to_ventricles_mm} mm` : '—'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="col-span-12 lg:col-span-4 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-emerald-50/50 flex justify-between items-center">
                  <h3 className="font-bold text-slate-800 text-md flex items-center gap-2">
                    <span className="material-symbols-outlined text-emerald-600">assignment_turned_in</span>
                    Next Steps
                  </h3>
                </div>
                <div className="p-4">
                  <ul className="space-y-3">
                    {nextSteps.map((step) => (
                      <li className="flex items-center gap-3" key={step}>
                        <span className="material-symbols-outlined text-emerald-500 text-lg">check_circle</span>
                        <span className="text-sm text-slate-700 font-medium">{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 h-full">
                <h3 className="font-bold text-slate-800 text-lg mb-4 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">forum</span>
                  Questions for your Doctor
                </h3>
                <div className="space-y-3">
                  {doctorQuestions.map((question, index) => (
                    <div
                      className="p-3 bg-slate-50 rounded-lg border border-slate-100 hover:bg-white hover:shadow-sm transition-all cursor-pointer group"
                      key={question}
                    >
                      <div className="flex items-start gap-3">
                        <span className="flex-none bg-blue-100 text-primary rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-bold mt-0.5">
                          {index + 1}
                        </span>
                        <p className="text-sm text-slate-700">{question}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <AiAnalysisCopilotAssistant onChatboxHeightChange={handleChatboxHeightChange} />
    </>
  );
}
