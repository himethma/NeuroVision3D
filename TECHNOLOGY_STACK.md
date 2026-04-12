# NeuroVision Technology Stack & Learning Guide

A comprehensive reference for understanding all technologies and concepts used in NeuroVision. Use this guide to learn about each technology so you can explain any part of NeuroVision with confidence.

**Note:** Based on main branch analysis (not liveKit). This document covers the actual implemented technologies found in the codebase.

---

## 🧠 Medical Imaging & Core Concepts

### Medical Image Formats
- **NIfTI (Neuroimaging Informatics Technology Initiative)** - Standard format for brain imaging data; primary working format
- **DICOM (Digital Imaging and Communications in Medicine)** - Medical imaging standard; input format for patient scans
- **MRI Modalities** - FLAIR, T1, T1ce (T1 contrast-enhanced), T2 sequences
  - FLAIR and T1ce are **required**
  - T2 and T1 are **optional**
  - Each modality provides different tissue contrast information

### Medical Image Processing
- **Intensity Normalization** - Preprocessing MRI volumes for model consistency
- **Image Registration** - Aligning multiple MRI modalities to common space
- **Slice Gap & Missing Slice Detection** - Detecting incomplete or sparse DICOM acquisitions
- **Multi-Planar Reconstruction (MPR)** - Generating Axial, Coronal, Sagittal views from 3D volume
- **Voxel-to-World Coordinate Mapping** - Using affine matrices from NIfTI headers

---

## 🤖 Deep Learning & ML Models

### Core Models Used

#### 1. **3D U-Net** - 3D Semantic Segmentation
- **Purpose:** Brain tumor segmentation from MRI volumes
- **Architecture:** 3D convolutional neural network with encoder-decoder structure
- **Input:** 128x128x128 volume patches, 2 channels (FLAIR + T1ce)
- **Output:** 4-class segmentation mask:
  - Class 0: Background (NOT tumor)
  - Class 1: NECROTIC/CORE (dead/dying tissue)
  - Class 2: EDEMA (surrounding tissue swelling)
  - Class 3: ENHANCING (active/vascularized tissue)
- **Model File:** `backend/models/unet/model_3D_UNet.keras`
- **Framework:** TensorFlow/Keras
- **Loss Functions:** Custom Dice coefficient with per-class metrics
- **Service:** `backend/services/segmentation.py`

#### 2. **NeSVoR (Neural Super-Volumes for Reconstruction)** - INR-based 3D Reconstruction
- **Purpose:** Reconstruct complete 3D volumes from slices with missing data
- **Architecture:** Implicit Neural Representation (INR) using neural hash grids
- **When Used:** Automatically triggered if slices are detected as incomplete/sparse
- **Implementation Details:**
  - 16 hierarchical levels (NeRF-style feature grids)
  - TV (Total Variation) regularization for smoothness
  - Training: 2000 steps with Adam optimizer
  - Learning rate: 0.01
  - Lambda TV: 1e-4 (L1 gradient penalty)
- **Output:** Complete volumetric reconstruction saved as NIfTI
- **Model Storage:** `backend/models/nesvor/` (checkpoints saved for reuse)
- **Framework:** PyTorch
- **Service:** `backend/services/nesvor_reconstruction.py`

#### 3. **MedASR (Medical Automatic Speech Recognition)** - Whisper-based Transcription
- **Purpose:** Convert medical voice input to text
- **Model:** Google's Medical ASR Conformer (105M parameters)
- **Input:** 16 kHz mono audio (auto-resampled from other rates)
- **Framework:** Transformers (Hugging Face) + PyTorch
- **Device Support:** MPS (Mac) → CUDA (Nvidia) → CPU fallback
- **Model Location:** `backend/models/MedASR/`
- **Service:** `backend/services/medasr_service.py`
- **Endpoint:** POST `/api/transcribe` for audio-to-text

### Deep Learning Frameworks & Libraries
- **TensorFlow/Keras** (≥2.15.0) - 3D U-Net model loading, inference, custom metrics
- **PyTorch** (≥2.0.0) - NeSVoR reconstruction, general tensor operations
- **Transformers** (Hugging Face custom build) - MedASR tokenization and inference
- **NumPy** (≥1.24.0) - Numerical array operations
- **SciPy** (≥1.11.0) - Optimization, spatial operations, interpolation

### Key Deep Learning Concepts
- **Semantic Segmentation** - Pixel/voxel-level multi-class classification
- **Implicit Neural Representations (INR)** - Representing 3D volumes as continuous functions learned by neural networks
- **Transfer Learning** - Using pre-trained models via model weights
- **Custom Metrics** - Per-class Dice scores for medical imaging evaluation
- **Batch Processing** - Slicing large 3D volumes into manageable patches
- **Spatial Downsampling** - Reducing resolution for web visualization (e.g., 64³ for performance)

