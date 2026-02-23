"""
Backend Radiomics Analyzer Service
Computes morphology, intensity, histogram, texture, and ratio features
from segmentation masks and MRI sequences.
"""

import io
import base64
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, Optional, List

import numpy as np
import nibabel as nib
from scipy import stats as scipy_stats
from scipy.spatial import ConvexHull
from skimage.measure import marching_cubes, mesh_surface_area
import SimpleITK as sitk
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _fig_to_base64(fig, max_size: int = 128) -> str:
    """Render a matplotlib figure to a base64-encoded PNG string."""
    buf = io.BytesIO()
    fig.savefig(buf, format='png', dpi=max_size, bbox_inches='tight', pad_inches=0.05)
    plt.close(fig)
    buf.seek(0)
    return base64.b64encode(buf.read()).decode('ascii')


def _load_volume(path: str) -> np.ndarray:
    """Load a NIfTI volume and return its data as float64."""
    return nib.load(path).get_fdata().astype(np.float64)


def _get_voxel_spacing(affine: np.ndarray) -> np.ndarray:
    """Extract voxel spacing from an affine matrix."""
    return np.sqrt(np.sum(affine[:3, :3] ** 2, axis=0))


def _tumor_centroid_slice(mask_bool: np.ndarray) -> int:
    """Return the axial (z) index of the tumor centroid."""
    coords = np.argwhere(mask_bool)
    if len(coords) == 0:
        return mask_bool.shape[2] // 2
    return int(np.round(coords[:, 2].mean()))


# ---------------------------------------------------------------------------
# Morphology
# ---------------------------------------------------------------------------

def compute_morphology(mask_bool: np.ndarray, affine: np.ndarray) -> Dict[str, Any]:
    """Compute morphological features from a binary tumor mask."""
    spacing = _get_voxel_spacing(affine)
    voxel_volume = float(np.prod(spacing))

    tumor_voxels = int(np.sum(mask_bool))
    volume_mm3 = tumor_voxels * voxel_volume

    # Surface area via marching cubes
    try:
        verts, faces, _, _ = marching_cubes(mask_bool.astype(float), level=0.5, spacing=tuple(spacing))
        surface_area_mm2 = float(mesh_surface_area(verts, faces))
    except Exception:
        surface_area_mm2 = 0.0

    # Max diameter via convex hull vertices
    max_diameter_mm = 0.0
    try:
        coords = np.argwhere(mask_bool) * spacing
        if len(coords) >= 4:
            hull = ConvexHull(coords)
            hull_pts = coords[hull.vertices]
            from scipy.spatial.distance import pdist
            max_diameter_mm = float(np.max(pdist(hull_pts)))
        elif len(coords) > 1:
            from scipy.spatial.distance import pdist
            max_diameter_mm = float(np.max(pdist(coords)))
    except Exception:
        pass

    # Derived indices
    V = volume_mm3
    A = surface_area_mm2
    if A > 0 and V > 0:
        sphericity = (np.pi ** (1.0 / 3.0)) * ((6.0 * V) ** (2.0 / 3.0)) / A
        compactness = (36.0 * np.pi * V ** 2) / (A ** 3)
    else:
        sphericity = 0.0
        compactness = 0.0
    irregularity = 1.0 - sphericity

    return {
        "volume_mm3": round(volume_mm3, 2),
        "surface_area_mm2": round(surface_area_mm2, 2),
        "max_diameter_mm": round(max_diameter_mm, 2),
        "sphericity": round(float(sphericity), 4),
        "compactness": round(float(compactness), 6),
        "irregularity": round(float(irregularity), 4),
    }


# ---------------------------------------------------------------------------
# Intensity statistics
# ---------------------------------------------------------------------------

def compute_intensity_stats(volume: np.ndarray, mask_bool: np.ndarray) -> Dict[str, Any]:
    """Compute intensity statistics for the masked region."""
    vals = volume[mask_bool]
    if vals.size == 0:
        return {k: 0.0 for k in ["min", "max", "mean", "median", "std_dev", "skewness", "kurtosis"]}
    return {
        "min": round(float(np.min(vals)), 2),
        "max": round(float(np.max(vals)), 2),
        "mean": round(float(np.mean(vals)), 2),
        "median": round(float(np.median(vals)), 2),
        "std_dev": round(float(np.std(vals)), 2),
        "skewness": round(float(scipy_stats.skew(vals)), 4),
        "kurtosis": round(float(scipy_stats.kurtosis(vals)), 4),
    }


