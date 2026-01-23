"""
Slice Validator Service
Secondary validation of NIfTI volumes using SimpleITK for slice completeness verification.
"""

import SimpleITK as sitk
import numpy as np
from pathlib import Path
from dataclasses import dataclass
from typing import List, Optional, Tuple


@dataclass
class ValidationResult:
    """Result of slice validation check"""
    is_valid: bool
    has_missing_slices: bool
    spacing_consistent: bool
    actual_slice_count: int
    expected_slice_count: Optional[int]
    missing_slice_indices: List[int]
    warnings: List[str]
    details: dict


# Expected brain coverage in mm (typical range for brain MRI)
EXPECTED_BRAIN_COVERAGE_MM = (120.0, 200.0)
# Tolerance for spacing variation (percentage)
SPACING_TOLERANCE_PERCENT = 10.0
# Minimum expected slices for a complete brain scan
MIN_EXPECTED_SLICES = 80


def validate_slice_completeness(nifti_path: str) -> ValidationResult:
    """
    Validate slice completeness of a NIfTI volume.
    
    Performs multiple checks:
    1. Spacing consistency - detects irregular slice spacing indicating gaps
    2. Expected coverage - validates slice count based on typical brain coverage
    3. Intensity analysis - detects discontinuities suggesting interpolated slices
    
    Args:
        nifti_path: Path to NIfTI file
        
    Returns:
        ValidationResult with validation status and details
    """
    warnings = []
    missing_indices = []
    
    try:
        image = sitk.ReadImage(str(nifti_path))
    except Exception as e:
        return ValidationResult(
            is_valid=False,
            has_missing_slices=True,
            spacing_consistent=False,
            actual_slice_count=0,
            expected_slice_count=None,
            missing_slice_indices=[],
            warnings=[f"Failed to read NIfTI file: {str(e)}"],
            details={"error": str(e)}
        )
    
    # Get image properties
    size = image.GetSize()
    spacing = image.GetSpacing()
    origin = image.GetOrigin()
    direction = image.GetDirection()
    
    slice_axis = 2  # Assuming axial slices (z-axis)
    actual_slice_count = size[slice_axis]
    slice_spacing = spacing[slice_axis]
    
    # Calculate total coverage
    total_coverage_mm = actual_slice_count * slice_spacing
    
    details = {
        "size": size,
        "spacing": spacing,
        "origin": origin,
        "total_coverage_mm": total_coverage_mm,
        "slice_axis": slice_axis
    }
    
    # Check 1: Validate spacing consistency
    spacing_consistent, spacing_warnings = _check_spacing_consistency(image, slice_axis)
    warnings.extend(spacing_warnings)
    
    # Check 2: Validate expected coverage
    expected_slice_count = None
    coverage_valid = True
    
    if total_coverage_mm < EXPECTED_BRAIN_COVERAGE_MM[0]:
        warnings.append(
            f"Coverage too small: {total_coverage_mm:.1f}mm "
            f"(expected {EXPECTED_BRAIN_COVERAGE_MM[0]}-{EXPECTED_BRAIN_COVERAGE_MM[1]}mm)"
        )
        coverage_valid = False
        expected_slice_count = int(EXPECTED_BRAIN_COVERAGE_MM[0] / slice_spacing)
    
    if actual_slice_count < MIN_EXPECTED_SLICES:
        warnings.append(
            f"Too few slices: {actual_slice_count} "
            f"(expected at least {MIN_EXPECTED_SLICES})"
        )
        coverage_valid = False
    
    # Check 3: Analyze intensity discontinuities
    discontinuity_indices = _detect_intensity_discontinuities(image, slice_axis)
    if discontinuity_indices:
        missing_indices.extend(discontinuity_indices)
        warnings.append(
            f"Intensity discontinuities detected at slices: {discontinuity_indices}"
        )
    
    # Determine overall validity
    has_missing_slices = len(missing_indices) > 0 or not coverage_valid or not spacing_consistent
    is_valid = not has_missing_slices
    
    details["coverage_valid"] = coverage_valid
    details["discontinuity_count"] = len(discontinuity_indices)
    
    return ValidationResult(
        is_valid=is_valid,
        has_missing_slices=has_missing_slices,
        spacing_consistent=spacing_consistent,
        actual_slice_count=actual_slice_count,
        expected_slice_count=expected_slice_count,
        missing_slice_indices=missing_indices,
        warnings=warnings,
        details=details
    )


