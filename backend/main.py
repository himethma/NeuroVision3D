"""
NeuroVision Backend - Brain Tumor Segmentation API
FastAPI application for brain tumor segmentation and analysis
"""

import os
import uuid
import shutil
from pathlib import Path
from typing import Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, UploadFile, File, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import yaml
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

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
    allow_origins=["http://localhost:5173", "http://localhost:3000", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files for results
app.mount("/results", StaticFiles(directory=str(RESULTS_DIR)), name="results")


@app.get("/")
async def root():
    return {"message": "NeuroVision API - Brain Tumor Segmentation", "version": "1.0.0"}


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
        # Save FLAIR DICOM files (required)
        flair_dicom_dir = await save_dicom_files(flair_files, "flair")
        
        # Save T1ce DICOM files (required)
        t1ce_dicom_dir = await save_dicom_files(t1ce_files, "t1ce")
        
        sessions[session_id]["message"] = "Converting FLAIR DICOM to NIfTI..."
        flair_nifti = await convert_dicom_to_nifti(flair_dicom_dir, session_dir, "flair")
        
        sessions[session_id]["message"] = "Converting T1ce DICOM to NIfTI..."
        t1ce_nifti = await convert_dicom_to_nifti(t1ce_dicom_dir, session_dir, "t1ce")
        
        session_data = {
            "status": "ready",
            "type": "dicom",
            "flair_path": str(flair_nifti),
            "t1ce_path": str(t1ce_nifti),
            "message": "DICOM files converted successfully"
        }
        
        # Handle optional T2 files
        if t2_files:
            t2_dicom_dir = await save_dicom_files(t2_files, "t2")
            sessions[session_id]["message"] = "Converting T2 DICOM to NIfTI..."
            t2_nifti = await convert_dicom_to_nifti(t2_dicom_dir, session_dir, "t2")
            session_data["t2_path"] = str(t2_nifti)
        
        # Handle optional T1 files
        if t1_files:
            t1_dicom_dir = await save_dicom_files(t1_files, "t1")
            sessions[session_id]["message"] = "Converting T1 DICOM to NIfTI..."
            t1_nifti = await convert_dicom_to_nifti(t1_dicom_dir, session_dir, "t1")
            session_data["t1_path"] = str(t1_nifti)
        
        sessions[session_id] = session_data
        
    except Exception as e:
        sessions[session_id] = {
            "status": "error",
            "type": "dicom",
            "message": f"Conversion failed: {str(e)}"
        }
        raise HTTPException(status_code=500, detail=str(e))
    
    return {"session_id": session_id, "status": "ready", "message": "DICOM uploaded and converted"}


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
    if session["status"] != "segmentation_complete":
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
    if session["status"] != "segmentation_complete":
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
    if session["status"] != "segmentation_complete":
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
    if session["status"] != "segmentation_complete":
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
    sagittal: Optional[int] = None
):
    """Get orthogonal slices (axial, coronal, sagittal)"""
    from services.visualization import get_orthogonal_slices
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] != "segmentation_complete":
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
    
    try:
        slices = await get_orthogonal_slices(session_id, sessions, RESULTS_DIR, slice_indices)
        return slices
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ==================== ANALYSIS ENDPOINTS ====================

@app.post("/api/analyze/{session_id}")
async def run_analysis(session_id: str, background_tasks: BackgroundTasks):
    """Run LLM analysis on segmented tumor"""
    from services.llm_analyzer import run_llm_analysis_task
    
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    session = sessions[session_id]
    if session["status"] != "segmentation_complete":
        raise HTTPException(status_code=400, detail="Segmentation must be complete before analysis")
    
    sessions[session_id]["status"] = "analyzing"
    sessions[session_id]["message"] = "Running LLM analysis..."
    
    # Run analysis in background
    background_tasks.add_task(
        run_llm_analysis_task,
        session_id,
        sessions,
        RESULTS_DIR,
        config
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


# ==================== CLEANUP ENDPOINT ====================

@app.delete("/api/session/{session_id}")
async def delete_session(session_id: str):
    """Delete a session and its files"""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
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
