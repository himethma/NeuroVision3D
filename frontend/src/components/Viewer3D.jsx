import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Box, RotateCcw, Pause, Play, Loader, ZoomIn, ZoomOut, Camera } from 'lucide-react';
import './Viewer3D.css';

// API base URL
const API_BASE = 'http://localhost:8000';

// Vertex shader for MIP rendering
const vertexShader = `
varying vec3 vOrigin;
varying vec3 vDirection;

void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vOrigin = vec3(inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vDirection = position - vOrigin;
    gl_Position = projectionMatrix * mvPosition;
}
`;

// Fragment shader for Maximum Intensity Projection
const fragmentShader = `
precision highp float;
precision highp sampler3D;

uniform sampler3D volumeTexture;
uniform sampler3D maskTexture;
uniform vec3 volumeSize;
uniform float brightness;
uniform float contrast;
uniform bool selectedClasses[4]; // Index 0 unused, 1-3 for tumor classes

varying vec3 vOrigin;
varying vec3 vDirection;

// Tumor colors (RGB normalized)
const vec3 necroticColor = vec3(1.0, 0.0, 0.0);    // Red
const vec3 edemaColor = vec3(0.0, 1.0, 0.0);       // Green
const vec3 enhancingColor = vec3(1.0, 1.0, 0.0);   // Yellow

vec2 intersectBox(vec3 orig, vec3 dir) {
    const vec3 boxMin = vec3(-0.5);
    const vec3 boxMax = vec3(0.5);
    vec3 invDir = 1.0 / dir;
    vec3 tMin = (boxMin - orig) * invDir;
    vec3 tMax = (boxMax - orig) * invDir;
    vec3 t1 = min(tMin, tMax);
    vec3 t2 = max(tMin, tMax);
    float tNear = max(max(t1.x, t1.y), t1.z);
    float tFar = min(min(t2.x, t2.y), t2.z);
    return vec2(tNear, tFar);
}

void main() {
    vec3 rayDir = normalize(vDirection);
    vec2 bounds = intersectBox(vOrigin, rayDir);
    
    if (bounds.x > bounds.y) {
        discard;
    }
    
    bounds.x = max(bounds.x, 0.0);
    
    // Ray marching parameters
    float stepSize = 1.0 / 256.0;
    float maxIntensity = 0.0;
    vec3 maxColor = vec3(0.0);
    float tumorIntensity = 0.0;
    vec3 tumorColor = vec3(0.0);
    
    // Ray march through volume
    for (float t = bounds.x; t < bounds.y; t += stepSize) {
        vec3 pos = vOrigin + rayDir * t;
        vec3 texCoord = pos + 0.5; // Convert from [-0.5, 0.5] to [0, 1]
        
        // Sample intensity from volume texture
        float intensity = texture(volumeTexture, texCoord).r;
        
        // Sample mask value
        float maskValue = texture(maskTexture, texCoord).r * 255.0;
        
        // Check for tumor regions - these get priority in MIP
        // Only render if the corresponding class is selected
        if (maskValue > 0.5 && maskValue < 1.5 && selectedClasses[1]) {
            // Necrotic/Core (mask = 1)
            if (intensity > tumorIntensity * 0.5 || tumorIntensity == 0.0) {
                tumorIntensity = max(tumorIntensity, intensity);
                tumorColor = necroticColor;
            }
        } else if (maskValue > 1.5 && maskValue < 2.5 && selectedClasses[2]) {
            // Edema (mask = 2)
            if (intensity > tumorIntensity * 0.3 || tumorIntensity == 0.0) {
                tumorIntensity = max(tumorIntensity, intensity);
                tumorColor = edemaColor;
            }
        } else if (maskValue > 2.5 && maskValue < 3.5 && selectedClasses[3]) {
            // Enhancing (mask = 3)
            if (intensity > tumorIntensity * 0.5 || tumorIntensity == 0.0) {
                tumorIntensity = max(tumorIntensity, intensity);
                tumorColor = enhancingColor;
            }
        }
        
        // Track maximum intensity for brain tissue
        if (intensity > maxIntensity) {
            maxIntensity = intensity;
            maxColor = vec3(intensity); // Grayscale for brain
        }
    }
    
    // Blend tumor color with brain tissue
    vec3 finalColor;
    float alpha = 1.0;
    
    if (tumorIntensity > 0.05) {
        // Show tumor with full saturation, blended with intensity
        float tumorAlpha = clamp(tumorIntensity * 2.0, 0.5, 1.0);
        finalColor = mix(maxColor, tumorColor, tumorAlpha);
    } else {
        finalColor = maxColor;
    }
    
    // Apply brightness and contrast
    finalColor = (finalColor - 0.5) * contrast + 0.5 + brightness;
    finalColor = clamp(finalColor, 0.0, 1.0);
    
    // Discard very dark pixels for cleaner look
    if (maxIntensity < 0.05 && tumorIntensity < 0.05) {
        discard;
    }
    
    gl_FragColor = vec4(finalColor, alpha);
}
`;

