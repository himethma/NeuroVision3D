import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSessionContext } from '../context/SessionContext';
import Viewer3D from '../components/Viewer3D';
import DashboardHeader from '../components/DashboardHeader';

export default function MriViewPage({ isActive, onOpenSettings }) {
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
    downloadProject,
  } = useSessionContext();
  const viewerRef = useRef(null);
  const mainRef = useRef(null);

  const [orthoWidth, setOrthoWidth] = useState(() => {
    const saved = localStorage.getItem('mriViewOrthoWidth');
    return saved ? parseFloat(saved) : 33.33;
  });

  useEffect(() => {
    localStorage.setItem('mriViewOrthoWidth', orthoWidth.toString());
  }, [orthoWidth]);

  const handleMouseDown = useCallback((e) => {
    e.preventDefault();
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent) => {
      if (!mainRef.current) return;
      const rect = mainRef.current.getBoundingClientRect();
      const newWidth = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      if (newWidth >= 15 && newWidth <= 85) {
        setOrthoWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, []);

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
  const canSaveProject = !!sessionId && ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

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
  const formatVolume = (value) => (typeof value === 'number' ? `${value.toFixed(1)} cc` : '--');
  const getClassPercent = (cls) => Math.min(cls?.percentage_of_tumor ?? cls?.percentage ?? 0, 100);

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
      <DashboardHeader
        activeTab="mri"
        rightActions={
          <>
            <button
              className="flex items-center justify-center size-9 rounded-lg bg-white border border-slate-300 text-slate-500 hover:text-primary hover:border-primary/50 hover:bg-slate-50 transition-all shadow-sm"
              onClick={onOpenSettings}
              title="AI Model Settings"
            >
              <span className="material-symbols-outlined text-[18px]">psychology</span>
            </button>
            <button
              className="flex items-center justify-center gap-2 rounded-lg h-9 px-4 bg-white border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 hover:border-primary/50 hover:text-primary transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:border-slate-300 disabled:hover:text-slate-700"
              onClick={downloadProject}
              disabled={!canSaveProject}
              title={canSaveProject ? 'Save project' : 'Complete segmentation before saving'}
            >
              <span className="material-symbols-outlined text-[18px]">save</span>
              <span>Save Project</span>
            </button>
          </>
        }
      />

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
                        type="radio"
                        name="modality"
                        checked={checked}
                        onChange={() => setActiveModality(mod.id)}
                        className="h-4 w-4 rounded-full border-slate-300 bg-white text-primary checked:border-primary focus:ring-0 focus:ring-offset-0 focus:border-primary focus:outline-none cursor-pointer"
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
                    <div className="bg-red-500 h-1 rounded-full" style={{ width: `${getClassPercent(necrotic)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {formatVolume(necrotic?.volume_cc)}</span>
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
                    <div className="bg-emerald-500 h-1 rounded-full" style={{ width: `${getClassPercent(edema)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {formatVolume(edema?.volume_cc)}</span>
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
                    <div className="bg-yellow-500 h-1 rounded-full" style={{ width: `${getClassPercent(enhancing)}%` }}></div>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block font-mono">Vol: {formatVolume(enhancing?.volume_cc)}</span>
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

        <main ref={mainRef} className="flex-1 min-h-0 flex h-full bg-slate-200">
          <div 
            className="flex flex-col h-full min-h-0 bg-white shrink-0"
            style={{ width: `calc(${orthoWidth}% - 2px)` }}
          >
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

          {/* Draggable Divider */}
          <div 
            className="w-1 bg-slate-300 hover:bg-primary cursor-col-resize shrink-0 transition-colors z-30 flex items-center justify-center group touch-none relative"
            onMouseDown={handleMouseDown}
          >
            <div className="absolute inset-y-0 -left-1 -right-1 cursor-col-resize"></div>
            <div className="h-8 w-px bg-slate-500 group-hover:bg-white rounded-full"></div>
          </div>

          <div className="flex-1 relative bg-black overflow-hidden flex flex-col min-w-0">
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

            <div className="flex-1 w-full h-full relative z-10">
              <div className="absolute inset-0">
                <div className="absolute inset-0 bg-gradient-to-t from-primary/10 via-primary/5 to-transparent blur-3xl"></div>
                <div className="absolute top-[35%] left-[48%] w-24 h-24 bg-red-600/40 rounded-full blur-xl mix-blend-screen"></div>
              </div>
              <div className="absolute inset-0">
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
                  fullHeight
                  onStateChange={setViewerState}
                  isActive={isActive}
                />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