---

## 📊 Image Analysis & Radiomics

### Radiomics Features

Radiomics extracts quantitative markers from segmented tumor regions. Features computed for each tumor class (necrotic, edema, enhancing).

**Morphological Features**
- Tumor volume (mm³)
- Surface area (mm²)
- Surface area to volume ratio
- Maximum diameter (longest axis)
- Elongation indices
- Compactness and sphericity

**Intensity Features**
- Mean, median, min, max intensity
- Standard deviation
- Histogram-based: skewness, kurtosis, entropy
- Percentiles (10th, 25th, 75th, 90th)

**Texture Features** - Four families of texture descriptors:
- **GLCM** (Gray Level Co-occurrence Matrix) - Spatial relationships between voxel intensities
- **GLRLM** (Gray Level Run Length Matrix) - Consecutive same-intensity voxels (short/long run emphasis)
- **GLSZM** (Gray Level Size Zone Matrix) - Size and intensity patterns
- **NGTDM** (Neighborhood Gray Tone Difference Matrix) - Local neighborhood contrast
- Additional: Local Binary Patterns (LBP) for regional texture

**Computed Indices**
- Tumor growth metrics
- Heterogeneity measures
- Perfusion-related indicators (derived from modality differences)

### Libraries Used
- **SimpleITK** (≥2.0.0) - Medical image registration, spatial filtering, radiomics computation
- **scikit-image** (≥0.22.0) - Segmentation algorithms, morphological operations, mesh generation
- **SciPy** (≥1.11.0) - Spatial operations, convex hull, distance metrics
- **Nibabel** (≥5.2.0) - NIfTI file I/O, affine transformations
- **Pillow** (≥10.0.0) - Image format handling
- **OpenCV** (≥4.8.0) - Image processing, slice visualization
- **Matplotlib** (≥3.7.0) - Visualization, figure rendering to base64

### Radiomics Service
- **File:** `backend/services/radiomics_analyzer.py`
- **Workflow:**
  1. Load segmentation mask and MRI modalities
  2. Extract morphological features
  3. Compute intensity histograms
  4. Calculate texture features
  5. Generate diagnostic plots (base64 encoded)
  6. Persist results as JSON
- **Ouput:** Structured radiomics JSON with all computed features

---

## 🧠 AI/LLM Integration

### Flexible Multi-Provider LLM Support

NeuroVision supports dynamic LLM provider selection, allowing users to choose their preferred service per analysis.

**Built-in Provider Support:**
- **OpenAI** - GPT-4o (default), GPT-4o-mini, GPT-4 Turbo
- **Anthropic** - Claude Sonnet 3.5, Claude Opus 4
- **Google** - Gemini 2.0 Flash, Gemini Pro
- **xAI** - Grok 2 Vision
- **OpenRouter** - Aggregator (free and paid models)
- **Ollama** - Local models via `localhost:11434` (free, privacy-focused)

**Configuration Modes:**
- **Standard Mode** - Uses default config (Google MedGemma-1.5-4b-it)
- **Custom Mode** - User overrides provider, model, API key per request

**Default Fallback:**
- Model: Google MedGemma-1.5-4b-it
- Base URL: `https://6tnqivi5s7komt-8000.proxy.runpod.net/v1`
- Config File: `backend/config/llm_config.yaml`

### LLM API Integration
- **Library:** LangChain (0.3.0+) for LLM abstraction
- **HTTP Client:** httpx (≥0.25.0) - async HTTP requests to LLM endpoints
- **Error Handling:** JSON repair, response fallbacks, provider-specific retry logic
- **Streaming:** Server-Sent Events (SSE) for real-time response streaming

### LangGraph & LangChain Architecture

**LangGraph**
- **Purpose:** Graph-based agent workflow orchestration
- **Pattern:** ReAct (Reasoning + Action)
- **Components:**
  - State management for multi-turn conversations
  - Tool calling interface (radiomics queries)
  - Message history persistence

**LangChain**
- **Purpose:** LLM abstraction and prompt management
- **Features:**
  - Provider-agnostic LLM calls
  - Prompt templating
  - Tool definition and calling
  - Message serialization (user/assistant roles)

### LLM Concepts in NeuroVision

**Vision LLM Analysis**
- Sends MRI slices (as base64 images) + radiomics context to LLM
- LLM performs clinical assessment based on visual+quantitative data
- Output: Structured JSON with tumor classification, location, prognosis markers

**Tool Calling**
- Chat agent can invoke radiomics tools
- LLM queries tumor features structured as function calls
- Enables dynamic exploration of analysis data

**Prompt Engineering**
- System prompts guide LLM behavior
- Context includes patient radiomics summary
- Specialized prompts for radiologist vs. patient view modes

