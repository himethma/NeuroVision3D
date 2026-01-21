import { useState, useCallback } from 'react';
import { Upload, FileUp, Brain, AlertCircle } from 'lucide-react';
import './FileUpload.css';

export default function FileUpload({ onUpload, disabled }) {
    const [dragActive, setDragActive] = useState(false);
    const [uploadType, setUploadType] = useState('nifti');
    const [selectedFiles, setSelectedFiles] = useState({ flair: null, t1ce: null, t2: null, t1: null });
    const [dicomFiles, setDicomFiles] = useState({ flair: [], t1ce: [], t2: [], t1: [] });
    const [error, setError] = useState('');

    const handleDrag = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'dragenter' || e.type === 'dragover') {
            setDragActive(true);
        } else if (e.type === 'dragleave') {
            setDragActive(false);
        }
    }, []);

    const handleDrop = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(false);

        const files = Array.from(e.dataTransfer.files);
        if (uploadType === 'nifti') {
            // Try to auto-detect modalities from filenames
            const flair = files.find(f => f.name.toLowerCase().includes('flair'));
            const t1ce = files.find(f => f.name.toLowerCase().includes('t1ce') || f.name.toLowerCase().includes('t1gd'));
            const t2 = files.find(f => f.name.toLowerCase().includes('t2') && !f.name.toLowerCase().includes('t2flair'));
            const t1 = files.find(f => /[_.]t1[_.]/.test(f.name.toLowerCase()) || f.name.toLowerCase().endsWith('_t1.nii') || f.name.toLowerCase().endsWith('_t1.nii.gz'));
            if (flair) setSelectedFiles(prev => ({ ...prev, flair }));
            if (t1ce) setSelectedFiles(prev => ({ ...prev, t1ce }));
            if (t2) setSelectedFiles(prev => ({ ...prev, t2 }));
            if (t1) setSelectedFiles(prev => ({ ...prev, t1 }));
        } else {
            setDicomFiles(files);
        }
    }, [uploadType]);

    const handleFileSelect = (type, isDicom = false) => (e) => {
        const files = Array.from(e.target.files);
        if (files.length > 0) {
            if (isDicom) {
                setDicomFiles(prev => ({ ...prev, [type]: files }));
            } else {
                setSelectedFiles(prev => ({ ...prev, [type]: files[0] }));
            }
            setError('');
        }
    };

    const handleUpload = async () => {
        setError('');

        try {
            if (uploadType === 'nifti') {
                if (!selectedFiles.flair || !selectedFiles.t1ce) {
                    setError('Please select both FLAIR and T1ce files');
                    return;
                }
                await onUpload(selectedFiles, 'nifti');
            } else {
                if (dicomFiles.flair.length === 0 || dicomFiles.t1ce.length === 0) {
                    setError('Please select DICOM folders for both FLAIR and T1ce modalities');
                    return;
                }
                await onUpload(dicomFiles, 'dicom');
            }
        } catch (err) {
            setError(err.message);
        }
    };

    const isReady = uploadType === 'nifti'
        ? selectedFiles.flair && selectedFiles.t1ce
        : dicomFiles.flair.length > 0 && dicomFiles.t1ce.length > 0;

    return (
        <div className="card file-upload">
            <div className="card-header">
                <h3 className="card-title">
                    <Upload size={20} />
                    Upload Brain Scan
                </h3>
            </div>

            <div className="upload-type-toggle">
                <button
                    className={`toggle-btn ${uploadType === 'nifti' ? 'active' : ''}`}
                    onClick={() => setUploadType('nifti')}
                >
                    NIfTI Files
                </button>
                <button
                    className={`toggle-btn ${uploadType === 'dicom' ? 'active' : ''}`}
                    onClick={() => setUploadType('dicom')}
                >
                    DICOM Series
                </button>
            </div>

            {uploadType === 'nifti' ? (
                <div className="nifti-inputs">
                    <div className="modality-section required">
                        <h4 className="section-label">Required Modalities</h4>
                        <div className="file-input-row">
                            <div className="file-input-group">
                                <label>FLAIR Volume</label>
                                <div
                                    className={`file-drop-zone ${selectedFiles.flair ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".nii,.nii.gz"
                                        onChange={handleFileSelect('flair')}
                                        id="flair-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="flair-input" className="drop-label">
                                        <FileUp size={24} />
                                        {selectedFiles.flair ? (
                                            <span className="file-name">{selectedFiles.flair.name}</span>
                                        ) : (
                                            <span>Drop FLAIR file or click to browse</span>
                                        )}
                                    </label>
                                </div>
                            </div>

                            <div className="file-input-group">
                                <label>T1ce Volume</label>
                                <div
                                    className={`file-drop-zone ${selectedFiles.t1ce ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".nii,.nii.gz"
                                        onChange={handleFileSelect('t1ce')}
                                        id="t1ce-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="t1ce-input" className="drop-label">
                                        <FileUp size={24} />
                                        {selectedFiles.t1ce ? (
                                            <span className="file-name">{selectedFiles.t1ce.name}</span>
                                        ) : (
                                            <span>Drop T1ce file or click to browse</span>
                                        )}
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="modality-section optional">
                        <h4 className="section-label">Optional Modalities</h4>
                        <div className="file-input-row">
                            <div className="file-input-group">
                                <label>T2 Volume</label>
                                <div
                                    className={`file-drop-zone ${selectedFiles.t2 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".nii,.nii.gz"
                                        onChange={handleFileSelect('t2')}
                                        id="t2-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="t2-input" className="drop-label">
                                        <FileUp size={20} />
                                        {selectedFiles.t2 ? (
                                            <span className="file-name">{selectedFiles.t2.name}</span>
                                        ) : (
                                            <span>Drop T2 file (optional)</span>
                                        )}
                                    </label>
                                </div>
                            </div>

                            <div className="file-input-group">
                                <label>T1 Volume</label>
                                <div
                                    className={`file-drop-zone ${selectedFiles.t1 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".nii,.nii.gz"
                                        onChange={handleFileSelect('t1')}
                                        id="t1-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="t1-input" className="drop-label">
                                        <FileUp size={20} />
                                        {selectedFiles.t1 ? (
                                            <span className="file-name">{selectedFiles.t1.name}</span>
                                        ) : (
                                            <span>Drop T1 file (optional)</span>
                                        )}
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="dicom-inputs">
                    <div className="modality-section required">
                        <h4 className="section-label">Required Modalities (DICOM Folders)</h4>
                        <div className="file-input-row">
                            <div className="file-input-group">
                                <label>FLAIR Series</label>
                                <div
                                    className={`file-drop-zone ${dicomFiles.flair.length > 0 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".dcm,.DCM,application/dicom"
                                        multiple
                                        webkitdirectory=""
                                        onChange={handleFileSelect('flair', true)}
                                        id="dicom-flair-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="dicom-flair-input" className="drop-label">
                                        <FileUp size={24} />
                                        {dicomFiles.flair.length > 0 ? (
                                            <span className="file-name">{dicomFiles.flair.length} FLAIR files</span>
                                        ) : (
                                            <span>Select FLAIR DICOM folder</span>
                                        )}
                                    </label>
                                </div>
                            </div>

                            <div className="file-input-group">
                                <label>T1ce Series</label>
                                <div
                                    className={`file-drop-zone ${dicomFiles.t1ce.length > 0 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".dcm,.DCM,application/dicom"
                                        multiple
                                        webkitdirectory=""
                                        onChange={handleFileSelect('t1ce', true)}
                                        id="dicom-t1ce-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="dicom-t1ce-input" className="drop-label">
                                        <FileUp size={24} />
                                        {dicomFiles.t1ce.length > 0 ? (
                                            <span className="file-name">{dicomFiles.t1ce.length} T1ce files</span>
                                        ) : (
                                            <span>Select T1ce DICOM folder</span>
                                        )}
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="modality-section optional">
                        <h4 className="section-label">Optional Modalities</h4>
                        <div className="file-input-row">
                            <div className="file-input-group">
                                <label>T2 Series</label>
                                <div
                                    className={`file-drop-zone ${dicomFiles.t2.length > 0 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".dcm,.DCM,application/dicom"
                                        multiple
                                        webkitdirectory=""
                                        onChange={handleFileSelect('t2', true)}
                                        id="dicom-t2-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="dicom-t2-input" className="drop-label">
                                        <FileUp size={20} />
                                        {dicomFiles.t2.length > 0 ? (
                                            <span className="file-name">{dicomFiles.t2.length} T2 files</span>
                                        ) : (
                                            <span>Select T2 folder (optional)</span>
                                        )}
                                    </label>
                                </div>
                            </div>

                            <div className="file-input-group">
                                <label>T1 Series</label>
                                <div
                                    className={`file-drop-zone ${dicomFiles.t1.length > 0 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input
                                        type="file"
                                        accept=".dcm,.DCM,application/dicom"
                                        multiple
                                        webkitdirectory=""
                                        onChange={handleFileSelect('t1', true)}
                                        id="dicom-t1-input"
                                        disabled={disabled}
                                    />
                                    <label htmlFor="dicom-t1-input" className="drop-label">
                                        <FileUp size={20} />
                                        {dicomFiles.t1.length > 0 ? (
                                            <span className="file-name">{dicomFiles.t1.length} T1 files</span>
                                        ) : (
                                            <span>Select T1 folder (optional)</span>
                                        )}
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {error && (
                <div className="upload-error">
                    <AlertCircle size={16} />
                    {error}
                </div>
            )}

            <button
                className="btn btn-primary w-full upload-btn"
                onClick={handleUpload}
                disabled={disabled || !isReady}
            >
                <Brain size={18} />
                Upload & Prepare for Segmentation
            </button>

            <p className="upload-hint text-muted">
                {uploadType === 'nifti'
                    ? 'Upload FLAIR and T1ce (required), plus T2 and T1 (optional) modalities (.nii or .nii.gz)'
                    : 'Upload DICOM folders for FLAIR and T1ce (required), plus T2 and T1 (optional). Each will be converted to NIfTI.'
                }
            </p>
        </div>
    );
}
