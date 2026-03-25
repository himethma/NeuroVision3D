# NeuroVision3D — System Architecture

```mermaid
flowchart TB
    subgraph External["🌐 External Services"]
        User["👤 User (Radiologist / Patient)"]
        LLM_Providers["🤖 LLM Providers"]
        Personaplex["🎙️ Personaplex Voice AI\n(RunPod)"]
    end

    subgraph Frontend["⚛️ Frontend (React + Vite)"]
        direction TB
        App["📱 App Router\n(React Router)"]
        UploadPage["📤 Upload Page\n(DICOM / NIfTI)"]
        DashboardShell["📊 Dashboard Shell\n(Tab Navigation)"]
        MriViewPage["🧠 MRI View Page\n(3D + Orthogonal Slices)"]
        AiAnalysisPage["🔬 AI Analysis Page\n(Radiomics + Chat)"]

        App --> UploadPage
        App --> DashboardShell
        DashboardShell --> MriViewPage
        DashboardShell --> AiAnalysisPage

        subgraph Frontend_Components
            Viewer3D["🎮 Viewer3D\n(Three.js / WebGL)"]
            SliceViewer["🖼️ Slice Viewer\n(Axial / Coronal / Sagittal)"]
            ReconstructionPanel["🔧 Reconstruction Panel\n(NeSVoR Workflow)"]
        end

        subgraph AiAnalysisComponents
            AiAnalysisPatient["🏥 Patient View"]
            AiAnalysisRadiologist["👨‍⚕️ Radiologist View"]
            AiAnalysisCopilot["💬 Copilot Assistant"]
            VoiceChat["🎤 Voice Chat"]
            ExportReport["📄 PDF Export"]
        end

        AiAnalysisPage --> AiAnalysisComponents
        MriViewPage --> Frontend_Components
        MriViewPage --> Viewer3D
        MriViewPage --> SliceViewer
        MriViewPage --> ReconstructionPanel
    end

    subgraph Backend["🐍 Backend (Python FastAPI)"]
        direction TB
        API["🚏 API Router\n(FastAPI)"]

        subgraph Backend_Services
            DicomConverter["📦 DICOM Converter\n(dcm2niix)"]
            SliceValidator["✅ Slice Validator"]
            Segmentation["🧠 3D UNet Segmentation\n(TensorFlow/Keras)"]
            Radiomics["📈 Radiomics Analyzer\n(SimpleITK + scikit-image)"]
            LLM_Analyzer["🩺 LLM Clinical Analyzer\n(Vision LLM)"]
            ChatAgent["💬 Chat Agent\n(LangGraph + Tool Calling)"]
            VoiceContext["🗣️ Voice Context Builder"]
            NeSVoR["🔬 NeSVoR Reconstruction\n(PyTorch)"]
            ModalityReg["🗺️ Modality Registration\n(SimpleITK)"]
            MedASR["🎙️ MedASR Transcription\n(Whisper-based)"]
            ProjectService["💾 Project Service\n(.nvis save/load)"]
            Visualization["🎨 Visualization\n(Volume / Slices / MIP)"]
        end

        API --> DicomConverter
        API --> SliceValidator
        API --> Segmentation
        API --> Radiomics
        API --> LLM_Analyzer
        API --> ChatAgent
        API --> VoiceContext
        API --> NeSVoR
        API --> ModalityReg
        API --> MedASR
        API --> ProjectService
        API --> Visualization
    end

    subgraph ML_Models["🧮 ML Models"]
        UNet["🧠 3D UNet\n(model_3D_UNet.keras)"]
        NeSVoR_Model["🔬 NeSVoR Network\n(NeSVoR submodule)"]
        MedASR_Model["🎙️ MedASR\n(Whisper-based)"]
    end

    subgraph Storage["💿 Storage (Session-Based)"]
        Uploads["📁 uploads/{session_id}/\n(DICOM / NIfTI)"]
        Results["📁 results/{session_id}/\n(Masks / Slices / Reports)"]
    end

    %% Frontend -> Backend
    Frontend -->|"HTTP / SSE / WebSocket"| API

    %% Backend -> ML Models
    Segmentation --> UNet
    NeSVoR --> NeSVoR_Model
    MedASR --> MedASR_Model

    %% Backend -> Storage
    DicomConverter --> Uploads
    Segmentation --> Results
    Visualization --> Results
    Radiomics --> Results
    ProjectService --> Uploads

    %% Backend -> External
    LLM_Analyzer --> LLM_Providers
    ChatAgent --> LLM_Providers
    VoiceChat -->|"WebSocket"| Personaplex
    MedASR --> Personaplex

    %% Key Data Flows
    style Frontend fill:#1a1a2e,color:#e0e0e0
    style Backend fill:#16213e,color:#e0e0e0
    style ML_Models fill:#0f3460,color:#e0e0e0
    style Storage fill:#1a1a2e,color:#e0e0e0
    style External fill:#1a1a2e,color:#e0e0e0
```

