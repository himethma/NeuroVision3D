import { useState, useEffect, useCallback, useRef } from 'react';
import { Layers } from 'lucide-react';
/* eslint-disable react-hooks/set-state-in-effect */

export default function SliceViewer({ slices, onRefresh, selectedClasses = { 1: true, 2: true, 3: true } }) {
    const [sliceIndices, setSliceIndices] = useState({
        axial: slices?.slices?.axial?.index || 64,
        coronal: slices?.slices?.coronal?.index || 64,
        sagittal: slices?.slices?.sagittal?.index || 64,
    });

    const debounceTimerRef = useRef(null);

    // State sync to incoming slice indices
    useEffect(() => {
        if (slices?.slices) {
            setSliceIndices({
                axial: slices.slices.axial?.index || 64,
                coronal: slices.slices.coronal?.index || 64,
                sagittal: slices.slices.sagittal?.index || 64,
            });
        }
    }, [slices?.slices]);

    const debouncedRefresh = useCallback((indices) => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
            if (onRefresh) {
                onRefresh(indices);
            }
        }, 150);
    }, [onRefresh]);

    const handleSliceChange = (plane, value) => {
        const newIndices = { ...sliceIndices, [plane]: parseInt(value, 10) };
        setSliceIndices(newIndices);
        debouncedRefresh(newIndices);
    };

    if (!slices?.slices) {
        return (
            <div className="min-h-[260px] flex items-center justify-center text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-xl">
                <div className="flex flex-col items-center gap-2 text-sm">
                    <Layers size={32} className="text-slate-300" />
                    <p className="font-semibold text-slate-600">No segmentation results yet</p>
                    <span className="text-xs text-slate-500">Upload and segment a brain scan to view slices</span>
                </div>
            </div>
        );
    }

    const { axial, coronal, sagittal } = slices.slices;
    const colormap = slices.colormap;

    const classVisibility = {
        '1': selectedClasses[1],
        '2': selectedClasses[2],
        '3': selectedClasses[3]
    };

    const viewConfigs = [
        { key: 'axial', data: axial, label: 'AXIAL', badge: 'bg-blue-100 text-blue-700' },
        { key: 'coronal', data: coronal, label: 'CORONAL', badge: 'bg-emerald-100 text-emerald-700' },
        { key: 'sagittal', data: sagittal, label: 'SAGITTAL', badge: 'bg-purple-100 text-purple-700' },
    ];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap gap-3 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                {Object.entries(colormap).map(([id, info]) => (
                    id !== '0' && (
                        <div
                            key={id}
                            className="flex items-center gap-2"
                            style={{ opacity: classVisibility[id] === false ? 0.5 : 1 }}
                        >
                            <span
                                className="w-3 h-3 rounded-sm"
                                style={{ backgroundColor: info.color }}
                            />
                            <span className="text-xs text-slate-600">{info.name}</span>
                        </div>
                    )
                ))}
            </div>

            <div className="grid md:grid-cols-3 gap-4">
                {viewConfigs.map((view) => (
                    <div key={view.key} className="space-y-2">
                        <div className="relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                            <img
                                src={`data:image/png;base64,${view.data.brain}`}
                                alt={`${view.label} brain slice`}
                                className="w-full h-full object-contain"
                            />
                            <img
                                src={`data:image/png;base64,${view.data.mask}`}
                                alt={`${view.label} tumor mask`}
                                className="absolute inset-0 w-full h-full object-contain mix-blend-screen opacity-80"
                            />
                            <span className={`absolute left-3 top-3 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider rounded-full shadow ${view.badge}`}>
                                {view.label}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                            <span>Slice {view.data.index}/{view.data.max_index}</span>
                            <span>Mask overlay</span>
                        </div>
                        <input
                            type="range"
                            min="0"
                            max={view.data.max_index}
                            value={sliceIndices[view.key]}
                            onChange={(e) => handleSliceChange(view.key, e.target.value)}
                            className="w-full accent-primary h-2 rounded-full bg-slate-200 cursor-pointer"
                        />
                    </div>
                ))}
            </div>
        </div>
    );
}
