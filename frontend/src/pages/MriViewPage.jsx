import { useEffect, useMemo, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brain, Eye, MessageSquare, Download, Check, ArrowRight, Layers, Box, SlidersHorizontal, Camera } from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import Viewer3D from '../components/Viewer3D';

function HeaderTabs({ active }) {
  const navigate = useNavigate();
  return (
    <header className="relative flex items-center justify-between whitespace-nowrap border-b border-slate-200 bg-white px-6 py-3 shadow-sm">
      <div className="flex items-center gap-3 text-slate-900">
        <div className="w-10 h-10 rounded-xl bg-blue-100 text-primary flex items-center justify-center shadow-sm">
          <Brain className="w-5 h-5" />
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.25em] text-slate-500 leading-tight">neuroview</p>
          <h2 className="text-lg font-bold leading-tight">NeuroScout AI</h2>
        </div>
      </div>

      <div className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="flex h-10 items-center justify-center rounded-lg bg-slate-100 p-1 border border-slate-200">
          <button
            className={`flex h-full items-center justify-center rounded px-6 text-sm font-medium transition-colors ${active === 'mri'
              ? 'bg-white text-primary font-semibold shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-900'}
            `}
            onClick={() => navigate('/dashboard/mri')}
          >
            <Eye size={16} className="mr-2" />
            MRI View
          </button>
          <button
            className={`flex h-full items-center justify-center rounded px-6 text-sm font-medium transition-colors ${active === 'analysis'
              ? 'bg-white text-primary font-semibold shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-900'}
            `}
            onClick={() => navigate('/dashboard/analysis')}
          >
            <MessageSquare size={16} className="mr-2" />
            AI Analysis
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button className="flex items-center justify-center rounded-lg h-9 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-bold leading-normal transition-colors shadow-sm">
          <Download size={16} className="mr-2" />
          Save Project
        </button>
      </div>
    </header>
  );
}

function ModalityList({ available, selected, onSelect, disabled }) {
  return (
    <div>
      <p className="text-[10px] font-semibold tracking-[0.3em] text-slate-500 mb-3">MODALITIES</p>
      <div className="space-y-2">
        {available.map((mod) => (
          <button
            key={mod}
            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm font-semibold transition-colors shadow-sm ${selected === mod
              ? 'border-primary bg-blue-50 text-primary'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
            onClick={() => onSelect(mod)}
            disabled={disabled}
          >
            <span className="flex items-center gap-2 capitalize">
              <Check size={16} className={selected === mod ? 'text-primary' : 'text-slate-400'} />
              {mod}
            </span>
            <span className={`w-2.5 h-2.5 rounded-full ${selected === mod ? 'bg-primary' : 'bg-slate-300'}`} />
          </button>
        ))}
      </div>
    </div>
  );
}

function TumorCard({ title, status, value, tone }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-4 flex items-center justify-between">
      <div className="flex flex-col gap-1">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{title}</p>
        <p className="text-sm text-slate-600">{status}</p>
        {typeof value === 'number' && <p className="text-xs text-slate-500">Volume: {value.toFixed(1)}%</p>}
      </div>
      <div className={`w-16 h-16 rounded-xl bg-gradient-to-br ${tone} shadow-inner flex items-center justify-center text-white font-bold text-sm uppercase`}>
        {status === 'Detected' ? 'Detected' : 'Clear'}
      </div>
    </div>
  );
}

