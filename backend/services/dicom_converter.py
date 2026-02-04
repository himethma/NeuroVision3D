"""
DICOM to NIfTI Converter Service
Uses dcm2niix with pydicom fallback for non-standard DICOM files.
Enhanced with missing slice detection for NeSVoR reconstruction triggering.
"""

import asyncio
import subprocess
import re
from pathlib import Path
import os
import numpy as np
from dataclasses import dataclass, field
from typing import List, Optional


@dataclass
class ConversionResult:
    """Result of DICOM to NIfTI conversion with missing slice detection"""
    path: Path
    has_missing_slices: bool
    warning_messages: List[str] = field(default_factory=list)
    slice_count: Optional[int] = None
    spacing_info: Optional[str] = None


# Patterns that indicate missing slices in dcm2niix output
MISSING_SLICE_PATTERNS = [
    r"missing\s+slice",
    r"slice\s+gap",
    r"irregular\s+slice\s+spacing",
    r"slice\s+spacing\s+varies",
    r"non-uniform\s+slice",
    r"warning.*slice.*spacing",
    r"gap\s+between\s+slices",
    r"incomplete\s+series",
]


def _detect_missing_slice_warnings(output: str) -> tuple[bool, List[str]]:
    """
    Parse dcm2niix output for missing slice warnings.
    
    Args:
        output: Combined stdout/stderr from dcm2niix
        
    Returns:
        Tuple of (has_missing_slices, list of warning messages)
    """
    warnings = []
    has_missing = False
    
    output_lower = output.lower()
    
    for pattern in MISSING_SLICE_PATTERNS:
        matches = re.findall(pattern, output_lower)
        if matches:
            has_missing = True
            # Extract the full line containing the match
            for line in output.split('\n'):
                if re.search(pattern, line.lower()):
                    warnings.append(line.strip())
    
    return has_missing, warnings


