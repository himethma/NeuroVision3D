import { useState, useEffect, useRef, useMemo, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Box, RotateCcw, Pause, Play, Loader, ZoomIn, ZoomOut, Camera } from 'lucide-react';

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
    const { camera, invalidate } = useThree();

    // Create 3D textures from volume data
    const { uniforms, textures } = useMemo(() => {
        if (!volumeData) return { uniforms: null, textures: null };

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

        const shaderUniforms = {
            volumeTexture: { value: volTexture },
            maskTexture: { value: mskTexture },
            volumeSize: { value: new THREE.Vector3(width, height, depth) },
            brightness: { value: 0.0 },
            contrast: { value: 1.2 },
            selectedClasses: { value: [false, true, true, true] }
        };

        return {
            uniforms: shaderUniforms,
            textures: { volume: volTexture, mask: mskTexture }
        };
    }, [volumeData, selectedModality]);

    // Cleanup textures on unmount or when textures change
    useEffect(() => {
        return () => {
            textures?.volume?.dispose();
            textures?.mask?.dispose();
        };
    }, [textures]);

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

    // Update class visibility without recreating textures
    useEffect(() => {
        if (uniforms?.selectedClasses) {
            // eslint-disable-next-line react-hooks/immutability
            uniforms.selectedClasses.value = [
                false,
                !!selectedClasses[1],
                !!selectedClasses[2],
                !!selectedClasses[3]
            ];
            invalidate();
        }
    }, [selectedClasses, uniforms, invalidate]);

    if (!uniforms) return null;

    const meshKey = `volume-${selectedModality}`;

    return (
        <mesh ref={meshRef} key={meshKey}>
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
function Controls({ controlsRef }) {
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

const Viewer3D = forwardRef(function Viewer3D({
    sessionId,
    volumeData: segmentationComplete,
    selectedModality,
    setSelectedModality,
    selectedClasses,
    toggleClass,
    showAllClasses,
    hideAllClasses,
    availableModalities = ['flair', 't1ce'],
    darkChrome = false,
    showControls = true,
    showDetailControls = true,
    showHints = true,
    fullHeight = false,
    onStateChange,
    isActive = true
}, ref) {
    const [autoRotate, setAutoRotate] = useState(true);
    const [volumeData, setVolumeData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const controlsRef = useRef();
    const canvasRef = useRef();

    // Fetch volume texture data when segmentation is complete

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

    const toggleAutoRotate = useCallback(() => {
        setAutoRotate(prev => !prev);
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
    const frameloopMode = !isActive ? 'never' : autoRotate ? 'always' : 'demand';

    useEffect(() => {
        onStateChange?.({ autoRotate, hasData, loading, error });
    }, [autoRotate, hasData, loading, error, onStateChange]);

    useImperativeHandle(ref, () => ({
        resetView: handleReset,
        toggleAutoRotate,
        setAutoRotate: (value) => setAutoRotate(Boolean(value)),
        capture: handleCapture,
        isAutoRotating: () => autoRotate,
        hasData: () => hasData
    }), [handleReset, toggleAutoRotate, handleCapture, autoRotate, hasData]);

    return (
        <div className={`flex flex-col gap-3 h-full ${darkChrome ? 'text-white' : 'text-slate-900'}`}>
            {showControls && (
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                        <Box size={18} className={darkChrome ? 'text-blue-200' : 'text-primary'} />
                        <span>3D Brain View</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            className={`h-9 w-9 rounded-lg border ${darkChrome ? 'border-slate-700/60 bg-white/10 text-white hover:bg-white/20' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'} transition-colors flex items-center justify-center shadow-sm`}
                            onClick={toggleAutoRotate}
                            title={autoRotate ? 'Pause rotation' : 'Resume rotation'}
                        >
                            {autoRotate ? <Pause size={16} /> : <Play size={16} />}
                        </button>
                        <button
                            className={`h-9 w-9 rounded-lg border ${darkChrome ? 'border-slate-700/60 bg-white/10 text-white hover:bg-white/20' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'} transition-colors flex items-center justify-center shadow-sm disabled:opacity-40`}
                            onClick={handleCapture}
                            title="Capture view as PNG"
                            disabled={!hasData}
                        >
                            <Camera size={16} />
                        </button>
                        <button
                            className={`h-9 w-9 rounded-lg border ${darkChrome ? 'border-slate-700/60 bg-white/10 text-white hover:bg-white/20' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'} transition-colors flex items-center justify-center shadow-sm`}
                            onClick={handleReset}
                            title="Reset view"
                        >
                            <RotateCcw size={16} />
                        </button>
                    </div>
                </div>
            )}

            {showDetailControls && (
                <>
                    <div className={`flex flex-wrap items-center gap-2 text-xs font-medium ${darkChrome ? 'text-slate-200' : 'text-slate-700'}`}>
                        <span className="uppercase tracking-wide text-[10px] text-slate-500">Modality</span>
                        {availableModalities.map((mod) => (
                            <button
                                key={mod}
                                className={`px-3 py-1 rounded-lg border transition-colors text-sm font-semibold ${selectedModality === mod
                                    ? 'border-primary bg-blue-50 text-primary'
                                    : darkChrome
                                        ? 'border-slate-700/70 text-slate-200 bg-white/5 hover:bg-white/10'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                onClick={() => setSelectedModality(mod)}
                                disabled={loading}
                            >
                                {mod.toUpperCase()}
                            </button>
                        ))}
                    </div>

                    <div className={`flex flex-wrap items-center gap-3 text-xs ${darkChrome ? 'text-slate-200' : 'text-slate-700'}`}>
                        <span className="uppercase tracking-wide text-[10px] text-slate-500">Tumor</span>
                        {[1, 2, 3].map((id) => (
                            <label
                                key={id}
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${selectedClasses[id]
                                    ? 'border-primary/80 bg-blue-50 text-slate-900'
                                    : darkChrome
                                        ? 'border-slate-700 bg-white/5 text-slate-200 hover:bg-white/10'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                    }`}
                            >
                                <input
                                    type="checkbox"
                                    className="h-4 w-4 accent-primary"
                                    checked={selectedClasses[id]}
                                    onChange={() => toggleClass(id)}
                                />
                                <span className={`w-2.5 h-2.5 rounded-full ${id === 1 ? 'bg-red-500' : id === 2 ? 'bg-green-500' : 'bg-yellow-400'}`} />
                                <span>{id === 1 ? 'Necrotic' : id === 2 ? 'Edema' : 'Enhancing'}</span>
                            </label>
                        ))}
                        <button className="text-xs text-slate-500 underline underline-offset-4" onClick={showAllClasses}>Show all</button>
                        <button className="text-xs text-slate-500 underline underline-offset-4" onClick={hideAllClasses}>Hide all</button>
                    </div>
                </>
            )}

            <div className={`relative w-full rounded-xl overflow-hidden ${darkChrome ? 'border border-slate-700/60 bg-gradient-to-br from-slate-900 to-slate-800' : 'border border-slate-200 bg-gradient-to-br from-slate-900 to-slate-800'} ${fullHeight ? 'flex-1 min-h-0' : 'min-h-[360px]'}`}>
                {loading ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-200">
                        <Loader size={48} className="animate-spin" />
                        <p className="text-sm">Loading 3D volume data...</p>
                        <span className="text-xs text-slate-400">This may take a moment</span>
                    </div>
                ) : error ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-200">
                        <Box size={48} />
                        <p>Error loading visualization</p>
                        <span className="text-xs text-slate-400">{error}</span>
                    </div>
                ) : hasData ? (
                    <Canvas
                        camera={{ position: [0, 0, 2], fov: 50 }}
                        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
                        style={{ background: 'linear-gradient(135deg, #0a0a1a 0%, #1a1a2e 100%)' }}
                        onCreated={({ gl }) => { canvasRef.current = gl.domElement; }}
                        frameloop={frameloopMode}
                    >
                        <ambientLight intensity={0.5} />
                        <VolumeRenderer
                            volumeData={volumeData}
                            selectedModality={selectedModality}
                            autoRotate={autoRotate}
                            selectedClasses={selectedClasses}
                        />
                        <Controls controlsRef={controlsRef} />
                    </Canvas>
                ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-200">
                        <Box size={48} />
                        <p>No 3D data available</p>
                        <span className="text-xs text-slate-400">Complete segmentation to view brain in 3D</span>
                    </div>
                )}
            </div>

            {showHints && (
                <div className={`flex items-center justify-between text-xs ${darkChrome ? 'text-slate-300' : 'text-slate-500'}`}>
                    <span>🖱️ Drag to rotate • Scroll to zoom</span>
                    <span>🔄 {autoRotate ? 'Auto-rotating' : 'Manual control'}</span>
                </div>
            )}
        </div>
    );
});

export default Viewer3D;
