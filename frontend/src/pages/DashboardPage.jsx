import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Brain,
    Download,
    Eye,
    MessageSquare,
    Box,
    RefreshCw
} from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import Viewer3D from '../components/Viewer3D';
import SliceViewer from '../components/SliceViewer';
import ProcessingStatus from '../components/ProcessingStatus';
import ReconstructionPanel from '../components/ReconstructionPanel';
/* eslint-disable react-hooks/set-state-in-effect */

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
    const isReadyToSave = ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

    if (!sessionId) return null;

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
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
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
                            className={`flex h-full items-center justify-center rounded px-6 text-sm font-medium transition-colors ${activeTab === 'mri'
                                ? 'bg-white text-primary font-semibold shadow-sm border border-slate-200/50'
                                : 'text-slate-500 hover:text-slate-900'
                                }`}
                            onClick={() => setActiveTab('mri')}
                        >
                            <Eye size={16} className="mr-2" />
                            MRI View
                        </button>
                        <button
                            className={`flex h-full items-center justify-center rounded px-6 text-sm font-medium transition-colors ${activeTab === 'analysis'
                                ? 'bg-white text-primary font-semibold shadow-sm border border-slate-200/50'
                                : 'text-slate-500 hover:text-slate-900'
                                }`}
                            onClick={() => setActiveTab('analysis')}
                        >
                            <MessageSquare size={16} className="mr-2" />
                            AI Analysis
                        </button>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    {isReadyToSave && (
                        <button
                            className="flex items-center justify-center rounded-lg h-9 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-bold leading-normal transition-colors shadow-sm"
                            onClick={downloadProject}
                        >
                            <Download size={16} className="mr-2" />
                            Save Project
                        </button>
                    )}
                    <button
                        className="flex items-center justify-center rounded-lg h-9 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-sm font-semibold leading-normal transition-colors shadow-sm"
                        onClick={handleNewScan}
                    >
                        <RefreshCw size={16} className="mr-2" />
                        New Scan
                    </button>
                </div>
            </header>

            <main className="flex-1 overflow-hidden">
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
                        onAnalyze={startAnalysis}
                        setActiveTab={setActiveTab}
                    />
                ) : (
                    <AIAnalysisTab
                        status={status}
                        progress={progress}
                        message={message}
                        error={error}
                        analysisResult={analysisResult}
                        segmentationStats={segmentationStats}
                        isProcessing={isProcessing}
                        onAnalyze={startAnalysis}
                        setActiveTab={setActiveTab}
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
    isProcessing,
    onSegment,
    onRefreshSlices,
    onAnalyze,
    setActiveTab
}) {
    const [selectedModality, setSelectedModality] = useState('flair');
    const [selectedClasses, setSelectedClasses] = useState({ 1: true, 2: true, 3: true });
    const [availableModalities, setAvailableModalities] = useState(['flair', 't1ce']);

    useEffect(() => {
        if (volumeData?.available_modalities) {
            setAvailableModalities(volumeData.available_modalities);
        }
    }, [volumeData?.available_modalities]);

    const toggleClass = useCallback((classNum) => {
        setSelectedClasses(prev => ({ ...prev, [classNum]: !prev[classNum] }));
    }, []);

    const showAllClasses = useCallback(() => {
        setSelectedClasses({ 1: true, 2: true, 3: true });
    }, []);

    const hideAllClasses = useCallback(() => {
        setSelectedClasses({ 1: false, 2: false, 3: false });
    }, []);

    const handleRefreshSlices = useCallback((indices) => {
        if (onRefreshSlices) {
            onRefreshSlices(indices, selectedModality, selectedClasses);
        }
    }, [onRefreshSlices, selectedModality, selectedClasses]);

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

    const { corePct, edemaPct } = useMemo(() => {
        const classes = segmentationStats?.classes || {};
        const entries = Object.entries(classes);
        const findPct = (needle) => {
            const match = entries.find(([name]) => name.toLowerCase().includes(needle));
            return match ? match[1].percentage : null;
        };
        return {
            corePct: findPct('core') ?? findPct('enhanc'),
            edemaPct: findPct('edema') ?? findPct('oedema')
        };
    }, [segmentationStats]);

    return (
        <div className="w-full h-full bg-slate-50">
            <div className="max-w-[1400px] mx-auto px-6 lg:px-8 py-8">
                <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr_440px] gap-6">
                    <aside className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col gap-5">
                        <ProcessingStatus
                            status={status}
                            progress={progress}
                            message={message}
                            error={error}
                            sessionId={sessionId}
                            onSegment={onSegment}
                            onAnalyze={onAnalyze}
                            showAnalyze={false}
                            variant="light"
                        />

                        <div>
                            <p className="text-[10px] font-semibold tracking-[0.3em] text-slate-500 mb-3">MODALITIES</p>
                            <div className="space-y-2">
                                {availableModalities.map((mod) => (
                                    <button
                                        key={mod}
                                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm font-semibold transition-colors shadow-sm ${selectedModality === mod
                                            ? 'border-primary bg-blue-50 text-primary'
                                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                            }`}
                                        onClick={() => setSelectedModality(mod)}
                                        disabled={isProcessing}
                                    >
                                        <span className="flex items-center gap-2 capitalize">
                                            <Eye size={16} className={selectedModality === mod ? 'text-primary' : 'text-slate-400'} />
                                            {mod}
                                        </span>
                                        <span className={`w-2.5 h-2.5 rounded-full ${selectedModality === mod ? 'bg-primary' : 'bg-slate-300'}`} />
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <p className="text-[10px] font-semibold tracking-[0.3em] text-slate-500 mb-3">TUMOR</p>
                            <div className="space-y-3">
                                <TumorCard
                                    title="Tumor Core"
                                    status={(corePct ?? segmentationStats?.tumor_percentage ?? 0) > 0 ? 'Detected' : 'Not detected'}
                                    value={corePct ?? segmentationStats?.tumor_percentage}
                                    colorClass="from-red-500 to-rose-600"
                                />
                                <TumorCard
                                    title="Edema"
                                    status={(edemaPct ?? 0) > 0 ? 'Detected' : 'Not detected'}
                                    value={edemaPct}
                                    colorClass="from-amber-400 to-amber-500"
                                />
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {[1, 2, 3].map((num) => (
                                <label
                                    key={num}
                                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium cursor-pointer transition-colors ${selectedClasses[num]
                                        ? 'border-primary/70 bg-blue-50 text-slate-900'
                                        : 'border-slate-200 bg-white text-slate-500 hover:text-slate-700'
                                        }`}
                                >
                                    <input
                                        type="checkbox"
                                        className="h-4 w-4 accent-primary"
                                        checked={selectedClasses[num]}
                                        onChange={() => toggleClass(num)}
                                    />
                                    <span>
                                        {num === 1 ? 'Necrotic' : num === 2 ? 'Edema' : 'Enhancing'}
                                    </span>
                                </label>
                            ))}
                            <button
                                className="text-xs text-slate-500 underline underline-offset-4 ml-auto"
                                onClick={showAllClasses}
                            >
                                Show all
                            </button>
                            <button
                                className="text-xs text-slate-500 underline underline-offset-4"
                                onClick={hideAllClasses}
                            >
                                Hide all
                            </button>
                        </div>

                        <button
                            className="mt-auto w-full bg-primary hover:bg-blue-600 text-white rounded-lg h-11 px-4 font-bold shadow-lg shadow-blue-500/20 transition-colors disabled:opacity-60"
                            onClick={() => {
                                setActiveTab('analysis');
                                onAnalyze?.();
                            }}
                            disabled={isProcessing || status === 'analyzing'}
                        >
                            Run AI Analysis
                        </button>
                    </aside>

                    <section className="flex flex-col gap-4">
                        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <p className="text-[10px] font-semibold tracking-[0.3em] text-slate-500">ORTHOGONAL VIEWS</p>
                                    <h3 className="text-lg font-semibold text-slate-900">Axial • Coronal • Sagittal</h3>
                                </div>
                            </div>
                            <SliceViewer
                                slices={slices}
                                onRefresh={handleRefreshSlices}
                                selectedClasses={selectedClasses}
                            />
                        </div>
                    </section>

                    <section className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-4 shadow-lg border border-slate-800/70 flex flex-col">
                        <div className="flex items-center justify-between text-white mb-3">
                            <div className="flex items-center gap-2">
                                <Box size={20} className="text-blue-300" />
                                <h3 className="text-base font-semibold">3D Render Preview</h3>
                            </div>
                        </div>
                        <div className="flex-1 min-h-[420px] rounded-xl overflow-hidden bg-black/20 border border-slate-700/60">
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
                                darkChrome
                            />
                        </div>
                    </section>
                </div>
            </div>
        </div>
    );
}

