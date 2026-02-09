import { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSessionContext } from '../context/SessionContext';
import Viewer3D from '../components/Viewer3D';

export default function MriViewPage({ isActive = true }) {
  const navigate = useNavigate();
  const {
    sessionId,
    status,
    segmentationStats,
    slices,
    volumeData,
    reconstructionUsed,
    refreshSlices,
    startAnalysis,
  } = useSessionContext();
  const viewerRef = useRef(null);

  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const modalityOptions = useMemo(() => [
    { id: 'flair', label: 'FLAIR' },
    { id: 't1ce', label: 'T1ce' },
    { id: 't2', label: 'T2' },
    { id: 't1', label: 'T1' },
  ], []);

  const [selectedModalities, setSelectedModalities] = useState({
    flair: true,
    t1ce: false,
    t2: false,
    t1: false,
  });
  const selectedModality = useMemo(() => {
    const active = Object.entries(selectedModalities).find(([, enabled]) => enabled);
    return active ? active[0] : 't1';
  }, [selectedModalities]);

  const [selectedClasses, setSelectedClasses] = useState({ 1: true, 2: true, 3: true });
  const [viewerState, setViewerState] = useState({
    autoRotate: true,
    hasData: false,
    loading: false,
    error: null,
  });

  useEffect(() => {
    if (!isActive || !slices?.slices) return;
    const currentIndices = {
      axial: slices.slices.axial?.index,
      coronal: slices.slices.coronal?.index,
      sagittal: slices.slices.sagittal?.index,
    };
    refreshSlices?.(currentIndices, selectedModality, selectedClasses);
  }, [isActive, slices?.slices, selectedModality, selectedClasses, refreshSlices]);

  const handleSliceChange = (plane, value) => {
    const currentIndices = {
      axial: slices?.slices?.axial?.index,
      coronal: slices?.slices?.coronal?.index,
      sagittal: slices?.slices?.sagittal?.index,
      [plane]: value,
    };
    refreshSlices?.(currentIndices, selectedModality, selectedClasses);
  };

  const getClassByName = (name) => {
    if (!segmentationStats?.classes) return null;
    const entries = Object.entries(segmentationStats.classes);
    const match = entries.find(([key]) => key.toLowerCase().includes(name));
    return match ? match[1] : null;
  };

  const necrotic = getClassByName('necrotic') || getClassByName('core');
  const edema = getClassByName('edema');
  const enhancing = getClassByName('enhancing');

  const axial = slices?.slices?.axial || null;
  const sagittal = slices?.slices?.sagittal || null;
  const coronal = slices?.slices?.coronal || null;

  const setActiveModality = (id) => {
    setSelectedModalities({
      flair: false,
      t1ce: false,
      t2: false,
      t1: false,
      [id]: true,
    });
    if (slices?.slices) {
      const currentIndices = {
        axial: slices.slices.axial?.index,
        coronal: slices.slices.coronal?.index,
        sagittal: slices.slices.sagittal?.index,
      };
      refreshSlices?.(currentIndices, id, selectedClasses);
    }
  };

  const toggleClass = (id) => {
    setSelectedClasses(prev => {
      const next = { ...prev, [id]: !prev[id] };
      if (slices?.slices) {
        const currentIndices = {
          axial: slices.slices.axial?.index,
          coronal: slices.slices.coronal?.index,
          sagittal: slices.slices.sagittal?.index,
        };
        refreshSlices?.(currentIndices, selectedModality, next);
      }
      return next;
    });
  };

  return (
    <div className="bg-background-light text-slate-900 font-display h-screen flex flex-col overflow-hidden selection:bg-primary/30">
      <header className="flex items-center justify-between whitespace-nowrap border-b border-border-light bg-surface-light px-6 py-3 shrink-0 z-20 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="size-8 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-3xl">neurology</span>
          </div>
          <div>
            <h2 className="text-slate-900 text-lg font-bold leading-tight tracking-tight">NeuroView</h2>
          </div>
        </div>
        <div className="flex bg-slate-100 rounded-lg p-1 border border-slate-200 shadow-inner">
          <button className="px-5 py-1.5 rounded-md bg-white text-slate-900 text-sm font-semibold shadow-sm border border-slate-200 transition-all">
            MRI View
          </button>
          <button
            className="px-5 py-1.5 rounded-md text-slate-500 text-sm font-medium hover:text-slate-900 hover:bg-slate-200 transition-all"
            onClick={() => navigate('/dashboard/analysis')}
          >
            AI Analysis
          </button>
        </div>
        <div className="flex items-center gap-4">
          <button className="flex items-center justify-center gap-2 rounded-lg h-9 px-4 bg-white border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 hover:border-primary/50 hover:text-primary transition-all shadow-sm">
            <span className="material-symbols-outlined text-[18px]">save</span>
            <span>Save Project</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        <aside className="w-72 bg-surface-light border-r border-border-light flex flex-col shrink-0 z-10 overflow-y-auto shadow-[4px_0_24px_rgba(0,0,0,0.02)]">
          <div className="p-5 border-b border-border-light">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Modalities</h3>
              <button className="text-slate-400 hover:text-primary transition-colors">
                <span className="material-symbols-outlined text-sm">settings</span>
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {modalityOptions.map((mod) => {
                const checked = !!selectedModalities[mod.id];
                return (
                  <label key={mod.id} className="flex items-center justify-between group cursor-pointer p-2 rounded hover:bg-slate-50 transition-colors border border-transparent hover:border-slate-100">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                      onChange={() => setActiveModality(mod.id)}
                        className="h-4 w-4 rounded border-slate-300 bg-white text-primary checked:bg-primary checked:border-primary focus:ring-0 focus:ring-offset-0 focus:border-primary focus:outline-none custom-checkbox"
                      />
                      <span className="text-sm font-medium text-slate-700 group-hover:text-slate-900">{mod.label}</span>
                    </div>
                    <span className="material-symbols-outlined text-slate-400 text-[18px] group-hover:text-primary transition-colors">
                      {checked ? 'visibility' : 'visibility_off'}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="p-5 flex-1">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">TUMOR</h3>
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
                    className="h-4 w-4 rounded border-slate-300 bg-white text-red-500 checked:bg-red-500 checked:border-red-500 focus:ring-0 focus:ring-offset-0 focus:border-red-500 focus:outline-none custom-checkbox"
                  />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-medium text-slate-900">Necrotic</span>
                    <div className="size-3 rounded-full bg-red-500 shadow-sm"></div>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1 mt-2 overflow-hidden">
                    <div className="bg-red-500 h-1 rounded-full" style={{ width: `${Math.min(necrotic?.percentage || 45, 100)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {(necrotic?.percentage || 45.2).toFixed(1)} cc</span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded bg-slate-50 border border-slate-200 group hover:border-slate-300 transition-colors shadow-sm">
                <div className="mt-1">
                  <input
                    type="checkbox"
                    checked={selectedClasses[2]}
                    onChange={() => toggleClass(2)}
                    className="h-4 w-4 rounded border-slate-300 bg-white text-emerald-500 checked:bg-emerald-500 checked:border-emerald-500 focus:ring-0 focus:ring-offset-0 focus:border-emerald-500 focus:outline-none custom-checkbox"
                  />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-medium text-slate-900">Edema</span>
                    <div className="size-3 rounded-full bg-emerald-500 shadow-sm"></div>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1 mt-2 overflow-hidden">
                    <div className="bg-emerald-500 h-1 rounded-full" style={{ width: `${Math.min(enhancing?.percentage || 18, 100)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {(edema?.percentage || 128.5).toFixed(1)} cc</span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded bg-slate-50 border border-slate-200 group hover:border-slate-300 transition-colors shadow-sm">
                <div className="mt-1">
                  <input
                    type="checkbox"
                    checked={selectedClasses[3]}
                    onChange={() => toggleClass(3)}
                    className="h-4 w-4 rounded border-slate-300 bg-white text-yellow-500 checked:bg-yellow-500 checked:border-yellow-500 focus:ring-0 focus:ring-offset-0 focus:border-yellow-500 focus:outline-none custom-checkbox"
                  />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-medium text-slate-900">Enhancing</span>
                    <div className="size-3 rounded-full bg-yellow-500 shadow-sm"></div>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1 mt-2 overflow-hidden">
                    
                    <div className="bg-yellow-500 h-1 rounded-full" style={{ width: `${Math.min(edema?.percentage || 72, 100)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {(enhancing?.percentage || 18.4).toFixed(1)} cc</span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-5 border-t border-border-light bg-surface-light">
            <button
              className="w-full flex items-center justify-center gap-2 rounded-lg h-12 bg-primary hover:bg-blue-600 text-white font-bold transition-all shadow-md shadow-blue-200 hover:shadow-lg hover:shadow-blue-300 active:scale-[0.98]"
              onClick={() => {
                startAnalysis?.();
                navigate('/dashboard/analysis');
              }}
              disabled={status === 'analyzing'}
            >
              <span className="material-symbols-outlined">smart_toy</span>
              <span>Run AI Analysis</span>
            </button>
          </div>
        </aside>

        <main className="flex-1 min-h-0 grid grid-cols-12 h-full bg-slate-200 gap-[1px]">
          <div className="col-span-4 flex flex-col h-full min-h-0 bg-white">
            <div className="h-10 border-b border-border-light bg-surface-light flex items-center px-4 shrink-0">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Orthogonal Views</h3>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto bg-black" style={{ scrollbarGutter: 'stable' }}>
              <div className="flex flex-col">
                <div
                  className="relative w-full shrink-0 border-b border-white group overflow-hidden bg-black"
                  style={{ aspectRatio: '1 / 1' }}
                >
                  <div className="absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold text-primary border border-primary/30">AXIAL</div>
                  <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">
                    Slice: {axial?.index ?? '--'}/{axial?.max_index ?? '--'}
                  </div>
                  <div className="w-full h-full relative">
                    {axial?.brain && (
                      <img
                        alt="Axial View MRI Brain Scan"
                        className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                        style={{ filter: 'grayscale(100%) contrast(1.2)' }}
                        src={`data:image/png;base64,${axial.brain}`}
                      />
                    )}
                    {axial?.mask && (
                      <img
                        alt="Axial tumor mask"
                        className="absolute inset-0 w-full h-full object-cover mix-blend-screen opacity-80"
                        src={`data:image/png;base64,${axial.mask}`}
                      />
                    )}
                    <div className="absolute top-0 bottom-0 left-1/2 w-px bg-primary/50 pointer-events-none"></div>
                    <div className="absolute left-0 right-0 top-1/2 h-px bg-primary/50 pointer-events-none"></div>
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-12 bg-red-500/30 blur-md rounded-full mix-blend-overlay"></div>
                  </div>
                  <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
                    <span className="material-symbols-outlined text-slate-500 text-[14px]">layers</span>
                    <input
                      className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
                      min="0"
                      max={axial?.max_index ?? 0}
                      type="range"
                      value={axial?.index ?? 0}
                      onChange={(e) => handleSliceChange('axial', Number(e.target.value))}
                      disabled={!axial?.brain}
                    />
                  </div>
                </div>

                <div
                  className="relative w-full shrink-0 border-b border-white group overflow-hidden bg-black"
                  style={{ aspectRatio: '1 / 1' }}
                >
                  <div className="absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold text-green-400 border border-green-400/30">SAGITTAL</div>
                  <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">
                    Slice: {sagittal?.index ?? '--'}/{sagittal?.max_index ?? '--'}
                  </div>
                  <div className="w-full h-full relative">
                    {sagittal?.brain && (
                      <img
                        alt="Sagittal View MRI Brain Scan"
                        className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                        style={{ filter: 'grayscale(100%) contrast(1.2)' }}
                        src={`data:image/png;base64,${sagittal.brain}`}
                      />
                    )}
                    {sagittal?.mask && (
                      <img
                        alt="Sagittal tumor mask"
                        className="absolute inset-0 w-full h-full object-cover mix-blend-screen opacity-80"
                        src={`data:image/png;base64,${sagittal.mask}`}
                      />
                    )}
                    <div className="absolute top-0 bottom-0 left-[40%] w-px bg-green-400/50 pointer-events-none"></div>
                    <div className="absolute left-0 right-0 top-[60%] h-px bg-green-400/50 pointer-events-none"></div>
                    <div className="absolute top-[60%] left-[40%] -translate-x-1/2 -translate-y-1/2 w-12 h-10 bg-yellow-500/30 blur-md rounded-full mix-blend-overlay"></div>
                  </div>
                  <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
                    <span className="material-symbols-outlined text-slate-500 text-[14px]">layers</span>
                    <input
                      className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-green-400 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
                      min="0"
                      max={sagittal?.max_index ?? 0}
                      type="range"
                      value={sagittal?.index ?? 0}
                      onChange={(e) => handleSliceChange('sagittal', Number(e.target.value))}
                      disabled={!sagittal?.brain}
                    />
                  </div>
                </div>

                <div
                  className="relative w-full shrink-0 group overflow-hidden bg-black"
                  style={{ aspectRatio: '1 / 1' }}
                >
                  <div className="absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold text-blue-400 border border-blue-400/30">CORONAL</div>
                  <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">
                    Slice: {coronal?.index ?? '--'}/{coronal?.max_index ?? '--'}
                  </div>
                  <div className="w-full h-full relative">
                    {coronal?.brain && (
                      <img
                        alt="Coronal View MRI Brain Scan"
                        className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                        style={{ filter: 'grayscale(100%) contrast(1.2)' }}
                        src={`data:image/png;base64,${coronal.brain}`}
                      />
                    )}
                    {coronal?.mask && (
                      <img
                        alt="Coronal tumor mask"
                        className="absolute inset-0 w-full h-full object-cover mix-blend-screen opacity-80"
                        src={`data:image/png;base64,${coronal.mask}`}
                      />
                    )}
                    <div className="absolute top-0 bottom-0 left-1/2 w-px bg-blue-400/50 pointer-events-none"></div>
                    <div className="absolute left-0 right-0 top-[45%] h-px bg-blue-400/50 pointer-events-none"></div>
                  </div>
                  <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
                    <span className="material-symbols-outlined text-slate-500 text-[14px]">layers</span>
                    <input
                      className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
                      min="0"
                      max={coronal?.max_index ?? 0}
                      type="range"
                      value={coronal?.index ?? 0}
                      onChange={(e) => handleSliceChange('coronal', Number(e.target.value))}
                      disabled={!coronal?.brain}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-span-8 relative bg-black overflow-hidden flex flex-col">
            <div className="absolute inset-0 bg-gradient-to-br from-[#0c1218] via-[#111921] to-black z-0"></div>
            <div className="absolute top-4 left-4 right-4 z-20 flex justify-between items-start pointer-events-none">
              <div className="bg-white/90 backdrop-blur-md border border-slate-200 p-3 rounded-lg pointer-events-auto shadow-lg">
                <h2 className="text-slate-900 font-bold text-sm flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[18px]">view_in_ar</span>
                  3D Volumetric Render
                </h2>
                <div className="text-[10px] text-slate-500 mt-1 flex gap-2">
                  {reconstructionUsed && (
                    <span className="bg-primary/10 text-primary px-1.5 py-0.5 rounded border border-primary/20">NeSVoR: ON</span>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2 pointer-events-auto">
                <button
                  className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Reset View"
                  onClick={() => viewerRef.current?.resetView?.()}
                  disabled={!viewerState.hasData || viewerState.loading || viewerState.error}
                >
                  <span className="material-symbols-outlined text-[20px]">restart_alt</span>
                </button>
                <button
                  className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all"
                  title="Pause"
                  onClick={() => viewerRef.current?.toggleAutoRotate?.()}
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {viewerState.autoRotate ? 'pause' : 'play_arrow'}
                  </span>
                </button>
                <button
                  className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Capture Snapshot"
                  onClick={() => viewerRef.current?.capture?.()}
                  disabled={!viewerState.hasData || viewerState.loading || viewerState.error}
                >
                  <span className="material-symbols-outlined text-[20px]">photo_camera</span>
                </button>
              </div>
            </div>

            <div className="flex-1 w-full h-full relative flex items-center justify-center perspective-1000 z-10">
              <div className="relative w-[500px] h-[500px] rounded-full opacity-90">
                <div className="absolute inset-0 bg-gradient-to-t from-primary/10 via-primary/5 to-transparent rounded-full blur-3xl"></div>
                <div className="absolute top-[35%] left-[48%] w-24 h-24 bg-red-600/40 rounded-full blur-xl mix-blend-screen"></div>
                <div className="w-full h-full">
                  <Viewer3D
                    ref={viewerRef}
                    sessionId={sessionId}
                    volumeData={volumeData}
                    selectedModality={selectedModality}
                    setSelectedModality={setActiveModality}
                    selectedClasses={selectedClasses}
                    toggleClass={() => {}}
                    showAllClasses={() => {}}
                    hideAllClasses={() => {}}
                    availableModalities={modalityOptions.map((mod) => mod.id)}
                    darkChrome
                    showControls={false}
                    showDetailControls={false}
                    showHints={false}
                    onStateChange={setViewerState}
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
