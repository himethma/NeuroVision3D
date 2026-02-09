import { useNavigate } from 'react-router-dom';
import { useSessionContext } from '../context/SessionContext';
import { useState, useRef } from 'react';

function UploadPage() {
    const navigate = useNavigate();
    const { uploadFiles, loadFromProject, startSegmentation } = useSessionContext();
    const [niftiFiles, setNiftiFiles] = useState({ flair: null, t1ce: null, t2: null, t1: null });
    const [dicomFolders, setDicomFolders] = useState({ flair: null, t1ce: null, t2: null, t1: null });
    const [uploadingType, setUploadingType] = useState(null);
    const [uploadError, setUploadError] = useState(null);

    const projectFileInputRef = useRef(null);

    const handleNiftiFileSelect = (modality, event) => {
        const file = event.target.files?.[0];
        if (file) {
            setNiftiFiles(prev => ({ ...prev, [modality]: file }));
            setUploadError(null);
        }
    };

    const handleDicomFolderSelect = (modality, event) => {
        const files = event.target.files;
        if (files && files.length > 0) {
            setDicomFolders(prev => ({ ...prev, [modality]: files }));
            setUploadError(null);
        }
    };

    const handleUpload = async (type) => {
        setUploadingType(type);
        setUploadError(null);

        try {
            let uploadResult;
            if (type === 'nifti') {
                if (!niftiFiles.flair || !niftiFiles.t1ce) {
                    throw new Error('FLAIR and T1ce files are required');
                }
                uploadResult = await uploadFiles(niftiFiles, 'nifti');
            } else {
                if (!dicomFolders.flair || !dicomFolders.t1ce || !dicomFolders.t2) {
                    throw new Error('FLAIR, T1ce, and T2 folders are required');
                }
                uploadResult = await uploadFiles(dicomFolders, 'dicom');
            }
            const session = uploadResult?.sessionId;
            if (!session) {
                throw new Error('Failed to create a session for processing');
            }

            if (uploadResult?.needsReconstruction) {
                navigate('/dashboard');
                return;
            }

            const segmentationResult = await startSegmentation(session);
            if (!segmentationResult?.ok) {
                throw new Error(segmentationResult?.error || 'Segmentation failed');
            }
            navigate('/dashboard');
        } catch (error) {
            setUploadError(error.message);
        } finally {
            setUploadingType(null);
        }
    };

    const handleProjectFileSelect = async (event) => {
        const file = event.target.files?.[0];
        if (file) {
            try {
                await loadFromProject(file);
                navigate('/dashboard');
            } catch (error) {
                setUploadError('Failed to load project: ' + error.message);
            }
            event.target.value = '';
        }
    };

    const canUploadNifti = Boolean(niftiFiles.flair && niftiFiles.t1ce);
    const canUploadDicom = Boolean(dicomFolders.flair && dicomFolders.t1ce && dicomFolders.t2);
    const isUploading = uploadingType !== null;

    return (
        <div className="min-h-screen bg-background-light text-slate-900 dark:bg-background-dark dark:text-white antialiased font-body selection:bg-primary selection:text-white overflow-x-hidden">
            <div className="flex min-h-screen flex-col">
                <header className="sticky top-0 z-50 flex items-center justify-between whitespace-nowrap border-b border-solid border-slate-200 bg-background-light/80 px-6 py-3 backdrop-blur-md dark:border-[#243647] dark:bg-background-dark/80 lg:px-10">
                    <div className="flex items-center gap-4">
                        <div className="h-8 w-8 text-primary">
                            <svg className="h-full w-full" fill="none" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                                <path d="M42.4379 44C42.4379 44 36.0744 33.9038 41.1692 24C46.8624 12.9336 42.2078 4 42.2078 4L7.01134 4C7.01134 4 11.6577 12.932 5.96912 23.9969C0.876273 33.9029 7.27094 44 7.27094 44L42.4379 44Z" fill="currentColor"></path>
                            </svg>
                        </div>
                        <h2 className="text-lg font-bold leading-tight tracking-[-0.015em] font-display lg:text-xl">
                            NeuroSeg Platform
                        </h2>
                    </div>
                    <div className="flex gap-3">
                        <button
                            type="button"
                            className="group hidden h-10 items-center justify-center gap-2 overflow-hidden rounded-lg bg-slate-200 px-4 text-sm font-bold leading-normal tracking-[0.015em] text-slate-900 transition-all hover:bg-slate-300 dark:bg-[#243647] dark:text-white dark:hover:bg-[#324a61] sm:flex"
                            onClick={() => projectFileInputRef.current?.click()}
                        >
                            <span className="material-symbols-outlined text-[20px]">folder_open</span>
                            <span className="truncate">Load Saved Project</span>
                        </button>
                        <input
                            type="file"
                            ref={projectFileInputRef}
                            onChange={handleProjectFileSelect}
                            accept=".nvis"
                            className="hidden"
                        />
                    </div>
                </header>

                <main className="flex flex-1 justify-center px-4 py-8 md:px-8 lg:py-12">
                    <div className="flex w-full max-w-[1024px] flex-1 flex-col gap-6">
                        <div className="flex justify-center">
                            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1">
                                <span className="relative flex h-2 w-2">
                                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
                                </span>
                                <p className="text-xs font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                                    System Status: AI Server Ready
                                </p>
                            </div>
                        </div>

                        <div className="mb-4 flex flex-col gap-3 text-center">
                            <h1 className="text-4xl font-black leading-tight tracking-[-0.033em] text-slate-900 dark:text-white md:text-5xl font-display">
                                Multi-Modality Upload
                            </h1>
                            <p className="mx-auto max-w-2xl text-base font-normal leading-normal text-slate-500 dark:text-[#93adc8] md:text-lg">
                                Select your data format and map the required MRI sequences. Ensure all required modalities are present before processing.
                            </p>
                        </div>

                        {uploadError && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                                {uploadError}
                            </div>
                        )}

                        <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-2">
                            <UploadCard
                                title="Upload Nifti Files"
                                description="Individual volume upload. Map each file to its sequence."
                                image="https://lh3.googleusercontent.com/aida-public/AB6AXuDVHpsNVBwn_3CQ17p0wuPYpMHtrKONSLpgxEztFStgC7sZRDSpWTWonOj--E-U3cpyLnxywMl2flGenjBJKrnSuB9kiJeySb4cy5giqt6IyrTc2Nd1sk9sFfMbiYh4vZ9M3HrK0Bbh_l3T4B-Ji1zi0iIrGxcXH0IuwIZQE2G3qQ9k9-0Fqk8wKsB6Zklm9VOhGIL2NU5Q3XITk8Lq0oJa_NyZHEmgbTCbTtSfwph9Ngn9eeTAxZWwM8jiPLBSq-wWP_y4UHvYtCQ"
                                icon="description"
                                rows={[
                                    {
                                        key: 'flair',
                                        label: 'FLAIR',
                                        required: true,
                                        file: niftiFiles.flair,
                                        onSelect: (e) => handleNiftiFileSelect('flair', e),
                                        accept: '.nii,.nii.gz,.gz',
                                    },
                                    {
                                        key: 't1ce',
                                        label: 'T1ce',
                                        required: true,
                                        file: niftiFiles.t1ce,
                                        onSelect: (e) => handleNiftiFileSelect('t1ce', e),
                                        accept: '.nii,.nii.gz,.gz',
                                    },
                                    {
                                        key: 't1',
                                        label: 'T1',
                                        required: false,
                                        file: niftiFiles.t1,
                                        onSelect: (e) => handleNiftiFileSelect('t1', e),
                                        accept: '.nii,.nii.gz,.gz',
                                    },
                                    {
                                        key: 't2',
                                        label: 'T2',
                                        required: false,
                                        file: niftiFiles.t2,
                                        onSelect: (e) => handleNiftiFileSelect('t2', e),
                                        accept: '.nii,.nii.gz,.gz',
                                    },
                                ]}
                                rowIcon="upload_file"
                                actionLabel={uploadingType === 'nifti' ? 'Processing...' : 'Start Processing'}
                                actionDisabled={!canUploadNifti || isUploading}
                                onAction={() => handleUpload('nifti')}
                                helperText="Requires all mandatory fields"
                            />

                            <UploadCard
                                title="Upload DICOM Series"
                                description="Directory upload. Select folders for each required series."
                                image="https://lh3.googleusercontent.com/aida-public/AB6AXuBBnHHzp5cPiD0_0P_n3Y6SZXUDwm_UvuT1FwmluFqgyoFiCc_-kGl2naDxC3JlZ_a-5h-n5eAUcyifZC6MuLpvXoo9aeWlPsRlgX0vDyg092RA4ob6tcftZELjVYQHWKOMjAAJtDfg6BVuwokDxoVz2ndCi15kW7B0vHuiLcJkBhkxTp96eQAvhJQxmWnWcgYOyT-bTuhk4HqulwL9voHYOHPEj-Q6ceLFP2D1FKX21_j07SaPnDBSDfj0vovelHVaSxZgxv5qLdo"
                                icon="folder_zip"
                                rows={[
                                    {
                                        key: 'flair',
                                        label: 'FLAIR',
                                        required: true,
                                        file: dicomFolders.flair,
                                        onSelect: (e) => handleDicomFolderSelect('flair', e),
                                        directory: true,
                                    },
                                    {
                                        key: 't1ce',
                                        label: 'T1ce',
                                        required: true,
                                        file: dicomFolders.t1ce,
                                        onSelect: (e) => handleDicomFolderSelect('t1ce', e),
                                        directory: true,
                                    },
                                    {
                                        key: 't2',
                                        label: 'T2',
                                        required: true,
                                        file: dicomFolders.t2,
                                        onSelect: (e) => handleDicomFolderSelect('t2', e),
                                        directory: true,
                                    },
                                    {
                                        key: 't1',
                                        label: 'T1',
                                        required: false,
                                        file: dicomFolders.t1,
                                        onSelect: (e) => handleDicomFolderSelect('t1', e),
                                        directory: true,
                                    },
                                ]}
                                rowIcon="folder_open"
                                actionLabel={uploadingType === 'dicom' ? 'Processing...' : 'Start Processing'}
                                actionDisabled={!canUploadDicom || isUploading}
                                onAction={() => handleUpload('dicom')}
                                helperText="Requires all mandatory folders"
                            />
                        </div>

                        <div className="mt-8 border-t border-slate-200 pt-8 dark:border-[#243647]">
                            <div className="mb-4 flex items-center justify-between px-2">
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display">Recent Projects</h3>
                                <button type="button" className="flex items-center gap-1 text-sm font-medium text-primary hover:text-primary/80">
                                    View All <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                                </button>
                            </div>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                <RecentProjectCard
                                    name="Patient_042_FLAIR"
                                    status="active"
                                    updated="Last edited 2 hours ago"
                                    tags={[
                                        { label: 'Tumor Seg', tone: 'blue' },
                                        { label: 'AI', tone: 'purple' },
                                    ]}
                                />
                                <RecentProjectCard
                                    name="Patient_039_T1c"
                                    status="idle"
                                    updated="Last edited yesterday"
                                    tags={[
                                        { label: 'Volumetry', tone: 'orange' },
                                    ]}
                                />
                                <RecentProjectCard
                                    name="Patient_035_DWI"
                                    status="idle"
                                    updated="Last edited 3 days ago"
                                    tags={[
                                        { label: 'Draft', tone: 'slate' },
                                    ]}
                                />
                            </div>
                        </div>

                        <footer className="mt-8 pb-8 text-center">
                            <div className="inline-flex items-center gap-2 text-xs text-slate-400 dark:text-slate-600">
                                <span className="material-symbols-outlined text-[14px]">lock</span>
                                <p>HIPAA &amp; GDPR Compliant. Data processed locally. No PHI is stored on external servers.</p>
                            </div>
                        </footer>
                    </div>
                </main>
            </div>
        </div>
    );
}

