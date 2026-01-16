import { useState, useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { Box, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import './Viewer3D.css';

// Tumor class colors matching the 2D viewer
const TUMOR_COLORS = {
    necrotic: new THREE.Color(0xff0000),   // Red
    edema: new THREE.Color(0x00ff00),      // Green
    enhancing: new THREE.Color(0xffff00),  // Yellow
};

// Generate voxel instances from volume data
function TumorVoxels({ volumeData, dimensions, visibleClasses, voxelSize = 1 }) {
    const meshRef = useRef();

    const { positions, colors, count } = useMemo(() => {
        if (!volumeData || !dimensions) {
            return { positions: [], colors: [], count: 0 };
        }

        const [dimX, dimY, dimZ] = dimensions;
        const posArray = [];
        const colorArray = [];

        // Center offset
        const offsetX = dimX / 2;
        const offsetY = dimY / 2;
        const offsetZ = dimZ / 2;

        // Sample rate for performance (skip voxels for large volumes)
        const sampleRate = Math.max(1, Math.floor(Math.max(dimX, dimY, dimZ) / 64));

        for (let z = 0; z < dimZ; z += sampleRate) {
            for (let y = 0; y < dimY; y += sampleRate) {
                for (let x = 0; x < dimX; x += sampleRate) {
                    const idx = z * dimX * dimY + y * dimX + x;
                    const classId = volumeData[idx];

                    // Skip background (0) and non-visible classes
                    if (classId === 0) continue;

                    let color = null;
                    if (classId === 1 && visibleClasses.necrotic) {
                        color = TUMOR_COLORS.necrotic;
                    } else if (classId === 2 && visibleClasses.edema) {
                        color = TUMOR_COLORS.edema;
                    } else if (classId === 3 && visibleClasses.enhancing) {
                        color = TUMOR_COLORS.enhancing;
                    }

                    if (color) {
                        posArray.push(
                            (x - offsetX) * voxelSize,
                            (y - offsetY) * voxelSize,
                            (z - offsetZ) * voxelSize
                        );
                        colorArray.push(color.r, color.g, color.b);
                    }
                }
            }
        }

        return {
            positions: new Float32Array(posArray),
            colors: new Float32Array(colorArray),
            count: posArray.length / 3
        };
    }, [volumeData, dimensions, visibleClasses, voxelSize]);

    if (count === 0) return null;

    return (
        <points ref={meshRef}>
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
                size={2}
                vertexColors
                transparent
                opacity={0.8}
                sizeAttenuation
            />
        </points>
    );
}

// Brain outline (simplified wireframe)
function BrainOutline({ dimensions }) {
    const [dimX, dimY, dimZ] = dimensions || [64, 64, 64];

    return (
        <lineSegments>
            <edgesGeometry args={[new THREE.BoxGeometry(dimX, dimY, dimZ)]} />
            <lineBasicMaterial color="#334155" transparent opacity={0.3} />
        </lineSegments>
    );
}

// Auto-rotate component
function AutoRotate({ enabled, speed = 0.5 }) {
    const controlsRef = useRef();

    useFrame(() => {
        if (enabled && controlsRef.current) {
            controlsRef.current.autoRotate = true;
            controlsRef.current.autoRotateSpeed = speed;
        }
    });

    return <OrbitControls ref={controlsRef} enableDamping dampingFactor={0.05} />;
}

export default function Viewer3D({ volumeData }) {
    const [visibleClasses, setVisibleClasses] = useState({
        necrotic: true,
        edema: true,
        enhancing: true,
    });
    const [autoRotate, setAutoRotate] = useState(false);

    const toggleClass = (className) => {
        setVisibleClasses(prev => ({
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
                    3D Tumor View
                </h3>
                <button
                    className={`btn btn-icon ${autoRotate ? 'active' : ''}`}
                    onClick={() => setAutoRotate(!autoRotate)}
                    title="Toggle auto-rotate"
                >
                    <RotateCcw size={18} />
                </button>
            </div>

            {/* Class visibility toggles */}
            <div className="class-toggles">
                <label className="toggle-item">
                    <input
                        type="checkbox"
                        checked={visibleClasses.necrotic}
                        onChange={() => toggleClass('necrotic')}
                    />
                    <span className="toggle-color necrotic"></span>
                    <span>Necrotic/Core</span>
                </label>
                <label className="toggle-item">
                    <input
                        type="checkbox"
                        checked={visibleClasses.edema}
                        onChange={() => toggleClass('edema')}
                    />
                    <span className="toggle-color edema"></span>
                    <span>Edema</span>
                </label>
                <label className="toggle-item">
                    <input
                        type="checkbox"
                        checked={visibleClasses.enhancing}
                        onChange={() => toggleClass('enhancing')}
                    />
                    <span className="toggle-color enhancing"></span>
                    <span>Enhancing</span>
                </label>
            </div>

            {/* 3D Canvas */}
            <div className="canvas-container">
                {hasData ? (
                    <Canvas>
                        <PerspectiveCamera makeDefault position={[0, 0, 150]} fov={50} />
                        <ambientLight intensity={0.5} />
                        <pointLight position={[100, 100, 100]} intensity={1} />
                        <pointLight position={[-100, -100, -100]} intensity={0.5} />

                        <TumorVoxels
                            volumeData={volumeData.mask_data}
                            dimensions={volumeData.dimensions}
                            visibleClasses={visibleClasses}
                        />
                        <BrainOutline dimensions={volumeData.dimensions} />

                        <OrbitControls
                            enableDamping
                            dampingFactor={0.05}
                            autoRotate={autoRotate}
                            autoRotateSpeed={1}
                        />
                    </Canvas>
                ) : (
                    <div className="empty-canvas">
                        <Box size={48} />
                        <p>No 3D data available</p>
                        <span className="text-muted">Complete segmentation to view tumor in 3D</span>
                    </div>
                )}
            </div>

            <div className="controls-hint">
                <span>🖱️ Left-drag: Rotate</span>
                <span>⚙️ Scroll: Zoom</span>
                <span>➡️ Right-drag: Pan</span>
            </div>
        </div>
    );
}
