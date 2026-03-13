"""
Project Service - Save/Load projects as .nvis files
Implements ZIP-based project file format for complete session persistence.
"""

import io
import json
import zipfile
import shutil
from pathlib import Path
from datetime import datetime
from typing import Optional
import uuid


# .nvis file structure constants
MANIFEST_FILE = "manifest.json"
INPUTS_DIR = "inputs"
RECONSTRUCTED_DIR = "reconstructed"
REGISTERED_DIR = "registered"
RESULTS_DIR = "results"
NESVOR_MODEL_DIR = "nesvor_model"
ANALYSIS_DIR = "analysis"
VISUALIZATION_DIR = "visualization"
CHAT_DIR = "chat"

# Current format version
FORMAT_VERSION = "1.0.0"


def get_project_manifest(session_id: str, session_data: dict) -> dict:
    """
    Generate manifest metadata for the project.
    
    Args:
        session_id: Session identifier
        session_data: Session data dictionary
        
    Returns:
        Manifest dictionary with project metadata
    """
    manifest = {
        "format_version": FORMAT_VERSION,
        "created_at": datetime.now().isoformat(),
        "session_id": session_id,
        "upload_type": session_data.get("type", "unknown"),
        "status": session_data.get("status", "unknown"),
        "files": {},
        "reconstruction": {},
        "segmentation": {},
        "analysis": {}
    }
    
    # Track input files
    for modality in ["flair", "t1ce", "t2", "t1"]:
        path_key = f"{modality}_path"
        if path_key in session_data:
            manifest["files"][modality] = {
                "original_path": session_data[path_key],
                "archive_path": f"{INPUTS_DIR}/{modality}.nii.gz"
            }
    
    # Track registered files
    for modality in ["flair", "t1ce", "t1"]:
        reg_key = f"{modality}_registered_path"
        if reg_key in session_data:
            manifest["files"][f"{modality}_registered"] = {
                "original_path": session_data[reg_key],
                "archive_path": f"{REGISTERED_DIR}/{modality}_registered.nii.gz"
            }
    
    # Track reconstruction data
    if session_data.get("reconstruction_output"):
        manifest["reconstruction"] = {
            "status": session_data.get("reconstruction_status", "unknown"),
            "output_path": session_data.get("reconstruction_output"),
            "archive_path": f"{RECONSTRUCTED_DIR}/t2_reconstructed.nii.gz"
        }
    
    # Track NeSVoR model
    if session_data.get("nesvor_model_path"):
        manifest["reconstruction"]["model_path"] = session_data["nesvor_model_path"]
        manifest["reconstruction"]["model_archive_path"] = f"{NESVOR_MODEL_DIR}/model.pt"
    
    # Track segmentation data
    if session_data.get("mask_path"):
        manifest["segmentation"] = {
            "mask_path": session_data["mask_path"],
            "archive_path": f"{RESULTS_DIR}/segmentation_mask.nii.gz",
            "stats": session_data.get("segmentation_stats")
        }
    
    # Track analysis data
    if session_data.get("analysis_result"):
        manifest["analysis"] = {
            "result": session_data["analysis_result"],
            "archive_path": f"{ANALYSIS_DIR}/analysis.json"
        }

    # Track any conversion warnings
    if session_data.get("conversion_warnings"):
        manifest["warnings"] = session_data["conversion_warnings"]

    # Chat history metadata (actual data stored separately in zip)
    chat_count = session_data.get("_chat_conversation_count", 0)
    if chat_count:
        manifest["chat"] = {"has_conversations": True, "count": chat_count}

    return manifest