**Multi-turn Conversations**
- Chat history persisted to disk per session
- Message format: {role, content, timestamp}
- Conversation grouping by ID (`conv_id`)

### Services & Endpoints

**LLM Analyzer Service**
- **File:** `backend/services/llm_analyzer.py`
- **Function:** `run_llm_analysis()`
- **Input:** Radiomics context + MRI slice images
- **Output:** Structured clinical assessment JSON
- **Error Recovery:** JSON parsing repair, model-specific formatting fixes

**Chat Agent Service**
- **File:** `backend/services/chat_agent.py`
- **Function:** `stream_chat_response()`
- **Pattern:** LangGraph ReAct agent with tool access
- **Output:** Streaming SSE events with token-by-token response

**Endpoints:**
- POST `/api/analyze/{session_id}` - Start LLM analysis (background task)
- GET `/api/analyze/{session_id}/result` - Retrieve analysis result
- POST `/api/chat/{session_id}` - Stream conversational response (SSE)
- GET `/api/chat/{session_id}/conversations` - List conversations
- GET `/api/chat/{session_id}/conversations/{conv_id}` - Retrieve conversation
- DELETE `/api/chat/{session_id}/conversations/{conv_id}` - Delete conversation

---

## 🗣️ Voice AI & Real-Time Communication (WebSocket-Based)

### WebSocket Infrastructure
- **Library:** websockets (≥12.0)
- **Protocol:** WebSocket (full-duplex persistent connection)
- **Endpoint:** WebSocket `/api/voice/{session_id}`
- **Connection Lifecycle:** Open → Listen for audio → Send audio → Receive response → Close

### Personaplex Integration (Optional)
- **Service:** Optional external voice AI (NVIDIA Personaplex)
- **Configuration** (if enabled):
  - `PERSONAPLEX_URL` - WebSocket endpoint (e.g., `ws://localhost:8998`)
  - `PERSONAPLEX_VOICE_PROMPT` - Voice profile name (e.g., `NATF2.pt`)
  - `PERSONAPLEX_SEED` - Reproducibility parameter
- **When Used:** Backend proxies WebSocket traffic to Personaplex service
- **Features:** Medical-specific voice synthesis, speech recognition

### Audio Processing
- **Opus Codec** - Audio compression/decompression
  - Provides lossy compression for efficient bandwidth
  - Supports various sample rates, resampled to target rate
- **Web Audio API** - Client-side audio capture and playback
- **AudioWorklet** - Low-latency audio processing in browser
- **Librosa** (≥0.10.0) - Audio resampling, feature extraction
- **SoundDevice** (≥0.4.6) - System audio I/O

#### Binary Message Protocol
- **Message Types** (defined in `frontend/src/lib/voiceProtocol.js`):
  - `0x00` - MSG_HANDSHAKE: Initial WebSocket connection setup
  - `0x01` - MSG_AUDIO_CHUNK: Opus-encoded audio data packets
  - `0x02` - MSG_SESSION_ID: Session identifier exchange
  - `0x03` - MSG_USER_MESSAGE: User-initiated text message
  - `0x04` - MSG_STOP_STREAM: Signal to stop audio stream
  - `0x05` - MSG_ERROR: Error notification from server
  - `0x06` - MSG_PING: Keep-alive ping for connection monitoring
- **Message Structure:** 1-byte type header followed by variable-length payload
- **Encoding:** Binary format for efficient transmission, decoded with `voiceProtocol.js` utilities

#### Web Worker Audio Decoding
- **File:** `frontend/src/lib/decoderWorkerSetup.js`
- **Purpose:** Off-main-thread Opus audio decoding to prevent UI blocking
- **Implementation:** Web Worker processes incoming Opus-compressed audio chunks
- **Benefit:** Enables real-time audio playback without locking UI thread
- **Integration:** Used by `useVoiceChat` hook for responsive voice chat experience

### Frontend Voice Support
- **Library:** opus-recorder (8.0.5+)
- **Components:** VoiceChat.jsx (overlay UI), useVoiceChat.js (hook with state management)
- **Features:**
  - Real-time microphone capture
  - Opus encoding/decoding
  - Voice activity detection
  - Transcript accumulation from backend
  - Mute/unmute control
  - Inactivity timeout handling

### Backends & Services

**MedASR Transcription**
- **File:** `backend/services/medasr_service.py`
- **Function:** `transcribe()`
- **Input:** PCM float32 audio array (16-48 kHz)
- **Output:** Transcribed text string
- **Device Priority:** MPS (Mac) → CUDA (Nvidia) → CPU

**Voice Context Builder** (Optional)
- **File:** `backend/services/voice_context.py`
- **Purpose:** Format analysis data as readable text for voice synthesis
- **Output:** Natural language description of tumor findings

