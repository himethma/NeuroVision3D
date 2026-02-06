import { Activity, AlertCircle, CheckCircle, Loader2 } from 'lucide-react';
import './ProcessingStatus.css';

export default function ProcessingStatus({
    status,
    progress,
    message,
    error,
    onSegment,
    onAnalyze,
    sessionId,
    disabled = false,
    showAnalyze = true
}) {
    const getStatusIcon = () => {
        switch (status) {
            case 'complete':
                return <CheckCircle className="status-icon success" size={24} />;
            case 'error':
                return <AlertCircle className="status-icon error" size={24} />;
            case 'idle':
                return <Activity className="status-icon idle" size={24} />;
            default:
                return <Loader2 className="status-icon processing animate-spin" size={24} />;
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

    return (
        <div className="card processing-status">
            <div className="card-header">
                <h3 className="card-title">
                    <Activity size={20} />
                    Processing Status
                </h3>
            </div>

            <div className="status-display">
                {getStatusIcon()}
                <div className="status-info">
                    <span className="status-text">{getStatusText()}</span>
                    {message && <span className="status-message">{message}</span>}
                </div>
            </div>

            {status !== 'idle' && status !== 'error' && (
                <div className="progress-section">
                    <div className="progress-bar">
                        <div
                            className="progress-bar-fill"
                            style={{ width: `${progress}%` }}
                        />
                    </div>
                    <span className="progress-text">{progress}%</span>
                </div>
            )}

            {error && (
                <div className="error-display">
                    <AlertCircle size={16} />
                    {error}
                </div>
            )}

            <div className="action-buttons">
                {status === 'ready' && (
                    <button
                        className="btn btn-primary w-full"
                        onClick={onSegment}
                        disabled={disabled}
                        title={disabled ? 'Complete or skip reconstruction first' : ''}
                    >
                        Start Tumor Segmentation
                    </button>
                )}

                {status === 'segmentation_complete' && showAnalyze && (
                    <button
                        className="btn btn-primary w-full"
                        onClick={onAnalyze}
                    >
                        Run AI Analysis
                    </button>
                )}
            </div>

            {sessionId && (
                <div className="session-info">
                    <span className="text-muted">Session: </span>
                    <code>{sessionId.substring(0, 8)}...</code>
                </div>
            )}
        </div>
    );
}
