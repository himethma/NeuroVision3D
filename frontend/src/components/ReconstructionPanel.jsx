import React, { useState, useEffect } from 'react';
import { AlertTriangle, Zap, SkipForward, BarChart3, FileWarning, Info, X } from 'lucide-react';
import {
    trainNesvor,
    getReconstructionStatus
} from '../services/api';
import './ReconstructionPanel.css';

/**
 * ReconstructionPanel Component
 * Full-screen modal for NeSVoR 3D reconstruction workflow
 * Matches Stitch "Data Validation & NeSVoR Option" design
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
            setMessage('Initializing NeSVoR reconstruction...');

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
    if (status === 'complete') return null;

    // Get series ID from warnings or use default
    const seriesId = validationDetails?.series_id || '8492';

    return (
        <div className="reconstruction-overlay">
            <div className="reconstruction-modal">
                {/* Header */}
                <header className="modal-header">
                    <div className="modal-branding">
                        <Zap className="brand-icon" />
                        <span className="brand-text">MedSeg AI</span>
                    </div>
                </header>

                {/* Alert Banner */}
                <div className="alert-banner">
                    <AlertTriangle className="alert-icon" />
                    <div className="alert-content">
                        <h1>Data Integrity Alert</h1>
                        <p>Integrity Check Failed: Non-continuous Z-axis detected in Series ID {seriesId}.</p>
                    </div>
                </div>

                {/* Main Content */}
                <main className="modal-content">
                    {status === 'idle' && (
                        <>
                            {/* Gap Analysis Report */}
                            <section className="analysis-report">
                                <div className="report-header">
                                    <BarChart3 className="report-icon" />
                                    <div>
                                        <h2>Gap Analysis Report</h2>
                                        <p className="report-subtitle">Automated integrity check results for Series {seriesId}</p>
                                    </div>
                                </div>

                                {validationDetails && (
                                    <div className="metrics-grid">
                                        <div className="metric-card">
                                            <span className="metric-label">Total Coverage</span>
                                            <span className="metric-value">{validationDetails.total_coverage_mm} mm</span>
                                        </div>
                                        <div className="metric-card">
                                            <span className="metric-label">Expected Range</span>
                                            <span className="metric-value">
                                                {validationDetails.expected_coverage_range?.[0]} - {validationDetails.expected_coverage_range?.[1]} mm
                                            </span>
                                        </div>
                                        <div className="metric-card highlight">
                                            <span className="metric-label">Missing Slices</span>
                                            <span className="metric-value">~{validationDetails.missing_slice_count}</span>
                                        </div>
                                        <div className="metric-card">
                                            <span className="metric-label">Slice Spacing</span>
                                            <span className="metric-value">{validationDetails.slice_spacing_mm} mm</span>
                                        </div>
                                        <div className="metric-card highlight">
                                            <span className="metric-label">Estimated Gap</span>
                                            <span className="metric-value">{validationDetails.estimated_gap_mm} mm</span>
                                        </div>
                                    </div>
                                )}

                                {/* Impact Assessment */}
                                <div className="impact-assessment">
                                    <h3>Impact Assessment</h3>
                                    <p>
                                        This data gap occurs in the <strong>ROI_02</strong> region. Standard linear interpolation
                                        may result in structural artifacts. <strong>NeSVoR reconstruction is highly recommended.</strong>
                                    </p>
                                </div>

                                {/* Warnings */}
                                {warnings.length > 0 && (
                                    <div className="warnings-section">
                                        <div className="warning-header">
                                            <FileWarning size={18} />
                                            <span>Conversion Warnings</span>
                                        </div>
                                        <ul className="warnings-list">
                                            {warnings.map((warning, idx) => (
                                                <li key={idx}>{warning}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </section>

                            {/* Action Buttons */}
                            <div className="action-buttons">
                                <button
                                    className="btn-reconstruct"
                                    onClick={handleStartTraining}
                                >
                                    <Zap size={20} />
                                    Reconstruct with NeSVoR
                                </button>
                                <button
                                    className="btn-skip"
                                    onClick={handleSkip}
                                >
                                    <SkipForward size={20} />
                                    Skip to Segmentation
                                </button>
                            </div>
                        </>
                    )}

                    {status === 'training' && (
                        <div className="training-progress">
                            <div className="progress-visual">
                                <div className="progress-ring">
                                    <svg viewBox="0 0 100 100">
                                        <circle
                                            className="progress-bg"
                                            cx="50" cy="50" r="45"
                                            strokeWidth="8"
                                            fill="none"
                                        />
                                        <circle
                                            className="progress-fill"
                                            cx="50" cy="50" r="45"
                                            strokeWidth="8"
                                            fill="none"
                                            strokeDasharray={`${progress * 2.83} 283`}
                                            transform="rotate(-90 50 50)"
                                        />
                                    </svg>
                                    <div className="progress-text">
                                        <span className="progress-value">{progress}%</span>
                                    </div>
                                </div>
                            </div>
                            <h3>NeSVoR Reconstruction in Progress</h3>
                            <p className="progress-message">{message}</p>
                            <div className="progress-bar-container">
                                <div className="progress-bar">
                                    <div
                                        className="progress-bar-fill"
                                        style={{ width: `${progress}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {status === 'error' && (
                        <div className="error-state">
                            <AlertTriangle className="error-icon" />
                            <h3>Reconstruction Failed</h3>
                            <p>{message}</p>
                            <div className="error-actions">
                                <button
                                    className="btn-reconstruct"
                                    onClick={handleStartTraining}
                                >
                                    Try Again
                                </button>
                                <button
                                    className="btn-skip"
                                    onClick={handleSkip}
                                >
                                    Skip to Segmentation
                                </button>
                            </div>
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
};

export default ReconstructionPanel;
