import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Eye,
  MessageSquare,
  Save,
  Download
} from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import AiAnalysisPatientPlaceholder from '../components/ai-analysis/AiAnalysisPatientPlaceholder';
import AiAnalysisRadiologistPlaceholder from '../components/ai-analysis/AiAnalysisRadiologistPlaceholder';
import '../components/ai-analysis/AiAnalysisPlaceholder.css';

function HeaderTabs({ active, canSaveProject, onSaveProject }) {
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
        <button
          className="flex items-center justify-center rounded-lg h-9 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-bold leading-normal transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
          onClick={onSaveProject}
          disabled={!canSaveProject}
          title={canSaveProject ? 'Save project' : 'Complete segmentation before saving'}
        >
          <Save size={16} className="mr-2" />
          Save Project
        </button>
        <button className="flex items-center justify-center rounded-lg h-9 px-4 bg-primary hover:bg-blue-600 text-white text-sm font-bold leading-normal transition-colors shadow-lg shadow-blue-500/20">
          <Download size={16} className="mr-2" />
          Export Report
        </button>
      </div>
    </header>
  );
}

export default function AiAnalysisPage() {
  const navigate = useNavigate();
  const {
    sessionId,
    status,
    downloadProject
  } = useSessionContext();

  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const [viewMode, setViewMode] = useState('patient');
  const canSaveProject = !!sessionId && ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

  return (
    <div className="h-screen bg-slate-50 text-slate-900 flex flex-col overflow-hidden">
      <HeaderTabs
        active="analysis"
        canSaveProject={canSaveProject}
        onSaveProject={downloadProject}
      />
      <main className="flex-1 overflow-hidden relative">
        <div className="w-full flex flex-col bg-slate-50 relative z-20 h-full ai-analysis-placeholder">
          {viewMode === 'patient' ? (
            <AiAnalysisPatientPlaceholder viewMode={viewMode} setViewMode={setViewMode} />
          ) : (
            <AiAnalysisRadiologistPlaceholder viewMode={viewMode} setViewMode={setViewMode} />
          )}
        </div>
      </main>
    </div>
  );
}