---

## Component Legend

### Frontend (React 19 + Vite 7 + Tailwind CSS)

| Component | File | Responsibility |
|---|---|---|
| `App` | `frontend/src/App.jsx` | Route definitions — `/` → Upload, `/dashboard/*` → Dashboard |
| `UploadPage` | `frontend/src/pages/UploadPage.jsx` | DICOM/NIfTI file upload (FLAIR, T1ce, T2, T1) |
| `MriViewPage` | `frontend/src/pages/MriViewPage.jsx` | 3D volume + orthogonal slice viewer |
| `AiAnalysisPage` | `frontend/src/pages/AiAnalysisPage.jsx` | Radiomics results + AI chat interface |
| `Viewer3D` | `frontend/src/components/Viewer3D.jsx` | Three.js WebGL volume renderer |
| `SliceViewer` | `frontend/src/components/SliceViewer.jsx` | 2D multi-planar reconstruction viewer |
| `ReconstructionPanel` | `frontend/src/components/ReconstructionPanel.jsx` | NeSVoR reconstruction workflow UI |
| `VoiceChat` | `frontend/src/components/ai-analysis/VoiceChat.jsx` | WebSocket voice input with Personaplex |
| `api.js` | `frontend/src/services/api.js` | Axios client for all backend endpoints |

### Backend (Python 3 + FastAPI + Uvicorn)

| Service | File | Responsibility |
|---|---|---|
| `dicom_converter` | `backend/services/dicom_converter.py` | DICOM → NIfTI conversion |
| `slice_validator` | `backend/services/slice_validator.py` | Validate slice completeness |
| `segmentation` | `backend/services/segmentation.py` | 3D UNet tumor segmentation (4 classes) |
| `radiomics_analyzer` | `backend/services/radiomics_analyzer.py` | Morphology, intensity, texture, histogram features |
| `llm_analyzer` | `backend/services/llm_analyzer.py` | Vision LLM clinical assessment |
| `chat_agent` | `backend/services/chat_agent.py` | LangGraph agent with radiomics tool calling |
| `voice_context` | `backend/services/voice_context.py` | Build text context from analysis for voice |
| `nesvor_reconstruction` | `backend/services/nesvor_reconstruction.py` | NeSVoR 3D MRI super-resolution reconstruction |
| `modality_registration` | `backend/services/modality_registration.py` | Register modalities to common space |
| `medasr_service` | `backend/services/medasr_service.py` | Medical ASR transcription |
| `visualization` | `backend/services/visualization.py` | Volume texture, slices, MIP generation |
| `project_service` | `backend/services/project_service.py` | Save/load `.nvis` project bundles |

### LLM Providers (configured in `frontend/src/config/llmProviders.js`)

| Provider | Default Models |
|---|---|
| **OpenAI** | GPT-4o, GPT-4o-mini, GPT-4 Turbo |
| **Anthropic** | Claude Sonnet 4.6, Claude Opus 4.6 |
| **Google** | Gemini 2.0 Flash, Gemini 2.5 Pro |
| **xAI** | Grok 2 Vision |
| **OpenRouter** | Various (including free models) |
| **Ollama** | Local models at `localhost:11434` |

---

## Data Flow

```
1. Upload
   User uploads DICOM/NIfTI (FLAIR + T1ce required; T2 + T1 optional)
   → backend: dicom_converter → NIfTI stored in uploads/{session_id}/

2. Validation
   → backend: slice_validator checks completeness
   → If slices missing → NeSVoR reconstruction offered

3. Segmentation
   → backend: segmentation (3D UNet) → tumor mask (4 classes)
   Classes: 0=none, 1=necrotic/core, 2=edema, 3=enhancing
   → Results stored in results/{session_id}/

4. Visualization
   → backend: visualization generates volume texture, orthogonal slices, MIP
   → Frontend: Viewer3D (Three.js) + SliceViewer display

5. Analysis
   → backend: radiomics extracts features from mask
   → backend: llm_analyzer sends slices + radiomics to vision LLM
   → Clinical assessment returned (tumor type, location, markers)

6. Chat / Voice
   → backend: chat_agent (LangGraph) handles conversational queries
   → Voice: WebSocket proxy to Personaplex → MedASR transcription

7. Export
   → PDF report via reportExport.js (jsPDF)
   → Project save as .nvis bundle
```
