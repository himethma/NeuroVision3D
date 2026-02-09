import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Eye,
  MessageSquare,
  Save,
  Sparkles,
  RefreshCw,
  Pause,
  Camera,
  RotateCcw,
  Layers as LayersIcon,
} from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import Viewer3D from '../components/Viewer3D';

function Header({ active }) {
  const navigate = useNavigate();
  return (
    <header className="flex items-center justify-between whitespace-nowrap border-b border-slate-200 bg-white px-6 py-3 shrink-0 z-20 shadow-sm">
      <div className="flex items-center gap-4">
        <div className="size-8 text-primary flex items-center justify-center">
          <Brain className="text-2xl" />
        </div>
        <div>
          <h2 className="text-slate-900 text-lg font-bold leading-tight tracking-tight">NeuroView</h2>
        </div>
      </div>

      <div className="flex bg-slate-100 rounded-lg p-1 border border-slate-200 shadow-inner">
        <button
          className={`px-5 py-1.5 rounded-md text-sm ${active === 'mri' ? 'bg-white text-slate-900 font-semibold shadow-sm border border-slate-200' : 'text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-200'} transition-all`}
          onClick={() => navigate('/dashboard/mri')}
        >
          MRI View
        </button>
        <button
          className={`px-5 py-1.5 rounded-md text-sm ${active === 'analysis' ? 'bg-white text-slate-900 font-semibold shadow-sm border border-slate-200' : 'text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-200'} transition-all`}
          onClick={() => navigate('/dashboard/analysis')}
        >
          AI Analysis
        </button>
      </div>

      <div className="flex items-center gap-4">
        <button className="flex items-center justify-center gap-2 rounded-lg h-9 px-4 bg-white border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 hover:border-primary/50 hover:text-primary transition-all shadow-sm">
          <Save size={16} />
          <span>Save Project</span>
        </button>
      </div>
    </header>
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
    refreshSlices,
    startAnalysis,
  } = useSessionContext();

  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const availableModalities = useMemo(() => volumeData?.available_modalities || ['t1', 't2', 'flair'], [volumeData]);
  const [selectedModality, setSelectedModality] = useState(availableModalities[0] || 't1');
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

  // refresh slices when modality or visibility changes
  useEffect(() => {
    if (slices?.slices) {
      const currentIndices = {
        axial: slices.slices.axial?.index,
        coronal: slices.slices.coronal?.index,
        sagittal: slices.slices.sagittal?.index,
      };
      refreshSlices?.(currentIndices, selectedModality, selectedClasses);
    }
  }, [selectedModality, selectedClasses]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSliceChange = (plane, value) => {
    const currentIndices = {
      axial: slices?.slices?.axial?.index,
      coronal: slices?.slices?.coronal?.index,
      sagittal: slices?.slices?.sagittal?.index,
      [plane]: value,
    };
    refreshSlices?.(currentIndices, selectedModality, selectedClasses);
  };

  const core = segmentationStats?.classes ? Object.values(segmentationStats.classes)[0] : null;
  const edema = segmentationStats?.classes ? Object.values(segmentationStats.classes)[1] : null;

  const renderSlicePanel = (key, label, color, data) => {
    if (!data) return null;
    return (
      <div className="flex-1 relative border-b border-white group overflow-hidden bg-black">
        <div className={`absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold ${color.chip} border ${color.chipBorder}`}>
          {label}
        </div>
        <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">
          Slice: {data.index}/{data.max_index}
        </div>
        <div
          className="w-full h-full bg-center bg-cover opacity-80 group-hover:opacity-100 transition-opacity relative"
          style={{
            backgroundImage: `url('data:image/png;base64,${data.brain}')`,
            filter: 'grayscale(100%) contrast(1.2)'
          }}
        >
          <div className={`absolute top-0 bottom-0 ${color.crossX} w-px pointer-events-none`} />
          <div className={`absolute left-0 right-0 ${color.crossY} h-px pointer-events-none`} />
        </div>
        <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
          <LayersIcon className="text-slate-500" size={14} />
          <input
            className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
            min="0"
            max={data.max_index}
            type="range"
            value={data.index}
            onChange={(e) => handleSliceChange(key, Number(e.target.value))}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="bg-slate-100 min-h-screen flex flex-col text-slate-900">
      <Header active="mri" />
      <div className="flex flex-1 overflow-hidden relative">
        <aside className="w-72 bg-white border-r border-slate-200 flex flex-col shrink-0 z-10 overflow-y-auto shadow-[4px_0_24px_rgba(0,0,0,0.02)]">
          <div className="p-5 border-b border-slate-200">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Modalities</h3>
              <button className="text-slate-400 hover:text-primary transition-colors">
                <Sparkles size={16} />
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {availableModalities.map((mod) => {
                const checked = selectedModality === mod;
                return (
                  <label key={mod} className="flex items-center justify-between group cursor-pointer p-2 rounded hover:bg-slate-50 transition-colors border border-transparent hover:border-slate-100">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setSelectedModality(mod)}
                        className="h-4 w-4 rounded border-slate-300 bg-white text-primary checked:bg-primary checked:border-primary focus:ring-0 focus:ring-offset-0 focus:border-primary focus:outline-none"
                      />
                      <span className="text-sm font-medium text-slate-700 group-hover:text-slate-900 capitalize">{mod}</span>
                    </div>
                    <Eye className={`text-[18px] ${checked ? 'text-primary' : 'text-slate-400'} group-hover:text-primary transition-colors`} size={18} />
                  </label>
                );
              })}
            </div>
          </div>

          <div className="p-5 flex-1">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Tumor</h3>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-green-50 text-green-600 border border-green-200 flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-green-500 animate-pulse"></span>
                READY
              </span>
            </div>

            <div className="space-y-3">
              <div className="flex items-start gap-3 p-3 rounded bg-slate-50 border border-slate-200 group hover:border-slate-300 transition-colors shadow-sm">
                <div className="mt-1">
                  <input
                    type="checkbox"
                    checked={selectedClasses[1]}
                    onChange={() => toggleClass(1)}
                    className="h-4 w-4 rounded border-slate-300 bg-white text-red-500 checked:bg-red-500 checked:border-red-500 focus:ring-0 focus:ring-offset-0 focus:border-red-500 focus:outline-none"
                  />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-medium text-slate-900">Tumor Core</span>
                    <div className="size-3 rounded-full bg-red-500 shadow-sm"></div>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1 mt-2 overflow-hidden">
                    <div className="bg-red-500 h-1 rounded-full" style={{ width: `${Math.min(core?.percentage || 45, 100)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {(core?.percentage || 45.2).toFixed(1)} cc</span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded bg-slate-50 border border-slate-200 group hover:border-slate-300 transition-colors shadow-sm">
                <div className="mt-1">
                  <input
                    type="checkbox"
                    checked={selectedClasses[2]}
                    onChange={() => toggleClass(2)}
                    className="h-4 w-4 rounded border-slate-300 bg-white text-yellow-500 checked:bg-yellow-500 checked:border-yellow-500 focus:ring-0 focus:ring-offset-0 focus:border-yellow-500 focus:outline-none"
                  />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-medium text-slate-900">Edema</span>
                    <div className="size-3 rounded-full bg-yellow-500 shadow-sm"></div>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1 mt-2 overflow-hidden">
                    <div className="bg-yellow-500 h-1 rounded-full" style={{ width: `${Math.min(edema?.percentage || 72, 100)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {(edema?.percentage || 128.5).toFixed(1)} cc</span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-5 border-t border-slate-200 bg-white">
            <button
              className="w-full flex items-center justify-center gap-2 rounded-lg h-12 bg-primary hover:bg-blue-600 text-white font-bold transition-all shadow-md shadow-blue-200 hover:shadow-lg hover:shadow-blue-300 active:scale-[0.98]"
              onClick={() => {
                startAnalysis?.();
                navigate('/dashboard/analysis');
              }}
              disabled={status === 'analyzing'}
            >
              <Sparkles size={18} />
              <span>Run AI Analysis</span>
            </button>
          </div>
        </aside>

        <main className="flex-1 grid grid-cols-12 h-full bg-slate-200 gap-[1px]">
          <div className="col-span-4 flex flex-col h-full bg-white">
            <div className="h-10 border-b border-slate-200 bg-white flex items-center px-4 shrink-0">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Orthogonal Views</h3>
            </div>
            {renderSlicePanel('axial', 'AXIAL', { chip: 'text-primary bg-black/60', chipBorder: 'border-primary/30', crossX: 'left-1/2', crossY: 'top-1/2' }, slices?.slices?.axial)}
            {renderSlicePanel('sagittal', 'SAGITTAL', { chip: 'text-green-400 bg-black/60', chipBorder: 'border-green-400/30', crossX: 'left-[40%]', crossY: 'top-[60%]' }, slices?.slices?.sagittal)}
            {renderSlicePanel('coronal', 'CORONAL', { chip: 'text-blue-400 bg-black/60', chipBorder: 'border-blue-400/30', crossX: 'left-1/2', crossY: 'top-[45%]' }, slices?.slices?.coronal)}
          </div>

          <div className="col-span-8 relative bg-black overflow-hidden flex flex-col">
            <div className="absolute inset-0 bg-gradient-to-br from-[#0c1218] via-[#111921] to-black z-0" />

            <div className="absolute top-4 left-4 right-4 z-20 flex justify-between items-start pointer-events-none">
              <div className="bg-white/90 backdrop-blur-md border border-slate-200 p-3 rounded-lg pointer-events-auto shadow-lg">
                <h2 className="text-slate-900 font-bold text-sm flex items-center gap-2">
                  <Eye className="text-primary" size={18} />
                  3D Volumetric Render
                </h2>
                <div className="text-[10px] text-slate-500 mt-1 flex gap-2">
                  <span className="bg-primary/10 text-primary px-1.5 py-0.5 rounded border border-primary/20">NeSVoR: ON</span>
                </div>
              </div>
              <div className="flex flex-col gap-2 pointer-events-auto">
                <button className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" title="Reset View" onClick={() => { }}>
                  <RotateCcw size={20} />
                </button>
                <button className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" title="Pause">
                  <Pause size={20} />
                </button>
                <button className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" title="Capture Snapshot">
                  <Camera size={20} />
                </button>
              </div>
            </div>

            <div className="flex-1 w-full h-full relative flex items-center justify-center z-10">
              <div className="relative w-[500px] h-[500px] rounded-full opacity-90">
                <div className="absolute inset-0 bg-gradient-to-t from-primary/10 via-primary/5 to-transparent rounded-full blur-3xl"></div>
                <div className="absolute top-[35%] left-[48%] w-24 h-24 bg-red-600/40 rounded-full blur-xl mix-blend-screen"></div>
                <div className="w-full h-full">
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
                </div>
                <div className="absolute bottom-8 right-8 w-16 h-16 pointer-events-none opacity-80 z-20">
                  <div className="relative w-full h-full border-2 border-slate-600 bg-slate-800/80 rounded flex items-center justify-center shadow-lg backdrop-blur-sm">
                    <span className="text-[12px] font-bold text-primary">P</span>
                    <div className="absolute -top-3 text-[10px] font-bold text-green-400 bg-black/80 px-1 rounded">S</div>
                    <div className="absolute -right-3 text-[10px] font-bold text-red-400 bg-black/80 px-1 rounded">R</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