function SliceColumn({ slices, onChange }) {
  const views = [
    { key: 'axial', label: 'AXIAL', badge: 'bg-blue-100 text-blue-700' },
    { key: 'coronal', label: 'CORONAL', badge: 'bg-emerald-100 text-emerald-700' },
    { key: 'sagittal', label: 'SAGITTAL', badge: 'bg-purple-100 text-purple-700' },
  ];

  if (!slices?.slices) {
    return (
      <div className="min-h-[300px] flex items-center justify-center border border-dashed border-slate-200 rounded-xl bg-slate-50 text-slate-500">
        <div className="flex flex-col items-center gap-2">
          <Layers size={36} className="text-slate-300" />
          <p className="font-semibold">No segmentation results yet</p>
          <span className="text-xs">Upload and segment a brain scan to view slices</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {views.map(({ key, label, badge }) => {
        const data = slices.slices[key];
        return (
          <div key={key} className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="relative aspect-square bg-slate-950">
              <img src={`data:image/png;base64,${data.brain}`} alt={`${label} brain`} className="w-full h-full object-contain" />
              <img src={`data:image/png;base64,${data.mask}`} alt={`${label} mask`} className="absolute inset-0 w-full h-full object-contain mix-blend-screen opacity-80" />
              <span className={`absolute left-3 top-3 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider rounded-full shadow ${badge}`}>{label}</span>
            </div>
            <div className="px-4 py-2 flex items-center justify-between text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
              <span>Slice {data.index}/{data.max_index}</span>
              <span>Mask overlay</span>
            </div>
            <input
              type="range"
              min="0"
              max={data.max_index}
              value={data.index}
              onChange={(e) => onChange(key, Number(e.target.value))}
              className="w-full accent-primary h-2 bg-slate-200"
            />
          </div>
        );
      })}
    </div>
  );
}

function RightRenderPanel({ children }) {
  return (
    <section className="relative bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-4 shadow-lg border border-slate-800/70 flex flex-col min-h-[520px]">
      <div className="flex items-center justify-between text-white mb-2">
        <div className="flex items-center gap-2">
          <Box size={20} className="text-blue-300" />
          <h3 className="text-base font-semibold">3D Render Preview</h3>
        </div>
        <div className="flex flex-col gap-2">
          <button className="h-9 w-9 rounded-lg bg-white/10 border border-slate-700 text-white flex items-center justify-center">
            <SlidersHorizontal size={16} />
          </button>
          <button className="h-9 w-9 rounded-lg bg-white/10 border border-slate-700 text-white flex items-center justify-center">
            <Camera size={16} />
          </button>
        </div>
      </div>
      <div className="flex-1 rounded-xl overflow-hidden bg-black/30 border border-slate-700/60">
        {children}
      </div>
    </section>
  );
}

export default function MriViewPage() {
  const navigate = useNavigate();
  const {
    sessionId,
    status,
    segmentationStats,
    slices,
    volumeData,
    startAnalysis,
    refreshSlices,
  } = useSessionContext();

  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const availableModalities = useMemo(() => volumeData?.available_modalities || ['flair', 't1ce'], [volumeData]);
  const [selectedModality, setSelectedModality] = useState(availableModalities[0] || 'flair');
  const [selectedClasses, setSelectedClasses] = useState({ 1: true, 2: true, 3: true });

  useEffect(() => {
    if (availableModalities.length && !availableModalities.includes(selectedModality)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedModality(availableModalities[0]);
    }
  }, [availableModalities, selectedModality]);

  const toggleClass = useCallback((id) => {
    setSelectedClasses(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleSliceChange = (plane, value) => {
    const currentIndices = {
      axial: slices?.slices?.axial?.index,
      coronal: slices?.slices?.coronal?.index,
      sagittal: slices?.slices?.sagittal?.index,
      [plane]: value
    };
    refreshSlices?.(currentIndices, selectedModality, selectedClasses);
  };

  useEffect(() => {
    if (slices?.slices) {
      const currentIndices = {
        axial: slices.slices.axial?.index,
        coronal: slices.slices.coronal?.index,
        sagittal: slices.slices.sagittal?.index
      };
      refreshSlices?.(currentIndices, selectedModality, selectedClasses);
    }
  }, [selectedClasses, selectedModality]); // eslint-disable-line react-hooks/exhaustive-deps

  const corePct = segmentationStats?.classes ? Object.values(segmentationStats.classes)[0]?.percentage : null;
  const edemaPct = segmentationStats?.classes ? Object.values(segmentationStats.classes)[1]?.percentage : null;

  const runAnalysis = () => {
    startAnalysis?.();
    navigate('/dashboard/analysis');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <HeaderTabs active="mri" />

      <main className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-6 lg:px-10 py-8">
          <div className="grid grid-cols-1 xl:grid-cols-[280px_1.1fr_420px] gap-6 items-start">
            <aside className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-6">
              <ModalityList
                available={availableModalities}
                selected={selectedModality}
                onSelect={setSelectedModality}
                disabled={status === 'segmenting'}
              />

              <div className="space-y-3">
                <p className="text-[10px] font-semibold tracking-[0.3em] text-slate-500">TUMOR</p>
                <TumorCard title="Tumor Core" status={corePct > 0 ? 'Detected' : 'Not detected'} value={corePct} tone="from-red-500 to-rose-600" />
                <TumorCard title="Edema" status={edemaPct > 0 ? 'Detected' : 'Not detected'} value={edemaPct} tone="from-amber-400 to-amber-500" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {[1, 2, 3].map((id) => (
                  <label key={id} className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${selectedClasses[id] ? 'border-primary/80 bg-blue-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                    <input type="checkbox" className="h-4 w-4 accent-primary" checked={selectedClasses[id]} onChange={() => toggleClass(id)} />
                    <span>{id === 1 ? 'Necrotic' : id === 2 ? 'Edema' : 'Enhancing'}</span>
                  </label>
                ))}
              </div>

              <button
                className="mt-auto w-full bg-primary hover:bg-blue-600 text-white rounded-lg h-11 px-4 font-bold shadow-lg shadow-blue-500/20 transition-colors flex items-center justify-center gap-2"
                onClick={runAnalysis}
                disabled={status === 'analyzing'}
              >
                Run AI Analysis
                <ArrowRight size={16} />
              </button>
            </aside>

            <section className="space-y-3">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.3em] text-slate-500">ORTHOGONAL VIEWS</p>
                <h3 className="text-lg font-semibold text-slate-900">Axial • Coronal • Sagittal</h3>
              </div>
              <SliceColumn slices={slices} onChange={handleSliceChange} />
            </section>

            <RightRenderPanel>
              <Viewer3D
                sessionId={sessionId}
                volumeData={volumeData}
                selectedModality={selectedModality}
                setSelectedModality={setSelectedModality}
                selectedClasses={selectedClasses}
                toggleClass={toggleClass}
                showAllClasses={() => setSelectedClasses({ 1: true, 2: true, 3: true })}
                hideAllClasses={() => setSelectedClasses({ 1: false, 2: false, 3: false })}
                availableModalities={availableModalities}
                darkChrome
                showControls={false}
                showDetailControls={false}
              />
            </RightRenderPanel>
          </div>
        </div>
      </main>
    </div>
  );
}
