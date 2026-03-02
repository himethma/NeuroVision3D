import { useState, useEffect, useCallback, useRef } from 'react';
import { getOrthogonalSlices } from '../../services/api';

const PLANES = ['axial', 'sagittal', 'coronal'];
const DEBOUNCE_MS = 150;

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Composites a brain slice and its segmentation mask into a single PNG.
 * Uses canvas with 'screen' blend mode to match the mix-blend-screen
 * overlay used in the main MRI viewer.
 */
function compositeSliceImage(brainBase64, maskBase64) {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const brainImg = new Image();
    brainImg.onload = () => {
      canvas.width = brainImg.width;
      canvas.height = brainImg.height;
      ctx.drawImage(brainImg, 0, 0);
      if (maskBase64) {
        const maskImg = new Image();
        maskImg.onload = () => {
          ctx.globalCompositeOperation = 'screen';
          ctx.drawImage(maskImg, 0, 0);
          ctx.globalCompositeOperation = 'source-over';
          resolve(canvas.toDataURL('image/png').replace('data:image/png;base64,', ''));
        };
        maskImg.src = `data:image/png;base64,${maskBase64}`;
      } else {
        resolve(canvas.toDataURL('image/png').replace('data:image/png;base64,', ''));
      }
    };
    brainImg.src = `data:image/png;base64,${brainBase64}`;
  });
}

export default function AttachSliceModal({ isOpen, onClose, onAttach, sessionId }) {
  const [sliceData, setSliceData] = useState({ axial: null, sagittal: null, coronal: null });
  const [sliceIndices, setSliceIndices] = useState({ axial: 0, sagittal: 0, coronal: 0 });
  const [isLoading, setIsLoading] = useState(false);
  const [isAttaching, setIsAttaching] = useState(null);
  const debounceRef = useRef(null);
  const initializedRef = useRef(false);

  const fetchSlices = useCallback(async (indices) => {
    if (!sessionId) return;
    setIsLoading(true);
    try {
      const response = await getOrthogonalSlices(sessionId, indices);
      setSliceData(response.data.slices);
    } catch (err) {
      console.error('Failed to fetch slices for modal:', err);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  // Fetch initial slices when modal opens
  useEffect(() => {
    if (!isOpen || !sessionId) {
      initializedRef.current = false;
      return;
    }
    if (initializedRef.current) return;
    initializedRef.current = true;

    (async () => {
      setIsLoading(true);
      try {
        const response = await getOrthogonalSlices(sessionId);
        const slices = response.data.slices;
        setSliceData(slices);
        setSliceIndices({
          axial: slices.axial?.index ?? 0,
          sagittal: slices.sagittal?.index ?? 0,
          coronal: slices.coronal?.index ?? 0,
        });
      } catch (err) {
        console.error('Failed to load initial slices:', err);
      } finally {
        setIsLoading(false);
      }
    })();
  }, [isOpen, sessionId]);

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => document.removeEventListener('keydown', handleKey, true);
  }, [isOpen, onClose]);

  const handleSliderChange = useCallback((plane, value) => {
    setSliceIndices((prev) => {
      const next = { ...prev, [plane]: value };
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => fetchSlices(next), DEBOUNCE_MS);
      return next;
    });
  }, [fetchSlices]);

  const handleAttach = useCallback(async (plane) => {
    const data = sliceData[plane];
    if (!data) return;

    setIsAttaching(plane);
    try {
      const base64 = await compositeSliceImage(data.brain, data.mask);
      onAttach({
        plane,
        sliceIndex: sliceIndices[plane],
        base64,
        maxIndex: data.max_index,
      });
      onClose();
    } catch (err) {
      console.error('Failed to composite slice:', err);
    } finally {
      setIsAttaching(null);
    }
  }, [sliceData, sliceIndices, onAttach, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-[900px] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex-none flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-white">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">add_a_photo</span>
              Select Orthogonal Slice
            </h3>
            <p className="text-[13px] text-slate-500">Scrub through views to attach specific orientations</p>
          </div>
          <button
            className="size-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 transition-colors"
            onClick={onClose}
            type="button"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 bg-white overflow-y-auto">
          <div className="grid grid-cols-3 gap-6">
            {PLANES.map((plane) => {
              const data = sliceData[plane];
              const index = sliceIndices[plane];
              const maxIndex = data?.max_index ?? 0;
              const isAxial = plane === 'axial';

              return (
                <div key={plane} className="flex flex-col gap-3">
                  {/* Image container */}
                  <div className="relative bg-slate-900 rounded-xl overflow-hidden border border-slate-200 shadow-sm aspect-square">
                    {/* Plane label */}
                    <div className="absolute top-2 left-2 bg-black/60 text-white text-[10px] font-bold px-1.5 py-0.5 rounded backdrop-blur-sm uppercase tracking-wider z-10">
                      {capitalize(plane)}
                    </div>

                    {/* Brain image */}
                    {data?.brain && (
                      <img
                        alt={`${capitalize(plane)} View`}
                        className="absolute inset-0 w-full h-full object-cover"
                        src={`data:image/png;base64,${data.brain}`}
                      />
                    )}

                    {/* Mask overlay */}
                    {data?.mask && (
                      <img
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover mix-blend-screen"
                        src={`data:image/png;base64,${data.mask}`}
                      />
                    )}

                    {/* Crosshairs */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-30 pointer-events-none">
                      <div className="w-full h-px bg-cyan-400" />
                      <div className="h-full w-px bg-cyan-400 absolute" />
                    </div>

                    {/* Slice badge */}
                    <div className={`absolute bottom-2 right-2 text-white text-[10px] font-mono px-1.5 py-0.5 rounded ${isAxial ? 'bg-primary/90' : 'bg-black/60'}`}>
                      Slice {index}
                    </div>

                    {/* Loading overlay */}
                    {isLoading && !data?.brain && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-900/60">
                        <span className="material-symbols-outlined text-white text-2xl animate-spin">sync</span>
                      </div>
                    )}
                  </div>

                  {/* Slider info + range */}
                  <div className="px-0.5 space-y-2">
                    <div className="flex justify-between text-[11px] text-slate-500 font-medium uppercase tracking-tight">
                      <span>Slice {index}</span>
                      <span>{index} / {maxIndex}</span>
                    </div>
                    <input
                      className="w-full h-1 cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:bg-slate-200 [&::-webkit-slider-runnable-track]:rounded-full"
                      min={0}
                      max={maxIndex}
                      type="range"
                      value={index}
                      onChange={(e) => handleSliderChange(plane, Number(e.target.value))}
                    />
                  </div>

                  {/* Attach button */}
                  <button
                    className="w-full py-2 bg-white hover:bg-slate-50 text-slate-700 hover:text-primary border border-slate-200 hover:border-primary/30 rounded-lg text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={() => handleAttach(plane)}
                    disabled={!data?.brain || isAttaching === plane}
                    type="button"
                  >
                    {isAttaching === plane ? (
                      <span className="material-symbols-outlined text-base animate-spin">sync</span>
                    ) : (
                      <span className="material-symbols-outlined text-base">add_circle</span>
                    )}
                    Attach {capitalize(plane)}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
