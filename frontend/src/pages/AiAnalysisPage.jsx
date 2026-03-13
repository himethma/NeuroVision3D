import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Eye,
  MessageSquare,
  Save,
  Download,
  Play,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import AiAnalysisPatient from '../components/ai-analysis/AiAnalysisPatient';
import AiAnalysisRadiologist from '../components/ai-analysis/AiAnalysisRadiologist';
import ExportReportModal from '../components/ai-analysis/ExportReportModal';

function HeaderTabs({ active, canSaveProject, onSaveProject, onOpenSettings, startAnalysis, canRunAnalysis, isAnalyzing, hasValidResult, onExportReport }) {
  const navigate = useNavigate();
  return (
    <header className="relative flex items-center justify-between whitespace-nowrap border-b border-slate-200 bg-white px-6 py-3 shadow-sm">
      <div className="flex items-center gap-3 text-slate-900">
        <div className="w-10 h-10 rounded-xl bg-blue-100 text-primary flex items-center justify-center shadow-sm">
          <Brain className="w-5 h-5" />
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.25em] text-slate-500 leading-tight">neurology</p>
          <h2 className="text-lg font-bold leading-tight">NeuroScout AI</h2>
        </div>
      </div>

      <div className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="flex h-10 items-center justify-center rounded-lg bg-slate-100 p-1 border border-slate-200">
          <button
            className={`flex h-full items-center justify-center rounded px-6 text-sm font-medium transition-colors ${active === 'mri'
              ? 'bg-white text-primary font-semibold shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-900'}`}
            onClick={() => navigate('/dashboard/mri')}
          >
            <Eye size={16} className="mr-2" />
            MRI View
          </button>
          <button
            className={`flex h-full items-center justify-center rounded px-6 text-sm font-medium transition-colors ${active === 'analysis'
              ? 'bg-white text-primary font-semibold shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-900'}`}
            onClick={() => navigate('/dashboard/analysis')}
          >
            <MessageSquare size={16} className="mr-2" />
            AI Analysis
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {hasValidResult && (
          <button
            className="flex items-center justify-center size-9 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-primary hover:border-primary/50 hover:bg-slate-50 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={startAnalysis}
            disabled={!canRunAnalysis || isAnalyzing}
            title="Re-analyze"
          >
            {isAnalyzing ? (
              <Loader2 className="w-[18px] h-[18px] animate-spin text-primary" />
            ) : (
              <span className="material-symbols-outlined text-[18px]">refresh</span>
            )}
          </button>
        )}
        <button
          className="flex items-center justify-center size-9 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-primary hover:border-primary/50 hover:bg-slate-50 transition-all shadow-sm"
          onClick={onOpenSettings}
          title="AI Model Settings"
        >
          <span className="material-symbols-outlined text-[18px]">psychology</span>
        </button>
        <button
          className="flex items-center justify-center rounded-lg h-9 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-bold leading-normal transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
          onClick={onSaveProject}
          disabled={!canSaveProject}
          title={canSaveProject ? 'Save project' : 'Complete segmentation before saving'}
        >
          <Save size={16} className="mr-2" />
          Save Project
        </button>
        <button
          className="flex items-center justify-center rounded-lg h-9 px-4 bg-primary hover:bg-blue-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-bold leading-normal transition-colors shadow-lg shadow-blue-500/20"
          onClick={onExportReport}
          disabled={!hasValidResult}
          title={hasValidResult ? 'Export PDF report' : 'Run analysis first'}
        >
          <Download size={16} className="mr-2" />
          Export Report
        </button>
      </div>
    </header>
  );
}

export default function AiAnalysisPage({ isActive, onOpenSettings }) {
  const navigate = useNavigate();
  const {
    sessionId,
    status,
    analysisResult,
    startAnalysis,
    error,
    message,
    downloadProject
  } = useSessionContext();

  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const [viewMode, setViewMode] = useState('patient');
  const [showExportModal, setShowExportModal] = useState(false);
  const canSaveProject = !!sessionId && ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);
  const hasValidResult = analysisResult?.schema_version === 'backend_radiomics_v1';
  const isAnalyzing = status === 'analyzing';
  const canRunAnalysis = ['segmentation_complete', 'analysis_complete', 'complete'].includes(status) && !isAnalyzing;

  return (
    <div className="h-screen bg-slate-50 text-slate-900 flex flex-col overflow-hidden">
      <HeaderTabs
        active="analysis"
        canSaveProject={canSaveProject}
        onSaveProject={downloadProject}
        onOpenSettings={onOpenSettings}
        startAnalysis={startAnalysis}
        canRunAnalysis={canRunAnalysis}
        isAnalyzing={isAnalyzing}
        hasValidResult={hasValidResult}
        onExportReport={() => setShowExportModal(true)}
      />
      <main className="flex-1 overflow-hidden relative">
        {!hasValidResult ? (
          <div className="w-full h-full flex items-center justify-center bg-slate-50">
            <div className="flex flex-col items-center gap-6 max-w-md text-center px-6">
              <div className="w-20 h-20 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
                <Brain className="w-10 h-10 text-primary" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-slate-900 mb-2">AI Radiomics Analysis</h2>
                <p className="text-slate-500 text-sm leading-relaxed">
                  Run the backend radiomics engine to compute morphology, intensity statistics,
                  texture features, and more from your segmentation results.
                </p>
              </div>

              {error && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-3 w-full">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span className="text-red-700 text-sm">{error}</span>
                </div>
              )}

              {isAnalyzing && (
                <div className="flex flex-col items-center gap-3 w-full">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 text-primary animate-spin" />
                    <span className="text-slate-600 text-sm font-medium">{message || 'Running analysis...'}</span>
                  </div>
                  <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-primary h-full rounded-full transition-all duration-300 animate-pulse" style={{ width: '60%' }} />
                  </div>
                </div>
              )}

              <button
                className="flex items-center justify-center gap-2 rounded-xl h-12 px-8 bg-primary hover:bg-blue-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-bold transition-colors shadow-lg shadow-blue-500/20"
                onClick={startAnalysis}
                disabled={!canRunAnalysis}
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                {isAnalyzing ? 'Analysis Running...' : 'Run AI Analysis'}
              </button>

              {!canRunAnalysis && !isAnalyzing && (
                <p className="text-slate-400 text-xs">
                  Segmentation must be complete before running analysis.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full flex flex-col bg-slate-50 relative z-20 h-full ai-analysis-content">
            {viewMode === 'patient' ? (
              <AiAnalysisPatient viewMode={viewMode} setViewMode={setViewMode} analysisResult={analysisResult} />
            ) : (
              <AiAnalysisRadiologist viewMode={viewMode} setViewMode={setViewMode} analysisResult={analysisResult} />
            )}
          </div>
        )}
      </main>

      <ExportReportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        analysisResult={analysisResult}
      />
    </div>
  );
}
