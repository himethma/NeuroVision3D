import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSessionContext } from '../context/SessionContext';

const FALLBACK_SLICES = {
  axial: {
    url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAWisL5kXzG6Oh8JeEO1QOiNC0lI3sZT5tBrpDYJBmpanKEDBEj2rfQHAQUkFnHf4QUqYDwNTybTba7LacLVkU7ft0BryrMRJE38EuRQtPWL3dtde7WhBn0f46w9XQ4r-PnFUp2TX-vTJ6RatEMrA69bvDeOZFb0cazmesw5CkrM7oKmWqXOFfU1-9_huAkt3gOxXbd1jez9pii-sV7kB-HkDFJslwtLn-3vIMC_yRrfMOBupchexMeLS8zTgqnTi-18r2J6k4jrmg',
    index: 120,
    max: 256,
  },
  sagittal: {
    url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDjJA4GbofJosq6Xud6Mkly7OCvwDty32vQN1VgkZt1XKcnAyN9GLSViQ3HpqjULOfhy4FNybieYlZDPkPIjUeOEbUWgO0Lo08LXZf36KKEcE_VoQt3v9KH91tW4lcuiaiduS4TFrpdA20MyvLt3d7DUCeZBDQT2JWE2pbrQ9jOWY_s433gmoHRsuMb1bNFnCLl2WFd6nLltxTFjsVS8Rhp8_JP8zjHeNPFcHzy87wqRUotDmEfFOQzXHgQ-0VEmnSoVGHSWRg5nUw',
    index: 88,
    max: 256,
  },
  coronal: {
    url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDXRsodjKQnnb1W-fdi2rTx0UvSARo3NQpUbn0LAiQ9lO97t9RgXJq2k3vuUj8U3ayHnhUAwy-DSIN_9T_zDSe9QxsBscnS8ijxDm7OBC2kkntSRNkLR-Y2eY1HPSdOzdRns-qXZdA0AlLeQODGr1adug43MnhZoiOcRPvizKVeE_TH7x3ZRy2ByX0zQNwt-zYjggDIHpr8rXBtenEGxT7HD-x_vezlJTP0_HQ9wBlY5ZctHycxYZll666c18FVwxL-e2s3kDaZhCk',
    index: 102,
    max: 256,
  },
};

const RENDER_FALLBACK = 'https://lh3.googleusercontent.com/aida-public/AB6AXuBS7q2zrB6ykuM80WUN-FrJCmiyaN0ZRw2bCaH0y-GpC3mSQ-3ZJvX_a5cL6dt64NPP4ALWgwcAcX03Z8ZgqIHAyRajK_YZ5tb8c9bGSGL_PTEuUCe8GY52bvVhq1nOBKWpeGFLng7d2Eys9HzDYs4poRKBrx9mE1S8mtczrdhBZSxLJZGcRJN7z_FoiXQi-gwpEvmmYJ_N_HiVRjsWaJs609NvwhX3obQzSnjLAaq4NVhFVhojbz_YAvlhI-p8U7dGIxSg-4Ji7bI';

