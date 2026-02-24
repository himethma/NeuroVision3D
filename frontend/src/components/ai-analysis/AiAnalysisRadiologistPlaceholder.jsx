import { useCallback, useMemo, useState } from 'react';
import AiAnalysisCopilotAssistant from './AiAnalysisCopilotAssistant';
import { getGradeAndConfidence, formatTumorType } from './llmHelpers';

const modeButtonClass = (isActive) =>
  `flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-3 text-xs font-medium transition-colors ${
    isActive
      ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
      : 'text-slate-500 hover:text-slate-900 border border-transparent'
  }`;

const textureFamilies = ['glcm', 'glrlm', 'glszm', 'ngtdm'];

const textureTabClass = (active) =>
  `px-2 py-1 text-[10px] font-bold transition-colors border-b-2 ${
    active ? 'border-primary text-primary' : 'text-slate-500 hover:text-primary border-transparent'
  }`;

const seqTabClass = (active) =>
  `px-2 py-0.5 text-xs font-medium rounded transition-colors ${
    active ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500 hover:text-slate-700'
  }`;

const SEQ_LABELS = { flair: 'FLAIR', t1ce: 'T1ce', t1: 'T1', t2: 'T2' };

const FALLBACK_FINDINGS = [
  { strong: 'Aggressive Growth:', detail: 'Rapid interval progression compared to prior imaging.' },
  { strong: 'High Cellularity:', detail: 'Restricted diffusion confirmed on DWI/ADC maps.' },
  { strong: 'Vascularity:', detail: 'Elevated rCBV indicating neo-angiogenesis.' },
];
const FALLBACK_STEPS = [
  'Neurosurgical consultation',
  'Functional MRI for motor strip mapping',
  'Oncology referral (Temozolomide protocol)',
];

