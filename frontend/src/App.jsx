import { Brain, Github, RefreshCw } from 'lucide-react';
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
    uploadFiles,
    startSegmentation,
    startAnalysis,
    refreshSlices,
    handleReconstructionComplete,
    reset,
  } = useSession();

  const isProcessing = ['uploading', 'segmenting', 'analyzing'].includes(status);

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="app-logo">
          <Brain size={32} />
          <span className="app-logo-text">NeuroVision</span>
        </div>
        <div className="header-actions">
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