export default function MriViewPage() {
  const navigate = useNavigate();
  const { sessionId, status, segmentationStats, slices, refreshSlices, startAnalysis } = useSessionContext();

  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const modalityOptions = useMemo(() => [
    { id: 't1', label: 'T1 Weighted' },
    { id: 't2', label: 'T2 Weighted' },
    { id: 'flair', label: 'FLAIR' },
  ], []);

  const [selectedModalities, setSelectedModalities] = useState({ t1: true, t2: false, flair: true });
  const selectedModality = useMemo(() => {
    const active = Object.entries(selectedModalities).find(([, enabled]) => enabled);
    return active ? active[0] : 't1';
  }, [selectedModalities]);

  const [selectedClasses, setSelectedClasses] = useState({ 1: true, 2: true, 3: true });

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

  const resolveSlice = (key) => {
    const data = slices?.slices?.[key];
    if (data?.brain) {
      return {
        url: `data:image/png;base64,${data.brain}`,
        index: data.index ?? FALLBACK_SLICES[key].index,
        max: data.max_index ?? FALLBACK_SLICES[key].max,
      };
    }
    return FALLBACK_SLICES[key];
  };

  const axial = resolveSlice('axial');
  const sagittal = resolveSlice('sagittal');
  const coronal = resolveSlice('coronal');

  const toggleModality = (id) => {
    setSelectedModalities(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleClass = (id) => {
    setSelectedClasses(prev => ({ ...prev, [id]: !prev[id] }));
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
                        onChange={() => toggleModality(mod.id)}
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
                    className="h-4 w-4 rounded border-slate-300 bg-white text-yellow-500 checked:bg-yellow-500 checked:border-yellow-500 focus:ring-0 focus:ring-offset-0 focus:border-yellow-500 focus:outline-none custom-checkbox"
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

        <main className="flex-1 grid grid-cols-12 h-full bg-slate-200 gap-[1px]">
          <div className="col-span-4 flex flex-col h-full bg-white">
            <div className="h-10 border-b border-border-light bg-surface-light flex items-center px-4 shrink-0">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Orthogonal Views</h3>
            </div>

            <div className="flex-1 relative border-b border-white group overflow-hidden bg-black">
              <div className="absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold text-primary border border-primary/30">AXIAL</div>
              <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">Slice: {axial.index}/{axial.max}</div>
              <div
                className="w-full h-full bg-center bg-cover opacity-80 group-hover:opacity-100 transition-opacity relative"
                style={{ backgroundImage: `url('${axial.url}')`, filter: 'grayscale(100%) contrast(1.2)' }}
              >
                <div className="absolute top-0 bottom-0 left-1/2 w-px bg-primary/50 pointer-events-none"></div>
                <div className="absolute left-0 right-0 top-1/2 h-px bg-primary/50 pointer-events-none"></div>
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-12 bg-red-500/30 blur-md rounded-full mix-blend-overlay"></div>
              </div>
              <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
                <span className="material-symbols-outlined text-slate-500 text-[14px]">layers</span>
                <input
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
                  min="0"
                  max={axial.max}
                  type="range"
                  value={axial.index}
                  onChange={(e) => handleSliceChange('axial', Number(e.target.value))}
                />
              </div>
            </div>

            <div className="flex-1 relative border-b border-white group overflow-hidden bg-black">
              <div className="absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold text-green-400 border border-green-400/30">SAGITTAL</div>
              <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">Slice: {sagittal.index}/{sagittal.max}</div>
              <div
                className="w-full h-full bg-center bg-cover opacity-80 group-hover:opacity-100 transition-opacity relative"
                style={{ backgroundImage: `url('${sagittal.url}')`, filter: 'grayscale(100%) contrast(1.2)' }}
              >
                <div className="absolute top-0 bottom-0 left-[40%] w-px bg-green-400/50 pointer-events-none"></div>
                <div className="absolute left-0 right-0 top-[60%] h-px bg-green-400/50 pointer-events-none"></div>
                <div className="absolute top-[60%] left-[40%] -translate-x-1/2 -translate-y-1/2 w-12 h-10 bg-yellow-500/30 blur-md rounded-full mix-blend-overlay"></div>
              </div>
              <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
                <span className="material-symbols-outlined text-slate-500 text-[14px]">layers</span>
                <input
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-green-400 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
                  min="0"
                  max={sagittal.max}
                  type="range"
                  value={sagittal.index}
                  onChange={(e) => handleSliceChange('sagittal', Number(e.target.value))}
                />
              </div>
            </div>

            <div className="flex-1 relative group overflow-hidden bg-black">
              <div className="absolute top-3 left-3 z-10 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs font-bold text-blue-400 border border-blue-400/30">CORONAL</div>
              <div className="absolute top-3 right-3 z-10 text-[10px] font-mono text-slate-400">Slice: {coronal.index}/{coronal.max}</div>
              <div
                className="w-full h-full bg-center bg-cover opacity-80 group-hover:opacity-100 transition-opacity relative"
                style={{ backgroundImage: `url('${coronal.url}')`, filter: 'grayscale(100%) contrast(1.2)' }}
              >
                <div className="absolute top-0 bottom-0 left-1/2 w-px bg-blue-400/50 pointer-events-none"></div>
                <div className="absolute left-0 right-0 top-[45%] h-px bg-blue-400/50 pointer-events-none"></div>
              </div>
              <div className="absolute bottom-3 left-4 right-4 z-10 flex items-center gap-2">
                <span className="material-symbols-outlined text-slate-500 text-[14px]">layers</span>
                <input
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_rgba(0,0,0,1)] hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
                  min="0"
                  max={coronal.max}
                  type="range"
                  value={coronal.index}
                  onChange={(e) => handleSliceChange('coronal', Number(e.target.value))}
                />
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
                  <span className="bg-primary/10 text-primary px-1.5 py-0.5 rounded border border-primary/20">NeSVoR: ON</span>
                </div>
              </div>
              <div className="flex flex-col gap-2 pointer-events-auto">
                <button className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" title="Reset View">
                  <span className="material-symbols-outlined text-[20px]">restart_alt</span>
                </button>
                <button className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" title="Pause">
                  <span className="material-symbols-outlined text-[20px]">pause</span>
                </button>
                <button className="size-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" title="Capture Snapshot">
                  <span className="material-symbols-outlined text-[20px]">photo_camera</span>
                </button>
              </div>
            </div>

            <div className="flex-1 w-full h-full relative flex items-center justify-center perspective-1000 z-10">
              <div className="relative w-[500px] h-[500px] rounded-full opacity-90 animate-pulse-slow">
                <div className="absolute inset-0 bg-gradient-to-t from-primary/10 via-primary/5 to-transparent rounded-full blur-3xl"></div>
                <div className="absolute top-[35%] left-[48%] w-24 h-24 bg-red-600/40 rounded-full blur-xl animate-pulse mix-blend-screen"></div>
                <img
                  alt="3D Volumetric Brain Reconstruction with Segmentation Overlay"
                  className="w-full h-full object-contain opacity-80 mix-blend-screen drop-shadow-[0_0_30px_rgba(25,127,230,0.3)]"
                  src={RENDER_FALLBACK}
                />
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