# ---------------------------------------------------------------------------
# Histograms
# ---------------------------------------------------------------------------

def compute_histogram(volume: np.ndarray, mask_bool: np.ndarray, n_bins: int = 64) -> Dict[str, Any]:
    """Compute intensity histogram and derived metrics for the masked region."""
    vals = volume[mask_bool]
    if vals.size == 0:
        return {
            "bin_edges": [],
            "counts": [],
            "normalized_counts": [],
            "entropy": 0.0,
            "energy": 0.0,
        }

    counts, bin_edges = np.histogram(vals, bins=n_bins)
    total = counts.sum()
    normalized = (counts / total).tolist() if total > 0 else [0.0] * n_bins

    # Shannon entropy & energy
    p = np.array(normalized)
    p_nonzero = p[p > 0]
    entropy_val = -float(np.sum(p_nonzero * np.log2(p_nonzero)))
    energy_val = float(np.sum(p ** 2))

    return {
        "bin_edges": [round(float(e), 2) for e in bin_edges.tolist()],
        "counts": [int(c) for c in counts.tolist()],
        "normalized_counts": [round(float(n), 6) for n in normalized],
        "entropy": round(entropy_val, 4),
        "energy": round(energy_val, 6),
    }


# ---------------------------------------------------------------------------
# Heterogeneity
# ---------------------------------------------------------------------------

def compute_heterogeneity(volume: np.ndarray, mask_bool: np.ndarray) -> Dict[str, Any]:
    """Classify heterogeneity based on coefficient of variation of T1ce."""
    vals = volume[mask_bool]
    if vals.size == 0:
        return {"label": "unknown", "coefficient_of_variation": 0.0}
    mean_val = float(np.mean(vals))
    std_val = float(np.std(vals))
    cv = std_val / mean_val if mean_val != 0 else 0.0
    label = "heterogeneous" if cv > 0.3 else "homogeneous"
    return {"label": label, "coefficient_of_variation": round(cv, 4)}


# ---------------------------------------------------------------------------
# Texture features via pyradiomics
# ---------------------------------------------------------------------------

def _extract_2d_slice(volume: np.ndarray, mask_bool: np.ndarray, z: int):
    """Extract a 2D axial slice and its mask as SimpleITK images."""
    img_slice = volume[:, :, z].astype(np.float64)
    msk_slice = mask_bool[:, :, z].astype(np.uint8)
    sitk_img = sitk.GetImageFromArray(img_slice)
    sitk_msk = sitk.GetImageFromArray(msk_slice)
    sitk_msk = sitk.Cast(sitk_msk, sitk.sitkInt32)
    return sitk_img, sitk_msk


def _matrix_to_heatmap_base64(matrix: np.ndarray, title: str = "") -> str:
    """Render a 2D matrix as a heatmap and return base64 PNG."""
    fig, ax = plt.subplots(figsize=(2, 2))
    ax.imshow(matrix, cmap='inferno', aspect='auto', interpolation='nearest')
    ax.set_xticks([])
    ax.set_yticks([])
    if title:
        ax.set_title(title, fontsize=6, pad=2)
    return _fig_to_base64(fig)


def _build_glrlm(quantized: np.ndarray, mask: np.ndarray, n_levels: int) -> np.ndarray:
    """Build a Gray Level Run Length Matrix from a 2D quantized image (tumor-masked).
    Rows = gray levels (1..n_levels), Cols = run lengths.
    Scans horizontally (angle=0)."""
    max_run = quantized.shape[1]
    glrlm = np.zeros((n_levels, max_run), dtype=np.float64)
    for r in range(quantized.shape[0]):
        run_val = 0
        run_len = 0
        for c in range(quantized.shape[1]):
            if not mask[r, c]:
                if run_len > 0 and run_val > 0:
                    glrlm[run_val - 1, run_len - 1] += 1
                run_val = 0
                run_len = 0
                continue
            v = quantized[r, c]
            if v == run_val and v > 0:
                run_len += 1
            else:
                if run_len > 0 and run_val > 0:
                    glrlm[run_val - 1, run_len - 1] += 1
                run_val = v
                run_len = 1
        if run_len > 0 and run_val > 0:
            glrlm[run_val - 1, run_len - 1] += 1
    # Trim trailing zero columns
    col_sums = glrlm.sum(axis=0)
    last_nonzero = np.max(np.where(col_sums > 0)[0]) + 1 if np.any(col_sums > 0) else 1
    return glrlm[:, :last_nonzero]


