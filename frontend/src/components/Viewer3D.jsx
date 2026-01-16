import { useState, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { Box, RotateCcw, Eye, EyeOff } from 'lucide-react';
import * as THREE from 'three';
import './Viewer3D.css';

// Colors for tumor classes
const TUMOR_COLORS = {
    necrotic: [1, 0, 0],     // Red
    edema: [0, 1, 0],        // Green  
    enhancing: [1, 1, 0],    // Yellow
};

// Brain Volume using instanced spheres for smoother look
function BrainMesh({ volumeData, dimensions, selectedModality, showBrain, tumorClasses }) {
    const meshRef = useRef();
    const dummy = useMemo(() => new THREE.Object3D(), []);

    const { matrices, colors, count } = useMemo(() => {
        if (!volumeData || !dimensions) {
            return { matrices: [], colors: [], count: 0 };
        }

        const [dimX, dimY, dimZ] = dimensions;
        const matricesArr = [];
        const colorsArr = [];

        // Get the appropriate modality data
        const modalityData = selectedModality === 'flair'
            ? volumeData.flair_data
            : volumeData.t1ce_data;

        const maskData = volumeData.mask_data;
        const brainMask = volumeData.brain_mask;

        // Normalize dimensions for proper aspect ratio
        const maxDim = Math.max(dimX, dimY, dimZ);
        const scaleX = dimX / maxDim * 50;
        const scaleY = dimY / maxDim * 50;
        const scaleZ = dimZ / maxDim * 50;

        // Sample at higher density for smoother appearance
        const step = 1;

        for (let z = 0; z < dimZ; z += step) {
            for (let y = 0; y < dimY; y += step) {
                for (let x = 0; x < dimX; x += step) {
                    const idx = z * dimX * dimY + y * dimX + x;
                    const tumorClass = maskData[idx];
                    const intensity = modalityData[idx] / 255;
                    const isBrain = brainMask[idx] > 0;

                    // Check if this is a tumor voxel
                    let isTumor = false;
                    let color = null;

                    if (tumorClass === 1 && tumorClasses.necrotic) {
                        isTumor = true;
                        color = TUMOR_COLORS.necrotic;
                    } else if (tumorClass === 2 && tumorClasses.edema) {
                        isTumor = true;
                        color = TUMOR_COLORS.edema;
                    } else if (tumorClass === 3 && tumorClasses.enhancing) {
                        isTumor = true;
                        color = TUMOR_COLORS.enhancing;
                    }

                    // Add tumor voxels always, brain voxels only if showBrain
                    if (isTumor) {
                        // Position with proper scaling - swap Y and Z for correct orientation
                        const px = (x / dimX - 0.5) * scaleX * 2;
                        const py = (z / dimZ - 0.5) * scaleZ * 2;  // Z becomes Y (up)
                        const pz = (y / dimY - 0.5) * scaleY * 2;  // Y becomes Z (depth)

                        matricesArr.push({ x: px, y: py, z: pz, scale: 1.2 });
                        colorsArr.push(color);
                    } else if (showBrain && isBrain && intensity > 0.2) {
                        const px = (x / dimX - 0.5) * scaleX * 2;
                        const py = (z / dimZ - 0.5) * scaleZ * 2;
                        const pz = (y / dimY - 0.5) * scaleY * 2;

                        // Vary size based on intensity for more organic look
                        const size = 0.6 + intensity * 0.4;
                        matricesArr.push({ x: px, y: py, z: pz, scale: size });

                        // Gray-ish brain color with slight variation
                        const gray = 0.5 + intensity * 0.3;
                        colorsArr.push([gray, gray, gray + 0.05]);
                    }
                }
            }
        }

        return {
            matrices: matricesArr,
            colors: colorsArr,
            count: matricesArr.length
        };
    }, [volumeData, dimensions, selectedModality, showBrain, tumorClasses]);

    // Update instance matrices and colors
    useMemo(() => {
        if (!meshRef.current || count === 0) return;

        const colorArray = new Float32Array(count * 3);

        matrices.forEach((m, i) => {
            dummy.position.set(m.x, m.y, m.z);
            dummy.scale.setScalar(m.scale);
            dummy.updateMatrix();
            meshRef.current.setMatrixAt(i, dummy.matrix);

            const c = colors[i];
            colorArray[i * 3] = c[0];
            colorArray[i * 3 + 1] = c[1];
            colorArray[i * 3 + 2] = c[2];
        });

        meshRef.current.instanceMatrix.needsUpdate = true;
        meshRef.current.geometry.setAttribute(
            'color',
            new THREE.InstancedBufferAttribute(colorArray, 3)
        );
    }, [matrices, colors, count, dummy]);

    if (count === 0) return null;

    return (
        <instancedMesh ref={meshRef} args={[null, null, count]}>
            <sphereGeometry args={[0.8, 6, 6]} />
            <meshLambertMaterial vertexColors transparent opacity={0.9} />
        </instancedMesh>
    );
}

// Auto-rotating wrapper
function Scene({ volumeData, selectedModality, showBrain, tumorClasses, autoRotate }) {
    const groupRef = useRef();

    useFrame(() => {
        if (autoRotate && groupRef.current) {
            groupRef.current.rotation.y += 0.005;
        }
    });

    return (
        <group ref={groupRef}>
            <BrainMesh
                volumeData={volumeData}
                dimensions={volumeData?.dimensions}
                selectedModality={selectedModality}
                showBrain={showBrain}
                tumorClasses={tumorClasses}
            />
        </group>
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
    const [autoRotate, setAutoRotate] = useState(true);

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
                        className={`btn btn-icon ${!showBrain ? 'active' : ''}`}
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
                <span className="selector-label">Tumor:</span>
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
                        <PerspectiveCamera makeDefault position={[0, 30, 80]} fov={45} />
                        <ambientLight intensity={0.4} />
                        <directionalLight position={[50, 50, 50]} intensity={0.8} />
                        <directionalLight position={[-50, -50, -50]} intensity={0.3} />
                        <pointLight position={[0, 50, 0]} intensity={0.5} />

                        <Scene
                            volumeData={volumeData}
                            selectedModality={selectedModality}
                            showBrain={showBrain}
                            tumorClasses={tumorClasses}
                            autoRotate={autoRotate}
                        />

                        <OrbitControls
                            enableDamping
                            dampingFactor={0.05}
                            minDistance={30}
                            maxDistance={150}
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
