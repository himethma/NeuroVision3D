import { useState, useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { Box, RotateCcw, Eye, EyeOff } from 'lucide-react';
import * as THREE from 'three';
import './Viewer3D.css';

// Colors for tumor classes
const TUMOR_COLORS = {
    necrotic: new THREE.Color(1, 0, 0),    // Red
    edema: new THREE.Color(0, 1, 0),       // Green  
    enhancing: new THREE.Color(1, 1, 0),   // Yellow
};

// Brain color (semi-transparent gray)
const BRAIN_COLOR = new THREE.Color(0.7, 0.7, 0.8);

// Generate point cloud from volume data
function BrainVolume({ volumeData, dimensions, selectedModality, showBrain, tumorClasses }) {
    const { positions, colors, count } = useMemo(() => {
        if (!volumeData || !dimensions) {
            return { positions: new Float32Array(0), colors: new Float32Array(0), count: 0 };
        }

        const [dimX, dimY, dimZ] = dimensions;
        const posArray = [];
        const colorArray = [];

        // Get the appropriate modality data
        const modalityData = selectedModality === 'flair'
            ? volumeData.flair_data
            : volumeData.t1ce_data;

        const maskData = volumeData.mask_data;
        const brainMask = volumeData.brain_mask;

        // Center offset
        const offsetX = dimX / 2;
        const offsetY = dimY / 2;
        const offsetZ = dimZ / 2;

        // Sample rate for performance
        const sampleRate = Math.max(1, Math.floor(Math.max(dimX, dimY, dimZ) / 48));

        for (let z = 0; z < dimZ; z += sampleRate) {
            for (let y = 0; y < dimY; y += sampleRate) {
                for (let x = 0; x < dimX; x += sampleRate) {
                    const idx = z * dimX * dimY + y * dimX + x;
                    const tumorClass = maskData[idx];
                    const intensity = modalityData[idx] / 255;
                    const isBrain = brainMask[idx] > 0;

                    // Check if this is a tumor voxel
                    let isTumor = false;
                    let tumorColor = null;

                    if (tumorClass === 1 && tumorClasses.necrotic) {
                        isTumor = true;
                        tumorColor = TUMOR_COLORS.necrotic;
                    } else if (tumorClass === 2 && tumorClasses.edema) {
                        isTumor = true;
                        tumorColor = TUMOR_COLORS.edema;
                    } else if (tumorClass === 3 && tumorClasses.enhancing) {
                        isTumor = true;
                        tumorColor = TUMOR_COLORS.enhancing;
                    }

                    // Add tumor voxels always, brain voxels only if showBrain is true
                    if (isTumor) {
                        posArray.push(
                            (x - offsetX),
                            (y - offsetY),
                            (z - offsetZ)
                        );
                        colorArray.push(tumorColor.r, tumorColor.g, tumorColor.b);
                    } else if (showBrain && isBrain && intensity > 0.15) {
                        // Brain surface - only show voxels above threshold
                        posArray.push(
                            (x - offsetX),
                            (y - offsetY),
                            (z - offsetZ)
                        );
                        // Color based on intensity
                        const c = intensity * 0.6 + 0.2;
                        colorArray.push(c, c, c + 0.1);
                    }
                }
            }
        }

        return {
            positions: new Float32Array(posArray),
            colors: new Float32Array(colorArray),
            count: posArray.length / 3
        };
    }, [volumeData, dimensions, selectedModality, showBrain, tumorClasses]);

    if (count === 0) return null;

    return (
        <points>
            <bufferGeometry>
                <bufferAttribute
                    attach="attributes-position"
                    count={count}
                    array={positions}
                    itemSize={3}
                />
                <bufferAttribute
                    attach="attributes-color"
                    count={count}
                    array={colors}
                    itemSize={3}
                />
            </bufferGeometry>
            <pointsMaterial
                size={2.5}
                vertexColors
                transparent
                opacity={0.85}
                sizeAttenuation
            />
        </points>
    );
}

// Bounding box outline
function BoundingBox({ dimensions }) {
    const [dimX, dimY, dimZ] = dimensions || [64, 64, 64];

    return (
        <lineSegments>
            <edgesGeometry args={[new THREE.BoxGeometry(dimX, dimY, dimZ)]} />
            <lineBasicMaterial color="#334155" transparent opacity={0.2} />
        </lineSegments>
    );
}

export default function Viewer3D({ volumeData }) {
    const [selectedModality, setSelectedModality] = useState('flair');
    const [showBrain, setShowBrain] = useState(true);
    const [tumorClasses, setTumorClasses] = useState({
        necrotic: true,
        edema: true,
        enhancing: true,
    });
    const [autoRotate, setAutoRotate] = useState(false);

    const toggleTumorClass = (className) => {
        setTumorClasses(prev => ({
            ...prev,
            [className]: !prev[className]
        }));
    };

    const hasData = volumeData?.mask_data && volumeData?.dimensions;

    return (
        <div className="card viewer-3d">
            <div className="card-header">
                <h3 className="card-title">
                    <Box size={20} />
                    3D Brain View
                </h3>
                <div className="header-controls">
                    <button
                        className={`btn btn-icon ${showBrain ? '' : 'active'}`}
                        onClick={() => setShowBrain(!showBrain)}
                        title={showBrain ? 'Hide brain tissue' : 'Show brain tissue'}
                    >
                        {showBrain ? <Eye size={18} /> : <EyeOff size={18} />}
                    </button>
                    <button
                        className={`btn btn-icon ${autoRotate ? 'active' : ''}`}
                        onClick={() => setAutoRotate(!autoRotate)}
                        title="Toggle auto-rotate"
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
                    >
                        FLAIR
                    </button>
                    <button
                        className={`modality-btn ${selectedModality === 't1ce' ? 'active' : ''}`}
                        onClick={() => setSelectedModality('t1ce')}
                    >
                        T1ce
                    </button>
                </div>
            </div>

            {/* Tumor Class Toggles */}
            <div className="class-toggles">
                <span className="selector-label">Tumor Regions:</span>
                <div className="toggle-buttons">
                    <label className="toggle-item">
                        <input
                            type="checkbox"
                            checked={tumorClasses.necrotic}
                            onChange={() => toggleTumorClass('necrotic')}
                        />
                        <span className="toggle-color necrotic"></span>
                        <span>Necrotic</span>
                    </label>
                    <label className="toggle-item">
                        <input
                            type="checkbox"
                            checked={tumorClasses.edema}
                            onChange={() => toggleTumorClass('edema')}
                        />
                        <span className="toggle-color edema"></span>
                        <span>Edema</span>
                    </label>
                    <label className="toggle-item">
                        <input
                            type="checkbox"
                            checked={tumorClasses.enhancing}
                            onChange={() => toggleTumorClass('enhancing')}
                        />
                        <span className="toggle-color enhancing"></span>
                        <span>Enhancing</span>
                    </label>
                </div>
            </div>

            {/* 3D Canvas */}
            <div className="canvas-container">
                {hasData ? (
                    <Canvas>
                        <PerspectiveCamera makeDefault position={[0, 0, 120]} fov={50} />
                        <ambientLight intensity={0.6} />
                        <pointLight position={[100, 100, 100]} intensity={0.8} />
                        <pointLight position={[-100, -100, -100]} intensity={0.4} />

                        <BrainVolume
                            volumeData={volumeData}
                            dimensions={volumeData.dimensions}
                            selectedModality={selectedModality}
                            showBrain={showBrain}
                            tumorClasses={tumorClasses}
                        />
                        <BoundingBox dimensions={volumeData.dimensions} />

                        <OrbitControls
                            enableDamping
                            dampingFactor={0.05}
                            autoRotate={autoRotate}
                            autoRotateSpeed={1.5}
                        />
                    </Canvas>
                ) : (
                    <div className="empty-canvas">
                        <Box size={48} />
                        <p>No 3D data available</p>
                        <span className="text-muted">Complete segmentation to view brain in 3D</span>
                    </div>
                )}
            </div>

            <div className="controls-hint">
                <span>🖱️ Drag: Rotate</span>
                <span>⚙️ Scroll: Zoom</span>
                <span>➡️ Right-drag: Pan</span>
            </div>
        </div>
    );
}