def save_project(
    session_id: str,
    session_data: dict,
    upload_dir: Path,
    results_dir: Path
) -> io.BytesIO:
    """
    Save a complete project as a .nvis file.
    
    Args:
        session_id: Session identifier
        session_data: Session data dictionary
        upload_dir: Base directory for uploads
        results_dir: Base directory for results
        
    Returns:
        BytesIO containing the ZIP archive
    """
    buffer = io.BytesIO()
    session_upload_dir = upload_dir / session_id
    session_results_dir = results_dir / session_id
    
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        # Generate and write manifest
        manifest = get_project_manifest(session_id, session_data)
        zf.writestr(MANIFEST_FILE, json.dumps(manifest, indent=2))
        
        # Add input files
        for modality in ["flair", "t1ce", "t2", "t1"]:
            path_key = f"{modality}_path"
            if path_key in session_data:
                src_path = Path(session_data[path_key])
                if src_path.exists():
                    zf.write(src_path, f"{INPUTS_DIR}/{modality}.nii.gz")
        
        # Add DICOM files if they exist
        dicom_dir = session_upload_dir / "dicom"
        if dicom_dir.exists():
            for dicom_file in dicom_dir.rglob("*"):
                if dicom_file.is_file():
                    rel_path = dicom_file.relative_to(session_upload_dir)
                    zf.write(dicom_file, f"{INPUTS_DIR}/{rel_path}")
        
        # Add reconstructed volume
        if session_data.get("reconstruction_output"):
            src_path = Path(session_data["reconstruction_output"])
            if src_path.exists():
                zf.write(src_path, f"{RECONSTRUCTED_DIR}/t2_reconstructed.nii.gz")
        
        # Add registered modality files
        registered_dir = session_upload_dir / "registered"
        if registered_dir.exists():
            for reg_file in registered_dir.glob("*.nii.gz"):
                zf.write(reg_file, f"{REGISTERED_DIR}/{reg_file.name}")
        
        # Add NeSVoR model checkpoint
        if session_data.get("nesvor_model_path"):
            model_path = Path(session_data["nesvor_model_path"])
            if model_path.exists():
                zf.write(model_path, f"{NESVOR_MODEL_DIR}/model.pt")
        
        # Add segmentation mask
        if session_data.get("mask_path"):
            mask_path = Path(session_data["mask_path"])
            if mask_path.exists():
                zf.write(mask_path, f"{RESULTS_DIR}/segmentation_mask.nii.gz")
        
        # Add analysis result as JSON
        if session_data.get("analysis_result"):
            analysis_json = json.dumps(session_data["analysis_result"], indent=2)
            zf.writestr(f"{ANALYSIS_DIR}/analysis.json", analysis_json)

        # Add chat conversation histories
        try:
            from services.chat_agent import get_all_convs_serialized
            conversations = get_all_convs_serialized(session_id, results_dir)
            if conversations:
                chat_json = json.dumps(conversations, indent=2, ensure_ascii=False)
                zf.writestr(f"{CHAT_DIR}/conversations.json", chat_json)
                # Store count for manifest (written above)
                session_data["_chat_conversation_count"] = len(conversations)
                # Regenerate manifest now that count is known
                manifest = get_project_manifest(session_id, session_data)
                # Replace the manifest already written (ZipFile allows multiple entries;
                # most readers use the last one — write a fresh one)
                zf.writestr(MANIFEST_FILE, json.dumps(manifest, indent=2))
        except Exception as chat_err:
            print(f"[project_service] Warning: could not save chat history: {chat_err}")

    buffer.seek(0)
    return buffer


