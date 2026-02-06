import React, { useState, useEffect } from 'react';
import {
    trainNesvor,
    getReconstructionStatus
} from '../services/api';
import './ReconstructionPanel.css';

/**
 * ReconstructionPanel Component
 * Handles NeSVoR 3D reconstruction workflow when missing slices are detected
 */
const ReconstructionPanel = ({
    sessionId,
    needsReconstruction,
    warnings = [],
    validationDetails = null,
    onReconstructionComplete
}) => {
    const [status, setStatus] = useState('idle'); // idle, training, complete, error
    const [progress, setProgress] = useState(0);
    const [message, setMessage] = useState('');
    const [showPanel, setShowPanel] = useState(needsReconstruction);

    // Poll for reconstruction status
    useEffect(() => {
        if (status !== 'training') return;

        const pollStatus = async () => {
            try {
                const response = await getReconstructionStatus(sessionId);
                const data = response.data;

                setProgress(data.progress || 0);
                setMessage(data.message || '');

                if (data.reconstruction_status === 'complete') {
                    setStatus('complete');
                    if (onReconstructionComplete) {
                        onReconstructionComplete(data);
                    }
                } else if (data.reconstruction_status === 'error') {
                    setStatus('error');
                }
            } catch (error) {
                console.error('Failed to get reconstruction status:', error);
            }
        };

        const interval = setInterval(pollStatus, 2000);
        return () => clearInterval(interval);
    }, [status, sessionId, onReconstructionComplete]);

    const handleStartTraining = async () => {
        try {
            setStatus('training');
            setProgress(0);
            setMessage('Starting NeSVoR reconstruction...');

            await trainNesvor(sessionId);
        } catch (error) {
            setStatus('error');
            setMessage(`Failed to start reconstruction: ${error.message}`);
        }
    };

    const handleSkip = () => {
        setShowPanel(false);
        if (onReconstructionComplete) {
            onReconstructionComplete({ skipped: true });
        }
    };

    if (!showPanel && !needsReconstruction) return null;

    return (
        <div className="reconstruction-panel">
            <div className="reconstruction-header">
                <h3>⚠️ Missing Slices Detected</h3>
                <p>
                    The uploaded DICOM data may have missing or irregular slices.
                    NeSVoR 3D reconstruction can help restore the volume quality.
                </p>
            </div>

            {/* Structured Validation Info Grid */}
            {validationDetails && (
                <div className="slice-info-section">
                    <h4>📊 Slice Analysis</h4>
                    <div className="slice-info-grid">
                        <div className="slice-info-item">
                            <span className="slice-info-label">Total Coverage</span>
                            <span className="slice-info-value">{validationDetails.total_coverage_mm} mm</span>
                        </div>
                        <div className="slice-info-item">
                            <span className="slice-info-label">Expected Range</span>
                            <span className="slice-info-value">
                                {validationDetails.expected_coverage_range?.[0]} - {validationDetails.expected_coverage_range?.[1]} mm
                            </span>
                        </div>
                        <div className="slice-info-item highlight">
                            <span className="slice-info-label">Missing Slices</span>
                            <span className="slice-info-value">~{validationDetails.missing_slice_count} slices</span>
                        </div>
                        <div className="slice-info-item">
                            <span className="slice-info-label">Slice Spacing</span>
                            <span className="slice-info-value">{validationDetails.slice_spacing_mm} mm</span>
                        </div>
                        <div className="slice-info-item highlight">
                            <span className="slice-info-label">Estimated Gap</span>
                            <span className="slice-info-value">{validationDetails.estimated_gap_mm} mm</span>
                        </div>
                    </div>
                </div>
            )}

            {warnings.length > 0 && (
                <div className="reconstruction-warnings">
                    <h4>Conversion Warnings:</h4>
                    <ul>
                        {warnings.map((warning, idx) => (
                            <li key={idx}>{warning}</li>
                        ))}
                    </ul>
                </div>
            )}

            {status === 'idle' && (
                <div className="reconstruction-options">
                    <div className="option-section">
                        <h4>Train NeSVoR Model</h4>
                        <p>Train a NeSVoR model to reconstruct the missing slices for this patient's data.</p>
                        <button
                            className="btn-primary"
                            onClick={handleStartTraining}
                        >
                            Train Model
                        </button>
                    </div>

                    <div className="option-section skip-section">
                        <h4>Continue Without Reconstruction</h4>
                        <p>Skip reconstruction. This may affect segmentation quality.</p>
                        <button
                            className="btn-warning"
                            onClick={handleSkip}
                        >
                            Skip Reconstruction
                        </button>
                    </div>
                </div>
            )}

            {status === 'training' && (
                <div className="reconstruction-progress">
                    <h4>Reconstruction in Progress</h4>
                    <div className="progress-bar">
                        <div
                            className="progress-fill"
                            style={{ width: `${progress}%` }}
                        />
                    </div>
                    <p className="progress-text">{progress}% - {message}</p>
                </div>
            )}

            {status === 'complete' && (
                <div className="reconstruction-complete">
                    <h4>✅ Reconstruction Complete</h4>
                    <p>The volume has been reconstructed and modalities registered.</p>
                </div>
            )}

            {status === 'error' && (
                <div className="reconstruction-error">
                    <h4>❌ Reconstruction Failed</h4>
                    <p>{message}</p>
                    <button
                        className="btn-secondary"
                        onClick={() => setStatus('idle')}
                    >
                        Try Again
                    </button>
                </div>
            )}
        </div>
    );
};

export default ReconstructionPanel;

