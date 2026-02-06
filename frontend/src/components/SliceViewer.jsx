import { useState, useEffect, useCallback, useRef } from 'react';
import { Layers } from 'lucide-react';
import './SliceViewer.css';

export default function SliceViewer({ slices, onRefresh, selectedClasses = { 1: true, 2: true, 3: true } }) {
    const [sliceIndices, setSliceIndices] = useState({
        axial: slices?.slices?.axial?.index || 64,
        coronal: slices?.slices?.coronal?.index || 64,
        sagittal: slices?.slices?.sagittal?.index || 64,
    });

    // Debounce timer ref
    const debounceTimerRef = useRef(null);

    // Sync local state with props when slices data changes (e.g., after initial load)
    useEffect(() => {
        if (slices?.slices) {
            setSliceIndices({
                axial: slices.slices.axial?.index || 64,
                coronal: slices.slices.coronal?.index || 64,
                sagittal: slices.slices.sagittal?.index || 64,
            });
        }
    }, [slices?.slices?.axial?.index, slices?.slices?.coronal?.index, slices?.slices?.sagittal?.index]);

    // Debounced refresh function
    const debouncedRefresh = useCallback((indices) => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
            if (onRefresh) {
                onRefresh(indices);
            }
        }, 150); // 150ms debounce
    }, [onRefresh]);

    const handleSliceChange = (plane, value) => {
        const newIndices = { ...sliceIndices, [plane]: parseInt(value) };
        setSliceIndices(newIndices);
        debouncedRefresh(newIndices);
    };

    // Early return for empty state (must come after all hooks)
    if (!slices?.slices) {
        return (
            <div className="card slice-viewer empty">
                <div className="empty-state">
                    <Layers size={48} />
                    <p>No segmentation results yet</p>
                    <span className="text-muted">Upload and segment a brain scan to view slices</span>
                </div>
            </div>
        );
    }

    const { axial, coronal, sagittal } = slices.slices;
    const colormap = slices.colormap;

    // Map class IDs to their visibility
    const classVisibility = {
        '1': selectedClasses[1],
        '2': selectedClasses[2],
        '3': selectedClasses[3]
    };

    return (
        <div className="card slice-viewer">
            <div className="card-header">
                <h3 className="card-title">
                    <Layers size={20} />
                    Orthogonal Views
                </h3>
            </div>

            <div className="legend">
                {Object.entries(colormap).map(([id, info]) => (
                    id !== '0' && (
                        <div
                            key={id}
                            className={`legend-item ${classVisibility[id] === false ? 'hidden-class' : ''}`}
                        >
                            <span
                                className="legend-color"
                                style={{
                                    backgroundColor: info.color,
                                    opacity: classVisibility[id] === false ? 0.3 : 1
                                }}
                            />
                            <span className="legend-label" style={{
                                opacity: classVisibility[id] === false ? 0.5 : 1
                            }}>
                                {info.name}
                            </span>
                        </div>
                    )
                ))}
            </div>

            <div className="slices-grid">
                {/* Axial View */}
                <div className="slice-panel">
                    <div className="slice-header">
                        <span className="slice-title">Axial</span>
                        <span className="slice-index">Slice {axial.index}/{axial.max_index}</span>
                    </div>
                    <div className="slice-image-container">
                        <img
                            src={`data:image/png;base64,${axial.brain}`}
                            alt="Axial brain slice"
                            className="slice-image"
                        />
                        <img
                            src={`data:image/png;base64,${axial.mask}`}
                            alt="Axial tumor mask"
                            className="slice-overlay"
                        />
                    </div>
                    <input
                        type="range"
                        min="0"
                        max={axial.max_index}
                        value={sliceIndices.axial}
                        onChange={(e) => handleSliceChange('axial', e.target.value)}
                        className="slice-slider"
                    />
                </div>

                {/* Coronal View */}
                <div className="slice-panel">
                    <div className="slice-header">
                        <span className="slice-title">Coronal</span>
                        <span className="slice-index">Slice {coronal.index}/{coronal.max_index}</span>
                    </div>
                    <div className="slice-image-container">
                        <img
                            src={`data:image/png;base64,${coronal.brain}`}
                            alt="Coronal brain slice"
                            className="slice-image"
                        />
                        <img
                            src={`data:image/png;base64,${coronal.mask}`}
                            alt="Coronal tumor mask"
                            className="slice-overlay"
                        />
                    </div>
                    <input
                        type="range"
                        min="0"
                        max={coronal.max_index}
                        value={sliceIndices.coronal}
                        onChange={(e) => handleSliceChange('coronal', e.target.value)}
                        className="slice-slider"
                    />
                </div>

                {/* Sagittal View */}
                <div className="slice-panel">
                    <div className="slice-header">
                        <span className="slice-title">Sagittal</span>
                        <span className="slice-index">Slice {sagittal.index}/{sagittal.max_index}</span>
                    </div>
                    <div className="slice-image-container">
                        <img
                            src={`data:image/png;base64,${sagittal.brain}`}
                            alt="Sagittal brain slice"
                            className="slice-image"
                        />
                        <img
                            src={`data:image/png;base64,${sagittal.mask}`}
                            alt="Sagittal tumor mask"
                            className="slice-overlay"
                        />
                    </div>
                    <input
                        type="range"
                        min="0"
                        max={sagittal.max_index}
                        value={sliceIndices.sagittal}
                        onChange={(e) => handleSliceChange('sagittal', e.target.value)}
                        className="slice-slider"
                    />
                </div>
            </div>
        </div>
    );
}
