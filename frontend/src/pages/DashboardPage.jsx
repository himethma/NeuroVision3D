import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brain, Download, RefreshCw, Eye, MessageSquare, Box } from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import Viewer3D from '../components/Viewer3D';
import SliceViewer from '../components/SliceViewer';
import AnalysisResults from '../components/AnalysisResults';
import ReconstructionPanel from '../components/ReconstructionPanel';
import ProcessingStatus from '../components/ProcessingStatus';
import './DashboardPage.css';

function DashboardPage() {
    const navigate = useNavigate();
    const {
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
        startSegmentation,
        startAnalysis,
        refreshSlices,
        handleReconstructionComplete,
        downloadProject,
        reset,
    } = useSessionContext();

    const [activeTab, setActiveTab] = useState('mri');

    // Redirect to upload if no session
    useEffect(() => {
        if (!sessionId) {
            navigate('/');
        }
    }, [sessionId, navigate]);

    const handleNewScan = () => {
        reset();
        navigate('/');
    };

    const isProcessing = ['uploading', 'segmenting', 'analyzing'].includes(status);

    if (!sessionId) {
        return null; // Will redirect via useEffect
    }

    const showReconstructionPanel = needsReconstruction
        && !['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

    if (showReconstructionPanel) {
        return (
            <ReconstructionPanel
                sessionId={sessionId}
                needsReconstruction={needsReconstruction}
                warnings={uploadWarnings}
                validationDetails={validationDetails}
                segmentationStatus={status}
                segmentationProgress={progress}
                segmentationMessage={message}
                segmentationError={error}
                onReconstructionComplete={handleReconstructionComplete}
            />
        );
    }

    return (
        <div className="dashboard-page">
            <header className="dashboard-header">
                <div className="dashboard-header-left">
                    <Brain className="header-icon" />
                    <span className="header-title">NeuroScout AI</span>
                </div>

                <nav className="dashboard-tabs">
                    <button
                        className={`tab-btn ${activeTab === 'mri' ? 'active' : ''}`}
                        onClick={() => setActiveTab('mri')}
                    >
                        <Eye size={18} />
                        MRI View
                    </button>
                    <button
                        className={`tab-btn ${activeTab === 'analysis' ? 'active' : ''}`}
                        onClick={() => setActiveTab('analysis')}
                    >
                        <MessageSquare size={18} />
                        AI Analysis
                    </button>
                </nav>

                <div className="dashboard-header-right">
                    {['segmentation_complete', 'analysis_complete', 'complete'].includes(status) && (
                        <button className="btn btn-primary" onClick={downloadProject}>
                            <Download size={16} />
                            Save Project
                        </button>
                    )}
                    <button className="btn btn-secondary" onClick={handleNewScan}>
                        <RefreshCw size={16} />
                        New Scan
                    </button>
                </div>
            </header>

            <main className="dashboard-main">
                {activeTab === 'mri' ? (
                    <MRIViewTab
                        sessionId={sessionId}
                        status={status}
                        progress={progress}
                        message={message}
                        error={error}
                        slices={slices}
                        volumeData={volumeData}
                        segmentationStats={segmentationStats}
                        needsReconstruction={needsReconstruction}
                        isProcessing={isProcessing}
                        onSegment={startSegmentation}
                        onRefreshSlices={refreshSlices}
                    />
                ) : (
                    <AIAnalysisTab
                        sessionId={sessionId}
                        status={status}
                        progress={progress}
                        message={message}
                        error={error}
                        analysisResult={analysisResult}
                        needsReconstruction={needsReconstruction}
                        isProcessing={isProcessing}
                        onAnalyze={startAnalysis}
                    />
                )}
            </main>
        </div>
    );
}

function MRIViewTab({
    sessionId,
    status,
    progress,
    message,
    error,
    slices,
    volumeData,
    segmentationStats,
    needsReconstruction,
    isProcessing,
    onSegment,
    onRefreshSlices
}) {
    // Shared state for modality and tumor class visibility
    const [selectedModality, setSelectedModality] = useState('flair');
    const [selectedClasses, setSelectedClasses] = useState({ 1: true, 2: true, 3: true });
    const [availableModalities, setAvailableModalities] = useState(['flair', 't1ce']);

    // Update available modalities when volumeData loads
    useEffect(() => {
        if (volumeData?.available_modalities) {
            setAvailableModalities(volumeData.available_modalities);
        }
    }, [volumeData]);

    // Toggle handlers
    const toggleClass = useCallback((classNum) => {
        setSelectedClasses(prev => ({ ...prev, [classNum]: !prev[classNum] }));
    }, []);

    const showAllClasses = useCallback(() => {
        setSelectedClasses({ 1: true, 2: true, 3: true });
    }, []);

    const hideAllClasses = useCallback(() => {
        setSelectedClasses({ 1: false, 2: false, 3: false });
    }, []);

    // Wrapper for refreshSlices that includes modality and classes
    const handleRefreshSlices = useCallback((indices) => {
        if (onRefreshSlices) {
            onRefreshSlices(indices, selectedModality, selectedClasses);
        }
    }, [onRefreshSlices, selectedModality, selectedClasses]);

    // Refresh slices when modality or classes change
    useEffect(() => {
        if (slices?.slices && onRefreshSlices) {
            const currentIndices = {
                axial: slices.slices.axial?.index,
                coronal: slices.slices.coronal?.index,
                sagittal: slices.slices.sagittal?.index
            };
            onRefreshSlices(currentIndices, selectedModality, selectedClasses);
        }
    }, [selectedModality, selectedClasses]); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div className="mri-view-tab">
            <aside className="mri-sidebar">
                <ProcessingStatus
                    status={status}
                    progress={progress}
                    message={message}
                    error={error}
                    sessionId={sessionId}
                    onSegment={onSegment}
                    disabled={needsReconstruction}
                    showAnalyze={false}
                />

                {segmentationStats && (
                    <div className="card stats-card">
                        <h4 className="stats-title">Segmentation Statistics</h4>
                        <div className="stats-grid">
                            <div className="stat-item">
                                <span className="stat-value">
                                    {segmentationStats.tumor_percentage?.toFixed(2)}%
                                </span>
                                <span className="stat-label">Tumor Volume</span>
                            </div>
                            {segmentationStats.classes && Object.entries(segmentationStats.classes).map(([name, data]) => (
                                name !== 'NOT tumor' && (
                                    <div key={name} className="stat-item">
                                        <span className="stat-value">
                                            {data.percentage?.toFixed(2)}%
                                        </span>
                                        <span className="stat-label">{name}</span>
                                    </div>
                                )
                            ))}
                        </div>
                    </div>
                )}
            </aside>

            <div className="mri-content">
                <div className="viewer-3d-section">
                    <div className="section-header">
                        <Box size={20} />
                        <h3>3D Volumetric Render</h3>
                    </div>
                    <Viewer3D
                        sessionId={sessionId}
                        volumeData={volumeData}
                        selectedModality={selectedModality}
                        setSelectedModality={setSelectedModality}
                        selectedClasses={selectedClasses}
                        toggleClass={toggleClass}
                        showAllClasses={showAllClasses}
                        hideAllClasses={hideAllClasses}
                        availableModalities={availableModalities}
                    />
                </div>

                <div className="orthogonal-section">
                    <div className="section-header">
                        <h3>Orthogonal Views</h3>
                    </div>
                    <SliceViewer
                        slices={slices}
                        onRefresh={handleRefreshSlices}
                        selectedClasses={selectedClasses}
                    />
                </div>
            </div>
        </div>
    );
}


function AIAnalysisTab({
    sessionId,
    status,
    progress,
    message,
    error,
    analysisResult,
    needsReconstruction,
    isProcessing,
    onAnalyze
}) {
    const canAnalyze = ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

    return (
        <div className="analysis-tab">
            {!canAnalyze && !analysisResult ? (
                <div className="analysis-placeholder">
                    <MessageSquare size={48} />
                    <h3>AI Analysis Not Available</h3>
                    <p>Complete segmentation first to enable AI analysis.</p>
                </div>
            ) : (
                <>
                    {!analysisResult && (
                        <div className="analysis-start">
                            <button
                                className="btn btn-primary btn-large"
                                onClick={onAnalyze}
                                disabled={isProcessing || !canAnalyze}
                            >
                                {status === 'analyzing' ? 'Analyzing...' : 'Run AI Analysis'}
                            </button>
                            {status === 'analyzing' && (
                                <div className="analysis-progress">
                                    <div className="progress-bar">
                                        <div
                                            className="progress-bar-fill"
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                    <span>{message}</span>
                                </div>
                            )}
                        </div>
                    )}
                    <AnalysisResults analysis={analysisResult} />
                </>
            )}
        </div>
    );
}

export default DashboardPage;