def _build_glszm(quantized: np.ndarray, mask: np.ndarray, n_levels: int) -> np.ndarray:
    """Build a Gray Level Size Zone Matrix from a 2D quantized image (tumor-masked).
    Rows = gray levels (1..n_levels), Cols = zone sizes."""
    from scipy.ndimage import label as ndlabel
    max_size = mask.sum()
    glszm = np.zeros((n_levels, max(max_size, 1)), dtype=np.float64)
    for gl in range(1, n_levels + 1):
        binary = (quantized == gl) & mask
        if not np.any(binary):
            continue
        labeled, n_zones = ndlabel(binary)
        for zone_id in range(1, n_zones + 1):
            size = int(np.sum(labeled == zone_id))
            if size > 0:
                glszm[gl - 1, size - 1] += 1
    # Trim trailing zero columns
    col_sums = glszm.sum(axis=0)
    last_nonzero = np.max(np.where(col_sums > 0)[0]) + 1 if np.any(col_sums > 0) else 1
    return glszm[:, :last_nonzero]


def _build_ngtdm(quantized: np.ndarray, mask: np.ndarray, n_levels: int) -> np.ndarray:
    """Build a Neighbourhood Gray Tone Difference Matrix (1D: one value per gray level).
    Returns an (n_levels, 3) array: [count, avg_neighbour, |i - avg_neighbour|]."""
    from scipy.ndimage import uniform_filter
    padded = quantized.astype(np.float64)
    padded[~mask] = 0
    # Average of 8-connected neighbours (3x3 kernel excluding center)
    kernel_sum = uniform_filter(padded, size=3, mode='constant', cval=0) * 9.0
    count_map = uniform_filter(mask.astype(np.float64), size=3, mode='constant', cval=0) * 9.0
    # Subtract center
    neighbour_sum = kernel_sum - padded
    neighbour_count = count_map - mask.astype(np.float64)
    ngtdm = np.zeros((n_levels, 3), dtype=np.float64)
    for gl in range(1, n_levels + 1):
        idx = (quantized == gl) & mask
        n_voxels = idx.sum()
        if n_voxels == 0:
            continue
        safe = idx & (neighbour_count > 0)
        if safe.sum() == 0:
            continue
        avg_n = neighbour_sum[safe] / neighbour_count[safe]
        diff = np.abs(gl - avg_n).sum()
        ngtdm[gl - 1] = [n_voxels, avg_n.mean(), diff]
    return ngtdm


