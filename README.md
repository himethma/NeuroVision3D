# NeuroVision - Brain Tumor Segmentation & Analysis

AI-powered brain tumor segmentation and analysis platform using a trained 3D UNet model and visual LLM for comprehensive tumor assessment.

![NeuroVision](https://img.shields.io/badge/NeuroVision-Brain%20Tumor%20Analysis-6366f1)

## Features

- 🧠 **3D UNet Segmentation** - Segment brain tumors from MRI scans using a pre-trained model
- 📁 **Multi-format Support** - Upload NIfTI files or DICOM series
- 🎨 **3D Visualization** - Interactive orthogonal slice viewer with tumor overlay
- 🤖 **AI Analysis** - Visual LLM-powered tumor assessment with structured reports
- 👩‍⚕️ **Dual View Modes** - Professional (radiologist) and Simple (layperson) explanations
- 🌙 **Modern UI** - Premium dark theme with glassmorphism effects

## Project Structure

```
NeuroVision/
├── backend/                    # Python FastAPI backend
│   ├── main.py                 # API endpoints
│   ├── requirements.txt        # Python dependencies
│   ├── config/
│   │   └── llm_config.yaml     # LLM and model configuration
│   ├── .env                    # Environment variables (API keys)
│   └── services/
│       ├── dicom_converter.py  # DICOM to NIfTI conversion
│       ├── segmentation.py     # 3D UNet inference
│       ├── visualization.py    # Slice extraction
│       └── llm_analyzer.py     # Visual LLM analysis
├── frontend/                   # React frontend
│   ├── src/
│   │   ├── App.jsx             # Main application
│   │   ├── components/         # UI components
│   │   ├── hooks/              # React hooks
│   │   └── services/           # API client
│   └── vite.config.js          # Vite configuration
├── models/                     # Machine learning models
│   ├── unet/
│   │   └── model_3D_UNet.keras  # Trained segmentation model
│   └── nesvor/                 # NeSVoR reconstruction models
└── vllmOutput.json             # Expected LLM output structure
```

## Prerequisites

- **Python 3.9+**
- **Node.js 18+**
- **dcm2niix** (for DICOM conversion) - [Download](https://github.com/rordenlab/dcm2niix/releases)

## Installation

### 1. Clone the Repository
```bash
git clone <repository-url>
cd NeuroVision
```

### 1a. (Optional) Apply Personaplex Patches

NeuroVision includes a patch set for NVIDIA/personaplex under `third_party/personaplex/patches`. If you want to use the Personaplex integration, clone Personaplex and apply the patches:

```bash
# From the NeuroVision repo root
# (If `personaplex/` already exists, skip the clone.)
git clone https://github.com/NVIDIA/personaplex.git
cd personaplex

# Create a local branch and apply the patch series from NeuroVision
git checkout -b neurovision-personaplex
git am -3 ../third_party/personaplex/patches/*.patch
```

If patch application fails:

```bash
git am --abort
```

### 1b. Download MedASR Model (Hugging Face CLI)

From the NeuroVision repository root, download MedASR into the local `models/` directory:

```bash
# Install HF CLI if needed (pip)
pip install -U "huggingface_hub[cli]"

# Install HF CLI if needed (Homebrew)
brew install hf

# Authenticate with Hugging Face
hf auth login

# Download model files to NeuroVision/models/medasr
hf download google/medasr --local-dir ./models/medasr
```

### 2. Backend Setup
```bash
cd backend

# Create virtual environment
python -m venv venv
venv\Scripts\activate  # Windows
# source venv/bin/activate  # Linux/Mac

# Install dependencies
pip install -r requirements.txt

# Configure environment
# Edit .env file and add your LLM API key
```

### 3. Frontend Setup
```bash
cd frontend
npm install
```

### 4. Configure LLM API

Edit `backend/.env`:
```env
LLM_API_KEY=your_openai_api_key_here
```

Optionally edit `backend/config/llm_config.yaml` to change the model or API endpoint:
```yaml
llm:
  base_url: "https://api.openai.com/v1"
  model: "gpt-4o"
  max_tokens: 2000
  temperature: 0.3
```

## Running the Application

### Start Both Servers (Recommended)
Edit `dev.config.json` in the project root to match your environment (envProvider: `venv`, `virtualenv`, `conda`, or `system`, and envName), then run:
```bash
node dev.js
```

### Start Backend Server
```bash
cd backend
uvicorn main:app --reload
```
Backend runs at: http://localhost:8000

### Start Frontend Development Server
```bash
cd frontend
npm run dev
```
Frontend runs at: http://localhost:5173

## Usage

1. **Upload Brain Scans**
   - Select "NIfTI Files" to upload FLAIR and T1ce volumes (.nii or .nii.gz)
   - Or select "DICOM Series" to upload DICOM files (requires dcm2niix)

2. **Run Segmentation**
   - Click "Start Tumor Segmentation" after upload
   - View orthogonal slices with tumor overlay

3. **Run AI Analysis**
   - Click "Run AI Analysis" after segmentation
   - Toggle between Professional and Simple views for the report

## Model Information

The 3D UNet model was trained on the **BRaTS 2021 Task 1 Dataset**:
- **Input**: 128×128×128×2 (FLAIR + T1ce modalities)
- **Output**: 4 classes
  - 0: Background (NOT tumor)
  - 1: Necrotic/Core (Red)
  - 2: Edema (Green)
  - 3: Enhancing (Yellow)

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/upload/nifti` | Upload NIfTI files |
| POST | `/api/upload/dicom` | Upload DICOM series |
| POST | `/api/segment/{id}` | Run segmentation |
| GET | `/api/segment/{id}/status` | Check status |
| GET | `/api/visualize/{id}/slices` | Get slice images |
| POST | `/api/analyze/{id}` | Run LLM analysis |
| GET | `/api/analyze/{id}/result` | Get analysis result |

## Disclaimer

⚠️ This application is for **research and educational purposes only**. AI-generated analysis should not replace professional medical diagnosis. Always consult qualified healthcare providers for medical decisions.

## License

MIT License
