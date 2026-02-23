import { useState } from 'react';

const modeButtonClass = (isActive) =>
  `flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-3 text-xs font-medium transition-colors ${
    isActive
      ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
      : 'text-slate-500 hover:text-slate-900 border border-transparent'
  }`;

const textureTabs = ['glcm', 'glrlm', 'glszm', 'ngtdm'];

const textureTabClass = (active) =>
  `px-2 py-1 text-[10px] font-bold transition-colors border-b-2 ${
    active ? 'border-primary text-primary' : 'text-slate-500 hover:text-primary border-transparent'
  }`;

const glcmHeatmapCells = [
  'bg-indigo-100',
  'bg-indigo-200',
  'bg-indigo-300',
  'bg-indigo-400',
  'bg-indigo-500',
  'bg-indigo-200',
  'bg-indigo-300',
  'bg-indigo-400',
  'bg-indigo-500',
  'bg-indigo-600',
  'bg-indigo-300',
  'bg-indigo-400',
  'bg-indigo-500',
  'bg-indigo-600',
  'bg-indigo-700',
  'bg-indigo-400',
  'bg-indigo-500',
  'bg-indigo-600',
  'bg-indigo-700',
  'bg-indigo-800',
  'bg-indigo-500',
  'bg-indigo-600',
  'bg-indigo-700',
  'bg-indigo-800',
  'bg-indigo-900',
];

const histogramBars = [
  'h-[5%] bg-blue-100',
  'h-[15%] bg-blue-200',
  'h-[35%] bg-blue-300',
  'h-[65%] bg-blue-400',
  'h-[85%] bg-blue-500',
  'h-[95%] bg-blue-600',
  'h-[70%] bg-blue-500',
  'h-[45%] bg-blue-400',
  'h-[25%] bg-blue-300',
  'h-[10%] bg-blue-200',
  'h-[5%] bg-blue-100',
];

const morphologyRows = [
  ['Volume', '14,203', 'mm³'],
  ['Surface Area', '3,842', 'mm²'],
  ['Max Diameter', '32.4', 'mm'],
  ['Sphericity', '0.68', 'index'],
  ['Compactness', '0.42', 'index'],
  ['Irregularity', '0.76', 'index'],
];

const diagnosticFindings = [
  {
    strong: 'Aggressive Growth:',
    detail: 'Rapid interval progression compared to prior imaging.',
  },
  {
    strong: 'High Cellularity:',
    detail: 'Restricted diffusion confirmed on DWI/ADC maps.',
  },
  {
    strong: 'Vascularity:',
    detail: 'Elevated rCBV indicating neo-angiogenesis.',
  },
];

const recommendedSteps = [
  'Neurosurgical consultation',
  'Functional MRI for motor strip mapping',
  'Oncology referral (Temozolomide protocol)',
];

