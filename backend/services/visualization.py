"""
Visualization Service
Provides volume data and orthogonal slices for frontend visualization
"""

import numpy as np
import nibabel as nib
from pathlib import Path
from typing import Dict, Any, Optional, List
import base64
from io import BytesIO
from PIL import Image
import scipy.ndimage


async def get_volume_for_visualization(
    session_id: str, 
    sessions: dict, 
    results_dir: Path
) -> Dict[str, Any]:
    """
    Get 3D volume data for Three.js visualization
    Returns downsampled volume data for both modalities and tumor mask
    """
    session = sessions[session_id]
    mask_path = session.get("mask_path")
    
    if not mask_path or not Path(mask_path).exists():
        raise FileNotFoundError("Segmentation mask not found")
    
    # Load mask
    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)
    
    # Load both modalities (works for both nifti and dicom types now)
    flair = None
    t1ce = None
    
    if "flair_path" in session and Path(session["flair_path"]).exists():
        flair_nii = nib.load(session["flair_path"])
        flair = flair_nii.get_fdata()
        # Resize to match mask if needed
        if flair.shape != mask.shape:
            zoom_factors = [m / f for m, f in zip(mask.shape, flair.shape)]
            flair = scipy.ndimage.zoom(flair, zoom_factors, order=1)
    else:
        flair = np.zeros_like(mask, dtype=np.float32)
    
    if "t1ce_path" in session and Path(session["t1ce_path"]).exists():
        t1ce_nii = nib.load(session["t1ce_path"])
        t1ce = t1ce_nii.get_fdata()
        # Resize to match mask if needed
        if t1ce.shape != mask.shape:
            zoom_factors = [m / f for m, f in zip(mask.shape, t1ce.shape)]
            t1ce = scipy.ndimage.zoom(t1ce, zoom_factors, order=1)
    else:
        t1ce = np.zeros_like(mask, dtype=np.float32)
    
    # Downsample for web visualization (max 64^3 for performance)
    target_size = 64
    factors = [max(1, s // target_size) for s in mask.shape]
    
    mask_ds = mask[::factors[0], ::factors[1], ::factors[2]]
    flair_ds = flair[::factors[0], ::factors[1], ::factors[2]]
    t1ce_ds = t1ce[::factors[0], ::factors[1], ::factors[2]]
    
    # Normalize modalities to 0-255 range
    def normalize_volume(vol):
        vol_norm = vol.copy()
        if vol_norm.max() > 0:
            vol_norm = (vol_norm / vol_norm.max() * 255).astype(np.uint8)
        return vol_norm
    
    flair_norm = normalize_volume(flair_ds)
    t1ce_norm = normalize_volume(t1ce_ds)
    
    # Create brain mask (non-zero voxels in either modality)
    brain_mask = ((flair_ds > flair_ds.max() * 0.1) | (t1ce_ds > t1ce_ds.max() * 0.1)).astype(np.uint8)
    
    # Build available modalities list
    available_modalities = ["flair", "t1ce"]  # Always available
    if "t2_path" in session and Path(session["t2_path"]).exists():
        available_modalities.append("t2")
    if "t1_path" in session and Path(session["t1_path"]).exists():
        available_modalities.append("t1")
    
    return {
        "dimensions": list(mask_ds.shape),
        "original_dimensions": list(mask.shape),
        "mask_data": mask_ds.flatten().tolist(),
        "flair_data": flair_norm.flatten().tolist(),
        "t1ce_data": t1ce_norm.flatten().tolist(),
        "brain_mask": brain_mask.flatten().tolist(),
        "classes": {
            0: "NOT tumor",
            1: "NECROTIC/CORE", 
            2: "EDEMA",
            3: "ENHANCING"
        },
        "available_modalities": available_modalities
    }


def array_to_base64_image(arr: np.ndarray, colormap: Optional[Dict[int, tuple]] = None) -> str:
    """Convert numpy array to base64 encoded PNG image"""
    try:
        # Ensure we're working with a 2D array
        if arr.ndim != 2:
            raise ValueError(f"Expected 2D array, got shape {arr.shape}")
        
        if colormap:
            # Create RGB image from labels
            rgb = np.zeros((*arr.shape, 3), dtype=np.uint8)
            for label, color in colormap.items():
                rgb[arr == label] = color
            img = Image.fromarray(rgb, mode='RGB')
        else:
            # Grayscale image - ensure proper dtype conversion
            arr_float = arr.astype(np.float64)
            max_val = arr_float.max()
            if max_val > 0:
                arr_norm = (arr_float / max_val * 255).astype(np.uint8)
            else:
                arr_norm = np.zeros(arr.shape, dtype=np.uint8)
            img = Image.fromarray(arr_norm, mode='L')
        
        buffer = BytesIO()
        img.save(buffer, format="PNG")
        return base64.b64encode(buffer.getvalue()).decode()
    except Exception as e:
        print(f"Error in array_to_base64_image: {e}, array shape: {arr.shape}, dtype: {arr.dtype}")
        raise


async def get_orthogonal_slices(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    slice_indices: Optional[Dict[str, int]] = None,
    modality: str = "flair",
    selected_classes: Optional[List[bool]] = None
) -> Dict[str, Any]:
    """
    Get orthogonal slices (axial, coronal, sagittal) at specified positions
    
    Args:
        session_id: Session identifier
        sessions: Session storage dict
        results_dir: Path to results directory
        slice_indices: Optional dict with axial, coronal, sagittal indices
        modality: Which modality to display ('flair', 't1ce', 't2', 't1')
        selected_classes: List of 3 booleans for [class1, class2, class3] visibility
    """
    session = sessions[session_id]
    mask_path = session.get("mask_path")
    
    if not mask_path or not Path(mask_path).exists():
        raise FileNotFoundError("Segmentation mask not found")
    
    # Load volumes
    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)
    print(f"Loaded mask with shape: {mask.shape}, dtype: {mask.dtype}")
    
    # Load selected modality
    modality_key = f"{modality}_path"
    if modality_key in session and Path(session[modality_key]).exists():
        vol_nii = nib.load(session[modality_key])
        vol = vol_nii.get_fdata()
        print(f"Loaded {modality} with shape: {vol.shape}, dtype: {vol.dtype}")
        
        # Handle shape mismatch - resize to match mask if needed
        if vol.shape != mask.shape:
            print(f"Shape mismatch detected! Mask: {mask.shape}, {modality}: {vol.shape}")
            zoom_factors = [m / v for m, v in zip(mask.shape, vol.shape)]
            vol = scipy.ndimage.zoom(vol, zoom_factors, order=1)
            print(f"Resized {modality} to: {vol.shape}")
    elif "flair_path" in session and Path(session["flair_path"]).exists():
        # Fallback to FLAIR if requested modality not available
        flair_nii = nib.load(session["flair_path"])
        vol = flair_nii.get_fdata()
        print(f"Fallback to flair with shape: {vol.shape}")
        if vol.shape != mask.shape:
            zoom_factors = [m / v for m, v in zip(mask.shape, vol.shape)]
            vol = scipy.ndimage.zoom(vol, zoom_factors, order=1)
    else:
        vol = np.zeros_like(mask, dtype=np.float32)
    
    # Filter mask based on selected_classes (if provided)
    # selected_classes is [class1_visible, class2_visible, class3_visible]
    if selected_classes is not None:
        filtered_mask = np.zeros_like(mask)
        for class_idx in range(1, 4):  # Classes 1, 2, 3
            if len(selected_classes) >= class_idx and selected_classes[class_idx - 1]:
                filtered_mask[mask == class_idx] = class_idx
        mask = filtered_mask
    
    # Default to center slices
    if slice_indices is None:
        slice_indices = {
            "axial": mask.shape[2] // 2,
            "coronal": mask.shape[1] // 2,
            "sagittal": mask.shape[0] // 2
        }
    
    # Tumor colormap (RGBA)
    tumor_colormap = {
        0: (0, 0, 0),         # Background - transparent/black
        1: (255, 0, 0),       # Necrotic - Red
        2: (0, 255, 0),       # Edema - Green
        3: (255, 255, 0)      # Enhancing - Yellow
    }
    
    slices = {}
    
    # Axial (z-plane)
    z = min(slice_indices.get("axial", mask.shape[2]//2), mask.shape[2]-1)
    slices["axial"] = {
        "brain": array_to_base64_image(vol[:, :, z]),
        "mask": array_to_base64_image(mask[:, :, z], tumor_colormap),
        "index": z,
        "max_index": mask.shape[2] - 1
    }
    
    # Coronal (y-plane)
    y = min(slice_indices.get("coronal", mask.shape[1]//2), mask.shape[1]-1)
    slices["coronal"] = {
        "brain": array_to_base64_image(vol[:, y, :]),
        "mask": array_to_base64_image(mask[:, y, :], tumor_colormap),
        "index": y,
        "max_index": mask.shape[1] - 1
    }
    
    # Sagittal (x-plane)
    x = min(slice_indices.get("sagittal", mask.shape[0]//2), mask.shape[0]-1)
    slices["sagittal"] = {
        "brain": array_to_base64_image(vol[x, :, :]),
        "mask": array_to_base64_image(mask[x, :, :], tumor_colormap),
        "index": x,
        "max_index": mask.shape[0] - 1
    }
    
    return {
        "slices": slices,
        "dimensions": list(mask.shape),
        "modality": modality,
        "colormap": {
            "0": {"name": "Background", "color": "#000000"},
            "1": {"name": "Necrotic/Core", "color": "#FF0000"},
            "2": {"name": "Edema", "color": "#00FF00"},
            "3": {"name": "Enhancing", "color": "#FFFF00"}
        }
    }



async def get_tumor_slices_for_llm(
    session_id: str,
    sessions: dict,
    results_dir: Path
) -> List[str]:
    """
    Extract axial, coronal, and sagittal slices through tumor center for LLM analysis
    Returns list of base64 encoded images
    """
    session = sessions[session_id]
    mask_path = session.get("mask_path")
    
    if not mask_path or not Path(mask_path).exists():
        raise FileNotFoundError("Segmentation mask not found")
    
    # Load volumes
    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)
    
    # Load modality (works for both nifti and dicom types now)
    if "flair_path" in session and Path(session["flair_path"]).exists():
        flair_nii = nib.load(session["flair_path"])
        flair = flair_nii.get_fdata()
    else:
        flair = np.zeros_like(mask, dtype=np.float32)
    
    # Find tumor center of mass
    tumor_mask = mask > 0
    if tumor_mask.sum() > 0:
        coords = np.array(np.where(tumor_mask))
        center = coords.mean(axis=1).astype(int)
    else:
        center = np.array(mask.shape) // 2
    
    # Tumor overlay colormap
    tumor_colormap = {
        0: (0, 0, 0),
        1: (255, 0, 0),
        2: (0, 255, 0),
        3: (255, 255, 0)
    }
    
    images = []
    
    # Create composite images (brain + tumor overlay)
    for plane, idx in [("axial", center[2]), ("coronal", center[1]), ("sagittal", center[0])]:
        if plane == "axial":
            brain_slice = flair[:, :, idx]
            mask_slice = mask[:, :, idx]
        elif plane == "coronal":
            brain_slice = flair[:, idx, :]
            mask_slice = mask[:, idx, :]
        else:
            brain_slice = flair[idx, :, :]
            mask_slice = mask[idx, :, :]
        
        # Normalize brain
        brain_norm = brain_slice.copy()
        if brain_norm.max() > 0:
            brain_norm = (brain_norm / brain_norm.max() * 255).astype(np.uint8)
        
        # Create RGB from grayscale brain
        brain_rgb = np.stack([brain_norm, brain_norm, brain_norm], axis=-1)
        
        # Overlay tumor colors
        for label, color in tumor_colormap.items():
            if label > 0:
                brain_rgb[mask_slice == label] = color
        
        # Convert to base64
        img = Image.fromarray(brain_rgb.astype(np.uint8))
        buffer = BytesIO()
        img.save(buffer, format="PNG")
        images.append({
            "plane": plane,
            "image": base64.b64encode(buffer.getvalue()).decode(),
            "slice_index": int(idx)
        })
    
    return images


async def get_volume_texture_data(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    target_size: int = 128
) -> Dict[str, Any]:
    """
    Get volume data optimized for WebGL 3D texture creation.
    Returns base64-encoded raw bytes for both modalities and mask.
    
    Args:
        session_id: Session identifier
        sessions: Session storage dict
        results_dir: Path to results directory
        target_size: Maximum dimension size (will downsample if larger)
    
    Returns:
        Dictionary with base64-encoded volume data and metadata
    """
    session = sessions[session_id]
    mask_path = session.get("mask_path")
    
    if not mask_path or not Path(mask_path).exists():
        raise FileNotFoundError("Segmentation mask not found")
    
    # Load mask
    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)
    
    # Load modalities (works for both nifti and dicom types now)
    def resize_to_mask(vol, mask_shape):
        """Resize volume to match mask dimensions if needed"""
        if vol.shape != mask_shape:
            print(f"Volume texture: resizing {vol.shape} to {mask_shape}")
            zoom_factors = [m / v for m, v in zip(mask_shape, vol.shape)]
            return scipy.ndimage.zoom(vol, zoom_factors, order=1)
        return vol
    
    if "flair_path" in session and Path(session["flair_path"]).exists():
        flair_nii = nib.load(session["flair_path"])
        flair = resize_to_mask(flair_nii.get_fdata(), mask.shape)
    else:
        flair = np.zeros_like(mask, dtype=np.float32)
    
    if "t1ce_path" in session and Path(session["t1ce_path"]).exists():
        t1ce_nii = nib.load(session["t1ce_path"])
        t1ce = resize_to_mask(t1ce_nii.get_fdata(), mask.shape)
    else:
        t1ce = np.zeros_like(mask, dtype=np.float32)
    
    # Load optional T2 modality
    t2 = None
    if "t2_path" in session and Path(session["t2_path"]).exists():
        t2_nii = nib.load(session["t2_path"])
        t2 = resize_to_mask(t2_nii.get_fdata(), mask.shape)
    
    # Load optional T1 modality
    t1 = None
    if "t1_path" in session and Path(session["t1_path"]).exists():
        t1_nii = nib.load(session["t1_path"])
        t1 = resize_to_mask(t1_nii.get_fdata(), mask.shape)
    
    # Calculate downsample factors
    factors = [max(1, s // target_size) for s in mask.shape]
    
    # Downsample volumes
    mask_ds = mask[::factors[0], ::factors[1], ::factors[2]]
    flair_ds = flair[::factors[0], ::factors[1], ::factors[2]]
    t1ce_ds = t1ce[::factors[0], ::factors[1], ::factors[2]]
    
    t2_ds = None
    if t2 is not None:
        t2_ds = t2[::factors[0], ::factors[1], ::factors[2]]
    
    t1_ds = None
    if t1 is not None:
        t1_ds = t1[::factors[0], ::factors[1], ::factors[2]]
    
    # Get actual dimensions after downsampling
    dims = list(mask_ds.shape)
    
    # Normalize modalities to 0-255 range
    def normalize_to_uint8(vol):
        vol_norm = vol.copy().astype(np.float32)
        if vol_norm.max() > 0:
            vol_norm = (vol_norm / vol_norm.max() * 255)
        return vol_norm.astype(np.uint8)
    
    flair_norm = normalize_to_uint8(flair_ds)
    t1ce_norm = normalize_to_uint8(t1ce_ds)
    mask_norm = mask_ds.astype(np.uint8)  # Already 0-3 range
    
    # Convert to bytes in Fortran order (column-major) for WebGL
    # WebGL expects data in x, y, z order
    flair_bytes = flair_norm.flatten(order='F').tobytes()
    t1ce_bytes = t1ce_norm.flatten(order='F').tobytes()
    mask_bytes = mask_norm.flatten(order='F').tobytes()
    
    # Encode as base64
    flair_b64 = base64.b64encode(flair_bytes).decode('ascii')
    t1ce_b64 = base64.b64encode(t1ce_bytes).decode('ascii')
    mask_b64 = base64.b64encode(mask_bytes).decode('ascii')
    
    result = {
        "dimensions": dims,
        "original_dimensions": list(mask.shape),
        "flair_data": flair_b64,
        "t1ce_data": t1ce_b64,
        "mask_data": mask_b64,
        "data_format": "uint8",
        "data_order": "fortran",  # Column-major order
        "tumor_colors": {
            "1": {"name": "Necrotic/Core", "color": [255, 0, 0]},
            "2": {"name": "Edema", "color": [0, 255, 0]},
            "3": {"name": "Enhancing", "color": [255, 255, 0]}
        },
        "available_modalities": ["flair", "t1ce"]
    }
    
    # Add T2 data if available
    if t2_ds is not None:
        t2_norm = normalize_to_uint8(t2_ds)
        t2_bytes = t2_norm.flatten(order='F').tobytes()
        result["t2_data"] = base64.b64encode(t2_bytes).decode('ascii')
        result["available_modalities"].append("t2")
    
    # Add T1 data if available
    if t1_ds is not None:
        t1_norm = normalize_to_uint8(t1_ds)
        t1_bytes = t1_norm.flatten(order='F').tobytes()
        result["t1_data"] = base64.b64encode(t1_bytes).decode('ascii')
        result["available_modalities"].append("t1")
    
    return result


async def get_mip_projections(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    num_frames: int = 24,
    selected_modality: str = "flair"
) -> Dict[str, Any]:
    """
    Generate Maximum Intensity Projection (MIP) frames for 3D visualization.
    Uses rotation and projection technique for realistic brain rendering.
    
    Args:
        session_id: Session identifier
        sessions: Session storage dict
        results_dir: Path to results directory
        num_frames: Number of rotation frames (default 24 for 15-degree steps)
        selected_modality: 'flair' or 't1ce'
    
    Returns:
        Dictionary with frames and metadata
    """
    session = sessions[session_id]
    mask_path = session.get("mask_path")
    
    if not mask_path or not Path(mask_path).exists():
        raise FileNotFoundError("Segmentation mask not found")
    
    # Load mask
    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)
    
    # Load selected modality (works for both nifti and dicom types now)
    modality_key = f"{selected_modality}_path"
    if modality_key in session and Path(session[modality_key]).exists():
        vol_nii = nib.load(session[modality_key])
        volume = vol_nii.get_fdata()
    elif "flair_path" in session and Path(session["flair_path"]).exists():
        # Fallback to flair if requested modality not available
        vol_nii = nib.load(session["flair_path"])
        volume = vol_nii.get_fdata()
    else:
        volume = np.zeros_like(mask, dtype=np.float32)
    
    # Resize volume to match mask if needed
    if volume.shape != mask.shape:
        zoom_factors = [m / v for m, v in zip(mask.shape, volume.shape)]
        volume = scipy.ndimage.zoom(volume, zoom_factors, order=1)
    
    # Downsample for performance (max 128^3)
    target_size = 128
    factors = [max(1, s // target_size) for s in mask.shape]
    
    volume_ds = volume[::factors[0], ::factors[1], ::factors[2]]
    mask_ds = mask[::factors[0], ::factors[1], ::factors[2]]
    
    # Normalize volume to 0-255
    volume_norm = volume_ds.copy()
    if volume_norm.max() > 0:
        volume_norm = (volume_norm / volume_norm.max() * 255).astype(np.float32)
    
    # Create RGB volume with tumor colors overlaid
    # Start with grayscale brain
    rgb_volume = np.stack([volume_norm, volume_norm, volume_norm], axis=-1)
    
    # Tumor colormap (RGB 0-255)
    tumor_colors = {
        1: [255, 0, 0],      # Necrotic - Red
        2: [0, 255, 0],      # Edema - Green
        3: [255, 255, 0],    # Enhancing - Yellow
    }
    
    # Apply tumor colors to the volume
    for label, color in tumor_colors.items():
        tumor_mask = mask_ds == label
        for c in range(3):
            rgb_volume[:, :, :, c][tumor_mask] = color[c]
    
    # Get global intensity range for consistent brightness
    vmin, vmax = 0, 255
    
    # Generate MIP frames at different angles
    frames = []
    angle_step = 360 // num_frames
    
    for angle in range(0, 360, angle_step):
        # Rotate the RGB volume around the axial plane (axes 0 and 1)
        rotated_r = scipy.ndimage.rotate(rgb_volume[:, :, :, 0], angle, axes=(0, 1), reshape=False, order=1)
        rotated_g = scipy.ndimage.rotate(rgb_volume[:, :, :, 1], angle, axes=(0, 1), reshape=False, order=1)
        rotated_b = scipy.ndimage.rotate(rgb_volume[:, :, :, 2], angle, axes=(0, 1), reshape=False, order=1)
        
        # Compute Maximum Intensity Projection along axis 1
        mip_r = np.max(rotated_r, axis=1)
        mip_g = np.max(rotated_g, axis=1)
        mip_b = np.max(rotated_b, axis=1)
        
        # Stack into RGB image
        mip_rgb = np.stack([mip_r, mip_g, mip_b], axis=-1)
        
        # Rotate 90 degrees so brain appears upright
        mip_rgb = np.rot90(mip_rgb)
        
        # Clip to valid range and convert to uint8
        mip_rgb = np.clip(mip_rgb, 0, 255).astype(np.uint8)
        
        # Convert to base64 PNG
        img = Image.fromarray(mip_rgb)
        buffer = BytesIO()
        img.save(buffer, format="PNG")
        frame_base64 = base64.b64encode(buffer.getvalue()).decode()
        
        frames.append({
            "angle": angle,
            "image": frame_base64
        })
    
    return {
        "frames": frames,
        "num_frames": len(frames),
        "dimensions": list(volume_ds.shape),
        "original_dimensions": list(volume.shape),
        "modality": selected_modality,
        "colormap": {
            "0": {"name": "Brain Tissue", "color": "#808080"},
            "1": {"name": "Necrotic/Core", "color": "#FF0000"},
            "2": {"name": "Edema", "color": "#00FF00"},
            "3": {"name": "Enhancing", "color": "#FFFF00"}
        }
    }

