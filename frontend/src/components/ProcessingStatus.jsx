import { Activity, AlertCircle, CheckCircle, Loader2 } from 'lucide-react';

export default function ProcessingStatus({
    status,
    progress = 0,
    message,
    error,
    onSegment,
    onAnalyze,
    sessionId,
    disabled = false,
    showAnalyze = true,
    variant = 'light'
}) {
    const isLight = variant === 'light';

    const getStatusIcon = () => {
        switch (status) {
            case 'complete':
            case 'analysis_complete':
            case 'segmentation_complete':
                return <CheckCircle className="text-emerald-500" size={22} />;
            case 'error':
                return <AlertCircle className="text-red-500" size={22} />;
            case 'idle':
            case 'ready':
                return <Activity className="text-slate-400" size={22} />;
            default:
                return <Loader2 className="text-primary animate-spin" size={22} />;
        }
    };

    const getStatusText = () => {
        switch (status) {
            case 'idle':
                return 'Ready to process';
            case 'uploading':
                return 'Uploading files...';
            case 'ready':
                return 'Files ready for segmentation';
            case 'segmenting':
                return 'Running tumor segmentation...';
            case 'segmentation_complete':
                return 'Segmentation complete!';
            case 'analyzing':
                return 'Running AI analysis...';
            case 'analysis_complete':
            case 'complete':
                return 'Analysis complete!';
            case 'error':
                return 'Error occurred';
            default:
                return 'Processing...';
        }
    };

    const progressVisible = !['idle', 'error', 'ready'].includes(status);

    return (
        <div className={`rounded-xl border p-4 space-y-4 ${isLight ? 'border-slate-200 bg-white shadow-sm' : 'border-slate-700/60 bg-slate-900/60 text-white'}`}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Activity size={18} className="text-primary" />
                    <span className={isLight ? 'text-slate-900' : 'text-white'}>Processing Status</span>
                </div>
                <span className="text-xs uppercase tracking-wide text-slate-500">
                    {getStatusText()}
                </span>
            </div>

            <div className="flex items-center gap-3 rounded-lg px-3 py-2 bg-slate-50 border border-slate-200">
                {getStatusIcon()}
                <div className="flex flex-col">
                    <span className="text-sm font-semibold text-slate-800">{getStatusText()}</span>
                    {message && <span className="text-xs text-slate-500">{message}</span>}
                </div>
            </div>

            {progressVisible && (
                <div className="space-y-2">
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                            className="h-full bg-primary transition-all duration-300"
                            style={{ width: `${progress || 5}%` }}
                        />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>{progress}%</span>
                        {status === 'analyzing' && <span>Analyzing scan</span>}
                        {status === 'segmenting' && <span>Segmentation</span>}
                    </div>
                </div>
            )}

            {error && (
                <div className="flex items-start gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">
                    <AlertCircle size={16} className="mt-0.5" />
                    <span>{error}</span>
                </div>
            )}

            <div className="flex flex-col gap-2">
                {status === 'ready' && (
                    <button
                        className="w-full bg-primary hover:bg-blue-600 text-white rounded-lg h-10 text-sm font-semibold transition-colors shadow"
                        onClick={onSegment}
                        disabled={disabled}
                        title={disabled ? 'Complete or skip reconstruction first' : ''}
                    >
                        Start Tumor Segmentation
                    </button>
                )}

                {status === 'segmentation_complete' && showAnalyze && (
                    <button
                        className="w-full bg-primary hover:bg-blue-600 text-white rounded-lg h-10 text-sm font-semibold transition-colors shadow"
                        onClick={onAnalyze}
                    >
                        Run AI Analysis
                    </button>
                )}
            </div>

            {sessionId && (
                <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                    Session: <code className="bg-slate-100 px-2 py-1 rounded text-slate-700">{sessionId.substring(0, 8)}...</code>
                </div>
            )}
        </div>
    );
}