function TexturePanel({ textureTab }) {
  if (textureTab === 'glcm') {
    return (
      <div className="flex flex-col h-full">
        <div className="heatmap-grid w-full aspect-square max-h-[200px] mx-auto mb-2">
          {glcmHeatmapCells.map((cellClass, index) => (
            <div className={`heatmap-cell ${cellClass}`} key={`${cellClass}-${index}`} />
          ))}
        </div>
        <div className="mt-auto text-center border-t border-slate-100 pt-2">
          <span className="block text-[10px] text-slate-500">
            Contrast: <span className="font-bold text-slate-700">High</span> | Homogeneity:{' '}
            <span className="font-bold text-slate-700">Low</span>
          </span>
          <span className="block text-[9px] text-slate-400 mt-1">Gray Level Co-occurrence Matrix</span>
        </div>
      </div>
    );
  }

  if (textureTab === 'glrlm') {
    return (
      <div className="flex flex-col h-full">
        <div className="w-full aspect-square max-h-[200px] mx-auto bg-slate-50 border border-slate-100 flex items-center justify-center mb-2">
          <span className="text-xs text-slate-400">GLRLM Visual Map</span>
        </div>
        <div className="mt-auto text-center border-t border-slate-100 pt-2">
          <span className="block text-[10px] text-slate-500">
            Run Length Non-Uniformity: <span className="font-bold text-slate-700">0.85</span>
          </span>
          <span className="block text-[9px] text-slate-400 mt-1">Gray Level Run Length Matrix</span>
        </div>
      </div>
    );
  }

  if (textureTab === 'glszm') {
    return (
      <div className="flex flex-col h-full">
        <div className="w-full aspect-square max-h-[200px] mx-auto bg-slate-50 border border-slate-100 flex items-center justify-center mb-2">
          <span className="text-xs text-slate-400">GLSZM Visual Map</span>
        </div>
        <div className="mt-auto text-center border-t border-slate-100 pt-2">
          <span className="block text-[10px] text-slate-500">
            Zone Emphasis: <span className="font-bold text-slate-700">Large</span>
          </span>
          <span className="block text-[9px] text-slate-400 mt-1">Gray Level Size Zone Matrix</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center w-full aspect-square max-h-[160px] mx-auto bg-slate-50 border border-slate-100 rounded-md overflow-hidden relative mb-2">
        <div className="absolute inset-2 grid grid-cols-4 gap-1 opacity-70">
          <div className="bg-indigo-100 rounded-sm" />
          <div className="bg-indigo-200 rounded-sm" />
          <div className="bg-indigo-300 rounded-sm" />
          <div className="bg-indigo-400 rounded-sm" />
          <div className="bg-indigo-200 rounded-sm" />
          <div className="bg-indigo-500 rounded-sm col-span-2 row-span-2" />
          <div className="bg-indigo-300 rounded-sm" />
          <div className="bg-indigo-300 rounded-sm" />
          <div className="bg-indigo-400 rounded-sm" />
          <div className="bg-indigo-400 rounded-sm" />
          <div className="bg-indigo-300 rounded-sm" />
          <div className="bg-indigo-200 rounded-sm" />
          <div className="bg-indigo-100 rounded-sm" />
        </div>
        <span className="text-xs text-slate-600 font-medium z-10 bg-white/80 px-2 py-1 rounded backdrop-blur-sm">
          NGTDM Visual Map
        </span>
      </div>
      <div className="mt-auto text-center border-t border-slate-100 pt-2">
        <span className="block text-[10px] text-slate-500">
          Coarseness: <span className="font-bold text-slate-700">0.03</span> | Contrast:{' '}
          <span className="font-bold text-slate-700">0.12</span>
        </span>
        <span className="block text-[9px] text-slate-400 mt-1">Neighbourhood Gray Tone Difference</span>
      </div>
    </div>
  );
}

export default function AiAnalysisRadiologistPlaceholder({ viewMode, setViewMode }) {
  const [textureTab, setTextureTab] = useState('glcm');

  return (
    <>
      <div className="flex-1 overflow-y-auto p-4 lg:p-6 pb-32 ai-analysis-placeholder-scroll">
        <div className="max-w-[1600px] mx-auto w-full">
          <div className="flex flex-col md:flex-row justify-between items-start mb-6 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="bg-indigo-50 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded border border-indigo-200 uppercase tracking-wider">
                  Radiomics v2.1
                </span>
                <span className="text-slate-500 text-xs font-mono">ID: PT-2024-8832</span>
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
            <div className="col-span-12 lg:col-span-3 space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex justify-between items-center">
                  <h3 className="font-bold text-slate-700 text-xs uppercase tracking-wide">Clinical Markers</h3>
                  <span className="material-symbols-outlined text-slate-400 text-sm">clinical_notes</span>
                </div>
                <div className="p-4 space-y-3">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                    <span className="text-slate-500 text-xs">Tumor Type</span>
                    <span className="font-mono font-bold text-slate-900 text-xs">Glioma</span>
                  </div>
                  <div className="pt-1">
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-slate-500">Predicted Grade</span>
                      <span className="font-bold text-red-600">Grade IV (GBM)</span>
                    </div>
                    <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                      <div className="bg-red-500 w-[92%] h-full rounded-full" />
                    </div>
                    <div className="flex justify-between mt-1">
                      <span className="text-[10px] text-slate-400">Confidence</span>
                      <span className="text-[10px] font-bold text-slate-600">98.4%</span>
                    </div>
                  </div>
                  <div className="border-t border-slate-100 pt-3 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Hemisphere</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">Left</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Lobe</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">Frontal</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Depth</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">Subcortical</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Cortical Inv.</span>
                      <span className="font-mono font-bold text-slate-900 text-xs text-red-500">Positive</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Necrotic/Cystic</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">Present</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Heterogeneity</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">Heterogeneous</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs">Prox. to Ventricles</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">12mm</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-slate-100 pt-2 mt-2">
                      <span className="text-slate-500 text-xs font-medium">Midline Shift</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">1.2 mm</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-rose-50 px-4 py-2 border-b border-rose-100 flex justify-between items-center">
                  <h3 className="font-bold text-rose-800 text-xs uppercase tracking-wide">Prognostic Markers</h3>
                  <span className="material-symbols-outlined text-rose-400 text-sm">medical_services</span>
                </div>
                <div className="p-4 grid grid-cols-2 gap-4">
                  <div className="text-center">
                    <span className="block text-slate-500 text-[10px] mb-1">Risk Score</span>
                    <span className="block text-rose-600 font-bold text-xl">High</span>
                    <span className="block text-slate-400 text-[10px] mt-0.5">Tier 3</span>
                  </div>
                  <div className="text-center border-l border-slate-100">
                    <span className="block text-slate-500 text-[10px] mb-1">Survival Est.</span>
                    <span className="block text-slate-800 font-bold text-xl">12-15</span>
                    <span className="block text-slate-400 text-[10px] mt-0.5">Months</span>
                  </div>
                </div>
              </div>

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

            <div className="col-span-12 lg:col-span-6 space-y-6">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-bold text-slate-900 text-sm">Intensity Distributions & Histogram</h3>
                  <div className="flex bg-slate-100 rounded-md p-0.5">
                    <button className="px-2 py-0.5 text-xs font-medium rounded bg-white shadow-sm text-slate-800">
                      T1ce
                    </button>
                    <button className="px-2 py-0.5 text-xs font-medium rounded text-slate-500 hover:text-slate-700">
                      FLAIR
                    </button>
                    <button className="px-2 py-0.5 text-xs font-medium rounded text-slate-500 hover:text-slate-700">
                      T1
                    </button>
                    <button className="px-2 py-0.5 text-xs font-medium rounded text-slate-500 hover:text-slate-700">
                      T2
                    </button>
                  </div>
                </div>
                <div className="h-48 w-full flex items-end gap-1 relative border-b border-l border-slate-200 pl-2 pb-2">
                  <div className="w-full h-full flex items-end justify-between px-2 gap-0.5 z-10">
                    {histogramBars.map((barClass, index) => (
                      <div className={`${barClass} w-full rounded-t-sm group relative`} key={`${barClass}-${index}`} />
                    ))}
                  </div>
                  <div className="absolute top-2 right-2 flex flex-col items-end z-20 bg-white/80 p-2 rounded backdrop-blur-sm border border-slate-100">
                    <span className="text-[10px] text-slate-500 font-mono">
                      Entropy: <span className="text-slate-800 font-bold">5.82</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      Energy: <span className="text-slate-800 font-bold">0.14</span>
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mt-4 pt-4 border-t border-slate-100">
                  <div className="text-center px-1">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">Min</span>
                    <span className="text-slate-800 font-bold text-xs">124</span>
                  </div>
                  <div className="text-center px-1 border-l border-slate-100">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">Max</span>
                    <span className="text-slate-800 font-bold text-xs">982</span>
                  </div>
                  <div className="text-center px-1 border-l border-slate-100">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">Mean</span>
                    <span className="text-slate-800 font-bold text-xs">452</span>
                  </div>
                  <div className="text-center px-1 border-l border-slate-100">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">Median</span>
                    <span className="text-slate-800 font-bold text-xs">448</span>
                  </div>
                  <div className="text-center px-1 border-l border-slate-100">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">StdDev</span>
                    <span className="text-slate-800 font-bold text-xs">82.1</span>
                  </div>
                  <div className="text-center px-1 border-l border-slate-100">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">Skew</span>
                    <span className="text-slate-800 font-bold text-xs">-0.4</span>
                  </div>
                  <div className="text-center px-1 border-l border-slate-100">
                    <span className="block text-slate-400 text-[9px] uppercase tracking-wider mb-1">Kurt</span>
                    <span className="text-slate-800 font-bold text-xs">3.2</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col h-[320px]">
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide">Texture Analysis</h3>
                    <span className="material-symbols-outlined text-slate-400 text-xs">grid_on</span>
                  </div>
                  <div className="flex space-x-1 border-b border-slate-100 mb-3 pb-1 overflow-x-auto">
                    {textureTabs.map((tab) => (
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
                  <div className="relative flex-1">
                    <TexturePanel textureTab={textureTab} />
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 h-[320px] flex flex-col">
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                      Intensity Comparison Map
                    </h3>
                    <span className="material-symbols-outlined text-slate-400 text-xs">donut_large</span>
                  </div>
                  <div className="relative w-full aspect-square max-h-[200px] mx-auto bg-slate-50 rounded-lg flex items-center justify-center border border-slate-100 overflow-hidden mb-auto">
                    <div className="absolute inset-4 rounded-full border-[8px] border-slate-200 border-t-emerald-500 border-r-emerald-500 rotate-45" />
                    <div className="flex flex-col items-center z-10">
                      <span className="text-2xl font-bold text-slate-800">1.8</span>
                      <span className="text-[10px] text-slate-400 uppercase tracking-wide">T1ce / FLAIR</span>
                    </div>
                    <div className="absolute bottom-2 left-0 right-0 text-center">
                      <span className="text-[10px] text-emerald-600 font-medium bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                        Mismatch: Present
                      </span>
                    </div>
                  </div>
                  <div className="border-t border-slate-100 pt-3 mt-2">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] text-slate-500">Enhancement Index</span>
                      <span className="text-xs font-bold text-slate-800">4.2</span>
                    </div>
                    <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                      <div className="bg-primary w-[75%] h-full rounded-full" />
                    </div>
                    <div className="mt-2 text-center">
                      <span className="text-[10px] text-slate-500 italic">
                        High T1ce uptake indicative of active tumor core
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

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
                        <strong>Finding:</strong> 3.2cm Glioblastoma Multiforme in left frontal lobe. Heterogeneous
                        enhancement on T1ce with central necrosis. Peritumoral edema visualized on FLAIR extending
                        1.5cm beyond contrast margins.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                        <span className="material-symbols-outlined text-amber-500 text-base">compress</span>
                        Mass Effect Description
                      </h4>
                      <ul className="space-y-2">
                        <li className="flex items-start gap-2 text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-100">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                          Mass effect present. Midline shift minimal (&lt; 2mm).
                        </li>
                        <li className="flex items-start gap-2 text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-100">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                          Compression of ipsilateral lateral ventricle.
                        </li>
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

      <div className="absolute bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-slate-50 via-slate-50/90 to-transparent pt-12 pointer-events-none z-40">
        <div className="max-w-4xl mx-auto pointer-events-auto">
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-xl blur opacity-20 group-hover:opacity-40 transition duration-500" />
            <div className="relative flex flex-col gap-2 bg-white p-3 rounded-xl border border-slate-200 shadow-xl">
              <div className="flex justify-between items-center mb-1 px-1">
                <div className="flex items-center gap-2">
                  <div className="size-2 bg-green-500 rounded-full animate-pulse" />
                  <span className="text-xs font-medium text-slate-500">NeuroScout Copilot</span>
                </div>
                <button className="text-slate-400 hover:text-primary transition-colors" type="button">
                  <span className="material-symbols-outlined text-lg">open_in_full</span>
                </button>
              </div>
              <div className="flex gap-2">
                <div className="flex-1 relative">
                  <input
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-4 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder-slate-400"
                    placeholder="Ask about the GLCM texture features or survival prognosis..."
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
    </>
  );
}
