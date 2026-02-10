"""
3D UNet Segmentation Service
Handles model loading, preprocessing, and inference
"""

import os
import numpy as np
import nibabel as nib
import cv2
from pathlib import Path
from typing import Dict, Any, Optional, Tuple
import tensorflow as tf
from tensorflow.keras.models import load_model as keras_load_model
from tensorflow.keras import backend as K

# Global model instance
_model = None

# Model configuration
VOLUME_SLICES = 128
IMG_SIZE = 128
VOLUME_START_AT = 22
N_CHANNELS = 2
N_CLASSES = 4

SEGMENT_CLASSES = {
    0: 'NOT tumor',
    1: 'NECROTIC/CORE',
    2: 'EDEMA',
    3: 'ENHANCING'
}


def dice_coef(y_true, y_pred, smooth=1.0):
    """Dice coefficient metric for model loading"""
    class_num = N_CLASSES
    total = 0.0
    for i in range(class_num):
        y_t = K.flatten(y_true[..., i])
        y_p = K.flatten(y_pred[..., i])
        inter = K.sum(y_t * y_p)
        score = (2. * inter + smooth) / (K.sum(y_t) + K.sum(y_p) + smooth)
        total += score
    return total / class_num


def dice_necrotic(y_true, y_pred, epsilon=1e-6):
    """Dice coefficient for necrotic class (class 1)"""
    y_t = K.flatten(y_true[..., 1])
    y_p = K.flatten(y_pred[..., 1])
    inter = K.sum(K.abs(y_t * y_p))
    return (2. * inter) / (K.sum(K.square(y_t)) + K.sum(K.square(y_p)) + epsilon)


def dice_edema(y_true, y_pred, epsilon=1e-6):
    """Dice coefficient for edema class (class 2)"""
    y_t = K.flatten(y_true[..., 2])
    y_p = K.flatten(y_pred[..., 2])
    inter = K.sum(K.abs(y_t * y_p))
    return (2. * inter) / (K.sum(K.square(y_t)) + K.sum(K.square(y_p)) + epsilon)


def dice_enhancing(y_true, y_pred, epsilon=1e-6):
    """Dice coefficient for enhancing class (class 3)"""
    y_t = K.flatten(y_true[..., 3])
    y_p = K.flatten(y_pred[..., 3])
    inter = K.sum(K.abs(y_t * y_p))
    return (2. * inter) / (K.sum(K.square(y_t)) + K.sum(K.square(y_p)) + epsilon)


def precision(y_true, y_pred):
    """Precision metric"""
    tp = K.sum(K.round(K.clip(y_true * y_pred, 0, 1)))
    pp = K.sum(K.round(K.clip(y_pred, 0, 1)))
    return tp / (pp + K.epsilon())


def sensitivity(y_true, y_pred):
    """Sensitivity/Recall metric"""
    tp = K.sum(K.round(K.clip(y_true * y_pred, 0, 1)))
    p = K.sum(K.round(K.clip(y_true, 0, 1)))
    return tp / (p + K.epsilon())


def specificity(y_true, y_pred):
    """Specificity metric"""
    tn = K.sum(K.round(K.clip((1 - y_true) * (1 - y_pred), 0, 1)))
    n = K.sum(K.round(K.clip(1 - y_true, 0, 1)))
    return tn / (n + K.epsilon())


def load_model():
    """Load the 3D UNet model"""
    global _model
    
    model_path = Path(__file__).parent.parent.parent / "models" / "unet" / "model_3D_UNet.keras"
    
    if not model_path.exists():
        raise FileNotFoundError(f"Model not found at {model_path}")
    
    # Custom objects for model loading
    custom_objects = {
        'dice_coef': dice_coef,
        'precision': precision,
        'sensitivity': sensitivity,
        'specificity': specificity,
        'dice_necrotic': dice_necrotic,
        'dice_edema': dice_edema,
        'dice_enhancing': dice_enhancing,
    }
    
    # Load model without compiling to avoid metric deserialization issues
    # The metrics are only needed for training, not inference
    try:
        _model = keras_load_model(str(model_path), custom_objects=custom_objects)
    except Exception as e:
        print(f"Loading with custom_objects failed: {e}")
        print("Attempting to load with compile=False...")
        _model = keras_load_model(str(model_path), compile=False)
        # Recompile with our metrics (optional, only needed if you want to evaluate)
        _model.compile(
            optimizer='adam',
            loss='categorical_crossentropy',
            metrics=[dice_coef, precision, sensitivity, specificity,
                     dice_necrotic, dice_edema, dice_enhancing]
        )
    
    return _model