### Voice Chat Endpoints
- WebSocket `/api/voice/{session_id}` - Full-duplex voice communication
- POST `/api/transcribe` - Standalone audio transcription
- Voice proxying to optional Personaplex service

**Note:** Voice features require microphone access and optional Personaplex deployment. Core analysis functions work without voice.

---

## 🌐 Backend Architecture

### Framework & Server
- **FastAPI** (≥0.104.0) - Modern async Python web framework
  - Automatic API documentation (Swagger)
  - Async/await throughout
  - Built-in request validation (Pydantic)
- **Uvicorn** (≥0.24.0) - ASGI web server
- **Python** (3.9+) - Runtime requirement

### Async Patterns
- **Async/Await** - All endpoints and services use asyncio
- **Background Tasks** - Long-running operations (segmentation, analysis) run in background
- **Streaming Responses** - Server-Sent Events (SSE) for real-time feedback
- **WebSocket Handling** - Full-duplex streaming for voice communication

### API Endpoints (RESTful)

**Upload & Conversion**
- POST `/api/upload/dicom` - Upload DICOM series (FLAIR, T1ce required; T2, T1 optional)
- POST `/api/upload/nifti` - Upload pre-converted NIfTI files
- Returns: `session_id`, conversion status, missing slice detection flags

**Segmentation**
- POST `/api/segment/{session_id}` - Start tumor segmentation (background)
- GET `/api/segment/{session_id}/status` - Poll segmentation progress
- GET `/api/segment/{session_id}/result` - Retrieve mask and statistics

**Visualization**
- GET `/api/visualize/{session_id}/volume` - 3D volume data
- GET `/api/visualize/{session_id}/slices` - Orthogonal slices (axial/coronal/sagittal)
- GET `/api/visualize/{session_id}/mip` - Maximum Intensity Projections (animation frames)
- GET `/api/visualize/{session_id}/volume-texture` - WebGL texture-optimized data

**Analysis**
- POST `/api/analyze/{session_id}` - Start radiomics + LLM analysis
- GET `/api/analyze/{session_id}/result` - Retrieve analysis JSON

**Chat & Conversation**
- POST `/api/chat/{session_id}` - Stream conversational response (SSE)
- GET `/api/chat/{session_id}/conversations` - List saved conversations
- GET `/api/chat/{session_id}/conversations/{conv_id}` - Retrieve conversation
- DELETE `/api/chat/{session_id}/conversations/{conv_id}` - Delete conversation
- DELETE `/api/chat/{session_id}/history` - Clear all conversations for session

**Voice**
- WebSocket `/api/voice/{session_id}` - Real-time voice communication
- POST `/api/transcribe` - Audio to text conversion

**Utilities**
- GET `/api/ollama/models` - List available local Ollama models
- GET `/health` - Health check

### Data Models & Validation
- **Pydantic** (BaseModel) - Request/response data validation
- **Type Hints** - Full type annotations throughout
- **Session Management** - In-memory dictionary (suitable for single-instance deployment)
- **Persistent Storage:**
  - `uploads/{session_id}/` - Uploaded files
  - `results/{session_id}/` - Generated masks, slices, analysis results
  - `results/{session_id}/chats/` - Conversation history (one JSON per conversation)

### Middleware & Configuration
- **CORS** - Cross-Origin Resource Sharing for React frontend
- **Static File Mounting** - `/results` endpoint serves generated files
- **Lifespan Handler** - Model loading on startup, cleanup on shutdown
- **Configuration Loading** - YAML-based config (`llm_config.yaml`)
- **Environment Variables** - `.env` for sensitive data (API keys)

### External Integrations
- **httpx** - Async HTTP client for LLM provider APIs
- **python-dotenv** - Environment variable loading
- **PyYAML** - Configuration file parsing

### Dependencies & Logging
- **python-multipart** (≥0.0.6) - Multipart form data handling for file uploads
- **Standard Logging** - Print-based logging throughout codebase

---

## 🖥️ Frontend Architecture

### Framework & Build Tools
- **React** (19.2.0) - UI framework with concurrent features
- **Vite** (7.2.4) - Lightning-fast build tool and dev server
- **React Router** (7.13.0) - Client-side routing
- **Tailwind CSS** (3.4.17) - Utility-first CSS framework
- **PostCSS** (8.5.6) - CSS transformations with autoprefixer
- **ESLint** - JavaScript linting

### 3D Rendering & Visualization

**Three.js** (0.182.0)
- WebGL 3D graphics library
- Scene, camera, renderer architecture
- Materials, geometries, lighting

**@react-three/fiber** (9.5.0)
- React wrapper for Three.js
- Declarative 3D component composition
- React hooks integration (useFrame, useThree)