def compute_texture_for_sequence(volume: np.ndarray, mask_bool: np.ndarray) -> Dict[str, Any]:
    """Compute GLCM, GLRLM, GLSZM, NGTDM features for one sequence."""
    z = _tumor_centroid_slice(mask_bool)

    # Ensure there are tumor voxels in this slice, search nearby if not
    for offset in range(max(mask_bool.shape[2], 20)):
        for candidate in [z + offset, z - offset]:
            if 0 <= candidate < mask_bool.shape[2] and np.any(mask_bool[:, :, candidate]):
                z = candidate
                break
        if np.any(mask_bool[:, :, z]):
            break

    sitk_img, sitk_msk = _extract_2d_slice(volume, mask_bool, z)

    result = {}
    try:
        from radiomics import featureextractor
        settings = {
            'binWidth': 25,
            'resampledPixelSpacing': None,
            'interpolator': 'sitkNearestNeighbor',
            'force2D': True,
            'force2Ddimension': 0,
        }
        extractor = featureextractor.RadiomicsFeatureExtractor(**settings)
        extractor.disableAllFeatures()

        # GLCM
        extractor.enableFeatureClassByName('glcm')
        extractor.enableFeatureClassByName('glrlm')
        extractor.enableFeatureClassByName('glszm')
        extractor.enableFeatureClassByName('ngtdm')

        features = extractor.execute(sitk_img, sitk_msk)

        # Parse GLCM
        glcm_map = {}
        glrlm_map = {}
        glszm_map = {}
        ngtdm_map = {}
        for key, val in features.items():
            v = float(val) if hasattr(val, 'item') else val
            if not isinstance(v, (int, float)):
                continue
            v = round(v, 6)
            if key.startswith('original_glcm_'):
                name = key.replace('original_glcm_', '')
                glcm_map[name] = v
            elif key.startswith('original_glrlm_'):
                name = key.replace('original_glrlm_', '')
                glrlm_map[name] = v
            elif key.startswith('original_glszm_'):
                name = key.replace('original_glszm_', '')
                glszm_map[name] = v
            elif key.startswith('original_ngtdm_'):
                name = key.replace('original_ngtdm_', '')
                ngtdm_map[name] = v

        # ------ Build quantized tumor crop (shared by all visual maps) ------
        glcm_visual = ""
        glrlm_visual = ""
        glszm_visual = ""
        ngtdm_visual = ""
        try:
            from skimage.feature import graycomatrix
            img_slice = volume[:, :, z]
            msk_slice = mask_bool[:, :, z]
            masked_vals = img_slice[msk_slice]
            if masked_vals.size > 0:
                vmin, vmax = masked_vals.min(), masked_vals.max()
                if vmax > vmin:
                    # Crop to tumor bounding box
                    rows = np.any(msk_slice, axis=1)
                    cols = np.any(msk_slice, axis=0)
                    r0, r1 = np.where(rows)[0][[0, -1]]
                    c0, c1 = np.where(cols)[0][[0, -1]]
                    crop_img = img_slice[r0:r1+1, c0:c1+1]
                    crop_msk = msk_slice[r0:r1+1, c0:c1+1]

                    # Quantize tumor to levels 1-16, background=0
                    n_levels = 16
                    quantized = np.zeros_like(crop_img, dtype=np.uint8)
                    quantized[crop_msk] = np.clip(
                        ((crop_img[crop_msk] - vmin) / (vmax - vmin) * (n_levels - 1)).astype(np.uint8) + 1,
                        1, n_levels
                    )

                    # GLCM visual
                    glcm_full = graycomatrix(quantized, distances=[1], angles=[0],
                                             levels=n_levels + 1, symmetric=True, normed=False)
                    glcm_tumor = glcm_full[1:, 1:, 0, 0].astype(np.float64)
                    total = glcm_tumor.sum()
                    if total > 0:
                        glcm_tumor /= total
                    glcm_visual = _matrix_to_heatmap_base64(glcm_tumor, "GLCM")

                    # GLRLM visual
                    glrlm_matrix = _build_glrlm(quantized, crop_msk, n_levels)
                    if glrlm_matrix.sum() > 0:
                        glrlm_visual = _matrix_to_heatmap_base64(glrlm_matrix, "GLRLM")

                    # GLSZM visual
                    glszm_matrix = _build_glszm(quantized, crop_msk, n_levels)
                    if glszm_matrix.sum() > 0:
                        glszm_visual = _matrix_to_heatmap_base64(glszm_matrix, "GLSZM")

                    # NGTDM visual (bar-like: n_levels x 3)
                    ngtdm_matrix = _build_ngtdm(quantized, crop_msk, n_levels)
                    if ngtdm_matrix.sum() > 0:
                        ngtdm_visual = _matrix_to_heatmap_base64(ngtdm_matrix, "NGTDM")
        except Exception:
            pass

        result["glcm"] = {
            "contrast": glcm_map.get("JointEnergy", glcm_map.get("Contrast", 0.0)),
            "homogeneity": glcm_map.get("Id", glcm_map.get("Idm", 0.0)),
            "energy": glcm_map.get("JointEnergy", 0.0),
            "correlation": glcm_map.get("Correlation", 0.0),
            "entropy": glcm_map.get("JointEntropy", 0.0),
            "all_features": glcm_map,
            "visual_map_base64": glcm_visual,
        }
        result["glrlm"] = {
            "short_run_emphasis": glrlm_map.get("ShortRunEmphasis", 0.0),
            "long_run_emphasis": glrlm_map.get("LongRunEmphasis", 0.0),
            "run_length_non_uniformity": glrlm_map.get("RunLengthNonUniformity", 0.0),
            "all_features": glrlm_map,
            "visual_map_base64": glrlm_visual,
        }
        result["glszm"] = {
            "small_zone_emphasis": glszm_map.get("SmallAreaEmphasis", 0.0),
            "large_zone_emphasis": glszm_map.get("LargeAreaEmphasis", 0.0),
            "zone_size_non_uniformity": glszm_map.get("SizeZoneNonUniformity", 0.0),
            "all_features": glszm_map,
            "visual_map_base64": glszm_visual,
        }
        result["ngtdm"] = {
            "coarseness": ngtdm_map.get("Coarseness", 0.0),
            "contrast": ngtdm_map.get("Contrast", 0.0),
            "busyness": ngtdm_map.get("Busyness", 0.0),
            "all_features": ngtdm_map,
            "visual_map_base64": ngtdm_visual,
        }

    except Exception as e:
        print(f"Texture extraction error: {e}")
        for family in ["glcm", "glrlm", "glszm", "ngtdm"]:
            result[family] = {"error": str(e), "visual_map_base64": ""}

    return result