def get_model():
    """Get the loaded model instance"""
    global _model
    if _model is None:
        load_model()
    return _model


def preprocess_nifti(flair_path: str, t1ce_path: str, config: Dict[str, Any]) -> np.ndarray:
    """
    Preprocess NIfTI files for model input
    
    Args:
        flair_path: Path to FLAIR NIfTI file
        t1ce_path: Path to T1ce NIfTI file
        config: Configuration dictionary
        
    Returns:
        Preprocessed numpy array of shape (1, D, H, W, C)
    """
    seg_config = config.get('segmentation', {})
    volume_slices = seg_config.get('volume_slices', VOLUME_SLICES)
    img_size = seg_config.get('img_size', IMG_SIZE)
    start = seg_config.get('volume_start_at', VOLUME_START_AT)
    n_channels = seg_config.get('n_channels', N_CHANNELS)
    
    # Load NIfTI files
    flair_nii = nib.load(flair_path)
    t1ce_nii = nib.load(t1ce_path)
    
    flair = flair_nii.get_fdata()
    t1ce = t1ce_nii.get_fdata()
    
    # Get affine for later reconstruction
    affine = flair_nii.affine
    
    D = volume_slices
    H = img_size
    W = img_size
    end = start + D
    
    # Handle volume smaller than needed
    if flair.shape[2] < end:
        pad_width = end - flair.shape[2]
        flair = np.pad(flair, ((0, 0), (0, 0), (0, pad_width)), mode='constant')
        t1ce = np.pad(t1ce, ((0, 0), (0, 0), (0, pad_width)), mode='constant')
    
    # Prepare input array
    X = np.zeros((1, D, H, W, n_channels), dtype='float32')
    
    for d_idx in range(D):
        z = start + d_idx
        slice_flair = cv2.resize(flair[:, :, z], (W, H), interpolation=cv2.INTER_AREA)
        slice_t1ce = cv2.resize(t1ce[:, :, z], (W, H), interpolation=cv2.INTER_AREA)
        
        X[0, d_idx, :, :, 0] = slice_flair
        X[0, d_idx, :, :, 1] = slice_t1ce
    
    # Normalize by max value
    max_val = X.max()
    if max_val > 0:
        X = X / max_val
    
    return X, affine, flair.shape


def postprocess_prediction(prediction: np.ndarray, original_shape: Tuple[int, int, int], 
                          config: Dict[str, Any]) -> np.ndarray:
    """
    Postprocess model prediction to create segmentation mask
    
    Args:
        prediction: Model output of shape (1, D, H, W, C)
        original_shape: Original volume shape
        config: Configuration dictionary
        
    Returns:
        Segmentation mask of shape matching original
    """
    seg_config = config.get('segmentation', {})
    volume_slices = seg_config.get('volume_slices', VOLUME_SLICES)
    start = seg_config.get('volume_start_at', VOLUME_START_AT)
    
    # Get class predictions
    pred_mask = np.argmax(prediction[0], axis=-1)  # Shape: (D, H, W)
    
    # Create full-size mask
    full_mask = np.zeros(original_shape, dtype=np.int16)
    
    for d_idx in range(volume_slices):
        z = start + d_idx
        if z < original_shape[2]:
            # Resize slice back to original dimensions
            slice_pred = pred_mask[d_idx]
            slice_resized = cv2.resize(
                slice_pred.astype(np.float32), 
                (original_shape[1], original_shape[0]), 
                interpolation=cv2.INTER_NEAREST
            ).astype(np.int16)
            full_mask[:, :, z] = slice_resized
    
    return full_mask


