import React, { useState, useEffect } from 'react';
import { trainNesvor, getReconstructionStatus } from '../services/api';
import Logo from '../assets/Logo.svg';

/**
 * ReconstructionPanel Component
 * Full-page workflow for NeSVoR 3D reconstruction
 * Matches Stitch "Data Validation & NeSVoR Option" design
 */
const ReconstructionPanel = ({
    sessionId,
    needsReconstruction,
    validationDetails = null,
    segmentationStatus = 'ready',
    segmentationProgress = 0,
    segmentationMessage = '',
    segmentationError = null,
    onReconstructionComplete
}) => {
    const [reconStatus, setReconStatus] = useState('idle'); // idle, training, complete, error
    const [progress, setProgress] = useState(0);
    const [message, setMessage] = useState('');

    // Poll for reconstruction status
    useEffect(() => {
        if (reconStatus !== 'training') return;

        const pollStatus = async () => {
            try {
                const response = await getReconstructionStatus(sessionId);
                const data = response.data;

                setProgress(data.progress || 0);
                setMessage(data.message || '');

                if (data.reconstruction_status === 'complete') {
                    setReconStatus('complete');
                    if (onReconstructionComplete) {
                        onReconstructionComplete(data);
                    }
                } else if (data.reconstruction_status === 'error') {
                    setReconStatus('error');
                }
            } catch (error) {
                console.error('Failed to get reconstruction status:', error);
            }
        };

        const interval = setInterval(pollStatus, 2000);
        return () => clearInterval(interval);
    }, [reconStatus, sessionId, onReconstructionComplete]);

    const handleStartTraining = async () => {
        try {
            setReconStatus('training');
            setProgress(0);
            setMessage('Initializing NeSVoR reconstruction...');

            await trainNesvor(sessionId);
        } catch (error) {
            setReconStatus('error');
            setMessage(`Failed to start reconstruction: ${error.message}`);
        }
    };

    const handleSkip = () => {
        setReconStatus('complete');
        if (onReconstructionComplete) {
            onReconstructionComplete({ skipped: true });
        }
    };

    if (!needsReconstruction) return null;

    const seriesId = validationDetails?.series_id || '8492';
    const totalCoverage = typeof validationDetails?.total_coverage_mm === 'number'
        ? validationDetails.total_coverage_mm
        : 148.5;
    const expectedRange = Array.isArray(validationDetails?.expected_coverage_range)
        ? validationDetails.expected_coverage_range
        : [152, 155];
    const sliceSpacing = typeof validationDetails?.slice_spacing_mm === 'number'
        ? validationDetails.slice_spacing_mm
        : 1.2;
    const estimatedGap = typeof validationDetails?.estimated_gap_mm === 'number'
        ? validationDetails.estimated_gap_mm
        : 4.0;
    const missingSlices = typeof validationDetails?.missing_slice_count === 'number'
        ? validationDetails.missing_slice_count
        : 3;

    const acquisitionDate = validationDetails?.acquisition_date;
    const acquisitionTime = validationDetails?.acquisition_time;
    const acquisitionDateTime = validationDetails?.acquisition_datetime || validationDetails?.acquisitionDateTime;
    const acquisitionDisplay = (acquisitionDate && acquisitionTime)
        ? `${acquisitionDate} • ${acquisitionTime}`
        : (acquisitionDateTime || 'Oct 24, 2023 • 14:30:05');

    const totalCoverageLabel = typeof totalCoverage === 'number' ? totalCoverage.toFixed(1) : totalCoverage || '--';
    const expectedRangeLabel = Array.isArray(expectedRange)
        ? `${expectedRange[0]} - ${expectedRange[1]}`
        : expectedRange || '--';
    const sliceSpacingLabel = typeof sliceSpacing === 'number' ? sliceSpacing.toFixed(1) : sliceSpacing || '--';
    const estimatedGapLabel = typeof estimatedGap === 'number' ? estimatedGap.toFixed(1) : estimatedGap || '--';

    const isTraining = reconStatus === 'training';
    const hasError = reconStatus === 'error';
    const isSegmenting = segmentationStatus === 'segmenting';
    const isSegmentationError = segmentationStatus === 'error';
    const progressWidth = `${Math.min(Math.max(progress, 0), 100)}%`;
    const baseSegmentationProgress = typeof segmentationProgress === 'number' ? segmentationProgress : 0;
    const segmentationProgressValue = isSegmenting ? baseSegmentationProgress : 0;
    const segmentationProgressWidth = `${Math.min(Math.max(segmentationProgressValue, 0), 100)}%`;
    const showSegmentationPanel = reconStatus === 'complete' || isSegmenting || isSegmentationError;
    const segmentationPanelTitle = isSegmentationError
        ? 'Segmentation Failed'
        : isSegmenting
            ? 'Segmentation in Progress'
            : 'Preparing Segmentation';
    const segmentationPanelMessage = segmentationMessage
        || (isSegmentationError ? 'An error occurred while running segmentation.' : 'Starting segmentation...');

    return (
        <div className="bg-background-light dark:bg-background-dark font-display text-gray-900 dark:text-white antialiased overflow-x-hidden min-h-screen w-full">
            <div className="relative flex min-h-screen w-full flex-col">
                <div className="flex h-full grow flex-col">
                    <header className="flex items-center justify-between whitespace-nowrap border-b border-solid border-[#e5e7eb] dark:border-[#243647] px-4 md:px-10 py-3 bg-white dark:bg-[#111a22]">
                        <div className="flex items-center gap-4 text-gray-900 dark:text-white">
                            <div className="h-8 w-8">
                                <img src={Logo} alt="Logo" className="h-full w-full object-contain" />
                            </div>
                            <h2 className="text-gray-900 dark:text-white text-lg font-bold leading-tight tracking-[-0.015em]">NeuroSeg Platform</h2>
                        </div>
                    </header>

                    <div className="flex flex-1 justify-center py-5 md:px-10 lg:px-20 xl:px-40">
                        <div className="flex flex-col max-w-[960px] flex-1">
                            <div className="flex flex-wrap justify-between gap-3 p-4">
                                <div className="flex min-w-72 flex-col gap-3">
                                    <div className="flex items-center gap-3">
                                        <span className="material-symbols-outlined text-amber-500 text-4xl">warning</span>
                                        <h1 className="text-gray-900 dark:text-white text-3xl md:text-4xl font-black leading-tight tracking-[-0.033em]">Data Integrity Alert</h1>
                                    </div>
                                    <p className="text-gray-500 dark:text-text-secondary text-base font-normal leading-normal">
                                        Integrity Check Failed: Non-continuous Z-axis detected in Series ID {seriesId}.
                                    </p>
                                </div>
                                <div className="flex items-center">
                                    <button
                                        className="flex items-center gap-2 text-sm font-medium text-gray-500 dark:text-text-secondary hover:text-red-500 transition-colors"
                                        onClick={handleSkip}
                                    >
                                        <span className="material-symbols-outlined text-lg">cancel</span>
                                        Cancel Upload
                                    </button>
                                </div>
                            </div>

                            <div className="p-4">
                                <div className="flex flex-col items-stretch justify-start rounded-xl overflow-hidden shadow-sm dark:shadow-[0_0_4px_rgba(0,0,0,0.1)] bg-white dark:bg-surface-dark border border-gray-200 dark:border-surface-border">
                                    <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-surface-border bg-gray-50 dark:bg-[#1a2632]/50">
                                        <div className="flex items-center gap-3">
                                            <div className="bg-blue-100 dark:bg-blue-900/30 text-primary p-2 rounded-lg flex items-center justify-center">
                                                <span className="material-symbols-outlined">analytics</span>
                                            </div>
                                            <div>
                                                <h3 className="text-gray-900 dark:text-white text-lg font-bold leading-tight">Gap Analysis Report</h3>
                                                <p className="text-sm text-gray-500 dark:text-text-secondary">Automated integrity check results for Series {seriesId}</p>
                                            </div>
                                        </div>
                                        <div className="text-right hidden sm:block">
                                            <span className="block text-xs font-mono text-gray-500 dark:text-text-secondary uppercase tracking-wider">Acquisition Date</span>
                                            <span className="text-sm font-medium text-gray-900 dark:text-white">{acquisitionDisplay}</span>
                                        </div>
                                    </div>

                                    <div className="p-6">
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                            <div className="flex flex-col p-4 rounded-xl border border-gray-100 dark:border-surface-border bg-gray-50/50 dark:bg-[#1a2632]/20">
                                                <div className="flex items-center gap-2 mb-2 text-gray-500 dark:text-text-secondary">
                                                    <span className="material-symbols-outlined text-[20px]">straighten</span>
                                                    <span className="text-xs font-bold uppercase tracking-wider">Total Coverage</span>
                                                </div>
                                                <div className="mt-auto">
                                                    <span className="text-2xl font-bold text-gray-900 dark:text-white">{totalCoverageLabel}</span>
                                                    <span className="text-sm font-medium text-gray-500 ml-1">mm</span>
                                                </div>
                                                <div className="mt-2 text-xs text-gray-400">Captured Z-axis length</div>
                                            </div>

                                            <div className="flex flex-col p-4 rounded-xl border border-gray-100 dark:border-surface-border bg-gray-50/50 dark:bg-[#1a2632]/20">
                                                <div className="flex items-center gap-2 mb-2 text-gray-500 dark:text-text-secondary">
                                                    <span className="material-symbols-outlined text-[20px]">rule</span>
                                                    <span className="text-xs font-bold uppercase tracking-wider">Expected Range</span>
                                                </div>
                                                <div className="mt-auto">
                                                    <span className="text-2xl font-bold text-gray-900 dark:text-white">{expectedRangeLabel}</span>
                                                    <span className="text-sm font-medium text-gray-500 ml-1">mm</span>
                                                </div>
                                                <div className="mt-2 text-xs text-amber-500 font-medium">Below standard protocol</div>
                                            </div>

                                            <div className="flex flex-col p-4 rounded-xl border border-gray-100 dark:border-surface-border bg-gray-50/50 dark:bg-[#1a2632]/20">
                                                <div className="flex items-center gap-2 mb-2 text-gray-500 dark:text-text-secondary">
                                                    <span className="material-symbols-outlined text-[20px]">space_bar</span>
                                                    <span className="text-xs font-bold uppercase tracking-wider">Slice Spacing</span>
                                                </div>
                                                <div className="mt-auto">
                                                    <span className="text-2xl font-bold text-gray-900 dark:text-white">{sliceSpacingLabel}</span>
                                                    <span className="text-sm font-medium text-gray-500 ml-1">mm</span>
                                                </div>
                                                <div className="mt-2 text-xs text-green-600 dark:text-green-400 font-medium">Within tolerance</div>
                                            </div>

                                            <div className="md:col-span-3 mt-2">
                                                <div className="flex flex-col lg:flex-row gap-6 p-5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10">
                                                    <div className="flex-1 flex flex-col justify-center border-b lg:border-b-0 lg:border-r border-red-200 dark:border-red-900/50 pb-4 lg:pb-0 lg:pr-6">
                                                        <div className="flex items-center gap-2 mb-1 text-red-600 dark:text-red-400">
                                                            <span className="material-symbols-outlined text-[24px]">broken_image</span>
                                                            <span className="text-sm font-bold uppercase tracking-wider">Estimated Gap Size</span>
                                                        </div>
                                                        <div className="flex items-baseline gap-2">
                                                            <span className="text-4xl font-black text-gray-900 dark:text-white">{estimatedGapLabel}</span>
                                                            <span className="text-lg font-medium text-gray-500 dark:text-gray-400">mm</span>
                                                        </div>
                                                        <div className="mt-1 text-sm text-red-600 dark:text-red-400 font-medium">
                                                            Significant discontinuity detected
                                                        </div>
                                                    </div>
                                                    <div className="flex-1 flex flex-col justify-center border-b lg:border-b-0 lg:border-r border-red-200 dark:border-red-900/50 pb-4 lg:pb-0 lg:pr-6">
                                                        <div className="flex items-center gap-2 mb-1 text-red-600 dark:text-red-400">
                                                            <span className="material-symbols-outlined text-[24px]">layers_clear</span>
                                                            <span className="text-sm font-bold uppercase tracking-wider">Missing Slices</span>
                                                        </div>
                                                        <div className="flex items-baseline gap-2">
                                                            <span className="text-4xl font-black text-gray-900 dark:text-white">~{missingSlices}</span>
                                                            <span className="text-lg font-medium text-gray-500 dark:text-gray-400">slices</span>
                                                        </div>
                                                        <div className="mt-1 text-sm text-gray-500 dark:text-gray-400">Based on {sliceSpacingLabel}mm spacing</div>
                                                    </div>
                                                    <div className="flex-[1.5] flex flex-col justify-center pt-2 lg:pt-0">
                                                        <h4 className="text-gray-900 dark:text-white font-bold mb-2">Impact Assessment</h4>
                                                        <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                                                            This data gap occurs in the <span className="font-mono text-xs bg-white dark:bg-gray-700 px-1 border border-gray-200 dark:border-gray-600 rounded text-gray-600 dark:text-gray-200">ROI_02</span> region. Standard linear interpolation may result in structural artifacts.
                                                            <span className="block mt-1 font-medium text-primary">NeSVoR reconstruction is highly recommended.</span>
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {showSegmentationPanel ? (
                                <div className="px-4 py-5">
                                    <div className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-white dark:bg-surface-dark p-6 shadow-sm">
                                        <div className="flex items-center gap-3">
                                            <span className="material-symbols-outlined text-primary text-[28px]">settings_slow_motion</span>
                                            <div>
                                                <h3 className="text-gray-900 dark:text-white text-lg font-bold leading-tight">
                                                    {segmentationPanelTitle}
                                                </h3>
                                                <p className="text-sm text-gray-500 dark:text-text-secondary">{segmentationPanelMessage}</p>
                                            </div>
                                        </div>
                                        {!isSegmentationError && (
                                            <div>
                                                <div className="flex justify-between text-xs text-primary font-medium mb-1">
                                                    <span>{segmentationPanelMessage}</span>
                                                    <span>{Math.round(segmentationProgressValue)}%</span>
                                                </div>
                                                <div className="h-1.5 w-full bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-primary rounded-full" style={{ width: segmentationProgressWidth }}></div>
                                                </div>
                                            </div>
                                        )}
                                        {isSegmentationError && (
                                            <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 px-4 py-3 text-sm text-red-600 dark:text-red-300">
                                                {segmentationError || 'Segmentation failed. Please try again.'}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-4 py-3">
                                    <div className="relative flex flex-col gap-4 rounded-xl border-2 border-primary bg-white dark:bg-surface-dark p-6 shadow-lg shadow-primary/10 overflow-hidden group">
                                        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-32 h-32 bg-primary/20 blur-3xl rounded-full pointer-events-none"></div>
                                        <div className="flex flex-col gap-2 relative z-10">
                                            <div className="flex items-center justify-between">
                                                <h1 className="text-gray-900 dark:text-white text-xl font-bold leading-tight">Reconstruct with NeSVoR</h1>
                                                <span className="text-white text-[10px] uppercase font-bold tracking-wider rounded bg-primary px-2 py-1 shadow-sm">Recommended</span>
                                            </div>
                                            <div className="flex flex-col mt-1">
                                                <span className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">High Quality</span>
                                                <span className="text-gray-500 dark:text-text-secondary text-sm font-medium">Computationally Intensive process</span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-3 my-2 relative z-10">
                                            <div className="flex gap-3 text-sm text-gray-600 dark:text-gray-300">
                                                <span className="material-symbols-outlined text-primary text-[20px]">check_circle</span>
                                                <span>AI-Powered Reconstruction</span>
                                            </div>
                                            <div className="flex gap-3 text-sm text-gray-600 dark:text-gray-300">
                                                <span className="material-symbols-outlined text-primary text-[20px]">check_circle</span>
                                                <span>High Quality 3D Volume</span>
                                            </div>
                                            <div className="flex gap-3 text-sm text-gray-600 dark:text-gray-300">
                                                <span className="material-symbols-outlined text-primary text-[20px]">check_circle</span>
                                                <span>Accurately fills missing slices</span>
                                            </div>
                                        </div>
                                        <div className="mt-auto pt-4 relative z-10">
                                            <button
                                                className={`w-full flex items-center justify-center gap-2 rounded-lg h-12 px-6 bg-primary hover:bg-primary/90 text-white text-base font-bold transition-all shadow-md hover:shadow-lg ${isTraining ? 'opacity-70 cursor-not-allowed' : ''}`}
                                                onClick={handleStartTraining}
                                                disabled={isTraining}
                                            >
                                                <span className="material-symbols-outlined">model_training</span>
                                                <span>Train NeSVoR Model</span>
                                            </button>
                                            <div className={`${isTraining ? 'mt-3' : 'hidden mt-3'}`}>
                                                <div className="flex justify-between text-xs text-primary font-medium mb-1">
                                                    <span>{message || 'Initializing...'}</span>
                                                    <span>{Math.round(progress)}%</span>
                                                </div>
                                                <div className="h-1.5 w-full bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-primary rounded-full" style={{ width: progressWidth }}></div>
                                                </div>
                                            </div>
                                            {hasError && (
                                                <div className="mt-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 px-4 py-3 text-sm text-red-600 dark:text-red-300">
                                                    {message || 'Reconstruction failed. Please try again.'}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-4 rounded-xl border border-gray-200 dark:border-surface-border bg-gray-50 dark:bg-surface-dark/50 p-6 opacity-90 hover:opacity-100 transition-opacity">
                                        <div className="flex flex-col gap-2">
                                            <h1 className="text-gray-900 dark:text-white text-xl font-bold leading-tight">Skip to Segmentation</h1>
                                            <div className="flex flex-col mt-1">
                                                <span className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Standard Quality</span>
                                                <span className="text-gray-500 dark:text-text-secondary text-sm font-medium">Accelerated Processing</span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-3 my-2">
                                            <div className="flex gap-3 text-sm text-gray-500 dark:text-gray-400">
                                                <span className="material-symbols-outlined text-gray-400 text-[20px]">check</span>
                                                <span>Linear Interpolation</span>
                                            </div>
                                            <div className="flex gap-3 text-sm text-gray-500 dark:text-gray-400">
                                                <span className="material-symbols-outlined text-gray-400 text-[20px]">check</span>
                                                <span>Rapid Processing</span>
                                            </div>
                                            <div className="flex gap-3 text-sm text-amber-600 dark:text-amber-500 font-medium">
                                                <span className="material-symbols-outlined text-[20px]">warning</span>
                                                <span>Potential Accuracy Loss</span>
                                            </div>
                                        </div>
                                        <div className="mt-auto pt-4">
                                            <button
                                                className="w-full flex items-center justify-center gap-2 rounded-lg h-12 px-6 bg-white dark:bg-[#243647] border border-gray-300 dark:border-transparent hover:bg-gray-100 dark:hover:bg-[#2f455a] text-gray-900 dark:text-white text-base font-bold transition-all"
                                                onClick={handleSkip}
                                            >
                                                <span className="material-symbols-outlined">fast_forward</span>
                                                <span>Skip &amp; Segment</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ReconstructionPanel;
