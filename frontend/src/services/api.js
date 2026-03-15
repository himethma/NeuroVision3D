import axios from 'axios';

const API_BASE = '/api';

const api = axios.create({
    baseURL: API_BASE,
    headers: {
        'Content-Type': 'application/json',
    },
});

// Upload endpoints
export const uploadDicom = async (dicomFiles) => {
    const formData = new FormData();

    // Add FLAIR files (required) - Convert FileList to Array for forEach
    Array.from(dicomFiles.flair).forEach(file => formData.append('flair_files', file));

    // Add T1ce files (required)
    Array.from(dicomFiles.t1ce).forEach(file => formData.append('t1ce_files', file));

    // Add optional T2 files
    if (dicomFiles.t2 && dicomFiles.t2.length > 0) {
        Array.from(dicomFiles.t2).forEach(file => formData.append('t2_files', file));
    }

    // Add optional T1 files
    if (dicomFiles.t1 && dicomFiles.t1.length > 0) {
        Array.from(dicomFiles.t1).forEach(file => formData.append('t1_files', file));
    }

    return api.post('/upload/dicom', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    });
};

export const uploadNifti = async (flairFile, t1ceFile, t2File = null, t1File = null) => {
    const formData = new FormData();
    formData.append('flair', flairFile);
    formData.append('t1ce', t1ceFile);
    if (t2File) {
        formData.append('t2', t2File);
    }
    if (t1File) {
        formData.append('t1', t1File);
    }
    return api.post('/upload/nifti', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    });
};

// Segmentation endpoints
export const runSegmentation = async (sessionId) => {
    return api.post(`/segment/${sessionId}`);
};

export const getSegmentationStatus = async (sessionId) => {
    return api.get(`/segment/${sessionId}/status`);
};

export const getSegmentationResult = async (sessionId) => {
    return api.get(`/segment/${sessionId}/result`);
};

// Visualization endpoints
export const getVolumeData = async (sessionId) => {
    return api.get(`/visualize/${sessionId}/volume`);
};

export const getOrthogonalSlices = async (sessionId, sliceIndices = null, modality = 'flair', selectedClasses = null) => {
    const params = { modality };
    if (sliceIndices) {
        if (sliceIndices.axial !== undefined) params.axial = sliceIndices.axial;
        if (sliceIndices.coronal !== undefined) params.coronal = sliceIndices.coronal;
        if (sliceIndices.sagittal !== undefined) params.sagittal = sliceIndices.sagittal;
    }
    if (selectedClasses) {
        params.class_1 = selectedClasses[1] ?? true;
        params.class_2 = selectedClasses[2] ?? true;
        params.class_3 = selectedClasses[3] ?? true;
    }
    return api.get(`/visualize/${sessionId}/slices`, { params });
};


// Analysis endpoints
export const runAnalysis = async (sessionId, llmSettings = null) => {
    const body = llmSettings ? { llm_settings: llmSettings } : {};
    return api.post(`/analyze/${sessionId}`, body);
};

export const getAnalysisResult = async (sessionId) => {
    return api.get(`/analyze/${sessionId}/result`);
};

// Chat endpoints (uses raw fetch for SSE streaming support)
export const sendChatMessage = (sessionId, message, viewMode, llmSettings, images = [], tool = null, conversationId = null) => {
    const body = {
        message,
        view_mode: viewMode,
        llm_settings: llmSettings,
    };

    if (conversationId) {
        body.conversation_id = conversationId;
    }

    if (images.length > 0) {
        body.images = images.map((img) => ({
            plane: img.plane,
            slice_index: img.sliceIndex,
            base64: img.base64,
        }));
    }

    if (tool) {
        body.tool = tool;
    }

    return fetch(`/api/chat/${sessionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
};

export const clearChatHistory = (sessionId) => api.delete(`/chat/${sessionId}/history`);

export const getChatConversations = (sessionId) =>
    api.get(`/chat/${sessionId}/conversations`);

export const getChatConversation = (sessionId, convId) =>
    api.get(`/chat/${sessionId}/conversations/${convId}`);

export const deleteChatConversation = (sessionId, convId) =>
    api.delete(`/chat/${sessionId}/conversations/${convId}`);

// LiveKit voice mode token
export const getVoiceChatToken = (sessionId, body) =>
    api.post(`/voice-chat/token?session_id=${sessionId}`, body);

// MedASR transcription endpoint
export const transcribeAudio = async (audioBuffer, sampleRate, signal) => {
    const blob = new Blob([audioBuffer], { type: 'application/octet-stream' });
    const formData = new FormData();
    formData.append('audio', blob, 'audio.pcm');

    return api.post(`/transcribe?sample_rate=${sampleRate}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal,
    });
};

// Session management
export const deleteSession = async (sessionId) => {
    return api.delete(`/session/${sessionId}`);
};

// Health check
export const healthCheck = async () => {
    return api.get('/health');
};

// NeSVoR reconstruction endpoints
export const trainNesvor = async (sessionId) => {
    return api.post(`/nesvor/train/${sessionId}`);
};

export const getReconstructionStatus = async (sessionId) => {
    return api.get(`/nesvor/${sessionId}/status`);
};

// Project save/load endpoints
export const saveProject = async (sessionId) => {
    return api.get(`/project/save/${sessionId}`, {
        responseType: 'blob'
    });
};

export const loadProject = async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/project/load', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
    });
};

export default api;