// Volume rendering component
function VolumeRenderer({ volumeData, selectedModality, autoRotate, selectedClasses }) {
    const meshRef = useRef();
    const { camera } = useThree();
    const texturesRef = useRef({ volume: null, mask: null });

    // Create 3D textures from volume data
    const { volumeTexture, maskTexture, uniforms } = useMemo(() => {
        if (!volumeData) return { volumeTexture: null, maskTexture: null, uniforms: null };

        // Dispose of old textures
        if (texturesRef.current.volume) {
            texturesRef.current.volume.dispose();
        }
        if (texturesRef.current.mask) {
            texturesRef.current.mask.dispose();
        }

        const [width, height, depth] = volumeData.dimensions;

        // Decode base64 data based on selected modality
        let modalityData;
        switch (selectedModality) {
            case 'flair':
                modalityData = volumeData.flair_data;
                break;
            case 't1ce':
                modalityData = volumeData.t1ce_data;
                break;
            case 't2':
                modalityData = volumeData.t2_data || volumeData.flair_data;
                break;
            case 't1':
                modalityData = volumeData.t1_data || volumeData.flair_data;
                break;
            default:
                modalityData = volumeData.flair_data;
        }

        const volumeBytes = Uint8Array.from(atob(modalityData), c => c.charCodeAt(0));
        const maskBytes = Uint8Array.from(atob(volumeData.mask_data), c => c.charCodeAt(0));

        // Create 3D texture for volume
        const volTexture = new THREE.Data3DTexture(volumeBytes, width, height, depth);
        volTexture.format = THREE.RedFormat;
        volTexture.type = THREE.UnsignedByteType;
        volTexture.minFilter = THREE.LinearFilter;
        volTexture.magFilter = THREE.LinearFilter;
        volTexture.wrapS = THREE.ClampToEdgeWrapping;
        volTexture.wrapT = THREE.ClampToEdgeWrapping;
        volTexture.wrapR = THREE.ClampToEdgeWrapping;
        volTexture.needsUpdate = true;

        // Create 3D texture for mask
        const mskTexture = new THREE.Data3DTexture(maskBytes, width, height, depth);
        mskTexture.format = THREE.RedFormat;
        mskTexture.type = THREE.UnsignedByteType;
        mskTexture.minFilter = THREE.NearestFilter;
        mskTexture.magFilter = THREE.NearestFilter;
        mskTexture.wrapS = THREE.ClampToEdgeWrapping;
        mskTexture.wrapT = THREE.ClampToEdgeWrapping;
        mskTexture.wrapR = THREE.ClampToEdgeWrapping;
        mskTexture.needsUpdate = true;

        // Store references for cleanup
        texturesRef.current.volume = volTexture;
        texturesRef.current.mask = mskTexture;

        const shaderUniforms = {
            volumeTexture: { value: volTexture },
            maskTexture: { value: mskTexture },
            volumeSize: { value: new THREE.Vector3(width, height, depth) },
            brightness: { value: 0.0 },
            contrast: { value: 1.2 },
            selectedClasses: { value: [false, true, true, true] } // Default all enabled
        };

        return {
            volumeTexture: volTexture,
            maskTexture: mskTexture,
            uniforms: shaderUniforms
        };
    }, [volumeData, selectedModality]);

    // Cleanup textures on unmount
    useEffect(() => {
        return () => {
            if (texturesRef.current.volume) {
                texturesRef.current.volume.dispose();
            }
            if (texturesRef.current.mask) {
                texturesRef.current.mask.dispose();
            }
        };
    }, []);

    // Auto-rotation animation
    useFrame((state, delta) => {
        if (meshRef.current && autoRotate) {
            meshRef.current.rotation.y += delta * 0.5;
        }
    });

    // Set initial camera position
    useEffect(() => {
        camera.position.set(0, 0, 2);
        camera.lookAt(0, 0, 0);
    }, [camera]);

    // Update selectedClasses uniform when state changes
    useEffect(() => {
        if (uniforms && uniforms.selectedClasses) {
            uniforms.selectedClasses.value = [
                false,  // Index 0 unused
                selectedClasses[1],
                selectedClasses[2],
                selectedClasses[3]
            ];
        }
    }, [selectedClasses, uniforms]);

    if (!uniforms) return null;

    return (
        <mesh ref={meshRef} key={`volume-${selectedModality}`}>
            <boxGeometry args={[1, 1, 1]} />
            <shaderMaterial
                vertexShader={vertexShader}
                fragmentShader={fragmentShader}
                uniforms={uniforms}
                side={THREE.BackSide}
                transparent={true}
            />
        </mesh>
    );
}