def calculate_segmentation_stats(mask: np.ndarray, voxel_volume_mm3: Optional[float] = None) -> Dict[str, Any]:
    """Calculate statistics from segmentation mask"""
    stats = {
        "total_voxels": int(np.prod(mask.shape)),
        "tumor_voxels": int(np.sum(mask > 0)),
        "classes": {}
    }

    tumor_voxels = stats["tumor_voxels"]
    voxel_volume_mm3 = float(voxel_volume_mm3) if voxel_volume_mm3 else None
    if voxel_volume_mm3 is not None and voxel_volume_mm3 <= 0:
        voxel_volume_mm3 = None

    for class_id, class_name in SEGMENT_CLASSES.items():
        voxel_count = int(np.sum(mask == class_id))
        percentage = (voxel_count / stats["total_voxels"]) * 100
        volume_cc = None
        if voxel_volume_mm3 is not None:
            volume_cc = (voxel_count * voxel_volume_mm3) / 1000
        percentage_of_tumor = 0.0
        if tumor_voxels > 0 and class_id != 0:
            percentage_of_tumor = (voxel_count / tumor_voxels) * 100
        stats["classes"][class_name] = {
            "voxel_count": voxel_count,
            "percentage": round(percentage, 4),
            "percentage_of_tumor": round(percentage_of_tumor, 4),
            "volume_cc": None if volume_cc is None else round(volume_cc, 4)
        }
    
    # Calculate tumor percentage (non-background)
    stats["tumor_percentage"] = round(
        (stats["tumor_voxels"] / stats["total_voxels"]) * 100, 4
    )
    if voxel_volume_mm3 is not None:
        stats["tumor_volume_cc"] = round((stats["tumor_voxels"] * voxel_volume_mm3) / 1000, 4)
        stats["voxel_volume_mm3"] = round(voxel_volume_mm3, 6)
    
    return stats


async def run_segmentation_task(
    session_id: str, 
    sessions: dict, 
    upload_dir: Path, 
    results_dir: Path,
    config: Dict[str, Any]
):
    """
    Background task to run segmentation
    
    Args:
        session_id: Session identifier
        sessions: Session storage dictionary
        upload_dir: Directory with uploaded files
        results_dir: Directory for results
        config: Configuration dictionary
    """
    try:
        session = sessions[session_id]
        session_upload = upload_dir / session_id
        session_results = results_dir / session_id
        session_results.mkdir(parents=True, exist_ok=True)
        
        # Get file paths - both NIfTI and DICOM now store per-modality paths
        flair_path = session.get("flair_path")
        t1ce_path = session.get("t1ce_path")
        
        if not flair_path or not t1ce_path:
            raise Exception("Missing required modality paths (flair_path and t1ce_path)")
        
        sessions[session_id]["message"] = "Preprocessing input volume..."
        sessions[session_id]["progress"] = 10
        
        # Preprocess
        X, affine, original_shape = preprocess_nifti(flair_path, t1ce_path, config)
        
        sessions[session_id]["message"] = "Running model inference..."
        sessions[session_id]["progress"] = 30
        
        # Get model and run inference
        model = get_model()
        prediction = model.predict(X, verbose=0)
        
        sessions[session_id]["message"] = "Postprocessing results..."
        sessions[session_id]["progress"] = 70
        
        # Postprocess
        mask = postprocess_prediction(prediction, original_shape, config)
        
        # Save mask as NIfTI
        mask_nii = nib.Nifti1Image(mask, affine)
        mask_path = session_results / "segmentation_mask.nii.gz"
        nib.save(mask_nii, str(mask_path))
        
        # Calculate statistics
        voxel_volume_mm3 = None
        if affine is not None:
            voxel_volume_mm3 = abs(float(np.linalg.det(np.array(affine)[:3, :3])))
        stats = calculate_segmentation_stats(mask, voxel_volume_mm3)
        
        sessions[session_id]["message"] = "Segmentation complete!"
        sessions[session_id]["progress"] = 100
        sessions[session_id]["status"] = "segmentation_complete"
        sessions[session_id]["mask_path"] = str(mask_path)
        sessions[session_id]["segmentation_stats"] = stats
        sessions[session_id]["affine"] = affine.tolist()
        sessions[session_id]["original_shape"] = original_shape
        
    except Exception as e:
        sessions[session_id]["status"] = "error"
        sessions[session_id]["message"] = f"Segmentation failed: {str(e)}"
        sessions[session_id]["progress"] = 0
        import traceback
        print(f"Segmentation error: {traceback.format_exc()}")