async def convert_dicom_to_nifti(
    dicom_dir: Path, 
    output_dir: Path, 
    modality: str = "converted"
) -> ConversionResult:
    """
    Convert DICOM series to NIfTI using dcm2niix, with pydicom fallback.
    Returns ConversionResult with missing slice detection status.
    
    Args:
        dicom_dir: Directory containing DICOM files
        output_dir: Directory to save NIfTI output
        modality: Name for the output file (e.g., 'flair', 't1ce', 't2', 't1')
        
    Returns:
        ConversionResult with path and missing slice detection
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    expected_file = output_dir / f"{modality}.nii.gz"
    
    # Try dcm2niix first
    try:
        result = await _convert_with_dcm2niix(dicom_dir, output_dir, modality)
        if result and result.path.exists():
            return result
    except Exception as e:
        print(f"dcm2niix failed: {e}, falling back to pydicom")
    
    # Fallback to pydicom for non-standard DICOM files
    path, slice_count = await _convert_with_pydicom(dicom_dir, expected_file)
    
    # Check if slice count is below minimum threshold (80 slices)
    # This triggers NeSVoR reconstruction for better 3D volume generation
    MIN_EXPECTED_SLICES = 80
    has_low_slice_count = slice_count < MIN_EXPECTED_SLICES
    
    warnings = ["Used pydicom fallback for conversion"]
    if has_low_slice_count:
        warnings.append(
            f"Low slice count detected: {slice_count} slices (minimum expected: {MIN_EXPECTED_SLICES}). "
            f"NeSVoR reconstruction recommended for better 3D volume quality."
        )
    
    return ConversionResult(
        path=path,
        has_missing_slices=has_low_slice_count,
        warning_messages=warnings,
        slice_count=slice_count
    )


async def _convert_with_dcm2niix(dicom_dir: Path, output_dir: Path, modality: str) -> ConversionResult:
    """Try converting with dcm2niix and detect missing slices from output"""
    cmd = [
        "dcm2niix",
        "-z", "y",           # Compress output (gzip)
        "-f", modality,      # Output filename based on modality
        "-v", "1",           # Verbose output for better warning detection
        "-o", str(output_dir),
        str(dicom_dir)
    ]
    
    process = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE
    )
    stdout, stderr = await process.communicate()
    
    # Combine stdout and stderr for warning detection
    combined_output = stdout.decode() + "\n" + stderr.decode()
    
    if process.returncode != 0:
        error_msg = stderr.decode() if stderr else "Unknown error"
        raise Exception(f"dcm2niix failed: {error_msg}")
    
    # Detect missing slices from output
    has_missing, warnings = _detect_missing_slice_warnings(combined_output)
    
    expected_file = output_dir / f"{modality}.nii.gz"
    if expected_file.exists():
        return ConversionResult(
            path=expected_file,
            has_missing_slices=has_missing,
            warning_messages=warnings
        )
    
    # Try to find and rename any created file
    nifti_files = list(output_dir.glob(f"{modality}*.nii.gz")) + list(output_dir.glob(f"{modality}*.nii"))
    if not nifti_files:
        nifti_files = list(output_dir.glob("*.nii.gz")) + list(output_dir.glob("*.nii"))
    
    if nifti_files:
        import shutil
        shutil.move(str(nifti_files[0]), str(expected_file))
        return ConversionResult(
            path=expected_file,
            has_missing_slices=has_missing,
            warning_messages=warnings
        )
    
    raise Exception("No NIfTI files created")


async def _convert_with_pydicom(dicom_dir: Path, output_file: Path) -> tuple[Path, int]:
    """
    Convert DICOM series to NIfTI using pydicom and nibabel.
    Handles non-standard DICOM files that dcm2niix can't process.
    
    Returns:
        Tuple of (output_path, slice_count)
    """
    import pydicom
    import nibabel as nib
    
    # Get all files in directory (DICOM files can have any extension)
    dicom_files = sorted([f for f in dicom_dir.iterdir() if f.is_file()])
    
    if not dicom_files:
        raise Exception(f"No files found in {dicom_dir}")
    
    print(f"Found {len(dicom_files)} files to process")
    
    # Read all slices with force=True for non-standard DICOM
    slices = []
    for f in dicom_files:
        try:
            ds = pydicom.dcmread(str(f), force=True)
            if hasattr(ds, 'PixelData'):
                # Set default values for missing attributes that pixel_array needs
                if not hasattr(ds, 'SamplesPerPixel'):
                    ds.SamplesPerPixel = 1
                if not hasattr(ds, 'PhotometricInterpretation'):
                    ds.PhotometricInterpretation = 'MONOCHROME2'
                if not hasattr(ds, 'BitsAllocated'):
                    ds.BitsAllocated = 16
                if not hasattr(ds, 'BitsStored'):
                    ds.BitsStored = 16
                if not hasattr(ds, 'HighBit'):
                    ds.HighBit = 15
                if not hasattr(ds, 'PixelRepresentation'):
                    ds.PixelRepresentation = 0  # Unsigned
                slices.append(ds)
        except Exception as e:
            print(f"Warning: Could not read {f.name}: {e}")
            continue
    
    if not slices:
        raise Exception("No valid DICOM slices found with pixel data")
    
    print(f"Successfully read {len(slices)} DICOM slices")
    
    # Sort by InstanceNumber or SliceLocation
    try:
        slices.sort(key=lambda x: int(getattr(x, 'InstanceNumber', 0)))
    except:
        try:
            slices.sort(key=lambda x: float(getattr(x, 'SliceLocation', 0)))
        except:
            pass  # Keep original order
    
    # Extract pixel data from each slice
    pixel_arrays = []
    for s in slices:
        try:
            arr = s.pixel_array
            pixel_arrays.append(arr)
        except Exception as e:
            print(f"Warning: Could not extract pixel array: {e}")
            # Try extracting raw pixel data
            try:
                rows = int(getattr(s, 'Rows', 240))
                cols = int(getattr(s, 'Columns', 240))
                raw = np.frombuffer(s.PixelData, dtype=np.uint16)
                arr = raw.reshape((rows, cols))
                pixel_arrays.append(arr)
            except Exception as e2:
                print(f"Warning: Could not extract raw pixels: {e2}")
                continue
    
    if not pixel_arrays:
        raise Exception("Could not extract any pixel arrays from DICOM files")
    
    # Stack pixel data into 3D volume
    volume = np.stack(pixel_arrays, axis=-1)
    print(f"Created volume with shape: {volume.shape}")
    
    # Create affine matrix (simplified - assumes standard orientation)
    ds = slices[0]
    pixel_spacing = getattr(ds, 'PixelSpacing', [1.0, 1.0])
    slice_thickness = float(getattr(ds, 'SliceThickness', 1.0))
    
    affine = np.eye(4)
    affine[0, 0] = float(pixel_spacing[0]) if hasattr(pixel_spacing, '__iter__') else 1.0
    affine[1, 1] = float(pixel_spacing[1]) if hasattr(pixel_spacing, '__iter__') and len(pixel_spacing) > 1 else 1.0
    affine[2, 2] = slice_thickness
    
    # Create NIfTI image and save
    nii = nib.Nifti1Image(volume.astype(np.float32), affine)
    nib.save(nii, str(output_file))
    
    print(f"Successfully converted {len(pixel_arrays)} DICOM slices to {output_file}")
    return output_file, len(pixel_arrays)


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
