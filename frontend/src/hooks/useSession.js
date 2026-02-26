import { useState, useCallback, useRef, useEffect } from 'react';
import {
    uploadNifti,
    uploadDicom,
    runSegmentation,
    getSegmentationStatus,
    getSegmentationResult,
    runAnalysis,
    getAnalysisResult,
    getOrthogonalSlices,
    getVolumeData,
    saveProject,
    loadProject,
} from '../services/api';
import { DEFAULT_LLM_SETTINGS, LOCALSTORAGE_KEY } from '../config/llmProviders';
import { useToast } from '../context/ToastContext';

const LLM_ERROR_MESSAGES = {
    auth_error: 'AI Analysis: Invalid or missing API key. Check your settings.',
    rate_limit: 'AI Analysis: Rate limit exceeded. Please try again shortly.',
    api_error: 'AI Analysis: The LLM service returned an error.',
    parse_error: 'AI Analysis: Received an unexpected response from the AI model.',
    network_error: 'AI Analysis: Could not connect to the AI service.',
    config_error: 'AI Analysis: LLM API key is not configured.',
    unknown: 'AI Analysis encountered an error. Radiomics results are still available.',
};

export function useSession() {
    const [sessionId, setSessionId] = useState(null);
    const [status, setStatus] = useState('idle'); // idle, uploading, processing, segmenting, analyzing, complete, error
    const [progress, setProgress] = useState(0);
    const [message, setMessage] = useState('');
    const [error, setError] = useState(null);
    const [segmentationStats, setSegmentationStats] = useState(null);
    const [analysisResult, setAnalysisResult] = useState(null);
    const [slices, setSlices] = useState(null);
    const [volumeData, setVolumeData] = useState(null);

    // NeSVoR reconstruction state
    const [needsReconstruction, setNeedsReconstruction] = useState(false);
    const [uploadWarnings, setUploadWarnings] = useState([]);
    const [validationDetails, setValidationDetails] = useState(null);
    const [reconstructionComplete, setReconstructionComplete] = useState(false);
    const [reconstructionUsed, setReconstructionUsed] = useState(false);

    const { addToast } = useToast();

    // LLM settings state (persisted in localStorage)
    const [llmSettings, setLlmSettings] = useState(() => {
        try {
            const stored = localStorage.getItem(LOCALSTORAGE_KEY);
            if (stored) {
                const parsed = JSON.parse(stored);
                return { ...DEFAULT_LLM_SETTINGS, ...parsed };
            }
        } catch (e) {
            console.warn('Failed to load LLM settings from localStorage:', e);
        }
        return { ...DEFAULT_LLM_SETTINGS };
    });

    const updateLlmSettings = useCallback((newSettings) => {
        setLlmSettings(newSettings);
        try {
            localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(newSettings));
        } catch (e) {
            console.warn('Failed to save LLM settings to localStorage:', e);
        }
    }, []);

    const pollingRef = useRef(null);

    const reset = useCallback(() => {
        setSessionId(null);
        setStatus('idle');
        setProgress(0);
        setMessage('');
        setError(null);
        setSegmentationStats(null);
        setAnalysisResult(null);
        setSlices(null);
        setVolumeData(null);
        setNeedsReconstruction(false);
        setUploadWarnings([]);
        setValidationDetails(null);
        setReconstructionComplete(false);
        setReconstructionUsed(false);
        if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
        }
    }, []);

    const pollStatus = useCallback((sid, targetStatus, onComplete, onError) => {
        const checkStatus = async () => {
            try {
                const response = await getSegmentationStatus(sid);
                const data = response.data;

                setMessage(data.message || '');
                setProgress(data.progress || 0);

                if (data.status === targetStatus) {
                    if (pollingRef.current) {
                        clearInterval(pollingRef.current);
                        pollingRef.current = null;
                    }
                    onComplete && onComplete(data);
                } else if (data.status === 'error') {
                    if (pollingRef.current) {
                        clearInterval(pollingRef.current);
                        pollingRef.current = null;
                    }
                    setStatus('error');
                    setError(data.message);
                    onError && onError(data);
                }
            } catch (err) {
                console.error('Polling error:', err);
            }
        };

        pollingRef.current = setInterval(checkStatus, 1000);
        checkStatus();
    }, []);

    const uploadFiles = useCallback(async (files, type = 'nifti') => {
        try {
            setStatus('uploading');
            setProgress(10);
            setMessage('Uploading files...');
            setError(null);

            let response;
            if (type === 'nifti' && files.flair && files.t1ce) {
                response = await uploadNifti(files.flair, files.t1ce, files.t2 || null, files.t1 || null);
            } else if (type === 'dicom') {
                response = await uploadDicom(files);
            } else {
                throw new Error('Invalid file type');
            }

            const sid = response.data.session_id;
            setSessionId(sid);
            setProgress(30);
            setMessage('Files uploaded successfully');

            // Check if reconstruction is needed (missing/low slice count)
            const needsRecon = response.data.needs_reconstruction || response.data.missing_slices_detected || false;
            const warnings = response.data.warnings || [];
            const valDetails = response.data.validation_details || null;

            setNeedsReconstruction(needsRecon);
            setUploadWarnings(warnings);
            setValidationDetails(valDetails);
            setReconstructionComplete(false);
            setReconstructionUsed(false);
            setStatus('ready');

            return { sessionId: sid, needsReconstruction: needsRecon, warnings };
        } catch (err) {
            setStatus('error');
            setError(err.response?.data?.detail || err.message);
            throw err;
        }
    }, []);

    const startSegmentation = useCallback(async (overrideSessionId = null) => {
        const sid = typeof overrideSessionId === 'string' ? overrideSessionId : sessionId;
        if (!sid) {
            setError('No session available');
            return { ok: false, error: 'No session available' };
        }

        try {
            setStatus('segmenting');
            setProgress(35);
            setMessage('Starting segmentation...');

            await runSegmentation(sid);

            return await new Promise((resolve) => {
                pollStatus(
                    sid,
                    'segmentation_complete',
                    async (data) => {
                        setStatus('segmentation_complete');
                        setProgress(70);

                        // Fetch slices and volume data after segmentation
                        try {
                            const [slicesResponse, volumeResponse, resultResponse] = await Promise.all([
                                getOrthogonalSlices(sid),
                                getVolumeData(sid),
                                getSegmentationResult(sid)
                            ]);
                            setSlices(slicesResponse.data);
                            setVolumeData(volumeResponse.data);
                            setSegmentationStats(resultResponse.data?.segmentation_stats || null);
                        } catch (err) {
                            console.error('Failed to fetch visualization data:', err);
                        }

                        setNeedsReconstruction(false);
                        resolve({ ok: true, data });
                    },
                    (data) => {
                        const errorMessage = data?.message || 'Segmentation failed';
                        setError(errorMessage);
                        resolve({ ok: false, error: errorMessage });
                    }
                );
            });
        } catch (err) {
            const errorMessage = err.response?.data?.detail || err.message;
            setStatus('error');
            setError(errorMessage);
            return { ok: false, error: errorMessage };
        }
    }, [sessionId, pollStatus]);

    const startAnalysis = useCallback(async () => {
        const sid = sessionId;
        if (!sid) {
            setError('No session available');
            return;
        }

        try {
            setStatus('analyzing');
            setProgress(75);
            setMessage('Starting radiomics analysis...');

            await runAnalysis(sid, llmSettings);

            pollStatus(sid, 'analysis_complete', async () => {
                try {
                    const resultResponse = await getAnalysisResult(sid);
                    const analysis = resultResponse.data.analysis;
                    setAnalysisResult(analysis);
                    setStatus('complete');
                    setProgress(100);
                    setMessage('Analysis complete!');

                    // Check if LLM analysis failed (radiomics succeeded but LLM didn't)
                    const llmAnalysis = analysis?.llm_analysis;
                    if (llmAnalysis?.error) {
                        const errorType = llmAnalysis.error_type || 'unknown';
                        const toastMessage = LLM_ERROR_MESSAGES[errorType] || LLM_ERROR_MESSAGES.unknown;
                        addToast(toastMessage, 'warning', 8000);
                    }
                } catch (err) {
                    console.error('Failed to fetch analysis:', err);
                    setError('Failed to fetch analysis result');
                }
            });
        } catch (err) {
            setStatus('error');
            setError(err.response?.data?.detail || err.message);
        }
    }, [sessionId, pollStatus, llmSettings, addToast]);

    const refreshSlices = useCallback(async (sliceIndices, modality = 'flair', selectedClasses = null) => {
        if (!sessionId) return;

        try {
            const response = await getOrthogonalSlices(sessionId, sliceIndices, modality, selectedClasses);
            setSlices(response.data);
        } catch (err) {
            console.error('Failed to refresh slices:', err);
        }
    }, [sessionId]);


    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (pollingRef.current) {
                clearInterval(pollingRef.current);
            }
        };
    }, []);

    const handleReconstructionComplete = useCallback((result) => {
        setReconstructionComplete(true);
        setReconstructionUsed(!!(result && !result.skipped));
        if (result && !result.skipped) {
            setMessage('Reconstruction complete. Starting segmentation...');
        } else {
            setMessage('Reconstruction skipped. Starting segmentation...');
        }
        if (status === 'segmenting' || status === 'segmentation_complete') {
            return;
        }
        startSegmentation(sessionId);
    }, [sessionId, startSegmentation, status]);

    // Download project as .nvis file
    const downloadProject = useCallback(async () => {
        if (!sessionId) {
            setError('No session available');
            return;
        }

        try {
            setMessage('Saving project...');
            const response = await saveProject(sessionId);

            // Create download link
            const blob = new Blob([response.data], { type: 'application/octet-stream' });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `neurovision_project_${sessionId.slice(0, 8)}.nvis`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);

            setMessage('Project saved successfully');
        } catch (err) {
            setError(err.response?.data?.detail || 'Failed to save project');
        }
    }, [sessionId]);

    // Load project from .nvis file
    const loadFromProject = useCallback(async (file) => {
        try {
            setStatus('uploading');
            setProgress(10);
            setMessage('Loading project...');
            setError(null);

            const response = await loadProject(file);
            const data = response.data;

            setSessionId(data.session_id);
            setProgress(50);
            setMessage('Project loaded successfully');

            // Set status based on what's in the loaded project
            if (data.has_analysis) {
                setStatus('complete');
                setProgress(100);
            } else if (data.has_segmentation) {
                setStatus('segmentation_complete');
                setProgress(70);
            } else {
                setStatus('ready');
                setProgress(30);
            }

            const loadedReconstructionUsed = !!data.reconstruction_used;

            setNeedsReconstruction(false);
            setUploadWarnings([]);
            setValidationDetails(null);
            setReconstructionComplete(loadedReconstructionUsed);
            setReconstructionUsed(loadedReconstructionUsed);

            // Fetch visualization data if segmentation is complete
            if (data.has_segmentation) {
                try {
                    const [slicesResponse, volumeResponse, resultResponse] = await Promise.all([
                        getOrthogonalSlices(data.session_id),
                        getVolumeData(data.session_id),
                        getSegmentationResult(data.session_id)
                    ]);
                    setSlices(slicesResponse.data);
                    setVolumeData(volumeResponse.data);
                    setSegmentationStats(resultResponse.data?.segmentation_stats || null);
                } catch (err) {
                    console.error('Failed to fetch visualization data:', err);
                }
            }

            // Fetch analysis if available
            if (data.has_analysis) {
                try {
                    const resultResponse = await getAnalysisResult(data.session_id);
                    setAnalysisResult(resultResponse.data.analysis);
                } catch (err) {
                    console.error('Failed to fetch analysis:', err);
                }
            }

            return data;
        } catch (err) {
            setStatus('error');
            setError(err.response?.data?.detail || 'Failed to load project');
            throw err;
        }
    }, []);

    return {
        sessionId,
        status,
        progress,
        message,
        error,
        segmentationStats,
        analysisResult,
        slices,
        volumeData,
        needsReconstruction,
        uploadWarnings,
        validationDetails,
        reconstructionComplete,
        reconstructionUsed,
        llmSettings,
        updateLlmSettings,
        uploadFiles,
        startSegmentation,
        startAnalysis,
        refreshSlices,
        handleReconstructionComplete,
        downloadProject,
        loadFromProject,
        reset,
    };
}
