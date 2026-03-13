import { useState } from 'react';
import { Download, User, Stethoscope, Loader2, X } from 'lucide-react';
import { exportPatientReport, exportRadiologistReport } from '../../utils/reportExport';

export default function ExportReportModal({ isOpen, onClose, analysisResult }) {
  const [generating, setGenerating] = useState(null); // 'patient' | 'radiologist' | null

  async function handleExport(type) {
    if (generating) return;
    setGenerating(type);
    try {
      if (type === 'patient') {
        await exportPatientReport(analysisResult);
      } else {
        await exportRadiologistReport(analysisResult);
      }
      onClose();
    } catch (err) {
      console.error('[ExportReportModal] PDF generation failed:', err);
    } finally {
      setGenerating(null);
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-[400px] rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Download size={16} className="text-primary" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Export Report</h3>
              <p className="text-[11px] text-slate-500">Select a report format to download</p>
            </div>
          </div>
          <button
            className="size-7 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
            onClick={onClose}
            type="button"
            title="Close"
          >
            <X size={15} />
          </button>
        </div>

        {/* Options */}
        <div className="p-4 space-y-3">
          {/* Patient Report */}
          <button
            className="w-full flex items-start gap-4 p-4 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50 text-left transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
            onClick={() => handleExport('patient')}
            disabled={!!generating}
            type="button"
          >
            <div className="mt-0.5 size-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 transition-colors group-hover:bg-emerald-100">
              {generating === 'patient' ? (
                <Loader2 size={18} className="text-emerald-600 animate-spin" />
              ) : (
                <User size={18} className="text-emerald-600" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-slate-900 text-sm">Patient Report</p>
              <p className="text-[12px] text-slate-500 mt-0.5 leading-relaxed">
                Plain-language summary with key statistics, location details, next steps, and questions to ask your doctor.
              </p>
            </div>
          </button>

          {/* Radiologist Report */}
          <button
            className="w-full flex items-start gap-4 p-4 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/50 text-left transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
            onClick={() => handleExport('radiologist')}
            disabled={!!generating}
            type="button"
          >
            <div className="mt-0.5 size-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0 transition-colors group-hover:bg-indigo-100">
              {generating === 'radiologist' ? (
                <Loader2 size={18} className="text-indigo-600 animate-spin" />
              ) : (
                <Stethoscope size={18} className="text-indigo-600" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-slate-900 text-sm">Radiologist Report</p>
              <p className="text-[12px] text-slate-500 mt-0.5 leading-relaxed">
                Full technical analysis including morphology, intensity statistics, texture features, prognostic markers, and clinical findings.
              </p>
            </div>
          </button>
        </div>

        {/* Footer */}
        <div className="px-4 pb-4">
          <button
            className="w-full py-2 text-xs text-slate-400 hover:text-slate-600 transition-colors"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