def load_project(
    file_stream: io.BytesIO,
    upload_dir: Path,
    results_dir: Path
) -> dict:
    """
    Load a project from a .nvis file.
    
    Args:
        file_stream: File stream containing the .nvis data
        upload_dir: Base directory for uploads
        results_dir: Base directory for results
        
    Returns:
        Session data dictionary with new session ID
    """
    # Generate new session ID
    session_id = str(uuid.uuid4())
    session_upload_dir = upload_dir / session_id
    session_results_dir = results_dir / session_id
    
    session_upload_dir.mkdir(parents=True, exist_ok=True)
    session_results_dir.mkdir(parents=True, exist_ok=True)
    
    session_data = {
        "status": "ready",
        "message": "Project loaded from .nvis file"
    }
    
    with zipfile.ZipFile(file_stream, 'r') as zf:
        # Read and parse manifest
        manifest_data = zf.read(MANIFEST_FILE)
        manifest = json.loads(manifest_data)
        
        session_data["type"] = manifest.get("upload_type", "nifti")
        session_data["loaded_from_project"] = True
        session_data["original_session_id"] = manifest.get("session_id")
        
        # Extract input files
        for modality in ["flair", "t1ce", "t2", "t1"]:
            archive_path = f"{INPUTS_DIR}/{modality}.nii.gz"
            try:
                zf.getinfo(archive_path)
                dest_path = session_upload_dir / f"{modality}.nii.gz"
                with zf.open(archive_path) as src, open(dest_path, 'wb') as dst:
                    dst.write(src.read())
                session_data[f"{modality}_path"] = str(dest_path)
            except KeyError:
                pass  # File not in archive
        
        # Extract DICOM files if present
        dicom_members = [m for m in zf.namelist() if m.startswith(f"{INPUTS_DIR}/dicom/")]
        if dicom_members:
            dicom_dir = session_upload_dir / "dicom"
            for member in dicom_members:
                # Get relative path after inputs/dicom/
                rel_path = member[len(f"{INPUTS_DIR}/dicom/"):]
                if rel_path:  # Skip directory entries
                    dest_path = dicom_dir / rel_path
                    dest_path.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(member) as src, open(dest_path, 'wb') as dst:
                        dst.write(src.read())
        
        # Extract reconstructed volume
        recon_archive_path = f"{RECONSTRUCTED_DIR}/t2_reconstructed.nii.gz"
        try:
            zf.getinfo(recon_archive_path)
            dest_path = session_upload_dir / "t2_reconstructed.nii.gz"
            with zf.open(recon_archive_path) as src, open(dest_path, 'wb') as dst:
                dst.write(src.read())
            session_data["reconstruction_output"] = str(dest_path)
            session_data["reconstruction_status"] = manifest.get("reconstruction", {}).get("status", "complete")
        except KeyError:
            pass
        
        # Extract registered files
        registered_members = [m for m in zf.namelist() if m.startswith(f"{REGISTERED_DIR}/")]
        if registered_members:
            registered_dir = session_upload_dir / "registered"
            registered_dir.mkdir(exist_ok=True)
            for member in registered_members:
                filename = Path(member).name
                if filename:
                    dest_path = registered_dir / filename
                    with zf.open(member) as src, open(dest_path, 'wb') as dst:
                        dst.write(src.read())
                    # Update session paths for registered files
                    for modality in ["flair", "t1ce", "t1"]:
                        if f"{modality}_registered" in filename:
                            session_data[f"{modality}_registered_path"] = str(dest_path)
                            # Use registered version as main path
                            session_data[f"{modality}_path"] = str(dest_path)
        
        # Extract NeSVoR model
        model_archive_path = f"{NESVOR_MODEL_DIR}/model.pt"
        try:
            zf.getinfo(model_archive_path)
            model_dir = session_upload_dir / "nesvor_model"
            model_dir.mkdir(exist_ok=True)
            dest_path = model_dir / "model.pt"
            with zf.open(model_archive_path) as src, open(dest_path, 'wb') as dst:
                dst.write(src.read())
            session_data["nesvor_model_path"] = str(dest_path)
        except KeyError:
            pass
        
        # Extract segmentation mask
        mask_archive_path = f"{RESULTS_DIR}/segmentation_mask.nii.gz"
        try:
            zf.getinfo(mask_archive_path)
            dest_path = session_results_dir / "segmentation_mask.nii.gz"
            with zf.open(mask_archive_path) as src, open(dest_path, 'wb') as dst:
                dst.write(src.read())
            session_data["mask_path"] = str(dest_path)
            session_data["status"] = "segmentation_complete"
            
            # Restore segmentation stats from manifest
            if manifest.get("segmentation", {}).get("stats"):
                session_data["segmentation_stats"] = manifest["segmentation"]["stats"]
        except KeyError:
            pass
        
        # Extract analysis result
        analysis_archive_path = f"{ANALYSIS_DIR}/analysis.json"
        try:
            zf.getinfo(analysis_archive_path)
            analysis_data = zf.read(analysis_archive_path)
            session_data["analysis_result"] = json.loads(analysis_data)
            session_data["status"] = "analysis_complete"
        except KeyError:
            pass
        
        # Restore warnings
        if manifest.get("warnings"):
            session_data["conversion_warnings"] = manifest["warnings"]

        # Restore chat conversation histories
        chat_archive_path = f"{CHAT_DIR}/conversations.json"
        try:
            zf.getinfo(chat_archive_path)
            chat_data = json.loads(zf.read(chat_archive_path))
            from services.chat_agent import restore_from_export
            restore_from_export(session_id, chat_data, results_dir)
            session_data["has_chat_history"] = True
        except KeyError:
            pass  # No chat history in this project file
        except Exception as chat_err:
            print(f"[project_service] Warning: could not restore chat history: {chat_err}")

    return session_id, session_data