# ---------------------------------------------------------------------------
# Ratios / Enhancement
# ---------------------------------------------------------------------------

def compute_ratios(
    volumes: Dict[str, np.ndarray],
    mask_bool: np.ndarray,
) -> Dict[str, Any]:
    """Compute T1ce enhancement index, T1ce/FLAIR ratio, mismatch, and ratio map."""
    result: Dict[str, Any] = {}

    t1ce = volumes.get("t1ce")
    flair = volumes.get("flair")

    if t1ce is None or flair is None:
        return {
            "t1ce_enhancement_index": None,
            "t1ce_flair_mean_ratio": None,
            "mismatch_present": None,
            "ratio_map_base64": "",
        }

    t1ce_tumor = t1ce[mask_bool]
    flair_tumor = flair[mask_bool]

    # Enhancement index: mean tumor T1ce / mean non-tumor brain T1ce
    non_tumor_mask = (~mask_bool) & (t1ce > 0)
    t1ce_non_tumor = t1ce[non_tumor_mask]
    if t1ce_non_tumor.size > 0 and np.mean(t1ce_non_tumor) > 0:
        enhancement_index = float(np.mean(t1ce_tumor) / np.mean(t1ce_non_tumor))
    else:
        enhancement_index = 0.0

    # T1ce / FLAIR ratio
    mean_flair = float(np.mean(flair_tumor)) if flair_tumor.size > 0 else 0.0
    mean_t1ce = float(np.mean(t1ce_tumor)) if t1ce_tumor.size > 0 else 0.0
    ratio = mean_t1ce / mean_flair if mean_flair > 0 else 0.0

    mismatch = ratio > 1.5 or ratio < 0.67

    # Ratio map (2D axial slice through centroid)
    ratio_map_b64 = ""
    try:
        z = _tumor_centroid_slice(mask_bool)
        flair_slice = flair[:, :, z].copy()
        t1ce_slice = t1ce[:, :, z].copy()
        msk_slice = mask_bool[:, :, z]

        if np.any(msk_slice):
            ratio_img = np.zeros_like(flair_slice)
            safe = flair_slice > 0
            ratio_img[safe & msk_slice] = t1ce_slice[safe & msk_slice] / flair_slice[safe & msk_slice]

            fig, ax = plt.subplots(figsize=(2, 2))
            masked_ratio = np.ma.array(ratio_img, mask=~msk_slice)
            ax.imshow(flair_slice, cmap='gray', alpha=0.3)
            ax.imshow(masked_ratio, cmap='RdYlBu_r', vmin=0, vmax=3, alpha=0.7)
            ax.set_xticks([])
            ax.set_yticks([])
            ratio_map_b64 = _fig_to_base64(fig)
    except Exception:
        pass

    return {
        "t1ce_enhancement_index": round(enhancement_index, 4),
        "t1ce_flair_mean_ratio": round(ratio, 4),
        "mismatch_present": mismatch,
        "ratio_map_base64": ratio_map_b64,
    }


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

