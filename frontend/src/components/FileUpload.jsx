import { useState, useCallback } from 'react';
import { Upload, FileUp, Brain, AlertCircle } from 'lucide-react';
import './FileUpload.css';

export default function FileUpload({ onUpload, disabled }) {
    const [dragActive, setDragActive] = useState(false);
    const [uploadType, setUploadType] = useState('nifti');
    const [selectedFiles, setSelectedFiles] = useState({ flair: null, t1ce: null });
    const [dicomFiles, setDicomFiles] = useState([]);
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
            // Try to auto-detect FLAIR and T1ce from filenames
            const flair = files.find(f => f.name.toLowerCase().includes('flair'));
            const t1ce = files.find(f => f.name.toLowerCase().includes('t1ce'));
            if (flair) setSelectedFiles(prev => ({ ...prev, flair }));
            if (t1ce) setSelectedFiles(prev => ({ ...prev, t1ce }));
        } else {
            setDicomFiles(files);
        }
    }, [uploadType]);

    const handleFileSelect = (type) => (e) => {
        const file = e.target.files[0];
        if (file) {
            if (type === 'dicom') {
                setDicomFiles(Array.from(e.target.files));
            } else {
                setSelectedFiles(prev => ({ ...prev, [type]: file }));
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
                if (dicomFiles.length === 0) {
                    setError('Please select DICOM files');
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
        : dicomFiles.length > 0;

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
            ) : (
                <div className="dicom-input">
                    <div
                        className={`file-drop-zone large ${dicomFiles.length > 0 ? 'has-file' : ''} ${dragActive ? 'drag-active' : ''}`}
                        onDragEnter={handleDrag}
                        onDragLeave={handleDrag}
                        onDragOver={handleDrag}
                        onDrop={handleDrop}
                    >
                        <input
                            type="file"
                            accept=".dcm,.DCM"
                            multiple
                            onChange={handleFileSelect('dicom')}
                            id="dicom-input"
                            disabled={disabled}
                        />
                        <label htmlFor="dicom-input" className="drop-label">
                            <FileUp size={32} />
                            {dicomFiles.length > 0 ? (
                                <span className="file-name">{dicomFiles.length} DICOM files selected</span>
                            ) : (
                                <span>Drop DICOM folder or click to browse</span>
                            )}
                        </label>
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
                    ? 'Upload FLAIR and T1ce modalities from BRaTS-format scans (.nii or .nii.gz)'
                    : 'Upload all DICOM files from a single MRI series. They will be converted to NIfTI format.'
                }
            </p>
        </div>
    );
}