**@react-three/drei** (10.7.7)
- Three.js utilities package
- Pre-built components (cameras, controls, loaders)
- Performance optimizations

### HTTP & API Communication
- **Axios** (1.13.2) - HTTP client for backend API calls
- **Streaming Support** - SSE (Server-Sent Events) for chat streaming
- **WebSocket Client** - Web Audio API + custom protocol for voice

#### Client-Side Settings Persistence
- **LocalStorage Key:** `neurovision.llm_settings.v1`
- **Stored Data:** User LLM provider preferences, model selection, API key overrides
- **Restoration Logic:** On app load, LLM settings restored from LocalStorage via `llmProviders.js`
- **Scope:** Per-browser persistence; survives page reloads and session closures
- **Security Note:** Where users optionally store API keys (should educate users on risks)

### UI & Visualization Libraries
- **jsPDF** (4.2.0) + **jsPDF-autotable** (5.0.7) - PDF report generation
- **Lucide React** (0.562.0) - Icon library
- **opus-recorder** (8.0.5) - Opus audio codec for voice

### Frontend Components

**Page Components**
- `UploadPage.jsx` - DICOM/NIfTI upload interface
- `MriViewPage.jsx` - 3D volume viewer + orthogonal slices
- `AiAnalysisPage.jsx` - Radiomics results + chat interface
- `DashboardShell.jsx` - Tab navigation between pages

**3D Visualization Components**
- `Viewer3D.jsx` - Three.js full 3D volume renderer
- `SliceViewer.jsx` - Multi-planar orthogonal slice viewer
- `ReconstructionPanel.jsx` - NeSVoR reconstruction workflow UI

**Chat & Voice Components**
- Chat UI - Conversational interface with SSE streaming
- VoiceChat.jsx - Full-viewport voice overlay
- useVoiceChat.js - WebSocket voice communication hook
- VoiceWaveform.jsx - Real-time audio visualization

### Frontend Folder Structure
```
frontend/
├── src/
│   ├── App.jsx                           # Root router
│   ├── pages/
│   │   ├── UploadPage.jsx
│   │   ├── MriViewPage.jsx
│   │   ├── AiAnalysisPage.jsx
│   │   └── DashboardShell.jsx
│   ├── components/
│   │   ├── Viewer3D.jsx
│   │   ├── SliceViewer.jsx
│   │   ├── ReconstructionPanel.jsx
│   │   ├── ai-analysis/
│   │   │   ├── AiAnalysisCopilotAssistant.jsx
│   │   │   ├── VoiceChat.jsx
│   │   │   └── VoiceWaveform.jsx
│   │   ├── llm/
│   │   │   └── LLM configuration components
│   │   └── ...other UI components
│   ├── hooks/
│   │   ├── useVoiceChat.js              # Voice WebSocket hook
│   │   ├── useCopilotChat.js            # Chat SSE hook
│   │   └── useSession.js                # Session management
│   ├── services/
│   │   └── api.js                        # Axios API client
│   ├── lib/
│   │   ├── voiceProtocol.js             # Opus encoding/decoding
│   │   └── decoderWorkerSetup.js        # Web Worker for audio
│   └── config/
│       └── llmProviders.js               # LLM provider configuration
├── index.html
├── vite.config.js
├── tailwind.config.js
├── postcss.config.js
└── eslint.config.js
```

### 3D Visualization Concepts

**Orthogonal Slices Display**
- Three perpendicular planes (Axial, Coronal, Sagittal)
- Synchronized slice position across planes
- Tumor overlay with color-coded classes
- Base64-encoded PNG slices from backend

**Volume Rendering**
- Downsampled 3D volume data (target: 64³)
- Voxel data flattened to arrays (JSON serialization)
- GPU textures in Three.js
- Opacity transfer functions for tumor visibility

**Interactive Controls**
- Mouse: Rotate, zoom, pan
- Keyboard: Slice navigation
- UI: Class visibility toggles, modality selection

**Performance Optimization**
- Data downsampling for web transmission
- WebGL GPU acceleration
- Lazy loading of visualization data
- Canvas-based rendering

---

## 📦 Data Processing & Conversion

### DICOM to NIfTI Pipeline

**dcm2niix Tool**
- **Purpose:** Convert DICOM series to NIfTI format
- **Command-line Invocation:** From `dicom_converter.py`
- **Output:** `.nii.gz` files + JSON sidecars with metadata
- **Fallback:** pydicom for non-standard DICOM files

**PyDICOM**
- **Library:** pydicom (≥2.4.0)
- **Function:** Parse individual DICOM files
- **Usage:** Fallback when dcm2niix fails or unavailable