// ── Formatters ──────────────────────────────────────────
function fmtComma(v) {
  if (v == null) return '—';
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtDec(v, d = 2) {
  if (v == null) return '—';
  return Number(v).toFixed(d);
}

// ── Morphology rows from real data ──────────────────────
function buildMorphologyRows(m) {
  if (!m) return [];
  return [
    ['Volume', fmtComma(m.volume_mm3), 'mm\u00B3'],
    ['Surface Area', fmtComma(m.surface_area_mm2), 'mm\u00B2'],
    ['Max Diameter', fmtDec(m.max_diameter_mm, 1), 'mm'],
    ['Sphericity', fmtDec(m.sphericity, 2), 'index'],
    ['Compactness', fmtDec(m.compactness, 4), 'index'],
    ['Irregularity', fmtDec(m.irregularity, 2), 'index'],
  ];
}

// ── Histogram bar heights from normalized counts ────────
function buildHistogramBars(normalized) {
  if (!normalized || normalized.length === 0) return [];
  const max = Math.max(...normalized);
  if (max === 0) return normalized.map(() => 1);
  return normalized.map((v) => Math.max(1, Math.round((v / max) * 95)));
}

function barColorClass(pct) {
  if (pct >= 80) return 'bg-blue-600';
  if (pct >= 60) return 'bg-blue-500';
  if (pct >= 40) return 'bg-blue-400';
  if (pct >= 20) return 'bg-blue-300';
  return 'bg-blue-200';
}

// ── Texture Panel ───────────────────────────────────────
function TexturePanel({ textureTab, textureData }) {
  if (!textureData) {
    return (
      <div className="flex items-center justify-center h-full text-xs text-slate-400">
        No texture data available
      </div>
    );
  }

  const family = textureData[textureTab];
  if (!family || family.error) {
    return (
      <div className="flex items-center justify-center h-full text-xs text-slate-400">
        {family?.error || 'No data'}
      </div>
    );
  }

  const labels = {
    glcm: {
      title: 'Gray Level Co-occurrence Matrix',
      metrics: [
        ['Contrast', family.contrast],
        ['Homogeneity', family.homogeneity],
      ],
    },
    glrlm: {
      title: 'Gray Level Run Length Matrix',
      metrics: [['Run Length Non-Uniformity', family.run_length_non_uniformity]],
    },
    glszm: {
      title: 'Gray Level Size Zone Matrix',
      metrics: [['Zone Size Non-Uniformity', family.zone_size_non_uniformity]],
    },
    ngtdm: {
      title: 'Neighbourhood Gray Tone Difference',
      metrics: [
        ['Coarseness', family.coarseness],
        ['Contrast', family.contrast],
      ],
    },
  };

  const info = labels[textureTab] || { title: textureTab.toUpperCase(), metrics: [] };

  return (
    <div className="flex flex-col h-full">
      {family.visual_map_base64 ? (
        <img
          src={`data:image/png;base64,${family.visual_map_base64}`}
          alt={`${textureTab.toUpperCase()} heatmap`}
          className="w-full aspect-square max-h-[200px] mx-auto mb-2 rounded border border-slate-100 object-contain bg-slate-50"
        />
      ) : (
        <div className="w-full aspect-square max-h-[200px] mx-auto bg-slate-50 border border-slate-100 flex items-center justify-center mb-2 rounded">
          <span className="text-xs text-slate-400">{textureTab.toUpperCase()} Visual Map</span>
        </div>
      )}
      <div className="mt-auto text-center border-t border-slate-100 pt-2">
        <span className="block text-[10px] text-slate-500">
          {info.metrics.map(([label, val], i) => (
            <span key={label}>
              {i > 0 && ' | '}
              {label}: <span className="font-bold text-slate-700">{fmtDec(val, 4)}</span>
            </span>
          ))}
        </span>
        <span className="block text-[9px] text-slate-400 mt-1">{info.title}</span>
      </div>
    </div>
  );
}

// ── Sequence tab selector ───────────────────────────────
function SeqTabs({ sequences, active, onChange }) {
  return (
    <div className="flex bg-slate-100 rounded-md p-0.5">
      {sequences.map((seq) => (
        <button
          key={seq}
          className={seqTabClass(active === seq)}
          onClick={() => onChange(seq)}
          type="button"
        >
          {SEQ_LABELS[seq] || seq.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

// ── Main component ──────────────────────────────────────
export default function AiAnalysisRadiologistPlaceholder({ viewMode, setViewMode, analysisResult }) {
  const bc = analysisResult?.backend_computations;
  const llm = analysisResult?.llm_analysis;
  const llmOk = llm && !llm.error;
  const sequences = bc?.available_sequences || [];
  const defaultSeq = sequences.includes('t1ce') ? 't1ce' : sequences[0] || 't1ce';

  const [histogramSeq, setHistogramSeq] = useState(defaultSeq);
  const [textureSeq, setTextureSeq] = useState(defaultSeq);
  const [textureTab, setTextureTab] = useState('glcm');
  const [copilotInsetPx, setCopilotInsetPx] = useState(176);
  const handleChatboxHeightChange = useCallback((height) => {
    const nextInset = Math.max(160, height + 8);
    setCopilotInsetPx((prev) => (prev === nextInset ? prev : nextInset));
  }, []);

  // Derived data
  const morphologyRows = useMemo(() => buildMorphologyRows(bc?.morphology), [bc?.morphology]);
  const heterogeneityLabel = bc?.heterogeneity?.label || 'Heterogeneous';

  // Current histogram data
  const histData = bc?.histograms_by_sequence?.[histogramSeq];
  const intensityStats = bc?.intensity_by_sequence?.[histogramSeq];
  const histBars = useMemo(() => buildHistogramBars(histData?.normalized_counts), [histData]);

  // Current texture data (for the active textureSeq)
  const textureData = bc?.texture_by_sequence?.[textureSeq];

  // Ratios
  const ratios = bc?.ratios;
  const enhancementPct = ratios?.t1ce_enhancement_index != null
    ? Math.min(100, Math.round((ratios.t1ce_enhancement_index / 10) * 100))
    : 0;

  // LLM-derived values
  const { grade, confidence } = useMemo(() => getGradeAndConfidence(llm), [llm]);
  const confPct = confidence != null ? Math.round(confidence * 100) : 0;
  const confLabel = confidence != null ? `${(confidence * 100).toFixed(1)}%` : '—';

  const diagnosticFindings = useMemo(() => {
    if (llmOk && llm.reports?.key_findings?.length) {
      return llm.reports.key_findings.map((f) => ({
        strong: f.title + ':',
        detail: f.detail,
      }));
    }
    return FALLBACK_FINDINGS;
  }, [llm, llmOk]);

  const recommendedSteps = useMemo(() => {
    if (llmOk && llm.recommended_next_steps_radiologist?.length) {
      return llm.recommended_next_steps_radiologist;
    }
    return FALLBACK_STEPS;
  }, [llm, llmOk]);

  const radiologySummary = llmOk && llm.reports?.radiology_summary
    ? llm.reports.radiology_summary
    : null;

  const massEffectBullets = llmOk && llm.reports?.mass_effect_description?.length
    ? llm.reports.mass_effect_description
    : ['Mass effect present. Midline shift minimal (< 2mm).', 'Compression of ipsilateral lateral ventricle.'];

  return (
    <>
      <div
        className="flex-1 overflow-y-auto p-4 lg:p-6 [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb:hover]:bg-slate-400"
        style={{ paddingBottom: `calc(${copilotInsetPx}px + env(safe-area-inset-bottom))` }}
      >
        <div className="max-w-[1600px] mx-auto w-full">
          <div className="flex flex-col md:flex-row justify-between items-start mb-6 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="bg-indigo-50 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded border border-indigo-200 uppercase tracking-wider">
                  Radiomics v2.1
                </span>
                <span className="text-slate-500 text-xs font-mono">
                  {bc?.computation_metadata?.computed_at
                    ? new Date(bc.computation_metadata.computed_at).toLocaleString()
                    : ''}
                </span>
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 mb-1">Diagnostic Assessment</h1>
              <p className="text-slate-500 text-sm">Multi-parametric MRI Radiomics & AI Classification</p>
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

          <div className="grid grid-cols-12 gap-6">
            {/* ── LEFT COLUMN ──────────────────────────────── */}
            <div className="col-span-12 lg:col-span-3 space-y-4">
              {/* Clinical Markers (mostly LLM placeholders) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex justify-between items-center">
                  <h3 className="font-bold text-slate-700 text-xs uppercase tracking-wide">Clinical Markers</h3>
                  <span className="material-symbols-outlined text-slate-400 text-sm">clinical_notes</span>
                </div>
                <div className="p-4 space-y-3">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                    <span className="text-slate-500 text-xs">Tumor Type</span>
                    <span className="font-mono font-bold text-slate-900 text-xs">{llmOk ? formatTumorType(llm.tumor_classification?.tumor_type) : '—'}</span>
                  </div>
                  <div className="pt-1">
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-slate-500">Predicted Grade</span>
                      <span className="font-bold text-red-600">{grade || '—'}</span>
                    </div>
                    <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                      <div className="bg-red-500 h-full rounded-full" style={{ width: `${confPct}%` }} />
                    </div>
                    <div className="flex justify-between mt-1">
                      <span className="text-[10px] text-slate-400">Confidence</span>
                      <span className="text-[10px] font-bold text-slate-600">{confLabel}</span>
                    </div>
                  </div>
                  <div className="border-t border-slate-100 pt-3 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Hemisphere</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{llmOk ? (llm.tumor_location?.hemisphere || '—') : '—'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Lobe</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{llmOk ? (llm.tumor_location?.lobe || '—') : '—'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Depth</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{llmOk ? (llm.tumor_location?.depth || '—') : '—'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Cortical Inv.</span>
                      <span className="font-mono font-bold text-slate-900 text-xs text-red-500">{llmOk ? (llm.anatomical_context?.cortical_involvement || '—') : '—'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Necrotic/Cystic</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{llmOk ? (llm.anatomical_context?.necrotic_cystic_appearance || '—') : '—'}</span>
                    </div>
                    {/* ✅ Real: Heterogeneity from backend */}
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Heterogeneity</span>
                      <span className="font-mono font-bold text-slate-900 text-xs capitalize">{heterogeneityLabel}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Prox. to Ventricles</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{llmOk && llm.anatomical_context?.proximity_to_ventricles_mm != null ? `${llm.anatomical_context.proximity_to_ventricles_mm} mm` : '—'}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-slate-100 pt-2 mt-2">
                      <span className="text-slate-500 text-xs font-medium">Midline Shift</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{llmOk && llm.anatomical_context?.midline_shift_mm != null ? `${llm.anatomical_context.midline_shift_mm} mm` : '—'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Prognostic Markers (LLM placeholder) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-rose-50 px-4 py-2 border-b border-rose-100 flex justify-between items-center">
                  <h3 className="font-bold text-rose-800 text-xs uppercase tracking-wide">Prognostic Markers</h3>
                  <span className="material-symbols-outlined text-rose-400 text-sm">medical_services</span>
                </div>
                <div className="p-4 grid grid-cols-2 gap-4">
                  <div className="text-center">
                    <span className="block text-slate-500 text-[10px] mb-1">Risk Score</span>
                    <span className="block text-rose-600 font-bold text-xl capitalize">{llmOk ? (llm.prognostic_markers?.risk_score || '—') : '—'}</span>
                    <span className="block text-slate-400 text-[10px] mt-0.5">{llmOk ? (llm.prognostic_markers?.risk_tier || '') : ''}</span>
                  </div>
                  <div className="text-center border-l border-slate-100">
                    <span className="block text-slate-500 text-[10px] mb-1">Survival Est.</span>
                    <span className="block text-slate-800 font-bold text-xl">{llmOk ? (llm.prognostic_markers?.survival_estimate || '—') : '—'}</span>
                  </div>
                </div>
              </div>

              {/* ✅ Real: Morphology from backend */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex justify-between items-center">
                  <h3 className="font-bold text-slate-700 text-xs uppercase tracking-wide">Morphology</h3>
                  <span className="material-symbols-outlined text-slate-400 text-sm">category</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {morphologyRows.map(([label, value, unit]) => (
                    <div className="p-3 flex justify-between items-center" key={label}>
                      <span className="text-slate-500 text-xs">{label}</span>
                      <div className="text-right">
                        <span className="block text-slate-900 font-bold text-sm">{value}</span>
                        <span className="block text-slate-400 text-[10px]">{unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ── CENTER COLUMN ─────────────────────────────── */}
            <div className="col-span-12 lg:col-span-6 space-y-6">
              {/* ✅ Real: Intensity Histogram */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-bold text-slate-900 text-sm">Intensity Distributions & Histogram</h3>
                  <SeqTabs sequences={sequences} active={histogramSeq} onChange={setHistogramSeq} />
                </div>
                <div className="h-48 w-full flex items-end gap-1 relative border-b border-l border-slate-200 pl-2 pb-2">
                  <div className="w-full h-full flex items-end justify-between px-2 gap-0.5 z-10">
                    {histBars.map((pct, i) => (
                      <div
                        key={i}
                        className={`w-full rounded-t-sm ${barColorClass(pct)}`}
                        style={{ height: `${pct}%` }}
                      />
                    ))}
                  </div>
                  <div className="absolute top-2 right-2 flex flex-col items-end z-20 bg-white/80 p-2 rounded backdrop-blur-sm border border-slate-100">
                    <span className="text-[10px] text-slate-500 font-mono">
                      Entropy: <span className="text-slate-800 font-bold">{fmtDec(histData?.entropy, 2)}</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      Energy: <span className="text-slate-800 font-bold">{fmtDec(histData?.energy, 4)}</span>
                    </span>
                  </div>
                </div>
                {/* ✅ Real: Intensity stats row */}
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mt-4 pt-4 border-t border-slate-100">
                  {[
                    ['Min', intensityStats?.min],
                    ['Max', intensityStats?.max],
                    ['Mean', intensityStats?.mean],
                    ['Median', intensityStats?.median],
                    ['StdDev', intensityStats?.std_dev],
                    ['Skew', intensityStats?.skewness],
                    ['Kurt', intensityStats?.kurtosis],
                  ].map(([label, val], i) => (
                    <div key={label} className={`text-center px-1 ${i > 0 ? 'border-l border-slate-100' : ''}`}>
                      <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">{label}</span>
                      <span className="text-slate-800 font-bold text-xs">{fmtDec(val, label === 'Skew' || label === 'Kurt' ? 2 : 1)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                {/* ✅ Real: Texture Analysis */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col h-[370px]">
                  <div className="flex justify-between items-center mb-2">
                    <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide">Texture Analysis</h3>
                    <span className="material-symbols-outlined text-slate-400 text-xs">grid_on</span>
                  </div>
                  {/* Independent sequence selector */}
                  <div className="mb-2">
                    <SeqTabs sequences={sequences} active={textureSeq} onChange={setTextureSeq} />
                  </div>
                  {/* Texture family tabs */}
                  <div className="flex space-x-1 border-b border-slate-100 mb-3 pb-1 overflow-x-auto">
                    {textureFamilies.map((tab) => (
                      <button
                        className={textureTabClass(textureTab === tab)}
                        key={tab}
                        onClick={() => setTextureTab(tab)}
                        type="button"
                      >
                        {tab.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <div className="relative flex-1 overflow-hidden">
                    <TexturePanel textureTab={textureTab} textureData={textureData} />
                  </div>
                </div>

                {/* ✅ Real: Intensity Comparison Map */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 h-[370px] flex flex-col">
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                      Intensity Comparison Map
                    </h3>
                    <span className="material-symbols-outlined text-slate-400 text-xs">donut_large</span>
                  </div>
                  <div className="relative w-full aspect-square max-h-[200px] mx-auto bg-slate-50 rounded-lg flex items-center justify-center border border-slate-100 overflow-hidden mb-auto">
                    {ratios?.ratio_map_base64 ? (
                      <img
                        src={`data:image/png;base64,${ratios.ratio_map_base64}`}
                        alt="T1ce/FLAIR ratio map"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <>
                        <div className="absolute inset-4 rounded-full border-[8px] border-slate-200 border-t-emerald-500 border-r-emerald-500 rotate-45" />
                        <div className="flex flex-col items-center z-10">
                          <span className="text-2xl font-bold text-slate-800">
                            {ratios?.t1ce_flair_mean_ratio != null ? fmtDec(ratios.t1ce_flair_mean_ratio, 2) : '—'}
                          </span>
                          <span className="text-[10px] text-slate-400 uppercase tracking-wide">T1ce / FLAIR</span>
                        </div>
                      </>
                    )}
                    <div className="absolute bottom-2 left-0 right-0 text-center">
                      {ratios?.mismatch_present != null && (
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                            ratios.mismatch_present
                              ? 'text-emerald-600 bg-emerald-50 border-emerald-100'
                              : 'text-slate-500 bg-slate-50 border-slate-200'
                          }`}
                        >
                          Mismatch: {ratios.mismatch_present ? 'Present' : 'Absent'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="border-t border-slate-100 pt-3 mt-2">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] text-slate-500">Enhancement Index</span>
                      <span className="text-xs font-bold text-slate-800">
                        {ratios?.t1ce_enhancement_index != null ? fmtDec(ratios.t1ce_enhancement_index, 2) : '—'}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                      <div className="bg-primary h-full rounded-full" style={{ width: `${enhancementPct}%` }} />
                    </div>
                    <div className="mt-1 flex justify-between items-center">
                      <span className="text-[10px] text-slate-400">T1ce / FLAIR Ratio</span>
                      <span className="text-[10px] font-bold text-slate-600">
                        {ratios?.t1ce_flair_mean_ratio != null ? fmtDec(ratios.t1ce_flair_mean_ratio, 2) : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ── RIGHT COLUMN (LLM placeholder) ──────────── */}
            <div className="col-span-12 lg:col-span-3">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm h-full flex flex-col">
                <div className="p-5 border-b border-slate-100">
                  <h3 className="font-bold text-slate-900 text-lg mb-1">Diagnostic Report</h3>
                  <p className="text-xs text-slate-500">Automated Summary</p>
                </div>
                <div className="p-5 flex-1 overflow-y-auto text-sm space-y-6">
                  <div className="space-y-6">
                    <div>
                      <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                        <span className="material-symbols-outlined text-amber-500 text-base">warning</span>
                        Key Findings
                      </h4>
                      <ul className="space-y-2 bg-amber-50/50 p-3 rounded border border-amber-100/50">
                        {diagnosticFindings.map((finding) => (
                          <li className="flex items-start gap-2 text-xs text-slate-800" key={finding.strong}>
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                            <span>
                              <strong>{finding.strong}</strong> {finding.detail}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                        <span className="material-symbols-outlined text-primary text-base">description</span>
                        Radiology Summary
                      </h4>
                      <p className="text-slate-600 leading-relaxed text-sm bg-slate-50 p-3 rounded border border-slate-100">
                        {radiologySummary || (
                          <><strong>Finding:</strong> 3.2cm Glioblastoma Multiforme in left frontal lobe. Heterogeneous
                          enhancement on T1ce with central necrosis. Peritumoral edema visualized on FLAIR extending
                          1.5cm beyond contrast margins.</>
                        )}
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                        <span className="material-symbols-outlined text-amber-500 text-base">compress</span>
                        Mass Effect Description
                      </h4>
                      <ul className="space-y-2">
                        {massEffectBullets.map((bullet, i) => (
                          <li key={i} className="flex items-start gap-2 text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-100">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                            {bullet}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                        <span className="material-symbols-outlined text-emerald-500 text-base">next_plan</span>
                        Recommended Next Steps
                      </h4>
                      <ul className="space-y-2">
                        {recommendedSteps.map((step) => (
                          <li className="flex items-center gap-2 text-xs text-slate-600" key={step}>
                            <span className="material-symbols-outlined text-sm text-slate-400">
                              check_box_outline_blank
                            </span>
                            {step}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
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
