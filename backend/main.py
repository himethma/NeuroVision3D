"""
NeuroVision Backend - Brain Tumor Segmentation API
FastAPI application for brain tumor segmentation and analysis
"""

import os
import json
import uuid
import copy
import shutil
from pathlib import Path
from typing import Optional, Literal
from contextlib import asynccontextmanager

from fastapi import FastAPI, UploadFile, File, HTTPException, BackgroundTasks, WebSocket, WebSocketDisconnect, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import yaml
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Personaplex voice AI configuration
PERSONAPLEX_URL = os.getenv("PERSONAPLEX_URL", "ws://localhost:8998")
PERSONAPLEX_VOICE_PROMPT = os.getenv("PERSONAPLEX_VOICE_PROMPT", "NATF2.pt")
PERSONAPLEX_SEED = int(os.getenv("PERSONAPLEX_SEED", "-1"))

# Load configuration
CONFIG_PATH = Path(__file__).parent / "config" / "llm_config.yaml"
with open(CONFIG_PATH, "r") as f:
    config = yaml.safe_load(f)

# Create necessary directories
UPLOAD_DIR = Path(__file__).parent / "uploads"
RESULTS_DIR = Path(__file__).parent / "results"
UPLOAD_DIR.mkdir(exist_ok=True)
RESULTS_DIR.mkdir(exist_ok=True)

# Session storage (in production, use Redis or database)
sessions = {}


class SessionStatus(BaseModel):
    session_id: str
    status: str
    message: Optional[str] = None
    progress: Optional[int] = None


class AnalysisResult(BaseModel):
    session_id: str
    analysis: Optional[dict] = None
    error: Optional[str] = None


class LlmSettingsRequest(BaseModel):
    mode: Literal['standard', 'custom'] = 'standard'
    provider: Optional[str] = None
    model: Optional[str] = None
    apiToken: Optional[str] = None
    ollamaUrl: Optional[str] = None


class AnalyzeRequest(BaseModel):
    llm_settings: Optional[LlmSettingsRequest] = None


class ChatRequest(BaseModel):
    message: str
    view_mode: Literal['patient', 'radiologist'] = 'patient'
    conversation_id: Optional[str] = None
    llm_settings: Optional[LlmSettingsRequest] = None
    tool: Optional[str] = None


# Provider base URL mapping for custom LLM mode
PROVIDER_BASE_URLS = {
    'openai': 'https://api.openai.com/v1',
    'anthropic': 'https://api.anthropic.com/v1/',
    'google_deepmind': 'https://generativelanguage.googleapis.com/v1beta/openai',
    'xai': 'https://api.x.ai/v1',
    'openrouter': 'https://openrouter.ai/api/v1',
    'ollama': 'http://localhost:11434/v1',
}