**Processing Steps**
1. Detect DICOM modality (FLAIR, T1ce, T2, T1)
2. Invoke dcm2niix conversion
3. Parse output for missing slice warnings
4. Validate slice completeness
5. Trigger NeSVoR if gaps detected
6. Store NIfTI files in session directory

### Service
- **File:** `backend/services/dicom_converter.py`
- **Function:** `convert_dicom_to_nifti()`
- **Returns:** `ConversionResult` with path, missing slice flag, warnings

### File Format Understanding

**NIfTI Structure**
- Header: 352 bytes + extensions
- Data: Voxel values (typically float32)
- Affine: 4x4 matrix for voxel-to-world coordinate transformation
- Gzip Compression: `.nii.gz` reduces file size ~10x

**Voxel Spacing**
- Extracted from affine matrix diagonal
- Units: Millimeters (mm)
- Used for feature scaling in radiomics (volume, surface area, etc.)

---

## 🔬 Reconstruction & Registration

### NeSVoR Reconstruction
- **Service:** `backend/services/nesvor_reconstruction.py`
- **Trigger:** Automatic when missing slices detected
- **Workflow:**
  1. Load incomplete DICOM slices
  2. Define bounding box from available slices
  3. Train INR network on available slices
  4. Infer missing regions
  5. Output complete 3D volume
- **Optional:** User can skip reconstruction and proceed with segmentation

### Slice Validator Service
- **File:** `backend/services/slice_validator.py`
- **Function:** `validate_slice_completeness()`
- **Validation Thresholds & Constants:**
  - `MIN_EXPECTED_SLICES = 80` - Minimum slices for complete brain scan
  - `EXPECTED_BRAIN_COVERAGE_MM = (120.0, 200.0)` - Expected z-axis coverage in mm
  - `SPACING_TOLERANCE_PERCENT = 10.0` - Allow ±10% spacing variation before flagging as irregular
- **Checks Performed:**
  - **Spacing Consistency** - Detects irregular slice spacing indicating gaps
  - **Expected Coverage** - Validates total mm coverage based on typical brain dimensions
  - **Slice Count** - Compares actual vs. expected slice count
  - **Intensity Analysis** - Detects discontinuities suggesting interpolated/missing slices
- **Outputs:** `ValidationResult` with `has_missing_slices` flag, expected/actual slice counts, detailed warnings

### Modality Registration
- **File:** `backend/services/modality_registration.py`
- **Purpose:** Align FLAIR, T1ce, T2, T1 to common space
- **Library:** SimpleITK registration algorithms
- **Algorithm Details:**
  - **Initial Alignment:** CenteredTransformInitializer with Euler3DTransform (centers voxel grids)
  - **Transformation:** Rigid 3D transform (rotation + translation, no shear/scale)
  - **Similarity Metric:** Mattes Mutual Information (50 histogram bins) - robust for multi-modal MRI
  - **Optimizer:** Gradient Descent Line Search with adaptive step size
  - **Interpolator:** Linear interpolation for smooth gradient computation
  - **Iterations:** Up to 100 iterations with convergence checking
- **Output:** All modalities in same coordinate system for visualization + checkerboard quality check
- **Quality Metrics:** Computes registration quality score and overlap statistics

---

## 💾 Project & Session Management

### Session Model
- **Identifier:** UUID (unique per analysis)
- **Directory Structure:**
  ```
  uploads/{session_id}/
    ├── flair.nii.gz
    ├── t1ce.nii.gz
    ├── t2.nii.gz (optional)
    ├── t1.nii.gz (optional)
    └── dicom/{modality}/...DICOM files
  
  results/{session_id}/
    ├── mask.nii.gz
    ├── radiomics.json
    ├── analysis_result.json
    ├── slices/...PNG images
    ├── chats/{conv_id}.json
    └── plots/...visualization images
  ```

### Conversation Persistence
- **Format:** JSON per conversation
- **Structure:** {id, mode, title, created_at, messages}
- **Location:** `results/{session_id}/chats/{conv_id}.json`
- **Serialization:** LangChain messages → plain dicts → JSON

### Project Service (Optional `.nvis` Format)
- **File:** `backend/services/project_service.py`
- **Purpose:** Bundle entire analysis for export/sharing in ZIP-based format
- **File Format:** `.nvis` (NeuroVision project file - ZIP archive)
- **Metadata:** 
  - `FORMAT_VERSION = "1.0.0"` in manifest.json
  - Project versioning for forward compatibility
- **ZIP Directory Structure:**
  - `manifest.json` - Project metadata, timestamps, version info
  - `inputs/` - Original DICOM/NIfTI files uploaded
  - `reconstructed/` - Reconstructed 3D volumes (if NeSVoR applied)
  - `registered/` - After modality registration alignment
  - `results/` - Segmentation masks, analysis outputs
  - `nesvor_model/` - Checkpoint and model weights (if INR used)
  - `analysis/` - Radiomics features, statistical summaries
  - `chat/` - Conversation history with LLM interactions