def _check_spacing_consistency(image: sitk.Image, slice_axis: int = 2) -> Tuple[bool, List[str]]:
    """
    Check if slice spacing is consistent throughout the volume.
    
    For properly acquired data, spacing should be uniform. Irregular spacing
    often indicates missing or interpolated slices.
    
    Returns:
        Tuple of (is_consistent, list of warning messages)
    """
    warnings = []
    
    # Get the nominal spacing
    spacing = image.GetSpacing()
    nominal_spacing = spacing[slice_axis]
    
    # For SimpleITK images, spacing is uniform by definition
    # But we can check the metadata for original acquisition info
    
    # Check for common DICOM tags that might indicate issues
    # These might be present if converted from DICOM
    try:
        # Check for slice thickness metadata
        slice_thickness = image.GetMetaData("0018|0050") if image.HasMetaDataKey("0018|0050") else None
        spacing_between = image.GetMetaData("0018|0088") if image.HasMetaDataKey("0018|0088") else None
        
        if slice_thickness and spacing_between:
            thickness = float(slice_thickness)
            between = float(spacing_between)
            
            if abs(thickness - between) > 0.1:
                warnings.append(
                    f"Slice thickness ({thickness}mm) differs from spacing ({between}mm)"
                )
    except (ValueError, RuntimeError):
        pass  # Metadata not available or not parseable
    
    # Additional check: analyze actual slice positions if available
    # This is a simplified check - in practice, you might parse DICOM directly
    
    # For now, assume spacing is consistent if we reach here
    is_consistent = len(warnings) == 0
    
    return is_consistent, warnings


def _detect_intensity_discontinuities(
    image: sitk.Image, 
    slice_axis: int = 2,
    threshold_factor: float = 3.0
) -> List[int]:
    """
    Detect intensity discontinuities between adjacent slices.
    
    Missing slices that were interpolated often show unusual intensity
    patterns compared to naturally acquired adjacent slices.
    
    Args:
        image: SimpleITK image
        slice_axis: Axis along which to check (default: 2 for axial)
        threshold_factor: Factor above mean difference to flag as discontinuity
        
    Returns:
        List of slice indices where discontinuities were detected
    """
    arr = sitk.GetArrayFromImage(image)  # Shape: (z, y, x) for 3D
    
    if slice_axis != 2:
        # Reorder axes to make slice_axis the first dimension
        arr = np.moveaxis(arr, slice_axis, 0)
    
    num_slices = arr.shape[0]
    if num_slices < 3:
        return []
    
    discontinuities = []
    
    # Calculate mean intensity difference between adjacent slices
    slice_means = np.array([np.mean(arr[i]) for i in range(num_slices)])
    
    # Calculate differences
    diffs = np.abs(np.diff(slice_means))
    
    if len(diffs) == 0:
        return []
    
    mean_diff = np.mean(diffs)
    std_diff = np.std(diffs)
    
    if std_diff < 1e-6:  # All slices nearly identical
        return []
    
    # Flag discontinuities where difference exceeds threshold
    threshold = mean_diff + threshold_factor * std_diff
    
    for i, diff in enumerate(diffs):
        if diff > threshold:
            discontinuities.append(i + 1)  # Index of the "after" slice
    
    return discontinuities


def estimate_missing_slices(
    nifti_path: str, 
    expected_coverage_mm: float = 150.0
) -> List[int]:
    """
    Estimate which slices might be missing based on expected coverage.
    
    Args:
        nifti_path: Path to NIfTI file
        expected_coverage_mm: Expected total coverage in mm
        
    Returns:
        List of estimated missing slice indices
    """
    try:
        image = sitk.ReadImage(str(nifti_path))
    except Exception:
        return []
    
    size = image.GetSize()
    spacing = image.GetSpacing()
    
    actual_slices = size[2]
    slice_spacing = spacing[2]
    
    expected_slices = int(expected_coverage_mm / slice_spacing)
    
    if actual_slices >= expected_slices:
        return []
    
    # Estimate missing count
    missing_count = expected_slices - actual_slices
    
    # Distribute missing slices evenly (rough estimate)
    if missing_count > 0:
        step = actual_slices / (missing_count + 1)
        missing_indices = [int(i * step) for i in range(1, missing_count + 1)]
        return missing_indices
    
    return []


async def validate_modality_volume(nifti_path: str, modality: str) -> ValidationResult:
    """
    Validate a specific modality volume with modality-specific checks.
    
    Args:
        nifti_path: Path to NIfTI file
        modality: Modality type (flair, t1ce, t2, t1)
        
    Returns:
        ValidationResult with validation status
    """
    # Base validation
    result = validate_slice_completeness(nifti_path)
    
    # Add modality-specific checks if needed
    # For T2, we may be more lenient as it's the reconstruction target
    if modality.lower() == "t2" and not result.is_valid:
        result.warnings.append(
            "T2 modality has issues - NeSVoR reconstruction recommended"
        )
    
    return result
