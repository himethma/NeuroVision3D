import { useState, useEffect, useRef, useCallback } from 'react';
import { Box, RotateCcw, Pause, Play, Loader } from 'lucide-react';
import './Viewer3D.css';

// API base URL
const API_BASE = 'http://localhost:8000';

export default function Viewer3D({ sessionId, volumeData }) {
    const [selectedModality, setSelectedModality] = useState('flair');
    const [autoRotate, setAutoRotate] = useState(true);
    const [mipFrames, setMipFrames] = useState([]);
    const [currentFrame, setCurrentFrame] = useState(0);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const animationRef = useRef(null);
    const lastFrameTime = useRef(0);

    // Fetch MIP frames when segmentation is complete (volumeData exists) or modality changes
    useEffect(() => {
        // Only fetch when segmentation is complete (volumeData is populated)
        if (!sessionId || !volumeData?.dimensions) return;

        const fetchMipFrames = async () => {
            setLoading(true);
            setError(null);
            try {
                const response = await fetch(
                    `${API_BASE}/api/visualize/${sessionId}/mip?modality=${selectedModality}&frames=24`
                );
                if (!response.ok) {
                    throw new Error('Failed to load 3D visualization');
                }
                const data = await response.json();
                setMipFrames(data.frames || []);
                setCurrentFrame(0);
            } catch (err) {
                setError(err.message);
                setMipFrames([]);
            } finally {
                setLoading(false);
            }
        };

        fetchMipFrames();
    }, [sessionId, volumeData, selectedModality]);

    // Animation loop
    const animate = useCallback((timestamp) => {
        if (!autoRotate || mipFrames.length === 0) return;

        // Control animation speed (about 100ms per frame = 10 fps)
        if (timestamp - lastFrameTime.current > 100) {
            setCurrentFrame(prev => (prev + 1) % mipFrames.length);
            lastFrameTime.current = timestamp;
        }

        animationRef.current = requestAnimationFrame(animate);
    }, [autoRotate, mipFrames.length]);

    useEffect(() => {
        if (autoRotate && mipFrames.length > 0) {
            animationRef.current = requestAnimationFrame(animate);
        }
        return () => {
            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
            }
        };
    }, [autoRotate, mipFrames.length, animate]);

    const hasData = mipFrames.length > 0;
    const currentImage = hasData ? mipFrames[currentFrame]?.image : null;

    return (
        <div className="card viewer-3d">
            <div className="card-header">
                <h3 className="card-title">
                    <Box size={20} />
                    3D Brain View
                </h3>
                <div className="header-controls">
                    <button
                        className={`btn btn-icon ${autoRotate ? 'active' : ''}`}
                        onClick={() => setAutoRotate(!autoRotate)}
                        title={autoRotate ? 'Pause rotation' : 'Resume rotation'}
                    >
                        {autoRotate ? <Pause size={18} /> : <Play size={18} />}
                    </button>
                    <button
                        className={`btn btn-icon ${autoRotate ? 'active' : ''}`}
                        onClick={() => {
                            setCurrentFrame(0);
                            setAutoRotate(true);
                        }}
                        title="Reset rotation"
                    >
                        <RotateCcw size={18} />
                    </button>
                </div>
            </div>

            {/* Modality Selection */}
            <div className="modality-selector">
                <span className="selector-label">Modality:</span>
                <div className="modality-buttons">
                    <button
                        className={`modality-btn ${selectedModality === 'flair' ? 'active' : ''}`}
                        onClick={() => setSelectedModality('flair')}
                        disabled={loading}
                    >
                        FLAIR
                    </button>
                    <button
                        className={`modality-btn ${selectedModality === 't1ce' ? 'active' : ''}`}
                        onClick={() => setSelectedModality('t1ce')}
                        disabled={loading}
                    >
                        T1ce
                    </button>
                </div>
            </div>

            {/* Tumor Legend */}
            <div className="class-toggles">
                <span className="selector-label">Tumor:</span>
                <div className="toggle-buttons">
                    <div className="legend-item">
                        <span className="toggle-color necrotic"></span>
                        <span>Necrotic</span>
                    </div>
                    <div className="legend-item">
                        <span className="toggle-color edema"></span>
                        <span>Edema</span>
                    </div>
                    <div className="legend-item">
                        <span className="toggle-color enhancing"></span>
                        <span>Enhancing</span>
                    </div>
                </div>
            </div>

            {/* MIP Display Canvas */}
            <div className="canvas-container mip-container">
                {loading ? (
                    <div className="loading-state">
                        <Loader size={48} className="spin" />
                        <p>Generating 3D visualization...</p>
                        <span className="text-muted">This may take a moment</span>
                    </div>
                ) : error ? (
                    <div className="error-state">
                        <Box size={48} />
                        <p>Error loading visualization</p>
                        <span className="text-muted">{error}</span>
                    </div>
                ) : hasData && currentImage ? (
                    <div className="mip-display">
                        <img
                            src={`data:image/png;base64,${currentImage}`}
                            alt={`Brain MIP - Frame ${currentFrame + 1}`}
                            className="mip-image"
                        />
                        <div className="frame-indicator">
                            {currentFrame + 1} / {mipFrames.length}
                        </div>
                    </div>
                ) : (
                    <div className="empty-canvas">
                        <Box size={48} />
                        <p>No 3D data available</p>
                        <span className="text-muted">Complete segmentation to view brain in 3D</span>
                    </div>
                )}
            </div>

            <div className="controls-hint">
                <span>🧠 Maximum Intensity Projection (MIP)</span>
                <span>🔄 {autoRotate ? 'Auto-rotating' : 'Paused'}</span>
            </div>
        </div>
    );
}