- **Access:** via `/api/projects/` endpoints for load/save/export operations

---

## 🔌 Development & DevOps

### Development Environment
- **Python Version:** 3.9+ required
- **Virtual Environment:** venv, supported via `dev.js` script
- **Package Manager:** pip for Python, npm for JavaScript

### Backend Setup
```bash
python -m venv venv
source venv/bin/activate  # Linux/Mac
pip install -r requirements.txt
```

### Frontend Setup
```bash
npm install
npm run dev  # Vite dev server on localhost:5173
```

### Development Server
- **Script:** `dev.js` (Node.js launcher)
- **Functionality:**
  - Detects environment type (venv, conda, system)
  - Starts backend (Uvicorn on :8000)
  - Starts frontend (Vite on :5173)
  - Live reload support

### Configuration Management
- **LLM Config:** `backend/config/llm_config.yaml`
  - Default model, provider, parameters
  - Tool-calling strategy
- **Environment Variables:** `.env` file
  - LLM API keys
  - Personaplex URL (if voice enabled)
  - Model paths
- **Dev Config:** `dev.config.json`
  - Python environment type
  - Environment name

### Backend Dependencies
Full list in `requirements.txt` (28 packages):
- Web: FastAPI, Uvicorn, python-multipart
- Image: nibabel, pydicom, SimpleITK, opencv, scikit-image, scipy, PIL
- ML: TensorFlow, PyTorch, transformers
- LLM: langchain, langchain-openai, langgraph, httpx
- Audio: librosa, sounddevice, websockets, opus-recorder
- Utilities: numpy, matplotlib, pyyaml, python-dotenv

### Frontend Dependencies
Full list in `package.json`:
- React ecosystem: react, react-dom, react-router-dom
- 3D: three, @react-three/fiber, @react-three/drei
- HTTP: axios
- PDF: jsPDF, jsPDF-autotable
- Audio: opus-recorder
- UI: lucide-react, Tailwind CSS
- Build: Vite, ESLint, PostCSS

### Deployment Notes
- **Single Instance:** Current session storage in-memory (suitable for single server)
- **Production Upgrade:** Replace session dict with Redis or database
- **GPU Support:** Detects CUDA, falls back to CPU
- **M-series Mac Support:** Uses Metal Performance Shaders (MPS) when available
- **Model Downloading:** MedASR requires manual `huggingface_hub` download on first run

---

## 🎓 Medical & Clinical Concepts

### Brain Tumor Classification

**Tumor Components (4-class segmentation)**
- **Class 0: Background** - Healthy brain tissue
- **Class 1: Necrotic/Core** - Dead/dying tumor center
- **Class 2: Edema** - Inflammatory swelling around tumor
- **Class 3: Enhancing** - Active, vascularized tumor tissue

**Tumor Types** (LLM classification)
- **Glioma** - Primary brain tumor; graded I-IV
- **Meningioma** - Membrane tumor; graded I-III
- **Pituitary Adenoma** - Pituitary gland tumor; functional/non-functional
- **Metastasis** - Cancer spread to brain; identifies primary site
- **Other** - Less common types

### Anatomical Locations
- **Hemisphere:** Left, Right, Midline, Bilateral
- **Lobe:** Frontal, Temporal, Parietal, Occipital, Cerebellum, Brainstem
- **Depth:** Cortical (surface), Subcortical, Deep, Periventricular (near ventricles)

### Prognostic Markers
- **Risk Scoring:** Low / Moderate / High
- **Survival Estimates:** Based on tumor type and extent
- **Mass Effect:** Midline shift, ventricular compression, edema extent

### Clinical Report Modes
- **Patient View:** Simplified language, patient-friendly explanations
- **Radiologist View:** Technical terminology, comprehensive findings, recommendations for clinicians

---

## 📡 API & Protocol Concepts

### REST API Design
- **HTTP Verbs:** GET (fetch), POST (submit), DELETE (remove), WebSocket (bidirectional)
- **Status Codes:** 200 (OK), 400 (client error), 404 (not found), 500 (server error)
- **Request/Response:** JSON content-type
- **Query Parameters:** For filtering, pagination
- **Path Parameters:** For resource identification

### WebSocket Communication
- **Protocol:** WebSocket (RFC 6455) over HTTP Upgrade
- **Frames:** Binary (audio data) and text (metadata)
- **Connection States:** Open, message exchange, close
- **Bidirectional:** Client ↔ Server simultaneously

