"""
Modality Registration Service
Registers MRI modalities to a common reference space using SimpleITK.
Extracted from Modality_Registration.ipynb.
"""

import SimpleITK as sitk
import numpy as np
from pathlib import Path
from dataclasses import dataclass
from typing import Optional, Tuple


@dataclass
class RegistrationResult:
    """Result of modality registration"""
    success: bool
    registered_path: Optional[Path]
    transform: Optional[sitk.Transform]
    metric_value: float
    stop_condition: str
    error_message: Optional[str] = None


def register_images(
    fixed_image: sitk.Image, 
    moving_image: sitk.Image,
    initial_transform: Optional[sitk.Transform] = None
) -> Tuple[sitk.Image, sitk.Transform, dict]:
    """
    Register moving image to fixed image using rigid registration.
    
    Uses:
    - Initial alignment: CenteredTransformInitializer with Euler3DTransform
    - Metric: Mattes Mutual Information (50 bins)
    - Optimizer: Gradient Descent Line Search
    - Interpolator: Linear
    
    Args:
        fixed_image: Reference image (e.g., NeSVoR reconstruction)
        moving_image: Image to register (e.g., T1ce, FLAIR)
        initial_transform: Optional initial transform
        
    Returns:
        Tuple of (registered_image, final_transform, metrics_dict)
    """
    # Initial alignment of centers
    if initial_transform is None:
        initial_transform = sitk.CenteredTransformInitializer(
            fixed_image,
            moving_image,
            sitk.Euler3DTransform(),
            sitk.CenteredTransformInitializerFilter.GEOMETRY
        )
    
    # Registration method setup
    registration_method = sitk.ImageRegistrationMethod()
    
    # Metric: Mattes Mutual Information
    registration_method.SetMetricAsMattesMutualInformation(numberOfHistogramBins=50)
    registration_method.SetMetricSamplingStrategy(registration_method.RANDOM)
    registration_method.SetMetricSamplingPercentage(0.01)
    
    # Interpolator
    registration_method.SetInterpolator(sitk.sitkLinear)
    
    # Optimizer: Gradient Descent Line Search
    registration_method.SetOptimizerAsGradientDescentLineSearch(
        learningRate=1.0,
        numberOfIterations=100,
        convergenceMinimumValue=1e-6,
        convergenceWindowSize=10
    )
    registration_method.SetOptimizerScalesFromPhysicalShift()
    
    # Set initial transform
    registration_method.SetInitialTransform(initial_transform, inPlace=False)
    
    # Execute registration
    final_transform = registration_method.Execute(fixed_image, moving_image)
    
    metrics = {
        "metric_value": registration_method.GetMetricValue(),
        "stop_condition": registration_method.GetOptimizerStopConditionDescription()
    }
    
    # Resample moving image to fixed image domain
    resampled_image = sitk.Resample(
        moving_image,
        fixed_image,
        final_transform,
        sitk.sitkLinear,
        0.0,
        moving_image.GetPixelID()
    )
    
    return resampled_image, final_transform, metrics


async def register_modality_to_reference(
    reference_path: str,
    moving_path: str,
    output_path: str,
    modality_name: str = "unknown"
) -> RegistrationResult:
    """
    Register a modality volume to a reference volume and save result.
    
    Args:
        reference_path: Path to reference NIfTI (e.g., NeSVoR reconstruction or T2)
        moving_path: Path to moving NIfTI (modality to register)
        output_path: Path to save registered NIfTI
        modality_name: Name of modality for logging
        
    Returns:
        RegistrationResult with registration outcome
    """
    try:
        # Read images
        fixed_image = sitk.ReadImage(str(reference_path))
        moving_image = sitk.ReadImage(str(moving_path))
        
        print(f"Registering {modality_name} to reference...")
        
        # Perform registration
        registered_image, transform, metrics = register_images(fixed_image, moving_image)
        
        print(f"Final metric value: {metrics['metric_value']}")
        print(f"Stop condition: {metrics['stop_condition']}")
        
        # Save registered image
        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        sitk.WriteImage(registered_image, str(output_path))
        
        return RegistrationResult(
            success=True,
            registered_path=output_path,
            transform=transform,
            metric_value=metrics['metric_value'],
            stop_condition=metrics['stop_condition']
        )
        
    except Exception as e:
        return RegistrationResult(
            success=False,
            registered_path=None,
            transform=None,
            metric_value=0.0,
            stop_condition="",
            error_message=str(e)
        )


