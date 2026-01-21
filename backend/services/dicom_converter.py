"""
DICOM to NIfTI Converter Service
Uses dcm2niix for conversion
"""

import asyncio
import subprocess
from pathlib import Path
import os


async def convert_dicom_to_nifti(dicom_dir: Path, output_dir: Path, modality: str = "converted") -> Path:
    """
    Convert DICOM series to NIfTI using dcm2niix
    
    Args:
        dicom_dir: Directory containing DICOM files
        output_dir: Directory to save NIfTI output
        modality: Name for the output file (e.g., 'flair', 't1ce', 't2', 't1')
        
    Returns:
        Path to the converted NIfTI file
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    
    # Run dcm2niix
    cmd = [
        "dcm2niix",
        "-z", "y",           # Compress output (gzip)
        "-f", modality,      # Output filename based on modality
        "-o", str(output_dir),
        str(dicom_dir)
    ]
    
    try:
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await process.communicate()
        
        if process.returncode != 0:
            error_msg = stderr.decode() if stderr else "Unknown error"
            raise Exception(f"dcm2niix failed: {error_msg}")
        
        # Look for the specific modality file first
        expected_file = output_dir / f"{modality}.nii.gz"
        if expected_file.exists():
            return expected_file
        
        # Fallback: Find any NIfTI file that was created
        nifti_files = list(output_dir.glob(f"{modality}*.nii.gz")) + list(output_dir.glob(f"{modality}*.nii"))
        
        if not nifti_files:
            # Try finding any NIfTI files
            nifti_files = list(output_dir.glob("*.nii.gz")) + list(output_dir.glob("*.nii"))
        
        if not nifti_files:
            raise Exception(f"No NIfTI files were created by dcm2niix for {modality}")
        
        # Rename to expected filename if needed
        source_file = nifti_files[0]
        if source_file != expected_file:
            import shutil
            shutil.move(str(source_file), str(expected_file))
        
        return expected_file
        
    except FileNotFoundError:
        raise Exception(
            "dcm2niix not found. Please install dcm2niix: "
            "https://github.com/rordenlab/dcm2niix/releases"
        )


def check_dcm2niix_installed() -> bool:
    """Check if dcm2niix is installed and accessible"""
    try:
        result = subprocess.run(
            ["dcm2niix", "-h"],
            capture_output=True,
            timeout=10
        )
        return True
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return False
