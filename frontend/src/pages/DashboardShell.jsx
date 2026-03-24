import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSessionContext } from '../context/SessionContext';
import AiAnalysisPage from './AiAnalysisPage';
import MriViewPage from './MriViewPage';
import LlmSettingsModal from '../components/llm/LlmSettingsModal';
import ReconstructionPanel from '../components/ReconstructionPanel';

export default function DashboardShell() {
  const location = useLocation();
  const {
    sessionId,
    status,
    progress,
    message,
    error,
    needsReconstruction,
    uploadWarnings,
    validationDetails,
    handleReconstructionComplete,
    llmSettings,
    updateLlmSettings
  } = useSessionContext();
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (location.pathname === '/dashboard') {
    return <Navigate to="/dashboard/mri" replace />;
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

  const active = location.pathname.includes('/analysis') ? 'analysis' : 'mri';

  return (
    <div className="relative min-h-screen">
      <div className={active === 'mri' ? 'block' : 'hidden'} aria-hidden={active !== 'mri'}>
        <MriViewPage isActive={active === 'mri'} onOpenSettings={() => setSettingsOpen(true)} />
      </div>
      <div className={active === 'analysis' ? 'block' : 'hidden'} aria-hidden={active !== 'analysis'}>
        <AiAnalysisPage isActive={active === 'analysis'} onOpenSettings={() => setSettingsOpen(true)} />
      </div>

      <LlmSettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={llmSettings}
        onApply={updateLlmSettings}
      />
    </div>
  );
}