// Controls component to handle orbit controls
function Controls({ autoRotate, controlsRef }) {
    return (
        <OrbitControls
            ref={controlsRef}
            enablePan={false}
            enableZoom={true}
            minDistance={1}
            maxDistance={4}
            autoRotate={false} // We handle rotation manually for consistency
        />
    );
}

export default function Viewer3D({ sessionId, volumeData: segmentationComplete }) {
    const [selectedModality, setSelectedModality] = useState('flair');
    const [autoRotate, setAutoRotate] = useState(true);
    const [volumeData, setVolumeData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [selectedClasses, setSelectedClasses] = useState({ 1: true, 2: true, 3: true });
    const controlsRef = useRef();
    const canvasRef = useRef();

    // Toggle handlers for tumor class visibility
    const toggleClass = useCallback((classNum) => {
        setSelectedClasses(prev => ({ ...prev, [classNum]: !prev[classNum] }));
    }, []);

    const showAllClasses = useCallback(() => {
        setSelectedClasses({ 1: true, 2: true, 3: true });
    }, []);

    const hideAllClasses = useCallback(() => {
        setSelectedClasses({ 1: false, 2: false, 3: false });
    }, []);

    // Fetch volume texture data when segmentation is complete
    useEffect(() => {
        if (!sessionId || !segmentationComplete?.dimensions) return;

        const fetchVolumeData = async () => {
            setLoading(true);
            setError(null);
            try {
                const response = await fetch(
                    `${API_BASE}/api/visualize/${sessionId}/volume-texture?size=128`
                );
                if (!response.ok) {
                    throw new Error('Failed to load 3D visualization data');
                }
                const data = await response.json();
                setVolumeData(data);
            } catch (err) {
                setError(err.message);
                setVolumeData(null);
            } finally {
                setLoading(false);
            }
        };

        fetchVolumeData();
    }, [sessionId, segmentationComplete]);

    const handleReset = useCallback(() => {
        if (controlsRef.current) {
            controlsRef.current.reset();
        }
        setAutoRotate(true);
    }, []);

    const handleCapture = useCallback(() => {
        if (!canvasRef.current) return;

        // Get the canvas element from the Three.js gl context
        const canvas = canvasRef.current;
        const dataUrl = canvas.toDataURL('image/png');

        // Create download link
        const link = document.createElement('a');
        link.download = `neurovision-3d-capture-${Date.now()}.png`;
        link.href = dataUrl;
        link.click();
    }, []);

    const hasData = volumeData !== null;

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
                        className="btn btn-icon"
                        onClick={handleCapture}
                        title="Capture view as PNG"
                        disabled={!hasData}
                    >
                        <Camera size={18} />
                    </button>
                    <button
                        className="btn btn-icon"
                        onClick={handleReset}
                        title="Reset view"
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
                    {volumeData?.available_modalities?.includes('t2') && (
                        <button
                            className={`modality-btn ${selectedModality === 't2' ? 'active' : ''}`}
                            onClick={() => setSelectedModality('t2')}
                            disabled={loading}
                        >
                            T2
                        </button>
                    )}
                    {volumeData?.available_modalities?.includes('t1') && (
                        <button
                            className={`modality-btn ${selectedModality === 't1' ? 'active' : ''}`}
                            onClick={() => setSelectedModality('t1')}
                            disabled={loading}
                        >
                            T1
                        </button>
                    )}
                </div>
            </div>

            {/* Tumor Class Toggles */}
            <div className="class-toggles">
                <span className="selector-label">Tumor:</span>
                <div className="toggle-buttons">
                    <label className={`toggle-item ${selectedClasses[1] ? 'active' : ''}`}>
                        <input
                            type="checkbox"
                            checked={selectedClasses[1]}
                            onChange={() => toggleClass(1)}
                        />
                        <span className="toggle-color necrotic"></span>
                        <span>Necrotic</span>
                    </label>
                    <label className={`toggle-item ${selectedClasses[2] ? 'active' : ''}`}>
                        <input
                            type="checkbox"
                            checked={selectedClasses[2]}
                            onChange={() => toggleClass(2)}
                        />
                        <span className="toggle-color edema"></span>
                        <span>Edema</span>
                    </label>
                    <label className={`toggle-item ${selectedClasses[3] ? 'active' : ''}`}>
                        <input
                            type="checkbox"
                            checked={selectedClasses[3]}
                            onChange={() => toggleClass(3)}
                        />
                        <span className="toggle-color enhancing"></span>
                        <span>Enhancing</span>
                    </label>
                </div>
                <div className="toggle-actions">
                    <button className="toggle-action-btn" onClick={showAllClasses}>Show All</button>
                    <button className="toggle-action-btn" onClick={hideAllClasses}>Hide All</button>
                </div>
            </div>

            {/* Three.js Canvas */}
            <div className="canvas-container threejs-container">
                {loading ? (
                    <div className="loading-state">
                        <Loader size={48} className="spin" />
                        <p>Loading 3D volume data...</p>
                        <span className="text-muted">This may take a moment</span>
                    </div>
                ) : error ? (
                    <div className="error-state">
                        <Box size={48} />
                        <p>Error loading visualization</p>
                        <span className="text-muted">{error}</span>
                    </div>
                ) : hasData ? (
                    <Canvas
                        camera={{ position: [0, 0, 2], fov: 50 }}
                        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
                        style={{ background: 'linear-gradient(135deg, #0a0a1a 0%, #1a1a2e 100%)' }}
                        onCreated={({ gl }) => { canvasRef.current = gl.domElement; }}
                    >
                        <ambientLight intensity={0.5} />
                        <VolumeRenderer
                            volumeData={volumeData}
                            selectedModality={selectedModality}
                            autoRotate={autoRotate}
                            selectedClasses={selectedClasses}
                        />
                        <Controls autoRotate={autoRotate} controlsRef={controlsRef} />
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
                <span>🖱️ Drag to rotate • Scroll to zoom</span>
                <span>🔄 {autoRotate ? 'Auto-rotating' : 'Manual control'}</span>
            </div>
        </div>
    );
}
