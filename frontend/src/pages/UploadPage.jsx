import { useNavigate } from 'react-router-dom';
import { Brain, Upload, FolderOpen, Clock, ArrowRight, Shield } from 'lucide-react';
import { useSessionContext } from '../context/SessionContext';
import { useState, useRef } from 'react';
import './UploadPage.css';

function UploadPage() {
    const navigate = useNavigate();
    const { uploadFiles, loadFromProject, status: sessionStatus } = useSessionContext();
    const [uploadType, setUploadType] = useState('nifti');
    const [niftiFiles, setNiftiFiles] = useState({ flair: null, t1ce: null, t2: null, t1: null });
    const [dicomFolders, setDicomFolders] = useState({ flair: null, t1ce: null, t2: null, t1: null });
    const [isUploading, setIsUploading] = useState(false);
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

    const handleUpload = async () => {
        setIsUploading(true);
        setUploadError(null);

        try {
            if (uploadType === 'nifti') {
                if (!niftiFiles.flair || !niftiFiles.t1ce) {
                    throw new Error('FLAIR and T1ce files are required');
                }
                await uploadFiles(niftiFiles, 'nifti');
            } else {
                if (!dicomFolders.flair || !dicomFolders.t1ce) {
                    throw new Error('FLAIR and T1ce folders are required');
                }
                await uploadFiles(dicomFolders, 'dicom');
            }
            navigate('/dashboard');
        } catch (error) {
            setUploadError(error.message);
        } finally {
            setIsUploading(false);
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

    const canUpload = uploadType === 'nifti'
        ? (niftiFiles.flair && niftiFiles.t1ce)
        : (dicomFolders.flair && dicomFolders.t1ce);

    return (
        <div className="upload-page">
            <header className="upload-header">
                <div className="upload-header-left">
                    <Brain className="header-icon" />
                    <span className="header-title">NeuroSeg Platform</span>
                </div>
                <div className="upload-header-right">
                    <div className="system-status">
                        <span className="status-dot"></span>
                        <span>System Status: AI Server Ready</span>
                    </div>
                    <button
                        className="btn btn-secondary"
                        onClick={() => projectFileInputRef.current?.click()}
                    >
                        <FolderOpen size={16} />
                        Open Project
                    </button>
                    <input
                        type="file"
                        ref={projectFileInputRef}
                        onChange={handleProjectFileSelect}
                        accept=".nvis"
                        style={{ display: 'none' }}
                    />
                </div>
            </header>

            <main className="upload-main">
                <div className="upload-hero">
                    <h1>Multi-Modality Upload</h1>
                    <p>Select your data format and map the required MRI sequences. Ensure all required modalities are present before processing.</p>
                </div>

                {uploadError && (
                    <div className="upload-error">
                        <span>{uploadError}</span>
                    </div>
                )}

                <div className="upload-cards">
                    {/* NIfTI Upload Card */}
                    <div
                        className={`upload-card ${uploadType === 'nifti' ? 'active' : ''}`}
                        onClick={() => setUploadType('nifti')}
                    >
                        <div className="upload-card-header">
                            <Upload className="card-icon" />
                            <h3>Upload NIfTI Files</h3>
                        </div>
                        <p className="upload-card-description">
                            Individual volume upload. Map each file to its sequence.
                        </p>

                        <div className="modality-list">
                            <ModalityInput
                                label="FLAIR"
                                required
                                file={niftiFiles.flair}
                                onFileSelect={(e) => handleNiftiFileSelect('flair', e)}
                                accept=".nii,.nii.gz"
                                disabled={uploadType !== 'nifti'}
                            />
                            <ModalityInput
                                label="T1ce"
                                required
                                file={niftiFiles.t1ce}
                                onFileSelect={(e) => handleNiftiFileSelect('t1ce', e)}
                                accept=".nii,.nii.gz"
                                disabled={uploadType !== 'nifti'}
                            />
                            <ModalityInput
                                label="T1"
                                file={niftiFiles.t1}
                                onFileSelect={(e) => handleNiftiFileSelect('t1', e)}
                                accept=".nii,.nii.gz"
                                disabled={uploadType !== 'nifti'}
                            />
                            <ModalityInput
                                label="T2"
                                file={niftiFiles.t2}
                                onFileSelect={(e) => handleNiftiFileSelect('t2', e)}
                                accept=".nii,.nii.gz"
                                disabled={uploadType !== 'nifti'}
                            />
                        </div>
                    </div>

                    {/* DICOM Upload Card */}
                    <div
                        className={`upload-card ${uploadType === 'dicom' ? 'active' : ''}`}
                        onClick={() => setUploadType('dicom')}
                    >
                        <div className="upload-card-header">
                            <FolderOpen className="card-icon" />
                            <h3>Upload DICOM Series</h3>
                        </div>
                        <p className="upload-card-description">
                            Directory upload. Select folders for each required series.
                        </p>

                        <div className="modality-list">
                            <ModalityInput
                                label="FLAIR"
                                required
                                file={dicomFolders.flair}
                                onFileSelect={(e) => handleDicomFolderSelect('flair', e)}
                                directory
                                disabled={uploadType !== 'dicom'}
                            />
                            <ModalityInput
                                label="T1ce"
                                required
                                file={dicomFolders.t1ce}
                                onFileSelect={(e) => handleDicomFolderSelect('t1ce', e)}
                                directory
                                disabled={uploadType !== 'dicom'}
                            />
                            <ModalityInput
                                label="T2"
                                required
                                file={dicomFolders.t2}
                                onFileSelect={(e) => handleDicomFolderSelect('t2', e)}
                                directory
                                disabled={uploadType !== 'dicom'}
                            />
                            <ModalityInput
                                label="T1"
                                file={dicomFolders.t1}
                                onFileSelect={(e) => handleDicomFolderSelect('t1', e)}
                                directory
                                disabled={uploadType !== 'dicom'}
                            />
                        </div>
                    </div>
                </div>

                <div className="upload-actions">
                    <button
                        className="btn btn-primary btn-large"
                        onClick={handleUpload}
                        disabled={!canUpload || isUploading}
                    >
                        {isUploading ? 'Processing...' : 'Start Processing'}
                        <ArrowRight size={20} />
                    </button>
                </div>

                {/* Recent Projects Section */}
                <div className="recent-projects">
                    <div className="recent-projects-header">
                        <h3>Recent Projects</h3>
                        <button className="btn btn-link">
                            View All <ArrowRight size={14} />
                        </button>
                    </div>
                    <div className="recent-projects-list">
                        <div className="recent-project-item placeholder">
                            <Clock size={16} />
                            <span>No recent projects</span>
                        </div>
                    </div>
                </div>
            </main>

            <footer className="upload-footer">
                <Shield size={14} />
                <span>HIPAA & GDPR Compliant. Data processed locally. No PHI is stored on external servers.</span>
            </footer>
        </div>
    );
}

function ModalityInput({ label, required, file, onFileSelect, accept, directory, disabled }) {
    const inputRef = useRef(null);
    const fileCount = file instanceof FileList ? file.length : (file ? 1 : 0);
    const fileName = file instanceof FileList
        ? `${file.length} files selected`
        : (file?.name || null);

    return (
        <div className={`modality-input ${file ? 'has-file' : ''} ${disabled ? 'disabled' : ''}`}>
            <div className="modality-info">
                <span className="modality-label">{label}</span>
                <span className={`modality-badge ${required ? 'required' : 'optional'}`}>
                    {required ? 'Required' : 'Optional'}
                </span>
            </div>
            <button
                className="modality-select-btn"
                onClick={(e) => {
                    e.stopPropagation();
                    if (!disabled) inputRef.current?.click();
                }}
                disabled={disabled}
            >
                {fileName || (directory ? 'Select Folder' : 'Select File')}
            </button>
            <input
                ref={inputRef}
                type="file"
                accept={accept}
                onChange={onFileSelect}
                style={{ display: 'none' }}
                {...(directory ? { webkitdirectory: '', directory: '' } : {})}
            />
        </div>
    );
}

export default UploadPage;