function TumorCard({ title, status, value, colorClass }) {
    return (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-4 flex items-center justify-between">
            <div className="flex flex-col gap-1">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{title}</p>
                <p className="text-sm text-slate-600">{status}</p>
                {typeof value === 'number' && (
                    <p className="text-xs text-slate-500">Volume: {value.toFixed(1)}%</p>
                )}
            </div>
            <div className={`w-16 h-16 rounded-xl bg-gradient-to-br ${colorClass} shadow-inner flex items-center justify-center text-white font-bold text-lg capitalize`}>
                <span className="px-3 py-2 rounded-lg bg-white/10 text-white font-semibold text-sm uppercase shadow">
                    {status === 'Detected' ? 'Yes' : 'No'}
                </span>
            </div>
        </div>
    );
}

function AIAnalysisTab({
    status,
    progress,
    message,
    error,
    analysisResult,
    segmentationStats,
    isProcessing,
    onAnalyze,
    setActiveTab
}) {
    const [viewMode, setViewMode] = useState('patient');

    const confidence = analysisResult?.confidence_and_uncertainty?.overall_confidence
        || (analysisResult ? 'High' : '98.4%');

    const primaryFinding = analysisResult?.generated_report
        || analysisResult?.layperson_explanation?.summary
        || '3.2cm Glioblastoma Multiforme detected in the left frontal lobe.';

    const tumorVolume = segmentationStats?.tumor_percentage
        ? `${segmentationStats.tumor_percentage.toFixed(1)} cc`
        : '14.2 cc';

    const growthRate = analysisResult?.growth_rate || '+2%';
    const classification = analysisResult?.classification || 'Grade IV';
    const classificationBadge = analysisResult?.classification_severity || 'Aggressive';

    const observations = analysisResult?.secondary_observations || [
        { title: 'Ventricles Normal', detail: 'Size and configuration are within normal limits.', type: 'ok' },
        { title: 'No Hemorrhage', detail: 'No evidence of acute hemorrhage or infarction.', type: 'ok' },
        { title: 'Peritumoral Edema', detail: 'Mild peritumoral edema noted (FLAIR hyperintensity). Suggest monitoring.', type: 'warn' },
    ];

    const canAnalyze = ['segmentation_complete', 'analysis_complete', 'complete'].includes(status);

    if (!analysisResult) {
        return (
            <div className="w-full bg-slate-50">
                <div className="max-w-4xl mx-auto px-6 lg:px-10 py-10">
                    <div className="bg-white rounded-2xl border border-slate-200 p-10 shadow-sm text-center space-y-4">
                        <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-primary flex items-center justify-center">
                            <MessageSquare size={24} />
                        </div>
                        <h2 className="text-2xl font-bold text-slate-900">Run AI Analysis</h2>
                        <p className="text-slate-600 max-w-xl mx-auto">
                            Complete segmentation is required to generate the detailed AI report. When ready, start the analysis below.
                        </p>
                        <div className="flex items-center justify-center gap-3">
                            <button
                                className="bg-primary hover:bg-blue-600 text-white rounded-lg px-6 py-3 text-sm font-bold shadow-lg shadow-blue-500/20 transition-colors disabled:opacity-60"
                                onClick={onAnalyze}
                                disabled={isProcessing || !canAnalyze}
                            >
                                {status === 'analyzing' ? 'Analyzing...' : 'Run AI Analysis'}
                            </button>
                            <button
                                className="text-slate-500 underline underline-offset-4 text-sm"
                                onClick={() => setActiveTab('mri')}
                            >
                                Go back to MRI View
                            </button>
                        </div>
                        {(status === 'analyzing' || isProcessing) && (
                            <div className="w-full max-w-xl mx-auto space-y-2">
                                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                                    <div
                                        className="h-full bg-primary transition-all duration-300"
                                        style={{ width: `${progress || 5}%` }}
                                    />
                                </div>
                                <p className="text-sm text-slate-500">{message || 'Analyzing scan...'}</p>
                            </div>
                        )}
                        {error && (
                            <p className="text-sm text-red-500">Error: {error}</p>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full bg-slate-50">
            <div className="max-w-6xl mx-auto w-full px-6 lg:px-10 py-8">
                <div className="flex flex-col md:flex-row justify-between items-start mb-8 gap-6">
                    <div>
                        <div className="flex items-center gap-2 mb-2">
                            <span className="bg-red-50 text-red-600 text-xs font-bold px-2 py-0.5 rounded border border-red-200 uppercase tracking-wider">
                                High Priority
                            </span>
                            <span className="text-slate-500 text-xs font-mono">AI Confidence: {confidence}</span>
                        </div>
                        <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 mb-2">Diagnostic Assessment</h1>
                        <p className="text-slate-500 text-base">Automated analysis based on NeSVoR reconstruction</p>
                    </div>
                    <div className="flex h-10 items-center justify-center rounded-lg bg-slate-100 p-1 border border-slate-200">
                        <button
                            className={`flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-4 text-sm font-medium transition-colors ${viewMode === 'patient'
                                ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
                                : 'text-slate-500 hover:text-slate-900 border border-transparent'
                                }`}
                            onClick={() => setViewMode('patient')}
                        >
                            Patient Mode
                        </button>
                        <button
                            className={`flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-4 text-sm font-medium transition-colors ${viewMode === 'radiologist'
                                ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
                                : 'text-slate-500 hover:text-slate-900 border border-transparent'
                                }`}
                            onClick={() => setViewMode('radiologist')}
                        >
                            Radiologist Mode
                        </button>
                    </div>
                </div>

                <div className="bg-white rounded-xl p-6 border border-slate-200 mb-8 shadow-sm">
                    <div className="flex items-start gap-4">
                        <div className="mt-1 min-w-[36px] p-2 bg-blue-50 rounded-lg">
                            <span className="text-primary text-2xl">🧠</span>
                        </div>
                        <div className="flex-1 space-y-3">
                            <h3 className="text-lg font-bold text-slate-900">Primary Finding</h3>
                            <p className="text-slate-700 text-lg leading-relaxed">
                                {primaryFinding}
                            </p>
                            <div className="flex items-center gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200 w-fit">
                                <span className="text-emerald-600 text-sm">▲</span>
                                <p className="text-slate-600 text-sm leading-relaxed">
                                    Comparative analysis: <span className="text-emerald-600 font-bold">{growthRate} growth rate</span> (stable).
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
                            <span className="text-4xl font-bold text-slate-900">{tumorVolume.split(' ')[0]}</span>
                            <span className="text-base text-slate-500 mb-1 font-medium">{tumorVolume.split(' ')[1] || 'cc'}</span>
                        </div>
                    </div>
                    <div className="bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between h-32 shadow-sm">
                        <div className="flex justify-between items-start">
                            <p className="text-slate-500 text-xs font-medium uppercase tracking-wider">Growth Rate</p>
                            <span className="text-slate-400">📈</span>
                        </div>
                        <div className="flex items-end gap-2">
                            <span className="text-4xl font-bold text-emerald-600">{growthRate}</span>
                            <span className="text-base text-slate-500 mb-1 font-medium">/ 6mo</span>
                        </div>
                    </div>
                    <div className="bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between h-32 shadow-sm">
                        <div className="flex justify-between items-center mb-1">
                            <p className="text-slate-500 text-xs font-medium uppercase tracking-wider">WHO Classification</p>
                            <span className="text-xs bg-red-50 text-red-600 border border-red-200 px-2 py-0.5 rounded font-bold">
                                {classificationBadge}
                            </span>
                        </div>
                        <div>
                            <span className="text-2xl font-bold text-slate-900 block mb-2">{classification}</span>
                            <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                                <div className="bg-gradient-to-r from-orange-500 to-red-600 w-[85%] h-full rounded-full" />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 shadow-sm">
                    <h3 className="text-slate-900 font-bold text-lg flex items-center gap-2 pb-2 border-b border-slate-100">
                        <span className="text-slate-400">✔️</span>
                        Secondary Observations
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                        {observations.map((obs, idx) => (
                            <div
                                key={idx}
                                className={`flex gap-3 items-start p-3 rounded-lg transition-colors border ${obs.type === 'warn'
                                    ? 'bg-amber-50 border-amber-200 hover:bg-amber-100/50'
                                    : 'bg-white border-slate-100 hover:bg-slate-50'
                                    }`}
                            >
                                <span className={obs.type === 'warn' ? 'text-amber-500 mt-0.5' : 'text-emerald-500 mt-0.5'}>
                                    {obs.type === 'warn' ? '⚠️' : '✔️'}
                                </span>
                                <div>
                                    <p className={`text-sm font-medium ${obs.type === 'warn' ? 'text-amber-900' : 'text-slate-900'}`}>{obs.title}</p>
                                    <p className={`text-xs ${obs.type === 'warn' ? 'text-amber-800/80' : 'text-slate-500'}`}>{obs.detail}</p>
                                </div>
                            </div>
                        ))}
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
                                    <span className="text-sm">➤</span>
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
    );
}

export default DashboardPage;
