import { useState, useRef } from 'react';
import { Brain, Github, RefreshCw, Download, Upload, FolderOpen } from 'lucide-react';
import { useSession } from './hooks/useSession';
import FileUpload from './components/FileUpload';
import ProcessingStatus from './components/ProcessingStatus';
import SliceViewer from './components/SliceViewer';
import Viewer3D from './components/Viewer3D';
import AnalysisResults from './components/AnalysisResults';
import ReconstructionPanel from './components/ReconstructionPanel';
import './App.css';

function App() {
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
    uploadFiles,
    startSegmentation,
    startAnalysis,
    refreshSlices,
    handleReconstructionComplete,
    downloadProject,
    loadFromProject,
    reset,
  } = useSession();

  const projectFileInputRef = useRef(null);

  const handleProjectFileSelect = async (event) => {
    const file = event.target.files?.[0];
    if (file) {
      try {
        await loadFromProject(file);
      } catch (error) {
        console.error('Failed to load project:', error);
      }
      // Reset the input so the same file can be selected again
      event.target.value = '';
    }
  };

  const isProcessing = ['uploading', 'segmenting', 'analyzing'].includes(status);

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="app-logo">
          <Brain size={32} />
          <span className="app-logo-text">NeuroVision</span>
        </div>
        <div className="header-actions">
          {sessionId && ['segmentation_complete', 'analysis_complete', 'complete'].includes(status) && (
            <button className="btn btn-primary" onClick={downloadProject} title="Save project as .nvis file">
              <Download size={16} />
              Save Project
            </button>
          )}
          <button
            className="btn btn-secondary"
            onClick={() => projectFileInputRef.current?.click()}
            title="Open a saved .nvis project"
          >
            <FolderOpen size={16} />
            Open Project
          </button>
          <input
            type="file"
            ref={projectFileInputRef}
            onChange={handleProjectFileSelect}
            accept=".nvis"
            style={{ display: 'none' }}
          />
          {sessionId && (
            <button className="btn btn-secondary" onClick={reset}>
              <RefreshCw size={16} />
              New Scan
            </button>
          )}
          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-icon"
          >
            <Github size={20} />
          </a>
        </div>
      </header>

      <main className="app-main">
        <aside className="sidebar">
          <FileUpload
            onUpload={uploadFiles}
            disabled={isProcessing}
          />

          <ProcessingStatus
            status={status}
            progress={progress}
            message={message}
            error={error}
            sessionId={sessionId}
            onSegment={startSegmentation}
            onAnalyze={startAnalysis}
            disabled={needsReconstruction}
          />

          {/* NeSVoR Reconstruction Panel - shown when low slice count detected */}
          {needsReconstruction && status === 'ready' && (
            <ReconstructionPanel
              sessionId={sessionId}
              needsReconstruction={needsReconstruction}
              warnings={uploadWarnings}
              validationDetails={validationDetails}
              onReconstructionComplete={handleReconstructionComplete}
            />
          )}

          {segmentationStats && (
            <div className="card stats-card">
              <h4 className="card-title stats-title">Segmentation Statistics</h4>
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

        <section className="main-content">
          {/* 3D and 2D Viewers Grid */}
          <div className="viewers-row">
            <Viewer3D sessionId={sessionId} volumeData={volumeData} />
            <SliceViewer
              slices={slices}
              onRefresh={refreshSlices}
            />
          </div>

          <AnalysisResults
            analysis={analysisResult}
          />
        </section>
      </main>

      <footer className="app-footer">
        <p>
          NeuroVision © 2026 • AI-Powered Brain Tumor Analysis
          <span className="footer-divider">|</span>
          <span className="footer-disclaimer">For research and educational purposes only</span>
        </p>
      </footer>
    </div>
  );
}

export default App;

