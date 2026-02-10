import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Eye,
  MessageSquare,
  Save,
  Download,
  BarChart3,
  TrendingUp,
  Box,
  CheckCircle2,
  AlertTriangle,
  Send
} from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';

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
  const { sessionId, analysisResult, status, downloadProject } = useSessionContext();
  useEffect(() => {
    if (!sessionId) navigate('/');
  }, [sessionId, navigate]);

  const [viewMode, setViewMode] = useState('patient');
  const canSaveProject = !!sessionId && ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

  const primaryFinding = analysisResult?.generated_report || '3.2cm Glioblastoma Multiforme detected in the left frontal lobe. The mass presents as hyperintense on T2-weighted images with a distinct necrotic core. Margins are clearly defined via NeSVoR reconstruction, suggesting amenability to resection.';

  const observations = analysisResult?.secondary_observations || [
    { title: 'Ventricles Normal', detail: 'Size and configuration are within normal limits.', type: 'ok' },
    { title: 'No Hemorrhage', detail: 'No evidence of acute hemorrhage or infarction.', type: 'ok' },
    { title: 'Peritumoral Edema', detail: 'Mild peritumoral edema noted (FLAIR hyperintensity). Suggest monitoring.', type: 'warn' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <HeaderTabs
        active="analysis"
        canSaveProject={canSaveProject}
        onSaveProject={downloadProject}
      />
      <main className="flex-1 overflow-hidden relative">
        <div className="w-full flex flex-col bg-slate-50">
          <div className="flex-1 overflow-y-auto p-6 lg:p-10 pb-32">
            <div className="max-w-6xl mx-auto w-full">
              <div className="flex flex-col md:flex-row justify-between items-start mb-8 gap-6">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="bg-red-50 text-red-600 text-xs font-bold px-2 py-0.5 rounded border border-red-200 uppercase tracking-wider">High Priority</span>
                    <span className="text-slate-500 text-xs font-mono">AI Confidence: 98.4%</span>
                  </div>
                  <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 mb-2">Diagnostic Assessment</h1>
                  <p className="text-slate-500 text-base">Automated analysis based on NeSVoR reconstruction</p>
                </div>
                <div className="flex h-10 items-center justify-center rounded-lg bg-slate-100 p-1 border border-slate-200">
                  <button
                    className={`flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-4 text-sm font-medium transition-colors ${viewMode === 'patient'
                      ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
                      : 'text-slate-500 hover:text-slate-900 border border-transparent'}`}
                    onClick={() => setViewMode('patient')}
                  >
                    Patient Mode
                  </button>
                  <button
                    className={`flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-4 text-sm font-medium transition-colors ${viewMode === 'radiologist'
                      ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
                      : 'text-slate-500 hover:text-slate-900 border border-transparent'}`}
                    onClick={() => setViewMode('radiologist')}
                  >
                    Radiologist Mode
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl p-6 border border-slate-200 mb-8 shadow-sm">
                <div className="flex items-start gap-4">
                  <div className="mt-1 min-w-[36px] p-2 bg-blue-50 rounded-lg text-primary">
                    <BarChart3 size={22} />
                  </div>
                  <div className="flex-1 space-y-3">
                    <h3 className="text-lg font-bold text-slate-900">Primary Finding</h3>
                    <p className="text-slate-700 text-lg leading-relaxed">{primaryFinding}</p>
                    <div className="flex items-center gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200 w-fit">
                      <TrendingUp size={16} className="text-emerald-600" />
                      <p className="text-slate-600 text-sm leading-relaxed">
                        Comparative analysis (vs Jan 2023): <span className="text-emerald-600 font-bold">+2% growth rate</span> (stable). No midline shift.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                <div className="bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between h-32 shadow-sm">
                  <div className="flex justify-between items-start">
                    <p className="text-slate-500 text-xs font-medium uppercase tracking-wider">Tumor Volume</p>
                    <Box size={18} className="text-slate-400" />
                  </div>
                  <div className="flex items-end gap-2">
                    <span className="text-4xl font-bold text-slate-900">14.2</span>
                    <span className="text-base text-slate-500 mb-1 font-medium">cc</span>
                  </div>
                </div>
                <div className="bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between h-32 shadow-sm">
                  <div className="flex justify-between items-start">
                    <p className="text-slate-500 text-xs font-medium uppercase tracking-wider">Growth Rate</p>
                    <TrendingUp size={18} className="text-slate-400" />
                  </div>
                  <div className="flex items-end gap-2">
                    <span className="text-4xl font-bold text-emerald-600">+2%</span>
                    <span className="text-base text-slate-500 mb-1 font-medium">/ 6mo</span>
                  </div>
                </div>
                <div className="bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between h-32 shadow-sm">
                  <div className="flex justify-between items-center mb-1">
                    <p className="text-slate-500 text-xs font-medium uppercase tracking-wider">WHO Classification</p>
                    <span className="text-xs bg-red-50 text-red-600 border border-red-200 px-2 py-0.5 rounded font-bold">Aggressive</span>
                  </div>
                  <div>
                    <span className="text-2xl font-bold text-slate-900 block mb-2">Grade IV</span>
                    <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                      <div className="bg-gradient-to-r from-orange-500 to-red-600 w-[85%] h-full rounded-full" />
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 shadow-sm">
                <h3 className="text-slate-900 font-bold text-lg flex items-center gap-2 pb-2 border-b border-slate-100">
                  <span className="material-symbols-outlined text-slate-400">fact_check</span>
                  Secondary Observations
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  {observations.map((obs, idx) => (
                    <div
                      key={idx}
                      className={`flex gap-3 items-start p-3 rounded-lg transition-colors border ${obs.type === 'warn'
                        ? 'bg-amber-50 border-amber-200 hover:bg-amber-100/50'
                        : 'bg-white border-slate-100 hover:bg-slate-50'}`}
                    >
                      {obs.type === 'warn' ? (
                        <AlertTriangle size={18} className="text-amber-500 mt-0.5" />
                      ) : (
                        <CheckCircle2 size={18} className="text-emerald-500 mt-0.5" />
                      )}
                      <div>
                        <p className={`text-sm font-medium ${obs.type === 'warn' ? 'text-amber-900' : 'text-slate-900'}`}>{obs.title}</p>
                        <p className={`text-xs ${obs.type === 'warn' ? 'text-amber-800/80' : 'text-slate-500'}`}>{obs.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="sticky bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-slate-50 via-slate-50 to-transparent pt-10">
            <div className="max-w-4xl mx-auto">
              <div className="relative group">
                <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-xl blur opacity-20 group-hover:opacity-40 transition duration-500" />
                <div className="relative flex flex-col gap-2 bg-white p-4 rounded-xl border border-slate-200 shadow-xl">
                  <div className="flex justify-between items-center mb-1">
                    <div className="flex items-center gap-2">
                      <div className="size-2 bg-green-500 rounded-full animate-pulse" />
                      <span className="text-xs font-medium text-slate-500">AI Copilot Ready</span>
                    </div>
                    <button className="text-slate-400 hover:text-primary transition-colors">
                      <span className="text-lg">⤢</span>
                    </button>
                  </div>
                  <div className="flex gap-3">
                    <input
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-sm text-slate-900 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder-slate-400"
                      placeholder="Ask a follow-up question about the necrotic core or treatment options..."
                      type="text"
                    />
                    <button className="bg-primary hover:bg-blue-600 text-white rounded-lg px-6 py-2 text-sm font-bold transition-colors flex items-center gap-2 shadow-lg shadow-blue-500/20">
                      <span>Ask AI</span>
                      <Send size={14} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="text-center mt-3">
                <p className="text-[10px] text-slate-400">Patient data is anonymized before AI processing. Verify all AI insights.</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