async def register_all_modalities_to_reconstruction(
    reconstruction_path: str,
    modality_paths: dict,
    output_dir: str
) -> dict:
    """
    Register all available modalities to a NeSVoR reconstruction.
    
    Args:
        reconstruction_path: Path to NeSVoR-reconstructed T2 volume
        modality_paths: Dict of modality_name -> path
        output_dir: Directory to save registered volumes
        
    Returns:
        Dict of modality_name -> RegistrationResult
    """
    results = {}
    output_dir = Path(output_dir)
    
    for modality, path in modality_paths.items():
        if modality.lower() == 't2':
            # T2 is the reconstruction itself, no need to register
            results[modality] = RegistrationResult(
                success=True,
                registered_path=Path(reconstruction_path),
                transform=None,
                metric_value=0.0,
                stop_condition="Identity (reconstruction source)"
            )
            continue
        
        output_path = output_dir / f"{modality}_registered.nii.gz"
        
        result = await register_modality_to_reference(
            reconstruction_path,
            path,
            str(output_path),
            modality_name=modality
        )
        
        results[modality] = result
    
    return results


def create_checkerboard_visualization(
    image1: sitk.Image,
    image2: sitk.Image,
    pattern: Tuple[int, int, int] = (8, 8, 8)
) -> sitk.Image:
    """
    Create checkerboard visualization for registration quality assessment.
    
    Args:
        image1: First image (e.g., reference)
        image2: Second image (e.g., registered modality)
        pattern: Checkerboard pattern size
        
    Returns:
        Checkerboard image
    """
    return sitk.CheckerBoard(image1, image2, checkerPattern=list(pattern))


def get_registration_quality_metrics(
    fixed_image: sitk.Image,
    registered_image: sitk.Image
) -> dict:
    """
    Calculate quality metrics for registration result.
    
    Args:
        fixed_image: Reference image
        registered_image: Registered moving image
        
    Returns:
        Dict with quality metrics
    """
    # Convert to numpy for analysis
    fixed_arr = sitk.GetArrayFromImage(fixed_image)
    reg_arr = sitk.GetArrayFromImage(registered_image)
    
    # Normalize for comparison
    fixed_norm = (fixed_arr - fixed_arr.min()) / (fixed_arr.max() - fixed_arr.min() + 1e-8)
    reg_norm = (reg_arr - reg_arr.min()) / (reg_arr.max() - reg_arr.min() + 1e-8)
    
    # Calculate correlation
    correlation = np.corrcoef(fixed_norm.ravel(), reg_norm.ravel())[0, 1]
    
    # Calculate SSIM-like metric (simplified)
    mean_fixed = np.mean(fixed_norm)
    mean_reg = np.mean(reg_norm)
    std_fixed = np.std(fixed_norm)
    std_reg = np.std(reg_norm)
    
    covariance = np.mean((fixed_norm - mean_fixed) * (reg_norm - mean_reg))
    
    c1 = 0.01 ** 2
    c2 = 0.03 ** 2
    
    ssim = ((2 * mean_fixed * mean_reg + c1) * (2 * covariance + c2)) / \
           ((mean_fixed**2 + mean_reg**2 + c1) * (std_fixed**2 + std_reg**2 + c2))
    
    return {
        "correlation": float(correlation),
        "ssim_approx": float(ssim),
        "mean_difference": float(np.mean(np.abs(fixed_norm - reg_norm)))
    }