function UploadCard({
    title,
    description,
    image,
    icon,
    rows,
    rowIcon,
    actionLabel,
    actionDisabled,
    onAction,
    helperText,
}) {
    return (
        <div className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-surface-light shadow-sm transition-all duration-300 hover:border-primary/50 dark:border-[#243647] dark:bg-surface-dark">
            <div
                className="relative h-32 w-full overflow-hidden bg-cover bg-center"
                style={{ backgroundImage: `url("${image}")` }}
            >
                <div className="absolute inset-0 bg-gradient-to-t from-surface-light to-transparent opacity-90 dark:from-surface-dark"></div>
                <div className="absolute inset-0 flex items-center justify-center opacity-30 transition-all duration-500 group-hover:scale-110 group-hover:opacity-100">
                    <span className="material-symbols-outlined text-5xl text-primary">{icon}</span>
                </div>
            </div>
            <div className="flex flex-1 flex-col p-6 pt-2">
                <div className="mb-4">
                    <h3 className="mb-1 text-xl font-bold text-slate-900 dark:text-white font-display">{title}</h3>
                    <p className="text-sm text-slate-500 dark:text-[#93adc8]">{description}</p>
                </div>
                <div className="mb-6 flex flex-col gap-3">
                    {rows.map((row) => (
                        <ModalityRow key={row.key} icon={rowIcon} {...row} />
                    ))}
                </div>
                <div className="mt-auto flex flex-col gap-3">
                    <button
                        type="button"
                        className={`flex h-12 w-full items-center justify-center gap-2 rounded-lg px-6 text-sm font-bold transition-all ${
                            actionDisabled
                                ? 'cursor-not-allowed bg-slate-300 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                                : 'bg-primary text-white shadow-sm hover:bg-primary/90'
                        }`}
                        disabled={actionDisabled}
                        onClick={onAction}
                    >
                        <span className="material-symbols-outlined">play_circle</span>
                        <span>{actionLabel}</span>
                    </button>
                    <div className="text-center text-[10px] text-slate-400">{helperText}</div>
                </div>
            </div>
        </div>
    );
}

function ModalityRow({ label, required, file, onSelect, accept, directory, icon }) {
    const fileCount = file instanceof FileList ? file.length : file ? 1 : 0;
    const fileName = file instanceof FileList ? `${file.length} files selected` : file?.name;
    const hasFile = fileCount > 0;
    const statusText = hasFile
        ? fileName
        : required
            ? 'Missing'
            : directory
                ? 'Select Folder'
                : 'Select File';
    const statusTone = hasFile ? 'text-primary' : 'text-slate-400';

    return (
        <label className="group/item flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-3 transition-all hover:border-primary/50 hover:bg-primary/5 dark:border-slate-600 dark:bg-surface-dark/50">
            <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded bg-slate-200 text-slate-500 transition-colors group-hover/item:text-primary dark:bg-[#243647]">
                    <span className="material-symbols-outlined text-lg">{icon}</span>
                </div>
                <div>
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{label}</p>
                    <p
                        className={`text-[10px] uppercase tracking-wide ${
                            required ? 'font-bold text-amber-500' : 'font-medium text-slate-400'
                        }`}
                    >
                        {required ? 'Required' : 'Optional'}
                    </p>
                </div>
            </div>
            <div className="flex items-center gap-2">
                <span className={`text-xs transition-colors group-hover/item:text-primary ${statusTone}`}>
                    {statusText}
                </span>
            </div>
            <input
                type="file"
                accept={accept}
                onChange={onSelect}
                className="hidden"
                {...(directory ? { webkitdirectory: '', directory: '' } : {})}
            />
        </label>
    );
}

function RecentProjectCard({ name, status, updated, tags }) {
    const statusDot = status === 'active' ? 'bg-emerald-500' : 'bg-transparent';
    return (
        <div className="group cursor-pointer rounded-lg border border-slate-200 bg-surface-light p-4 transition-all hover:border-primary/50 dark:border-[#243647] dark:bg-surface-dark">
            <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-slate-400">person</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{name}</span>
                </div>
                <span className={`h-2 w-2 rounded-full ${statusDot}`}></span>
            </div>
            <p className="mb-3 text-xs text-slate-500 dark:text-[#93adc8]">{updated}</p>
            <div className="flex gap-2">
                {tags.map((tag) => (
                    <span
                        key={tag.label}
                        className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                            tag.tone === 'blue'
                                ? 'border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                : tag.tone === 'purple'
                                    ? 'border-purple-500/20 bg-purple-500/10 text-purple-600 dark:text-purple-400'
                                    : tag.tone === 'orange'
                                        ? 'border-orange-500/20 bg-orange-500/10 text-orange-600 dark:text-orange-400'
                                        : 'border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-400'
                        }`}
                    >
                        {tag.label}
                    </span>
                ))}
            </div>
        </div>
    );
}

export default UploadPage;