PROVIDERS_REQUIRING_KEY = {'openai', 'anthropic', 'google_deepmind', 'xai', 'openrouter'}
SEGMENTATION_READY_STATUSES = {"segmentation_complete", "analysis_complete", "complete"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler for startup/shutdown"""
    # Startup: Load the model
    from services.segmentation import load_model
    print("Loading 3D UNet model...")
    try:
        load_model()
        print("Model loaded successfully!")
    except Exception as e:
        print(f"Warning: Could not load model: {e}")

    # Startup: Load the MedASR transcription model
    from services.medasr_service import load_model as load_medasr
    print("Loading MedASR model...")
    try:
        load_medasr()
        print("MedASR model loaded successfully!")
    except Exception as e:
        print(f"Warning: Could not load MedASR model: {e}")

    yield
    # Shutdown: Cleanup
    print("Shutting down...")


app = FastAPI(
    title="NeuroVision API",
    description="Brain Tumor Segmentation and Analysis API",
    version="1.0.0",
    lifespan=lifespan
)

# CORS middleware for React frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files for results
app.mount("/results", StaticFiles(directory=str(RESULTS_DIR)), name="results")


@app.get("/")
async def root():
    return {"message": "NeuroVision API - Brain Tumor Segmentation", "version": "1.0.0"}


@app.get("/api/ollama/models")
async def get_ollama_models():
    import subprocess
    try:
        # Run ollama list command
        result = subprocess.run(["ollama", "list"], capture_output=True, text=True, check=True)
        # Parse output skipping the header row
        lines = result.stdout.strip().split('\n')[1:]
        models = []
        for line in lines:
            if not line.strip():
                continue
            parts = line.split()
            if len(parts) >= 1:
                model_name = parts[0]
                models.append({"id": model_name, "name": model_name})
        return {"models": models}
    except FileNotFoundError:
        # ollama is not installed or not in PATH
        return {"models": []}
    except subprocess.CalledProcessError:
        # ollama command failed (e.g., daemon not running)
        return {"models": []}
    except Exception as e:
        print(f"Error fetching ollama models: {e}")
        return {"models": []}


@app.get("/health")
async def health_check():
    return {"status": "healthy"}


# ==================== UPLOAD ENDPOINTS ====================

@app.post("/api/upload/dicom")
async def upload_dicom(
    flair_files: list[UploadFile] = File(...),
    t1ce_files: list[UploadFile] = File(...),
    t2_files: Optional[list[UploadFile]] = File(None),
    t1_files: Optional[list[UploadFile]] = File(None),
    background_tasks: BackgroundTasks = None
):
    """Upload DICOM series for multiple modalities and convert to NIfTI"""
    from services.dicom_converter import convert_dicom_to_nifti
    from services.slice_validator import validate_slice_completeness
    
    session_id = str(uuid.uuid4())
    session_dir = UPLOAD_DIR / session_id
    session_dir.mkdir(parents=True, exist_ok=True)
    
    sessions[session_id] = {
        "status": "converting",
        "type": "dicom",
        "message": "Saving DICOM files..."
    }
    
    async def save_dicom_files(files: list[UploadFile], modality: str) -> Path:
        """Save DICOM files for a modality and return the directory path"""
        modality_dir = session_dir / "dicom" / modality
        modality_dir.mkdir(parents=True, exist_ok=True)
        
        for file in files:
            # Use only the base filename, as webkitdirectory includes folder path
            base_filename = Path(file.filename).name
            file_path = modality_dir / base_filename
            with open(file_path, "wb") as f:
                content = await file.read()
                f.write(content)
        
        return modality_dir
    
    try:
        # Track missing slice detection results
        missing_slices_detected = False
        all_warnings = []
        
        # Save FLAIR DICOM files (required)
        flair_dicom_dir = await save_dicom_files(flair_files, "flair")
        
        # Save T1ce DICOM files (required)
        t1ce_dicom_dir = await save_dicom_files(t1ce_files, "t1ce")
        
        sessions[session_id]["message"] = "Converting FLAIR DICOM to NIfTI..."
        flair_result = await convert_dicom_to_nifti(flair_dicom_dir, session_dir, "flair")
        if flair_result.has_missing_slices:
            missing_slices_detected = True
            all_warnings.extend(flair_result.warning_messages)
        
        sessions[session_id]["message"] = "Converting T1ce DICOM to NIfTI..."
        t1ce_result = await convert_dicom_to_nifti(t1ce_dicom_dir, session_dir, "t1ce")
        if t1ce_result.has_missing_slices:
            missing_slices_detected = True
            all_warnings.extend(t1ce_result.warning_messages)
        
        session_data = {
            "status": "ready",
            "type": "dicom",
            "flair_path": str(flair_result.path),
            "t1ce_path": str(t1ce_result.path),
            "message": "DICOM files converted successfully",
            "missing_slices_detected": missing_slices_detected,
            "conversion_warnings": all_warnings,
            "reconstruction_status": "pending" if missing_slices_detected else "skipped"
        }
        
        # Handle optional T2 files
        t2_has_missing = False
        if t2_files:
            t2_dicom_dir = await save_dicom_files(t2_files, "t2")
            sessions[session_id]["message"] = "Converting T2 DICOM to NIfTI..."
            t2_result = await convert_dicom_to_nifti(t2_dicom_dir, session_dir, "t2")
            session_data["t2_path"] = str(t2_result.path)
            if t2_result.has_missing_slices:
                t2_has_missing = True
                missing_slices_detected = True
                all_warnings.extend(t2_result.warning_messages)
                session_data["t2_missing_slices"] = True
        
        # Handle optional T1 files
        if t1_files:
            t1_dicom_dir = await save_dicom_files(t1_files, "t1")
            sessions[session_id]["message"] = "Converting T1 DICOM to NIfTI..."
            t1_result = await convert_dicom_to_nifti(t1_dicom_dir, session_dir, "t1")
            session_data["t1_path"] = str(t1_result.path)
            if t1_result.has_missing_slices:
                missing_slices_detected = True
                all_warnings.extend(t1_result.warning_messages)
        
        # Perform secondary validation with SimpleITK if T2 is available
        validation_details = None
        if t2_files and t2_has_missing:
            sessions[session_id]["message"] = "Validating T2 slice completeness..."
            validation = validate_slice_completeness(session_data["t2_path"])
            session_data["t2_validation"] = {
                "is_valid": validation.is_valid,
                "has_missing_slices": validation.has_missing_slices,
                "warnings": validation.warnings,
                "actual_slices": validation.actual_slice_count
            }
            if validation.has_missing_slices:
                session_data["needs_reconstruction"] = True
            
            # Build structured validation details for frontend display
            details = validation.details
            total_coverage = details.get("total_coverage_mm", 0)
            spacing = details.get("spacing", (1.0, 1.0, 1.0))
            slice_spacing = spacing[2] if len(spacing) > 2 else 1.0
            expected_min, expected_max = 120.0, 200.0  # EXPECTED_BRAIN_COVERAGE_MM
            
            # Calculate missing slice count and gap
            expected_slice_count = validation.expected_slice_count or int(expected_min / slice_spacing)
            actual_slice_count = validation.actual_slice_count
            missing_count = max(0, expected_slice_count - actual_slice_count)
            estimated_gap = missing_count * slice_spacing
            
            validation_details = {
                "total_coverage_mm": round(total_coverage, 1),
                "expected_coverage_range": [expected_min, expected_max],
                "actual_slice_count": actual_slice_count,
                "expected_slice_count": expected_slice_count,
                "missing_slice_count": missing_count,
                "slice_spacing_mm": round(slice_spacing, 2),
                "estimated_gap_mm": round(estimated_gap, 1)
            }
            session_data["validation_details"] = validation_details
        
        # Update session data with final status
        session_data["missing_slices_detected"] = missing_slices_detected
        session_data["conversion_warnings"] = all_warnings
        sessions[session_id] = session_data
        
    except Exception as e:
        sessions[session_id] = {
            "status": "error",
            "type": "dicom",
            "message": f"Conversion failed: {str(e)}"
        }
        raise HTTPException(status_code=500, detail=str(e))
    
    response = {
        "session_id": session_id, 
        "status": "ready", 
        "message": "DICOM uploaded and converted",
        "missing_slices_detected": missing_slices_detected,
        "needs_reconstruction": session_data.get("needs_reconstruction", False)
    }
    if all_warnings:
        response["warnings"] = all_warnings
    if validation_details:
        response["validation_details"] = validation_details
    
    return response


@app.post("/api/upload/nifti")
async def upload_nifti(
    flair: UploadFile = File(...),
    t1ce: UploadFile = File(...),
    t2: Optional[UploadFile] = File(None),
    t1: Optional[UploadFile] = File(None)
):
    """Upload NIfTI files (FLAIR, T1ce, and optionally T2 and T1 modalities)"""
    session_id = str(uuid.uuid4())
    session_dir = UPLOAD_DIR / session_id
    session_dir.mkdir(parents=True, exist_ok=True)
    
    # Save FLAIR file
    flair_path = session_dir / "flair.nii.gz"
    with open(flair_path, "wb") as f:
        content = await flair.read()
        f.write(content)
    
    # Save T1ce file
    t1ce_path = session_dir / "t1ce.nii.gz"
    with open(t1ce_path, "wb") as f:
        content = await t1ce.read()
        f.write(content)
    
    session_data = {
        "status": "ready",
        "type": "nifti",
        "flair_path": str(flair_path),
        "t1ce_path": str(t1ce_path),
        "message": "NIfTI files uploaded successfully"
    }
    
    # Save optional T2 file
    if t2 is not None:
        t2_path = session_dir / "t2.nii.gz"
        with open(t2_path, "wb") as f:
            content = await t2.read()
            f.write(content)
        session_data["t2_path"] = str(t2_path)
    
    # Save optional T1 file
    if t1 is not None:
        t1_path = session_dir / "t1.nii.gz"
        with open(t1_path, "wb") as f:
            content = await t1.read()
            f.write(content)
        session_data["t1_path"] = str(t1_path)
    
    sessions[session_id] = session_data
    
    return {"session_id": session_id, "status": "ready", "message": "NIfTI files uploaded"}


# ==================== SEGMENTATION ENDPOINTS ====================

@app.post("/api/segment/{session_id}")
async def run_segmentation(session_id: str, background_tasks: BackgroundTasks):
    """Run tumor segmentation on uploaded files"""
    from services.segmentation import run_segmentation_task
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in ["ready", "segmentation_complete"]:
        raise HTTPException(status_code=400, detail=f"Invalid session status: {session['status']}")
    
    sessions[session_id]["status"] = "segmenting"
    sessions[session_id]["message"] = "Running tumor segmentation..."
    
    # Run segmentation in background
    background_tasks.add_task(
        run_segmentation_task, 
        session_id, 
        sessions, 
        UPLOAD_DIR, 
        RESULTS_DIR,
        config
    )
    
    return {"session_id": session_id, "status": "segmenting", "message": "Segmentation started"}


@app.get("/api/segment/{session_id}/status")
async def get_segmentation_status(session_id: str):
    """Check segmentation status"""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    return SessionStatus(
        session_id=session_id,
        status=session.get("status", "unknown"),
        message=session.get("message"),
        progress=session.get("progress")
    )


@app.get("/api/segment/{session_id}/result")
async def get_segmentation_result(session_id: str):
    """Get segmentation result (mask file path)"""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in SEGMENTATION_READY_STATUSES:
        raise HTTPException(status_code=400, detail="Segmentation not complete")
    
    return {
        "session_id": session_id,
        "mask_path": session.get("mask_path"),
        "segmentation_stats": session.get("segmentation_stats")
    }


# ==================== VISUALIZATION ENDPOINTS ====================

@app.get("/api/visualize/{session_id}/volume")
async def get_volume_data(session_id: str):
    """Get 3D volume data for visualization"""
    from services.visualization import get_volume_for_visualization
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in SEGMENTATION_READY_STATUSES:
        raise HTTPException(status_code=400, detail="Segmentation not complete")
    
    try:
        volume_data = await get_volume_for_visualization(session_id, sessions, RESULTS_DIR)
        return volume_data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/visualize/{session_id}/volume-texture")
async def get_volume_texture(session_id: str, size: int = 128):
    """Get volume data optimized for WebGL 3D textures"""
    from services.visualization import get_volume_texture_data
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in SEGMENTATION_READY_STATUSES:
        raise HTTPException(status_code=400, detail="Segmentation not complete")
    
    try:
        texture_data = await get_volume_texture_data(
            session_id, sessions, RESULTS_DIR, target_size=min(size, 256)
        )
        return texture_data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/visualize/{session_id}/mip")
async def get_mip_frames(session_id: str, modality: str = "flair", frames: int = 24):
    """Get Maximum Intensity Projection frames for 3D animation"""
    from services.visualization import get_mip_projections
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in SEGMENTATION_READY_STATUSES:
        raise HTTPException(status_code=400, detail="Segmentation not complete")
    
    try:
        mip_data = await get_mip_projections(
            session_id, sessions, RESULTS_DIR, 
            num_frames=frames, 
            selected_modality=modality
        )
        return mip_data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/visualize/{session_id}/slices")
async def get_orthogonal_slices(
    session_id: str,
    axial: Optional[int] = None,
    coronal: Optional[int] = None,
    sagittal: Optional[int] = None,
    modality: str = "flair",
    class_1: bool = True,
    class_2: bool = True,
    class_3: bool = True
):
    """Get orthogonal slices (axial, coronal, sagittal)"""
    from services.visualization import get_orthogonal_slices
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in SEGMENTATION_READY_STATUSES:
        raise HTTPException(status_code=400, detail="Segmentation not complete")
    
    # Build slice indices dictionary from query parameters
    slice_indices = None
    if axial is not None or coronal is not None or sagittal is not None:
        slice_indices = {}
        if axial is not None:
            slice_indices["axial"] = axial
        if coronal is not None:
            slice_indices["coronal"] = coronal
        if sagittal is not None:
            slice_indices["sagittal"] = sagittal
    
    # Build selected_classes list
    selected_classes = [class_1, class_2, class_3]
    
    try:
        slices = await get_orthogonal_slices(
            session_id, sessions, RESULTS_DIR, slice_indices,
            modality=modality,
            selected_classes=selected_classes
        )
        return slices
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))



# ==================== ANALYSIS ENDPOINTS ====================

async def run_full_analysis_pipeline(session_id: str, sessions: dict, results_dir: Path, config: dict):
    """Run radiomics analysis, then LLM clinical assessment, merge results."""
    from services.radiomics_analyzer import run_radiomics_analysis
    from services.llm_analyzer import run_llm_analysis

    # ── Phase 1: Radiomics (existing, unchanged) ──
    await run_radiomics_analysis(session_id, sessions, results_dir)

    payload = sessions[session_id].get("analysis_result")
    if not payload or payload.get("schema_version") != "backend_radiomics_v1":
        return  # radiomics failed — error already set by run_radiomics_analysis

    # ── Phase 2: LLM Clinical Assessment ──
    try:
        sessions[session_id]["status"] = "analyzing"
        sessions[session_id]["message"] = "Running AI clinical assessment..."
        sessions[session_id]["progress"] = 70

        llm_result = await run_llm_analysis(
            session_id, sessions, results_dir, config,
            radiomics_data=payload["backend_computations"]
        )
        payload["llm_analysis"] = llm_result

    except Exception as e:
        import traceback
        print(f"LLM analysis error (non-fatal): {traceback.format_exc()}")

        from services.llm_analyzer import LLMError
        error_type = "unknown"
        if isinstance(e, LLMError):
            error_type = e.error_type
        elif isinstance(e, ValueError):
            error_type = "config_error"

        payload["llm_analysis"] = {"error": str(e), "error_type": error_type, "available": False}

    # ── Persist merged result ──
    session_results = results_dir / session_id
    session_results.mkdir(parents=True, exist_ok=True)
    with open(session_results / "analysis_result.json", "w") as f:
        json.dump(payload, f, indent=2)

    sessions[session_id]["analysis_result"] = payload
    sessions[session_id]["status"] = "analysis_complete"
    sessions[session_id]["message"] = "Analysis complete!"
    sessions[session_id]["progress"] = 100


@app.post("/api/analyze/{session_id}")
async def run_analysis(session_id: str, background_tasks: BackgroundTasks, body: AnalyzeRequest = AnalyzeRequest()):
    """Run full analysis pipeline: radiomics + LLM clinical assessment"""

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    session = sessions[session_id]
    if session["status"] not in ["segmentation_complete", "analysis_complete", "complete"]:
        raise HTTPException(status_code=400, detail="Segmentation must be complete before analysis")

    # Build effective config (deep copy so global config is never mutated)
    effective_config = copy.deepcopy(config)

    if body.llm_settings and body.llm_settings.mode == 'custom':
        ls = body.llm_settings

        if not ls.provider or ls.provider not in PROVIDER_BASE_URLS:
            raise HTTPException(status_code=400, detail=f"Unsupported provider: {ls.provider}")
        if not ls.model:
            raise HTTPException(status_code=400, detail="Model is required for custom mode")
        if ls.provider in PROVIDERS_REQUIRING_KEY and not (ls.apiToken or '').strip():
            raise HTTPException(status_code=400, detail=f"API token required for provider: {ls.provider}")

        base_url = PROVIDER_BASE_URLS[ls.provider]
        if ls.provider == 'ollama' and ls.ollamaUrl:
            base_url = ls.ollamaUrl
            # Ensure it ends with /v1
            if not base_url.endswith('/v1') and not base_url.endswith('/api'):
                base_url = base_url.rstrip('/') + '/v1'

        effective_config['llm']['base_url'] = base_url
        effective_config['llm']['model'] = ls.model
        if ls.apiToken:
            effective_config['llm']['api_key'] = ls.apiToken
        effective_config['llm']['requires_api_key'] = ls.provider in PROVIDERS_REQUIRING_KEY

    sessions[session_id]["status"] = "analyzing"
    sessions[session_id]["message"] = "Running radiomics analysis..."

    background_tasks.add_task(
        run_full_analysis_pipeline,
        session_id,
        sessions,
        RESULTS_DIR,
        effective_config,
    )

    return {"session_id": session_id, "status": "analyzing", "message": "Analysis started"}


@app.get("/api/analyze/{session_id}/result")
async def get_analysis_result(session_id: str):
    """Get LLM analysis result"""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in ["analysis_complete", "complete"]:
        if session["status"] == "analyzing":
            return {"session_id": session_id, "status": "analyzing", "message": "Analysis in progress"}
        raise HTTPException(status_code=400, detail="Analysis not complete")
    
    return AnalysisResult(
        session_id=session_id,
        analysis=session.get("analysis_result")
    )


# ==================== CHAT ENDPOINTS ====================

@app.post("/api/chat/{session_id}")
async def chat_with_copilot(session_id: str, body: ChatRequest):
    """Stream a copilot chat response via SSE."""
    from services.chat_agent import stream_chat_response

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    session = sessions[session_id]
    if "analysis_result" not in session:
        raise HTTPException(status_code=400, detail="Analysis must be complete before chatting")

    # Build effective config (same pattern as run_analysis)
    effective_config = copy.deepcopy(config)

    if body.llm_settings and body.llm_settings.mode == 'custom':
        ls = body.llm_settings
        if not ls.provider or ls.provider not in PROVIDER_BASE_URLS:
            raise HTTPException(status_code=400, detail=f"Unsupported provider: {ls.provider}")
        if not ls.model:
            raise HTTPException(status_code=400, detail="Model is required for custom mode")
        if ls.provider in PROVIDERS_REQUIRING_KEY and not (ls.apiToken or '').strip():
            raise HTTPException(status_code=400, detail=f"API token required for provider: {ls.provider}")
        
        base_url = PROVIDER_BASE_URLS[ls.provider]
        if ls.provider == 'ollama' and ls.ollamaUrl:
            base_url = ls.ollamaUrl
            if not base_url.endswith('/v1') and not base_url.endswith('/api'):
                base_url = base_url.rstrip('/') + '/v1'
                
        effective_config['llm']['base_url'] = base_url
        effective_config['llm']['model'] = ls.model
        if ls.apiToken:
            effective_config['llm']['api_key'] = ls.apiToken
        effective_config['llm']['requires_api_key'] = ls.provider in PROVIDERS_REQUIRING_KEY

    return StreamingResponse(
        stream_chat_response(
            session_id=session_id,
            user_message=body.message,
            sessions=sessions,
            results_dir=RESULTS_DIR,
            config=effective_config,
            view_mode=body.view_mode,
            conversation_id=body.conversation_id,
            tool=body.tool,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/chat/{session_id}/conversations")
async def list_conversations(session_id: str):
    """List all conversations for a session."""
    from services.chat_agent import get_conversation_list

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    convs = get_conversation_list(session_id, RESULTS_DIR)
    return {"conversations": convs}


@app.get("/api/chat/{session_id}/conversations/{conv_id}")
async def get_conversation(session_id: str, conv_id: str):
    """Get messages for a specific conversation."""
    from services.chat_agent import get_conv_messages_serialized

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    messages = get_conv_messages_serialized(session_id, conv_id, RESULTS_DIR)
    return {"conversation_id": conv_id, "messages": messages}


@app.delete("/api/chat/{session_id}/conversations/{conv_id}")
async def delete_conversation(session_id: str, conv_id: str):
    """Delete a specific conversation."""
    from services.chat_agent import clear_conversation

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    clear_conversation(session_id, conv_id, RESULTS_DIR)
    return {"message": "Conversation deleted"}


@app.delete("/api/chat/{session_id}/history")
async def clear_chat_history_endpoint(session_id: str):
    """Clear all conversations for a session."""
    from services.chat_agent import clear_all_conversations

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    clear_all_conversations(session_id, RESULTS_DIR)
    return {"message": "All chat history cleared"}


# ==================== VOICE MODE (LiveKit) ENDPOINTS ====================

class VoiceModeTokenRequest(BaseModel):
    view_mode: Literal['patient', 'radiologist'] = 'patient'
    conversation_id: Optional[str] = None
    llm_settings: Optional[LlmSettingsRequest] = None


@app.post("/api/voice-chat/token")
async def get_voice_chat_token(session_id: str, body: VoiceModeTokenRequest):
    """Create a LiveKit room and return a participant token for in-chat voice mode."""
    from livekit.api import LiveKitAPI, AccessToken, VideoGrants
    from services.chat_agent import create_conversation, _load_all_from_disk
    from services.voice_context import build_voice_text_prompt

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    session = sessions[session_id]
    if "analysis_result" not in session:
        raise HTTPException(status_code=400, detail="Analysis must be complete before voice chat")

    # Resolve or create conversation
    conv_id = body.conversation_id
    if not conv_id:
        conv_id = create_conversation(session_id, body.view_mode, RESULTS_DIR)
    else:
        _load_all_from_disk(session_id, RESULTS_DIR)

    # Build system prompt (reuse existing voice context builder)
    system_prompt = build_voice_text_prompt(session_id, sessions, body.view_mode)

    # Build effective LLM config
    effective_llm = copy.deepcopy(config.get("llm", {}))
    # Always resolve the API key from env when using standard mode
    if not effective_llm.get("api_key"):
        effective_llm["api_key"] = os.getenv("LLM_API_KEY", "")

    if body.llm_settings and body.llm_settings.mode == "custom":
        ls = body.llm_settings
        base_url = PROVIDER_BASE_URLS.get(ls.provider, effective_llm.get("base_url"))
        if ls.provider == "ollama" and ls.ollamaUrl:
            base_url = ls.ollamaUrl
            if not base_url.endswith("/v1") and not base_url.endswith("/api"):
                base_url = base_url.rstrip("/") + "/v1"
        effective_llm["base_url"] = base_url
        effective_llm["model"] = ls.model
        if ls.apiToken:
            effective_llm["api_key"] = ls.apiToken

    room_name = f"voice-chat-{session_id[:8]}-{conv_id[:8]}"

    room_metadata = json.dumps({
        "session_id": session_id,
        "conversation_id": conv_id,
        "view_mode": body.view_mode,
        "llm_settings": {
            "base_url": effective_llm.get("base_url"),
            "model": effective_llm.get("model"),
            "api_key": effective_llm.get("api_key"),
        },
        "system_prompt": system_prompt,
    })

    lk_url = os.getenv("LIVEKIT_URL", "")
    lk_api_key = os.getenv("LIVEKIT_API_KEY", "")
    lk_api_secret = os.getenv("LIVEKIT_API_SECRET", "")

    if not lk_url or not lk_api_key or not lk_api_secret:
        raise HTTPException(status_code=500, detail="LiveKit not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET in .env")

    # Create room and dispatch voice agent via LiveKit API
    lk_api = LiveKitAPI(
        url=lk_url,
        api_key=lk_api_key,
        api_secret=lk_api_secret,
    )
    try:
        from livekit.api import CreateRoomRequest
        await lk_api.room.create_room(CreateRoomRequest(
            name=room_name,
            metadata=room_metadata,
            empty_timeout=300,
        ))
    finally:
        await lk_api.aclose()

    # Generate participant token
    token = (
        AccessToken(api_key=lk_api_key, api_secret=lk_api_secret)
        .with_identity(f"user-{session_id[:8]}")
        .with_name("User")
        .with_grants(VideoGrants(
            room_join=True,
            room=room_name,
            can_publish=True,
            can_subscribe=True,
        ))
    )

    return {
        "token": token.to_jwt(),
        "url": lk_url,
        "room_name": room_name,
        "conversation_id": conv_id,
    }


# ==================== VOICE CHAT ENDPOINTS ====================

@app.websocket("/api/voice/{session_id}")
async def voice_chat_proxy(ws: WebSocket, session_id: str, view_mode: str = "patient"):
    """Proxy WebSocket to Personaplex on RunPod for real-time voice conversation.

    The browser connects here; we build a medical context text_prompt from the
    session's analysis data and open an upstream WebSocket to Personaplex,
    forwarding all binary frames bidirectionally.
    """
    import asyncio
    import urllib.parse
    import websockets
    from services.voice_context import build_voice_text_prompt

    if session_id not in sessions:
        await ws.close(code=4004, reason="Session not found")
        return

    session = sessions[session_id]
    if "analysis_result" not in session:
        await ws.close(code=4000, reason="Analysis must be complete before voice chat")
        return

    await ws.accept()

    text_prompt = build_voice_text_prompt(session_id, sessions, view_mode)

    params = urllib.parse.urlencode({
        "text_prompt": text_prompt,
        "voice_prompt": PERSONAPLEX_VOICE_PROMPT,
        "seed": PERSONAPLEX_SEED,
    })
    upstream_url = f"{PERSONAPLEX_URL}/api/chat?{params}"

    try:
        async with websockets.connect(upstream_url, max_size=None) as upstream_ws:
            async def browser_to_personaplex():
                """Forward binary frames from the browser to Personaplex."""
                try:
                    while True:
                        data = await ws.receive_bytes()
                        await upstream_ws.send(data)
                except WebSocketDisconnect:
                    pass
                except Exception:
                    pass

            async def personaplex_to_browser():
                """Forward frames from Personaplex back to the browser."""
                try:
                    async for message in upstream_ws:
                        if isinstance(message, bytes):
                            await ws.send_bytes(message)
                        else:
                            await ws.send_text(message)
                except Exception:
                    pass

            done, pending = await asyncio.wait(
                [
                    asyncio.create_task(browser_to_personaplex()),
                    asyncio.create_task(personaplex_to_browser()),
                ],
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in pending:
                task.cancel()
    except Exception as e:
        print(f"Voice proxy error: {e}")
    finally:
        try:
            await ws.close()
        except Exception:
            pass


# ==================== MEDASR TRANSCRIPTION ENDPOINT ====================

@app.post("/api/transcribe")
async def transcribe_audio(
    audio: UploadFile = File(...),
    sample_rate: int = Query(48000, description="Sample rate of the raw PCM float32 audio"),
):
    """Transcribe raw PCM float32 audio using the local MedASR model."""
    import numpy as np
    from services.medasr_service import transcribe

    audio_bytes = await audio.read()
    if len(audio_bytes) < 4:
        raise HTTPException(status_code=400, detail="Audio data is empty or too short")

    audio_array = np.frombuffer(audio_bytes, dtype=np.float32)
    if audio_array.size == 0:
        raise HTTPException(status_code=400, detail="Audio data is empty")

    import asyncio
    try:
        loop = asyncio.get_event_loop()
        text = await loop.run_in_executor(None, transcribe, audio_array, sample_rate)
    except Exception as e:
        print(f"[MedASR] Transcription error: {e}")
        raise HTTPException(status_code=500, detail="Transcription failed")

    return {"text": text}


# ==================== PROJECT SAVE/LOAD ENDPOINTS ====================

@app.get("/api/project/save/{session_id}")
async def save_project(session_id: str):
    """Download project as .nvis file"""
    from services.project_service import save_project as create_project_file
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] not in ["segmentation_complete", "analysis_complete", "complete"]:
        raise HTTPException(status_code=400, detail="Project must have completed segmentation to save")
    
    try:
        project_buffer = create_project_file(
            session_id=session_id,
            session_data=session,
            upload_dir=UPLOAD_DIR,
            results_dir=RESULTS_DIR
        )
        
        filename = f"neurovision_project_{session_id[:8]}.nvis"
        return StreamingResponse(
            project_buffer,
            media_type="application/octet-stream",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save project: {str(e)}")


@app.post("/api/project/load")
async def load_project(file: UploadFile = File(...)):
    """Upload .nvis file and create session"""
    from services.project_service import load_project as restore_project
    import io
    
    if not file.filename.endswith('.nvis'):
        raise HTTPException(status_code=400, detail="File must be a .nvis project file")
    
    try:
        content = await file.read()
        file_stream = io.BytesIO(content)
        
        session_id, session_data = restore_project(
            file_stream=file_stream,
            upload_dir=UPLOAD_DIR,
            results_dir=RESULTS_DIR
        )
        
        sessions[session_id] = session_data
        
        reconstruction_output = session_data.get("reconstruction_output")
        reconstruction_status = session_data.get("reconstruction_status", "not_started")
        reconstruction_used = reconstruction_output is not None and reconstruction_status == "complete"

        return {
            "session_id": session_id,
            "status": session_data.get("status", "ready"),
            "message": "Project loaded successfully",
            "has_segmentation": "mask_path" in session_data,
            "has_analysis": "analysis_result" in session_data,
            "has_reconstruction": reconstruction_output is not None,
            "reconstruction_status": reconstruction_status,
            "reconstruction_used": reconstruction_used
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to load project: {str(e)}")


# ==================== NESVOR RECONSTRUCTION ENDPOINTS ====================


@app.post("/api/nesvor/train/{session_id}")
async def train_nesvor(
    session_id: str, 
    background_tasks: BackgroundTasks
):
    """Train NeSVoR model for 3D reconstruction"""
    from services.nesvor_reconstruction import run_nesvor_reconstruction
    from services.modality_registration import register_all_modalities_to_reconstruction
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    
    # Check if T2 modality is available (needed for reconstruction)
    t2_path = session.get("t2_path")
    if not t2_path:
        raise HTTPException(
            status_code=400, 
            detail="T2 modality is required for NeSVoR reconstruction"
        )
    
    session_dir = UPLOAD_DIR / session_id
    reconstruction_output = session_dir / "t2_reconstructed.nii.gz"
    
    # Generate checkpoint path in session directory (not shared models folder)
    model_dir = session_dir / "nesvor_model"
    model_dir.mkdir(exist_ok=True)
    checkpoint_path = model_dir / "model.pt"
    
    sessions[session_id]["reconstruction_status"] = "training"
    sessions[session_id]["message"] = "Starting NeSVoR reconstruction..."
    sessions[session_id]["reconstruction_progress"] = 0
    
    async def run_reconstruction_pipeline():
        try:
            # Progress callback
            def update_progress(progress: int, message: str):
                sessions[session_id]["reconstruction_progress"] = progress
                sessions[session_id]["message"] = message
            
            # Run NeSVoR reconstruction (always train new model)
            result = await run_nesvor_reconstruction(
                input_path=t2_path,
                output_path=str(reconstruction_output),
                checkpoint_path=str(checkpoint_path),
                pretrained_model_path=None,
                progress_callback=update_progress
            )
            
            if not result.success:
                sessions[session_id]["reconstruction_status"] = "error"
                sessions[session_id]["message"] = f"Reconstruction failed: {result.error_message}"
                return
            
            sessions[session_id]["message"] = "Registering modalities to reconstruction..."
            sessions[session_id]["reconstruction_progress"] = 80
            
            # Register other modalities to reconstruction
            modality_paths = {}
            if session.get("flair_path"):
                modality_paths["flair"] = session["flair_path"]
            if session.get("t1ce_path"):
                modality_paths["t1ce"] = session["t1ce_path"]
            if session.get("t1_path"):
                modality_paths["t1"] = session["t1_path"]
            
            registered_dir = session_dir / "registered"
            registration_results = await register_all_modalities_to_reconstruction(
                str(reconstruction_output),
                modality_paths,
                str(registered_dir)
            )
            
            # Update session with registered paths
            for modality, reg_result in registration_results.items():
                if reg_result.success and reg_result.registered_path:
                    sessions[session_id][f"{modality}_registered_path"] = str(reg_result.registered_path)
            
            # Update session with reconstruction results
            sessions[session_id]["reconstruction_status"] = "complete"
            sessions[session_id]["reconstruction_output"] = str(reconstruction_output)
            sessions[session_id]["nesvor_model_path"] = str(result.model_checkpoint_path)
            sessions[session_id]["message"] = "Reconstruction and registration complete"
            sessions[session_id]["reconstruction_progress"] = 100
            
            # Update paths to use registered modalities for segmentation
            if "flair_registered_path" in sessions[session_id]:
                sessions[session_id]["flair_path"] = sessions[session_id]["flair_registered_path"]
            if "t1ce_registered_path" in sessions[session_id]:
                sessions[session_id]["t1ce_path"] = sessions[session_id]["t1ce_registered_path"]
            
        except Exception as e:
            sessions[session_id]["reconstruction_status"] = "error"
            sessions[session_id]["message"] = f"Reconstruction failed: {str(e)}"
            import traceback
            print(f"NeSVoR error: {traceback.format_exc()}")
    
    background_tasks.add_task(run_reconstruction_pipeline)
    
    return {
        "session_id": session_id,
        "status": "training",
        "message": "NeSVoR reconstruction started"
    }


@app.get("/api/nesvor/{session_id}/status")
async def get_reconstruction_status(session_id: str):
    """Get NeSVoR reconstruction status"""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    return {
        "session_id": session_id,
        "reconstruction_status": session.get("reconstruction_status", "not_started"),
        "progress": session.get("reconstruction_progress", 0),
        "message": session.get("message"),
        "reconstruction_output": session.get("reconstruction_output"),
        "nesvor_model_path": session.get("nesvor_model_path")
    }





# ==================== CLEANUP ENDPOINT ====================

@app.delete("/api/session/{session_id}")
async def delete_session(session_id: str):
    """Delete a session and its files"""
    from services.chat_agent import clear_all_conversations

    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")

    # Clear chat from memory first (before results dir is removed)
    clear_all_conversations(session_id)

    # Remove files
    upload_path = UPLOAD_DIR / session_id
    results_path = RESULTS_DIR / session_id

    if upload_path.exists():
        shutil.rmtree(upload_path)
    if results_path.exists():
        shutil.rmtree(results_path)

    del sessions[session_id]
    
    return {"message": "Session deleted successfully"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