async def run_radiomics_analysis(
    session_id: str,
    sessions: dict,
    results_dir: Path,
):
    """Background task: compute all backend radiomics and store as analysis result."""
    try:
        session = sessions[session_id]

        sessions[session_id]["message"] = "Loading volumes..."
        sessions[session_id]["progress"] = 5

        # --- Load mask ----
        mask_path = session.get("mask_path")
        if not mask_path:
            raise FileNotFoundError("Segmentation mask not found for this session")

        mask_nii = nib.load(mask_path)
        mask_data = mask_nii.get_fdata()
        affine = mask_nii.affine
        mask_bool = mask_data > 0  # whole tumor

        # --- Determine available sequences ---
        seq_paths: Dict[str, str] = {}
        for seq in ["flair", "t1ce", "t1", "t2"]:
            p = session.get(f"{seq}_path")
            if p and Path(p).exists():
                seq_paths[seq] = p
        available_sequences = list(seq_paths.keys())

        # --- Load volumes ---
        volumes: Dict[str, np.ndarray] = {}
        for seq, path in seq_paths.items():
            volumes[seq] = _load_volume(path)

        # --- 1. Morphology ---
        sessions[session_id]["message"] = "Computing morphology..."
        sessions[session_id]["progress"] = 15
        morphology = compute_morphology(mask_bool, affine)

        # --- 2. Intensity stats per sequence ---
        sessions[session_id]["message"] = "Computing intensity statistics..."
        sessions[session_id]["progress"] = 30
        intensity_by_sequence = {}
        for seq, vol in volumes.items():
            intensity_by_sequence[seq] = compute_intensity_stats(vol, mask_bool)

        # --- 3. Histograms per sequence ---
        sessions[session_id]["message"] = "Computing histograms..."
        sessions[session_id]["progress"] = 45
        histograms_by_sequence = {}
        for seq, vol in volumes.items():
            histograms_by_sequence[seq] = compute_histogram(vol, mask_bool)

        # --- 4. Heterogeneity (based on T1ce, fall back to first available) ---
        sessions[session_id]["message"] = "Evaluating heterogeneity..."
        sessions[session_id]["progress"] = 55
        het_vol = volumes.get("t1ce")
        if het_vol is None:
            het_vol = next(iter(volumes.values()), None)
        heterogeneity = compute_heterogeneity(het_vol, mask_bool) if het_vol is not None else {
            "label": "unknown", "coefficient_of_variation": 0.0
        }

        # --- 5. Texture per sequence ---
        sessions[session_id]["message"] = "Computing texture features..."
        sessions[session_id]["progress"] = 65
        texture_by_sequence = {}
        for seq, vol in volumes.items():
            sessions[session_id]["message"] = f"Computing texture features ({seq.upper()})..."
            texture_by_sequence[seq] = compute_texture_for_sequence(vol, mask_bool)

        # --- 6. Ratios ---
        sessions[session_id]["message"] = "Computing ratios..."
        sessions[session_id]["progress"] = 85
        ratios = compute_ratios(volumes, mask_bool)

        # --- Build payload ---
        spacing = _get_voxel_spacing(affine)
        payload = {
            "schema_version": "backend_radiomics_v1",
            "backend_computations": {
                "available_sequences": available_sequences,
                "morphology": morphology,
                "heterogeneity": heterogeneity,
                "intensity_by_sequence": intensity_by_sequence,
                "histograms_by_sequence": histograms_by_sequence,
                "texture_by_sequence": texture_by_sequence,
                "ratios": ratios,
                "computation_metadata": {
                    "computed_at": datetime.now(timezone.utc).isoformat(),
                    "voxel_spacing_mm": [round(float(s), 4) for s in spacing],
                    "mask_classes_used": "whole_tumor",
                },
            },
        }

        # --- Persist ---
        session_results = results_dir / session_id
        session_results.mkdir(parents=True, exist_ok=True)
        result_path = session_results / "analysis_result.json"
        with open(result_path, "w") as f:
            json.dump(payload, f)

        sessions[session_id]["analysis_result"] = payload
        sessions[session_id]["status"] = "analysis_complete"
        sessions[session_id]["message"] = "Radiomics analysis complete!"
        sessions[session_id]["progress"] = 100

    except Exception as e:
        sessions[session_id]["status"] = "error"
        sessions[session_id]["message"] = f"Radiomics analysis failed: {str(e)}"
        sessions[session_id]["progress"] = 0
        import traceback
        print(f"Radiomics analysis error: {traceback.format_exc()}")