### Server-Sent Events (SSE)
- **Protocol:** One-way server → client streaming
- **Used for:** Chat response streaming, analysis progress
- **Format:** `data: {message}\n\n`
- **Advantages:** Automatic reconnection, lower overhead than WebSocket for one-way

### Multipart Form Data
- **Encoding:** `multipart/form-data` MIME type
- **Use:** File uploads (DICOM, NIfTI)
- **Backend:** FastAPI auto-parsing via python-multipart

### Async Request Handling
- **Background Tasks:** Long-running operations don't block response
- **Polling:** Client polls `/status` endpoint
- **Streaming:** Real-time updates via SSE/WebSocket

---

## 🏗️ System Architecture Overview

### Data Flow Diagram
```
User Upload
    ↓
DICOM/NIfTI Files → Conversion (dcm2niix)
    ↓
Missing Slices?
    ├─ YES → NeSVoR Reconstruction
    └─ NO → Continue
    ↓
Register Modalities (SimpleITK)
    ↓
3D U-Net Segmentation
    ↓
Generate Visualization (slices, volume texture, MIP)
    ↓
Radiomics Feature Extraction
    ↓
LLM Clinical Assessment (httpx to provider)
    ↓
Chat Interface (LangGraph agent)
    ↓
Optional Voice I/O (WebSocket + Personaplex)
    ↓
PDF Report Export
```

### Key Integration Points
1. **Frontend ↔ Backend:** REST API (HTTP/JSON) + WebSocket (voice)
2. **Backend ↔ LLM Providers:** httpx async HTTP to OpenAI/Anthropic/Google/etc.
3. **Backend ↔ Storage:** File I/O (NIfTI, JSON, PNG, charts)
4. **Frontend ↔ WebGL:** Three.js renderer for 3D visualization

---

## 📚 Learning Path by Proficiency Level

| Level | Topics | Why Learn | Prerequisites |
|-------|--------|-----------|---|
| **Beginner** | NIfTI format, DICOM basics, 3D U-Net architecture, React components | Understand data flow | None |
| **Intermediate** | Radiomics extraction, FastAPI async patterns, LangChain tool calling, Three.js visualization | Implement features | Beginner level |
| **Advanced** | NeSVoR INR training, LLM prompting strategies, WebSocket audio codec, medical image registration | Debug complex issues | Intermediate level |

### Recommended Learning Resources
- **Medical Imaging:** SimpleITK tutorials, ITK documentation
- **Deep Learning:** FastAI, TensorFlow documentation for 3D models
- **LLMs:** LangChain docs, model-specific API references
- **Web Development:** React docs, Three.js examples
- **Audio Processing:** Opus codec specs, Web Audio API MDN

---

## 🔗 Quick Reference: Key Files

### Backend Core
- `backend/main.py` - API endpoints and application setup
- `backend/config/llm_config.yaml` - Default LLM configuration
- `backend/services/` - Business logic for all features

### Frontend Core
- `frontend/src/App.jsx` - Main router and application structure
- `frontend/src/components/Viewer3D.jsx` - 3D volume rendering
- `frontend/src/services/api.js` - Backend HTTP client
- `frontend/src/config/llmProviders.js` - LLM provider definitions

### Models
- `backend/models/unet/model_3D_UNet.keras` - Segmentation model
- `backend/models/nesvor/` - NeSVoR model files (optional)
- `backend/models/MedASR/` - Speech recognition model

### Configuration
- `backend/.env` - Secrets (API keys, URLs)
- `backend/config/llm_config.yaml` - Model parameters
- `dev.config.json` - Development setup
- `frontend/src/config/llmProviders.js` - Available LLM providers

---

## 💡 How to Explain Each Component

**For Segmentation:** "The 3D U-Net model learns to identify 4 tumor classes (necrotic, edema, enhancing, background) from stacked 2D MRI slices. It outputs a probability map for each class that gets converted to a final mask."

**For Radiomics:** "We extract numerical features from the segmented tumor: volume, shape metrics, intensity statistics, and texture patterns. These features quantify tumor characteristics for clinical assessment."

**For LLM Analysis:** "The Vision LLM receives slices as images plus radiomics context as text. It synthesizes this information to classify the tumor type, location, and risk, then generates patient-friendly and radiologist-focused reports."

**For Voice:** "Audio flows bidirectionally: microphone captures speech → MedASR transcribes to text → Backend processes text → Optional Personaplex synthesizes voice response → Speaker plays audio. All via WebSocket."

**For Visualization:** "Backend sends downsampled volume data and 2D slices as JSON. React/Three.js renders 3D volumetric view and multi-planar orthogonal slices simultaneously. User can navigate slices and toggle tumor class visibility."

---

**Last Updated:** April 2026
**Repository:** https://github.com/himethma/NeuroVision3D (main branch)
**Status:** Actively maintained
