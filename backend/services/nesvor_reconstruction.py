"""
NeSVoR Reconstruction Service
Implements INR-based 3D reconstruction for handling missing slices in MRI volumes.
Based on NeSVoR.ipynb training procedure.
"""

import os
import asyncio
import numpy as np
import nibabel as nib
from pathlib import Path
from dataclasses import dataclass
from typing import Optional, Dict, Any, Tuple
from datetime import datetime
import json

# Conditional imports for torch/nesvor
try:
    import torch
    import torch.nn as nn
    import torch.optim as optim
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False

try:
    import sys
    os.add_dll_directory(sys.prefix)
    os.add_dll_directory(os.path.join(sys.prefix, "Library", "bin"))
    os.add_dll_directory(os.path.join(sys.prefix, "Lib", "site-packages", "torch", "lib"))
    
    import nesvor.inr.models as inr_models
    NESVOR_AVAILABLE = True
except ImportError:
    NESVOR_AVAILABLE = False


@dataclass
class ReconstructionConfig:
    """Configuration for NeSVoR reconstruction"""
    n_levels: int = 16
    n_features_per_level: int = 2
    log2_hashmap_size: int = 19
    base_res_grid: float = 16.0
    finest_res_grid: float = 256.0
    width: int = 64
    depth: int = 2
    max_steps: int = 2000
    learning_rate: float = 0.01
    lambda_tv: float = 1e-4
    batch_size: int = 4096


@dataclass
class ReconstructionResult:
    """Result of NeSVoR reconstruction"""
    success: bool
    output_path: Optional[Path]
    model_checkpoint_path: Optional[Path]
    training_steps: int
    final_loss: float
    duration_seconds: float
    error_message: Optional[str] = None


# Default model storage directory
NESVOR_MODELS_DIR = Path(__file__).parent.parent.parent / "models" / "nesvor"


class NeSVoRReconstructor:
    """
    NeSVoR-based 3D volume reconstruction using Implicit Neural Representations.
    
    Implements training loop with TV regularization for smooth reconstruction
    of volumes with missing slices.
    """
    
    def __init__(
        self, 
        config: Optional[ReconstructionConfig] = None,
        device: Optional[str] = None
    ):
        if not TORCH_AVAILABLE:
            raise RuntimeError("PyTorch is required for NeSVoR reconstruction")
        
        self.config = config or ReconstructionConfig()
        
        # Set device
        if device is None:
            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        else:
            self.device = torch.device(device)
        
        self.model = None
        self.bounding_box = None
        self._is_trained = False
    
    def _compute_bounding_box(self, volume_shape: Tuple[int, int, int]) -> torch.Tensor:
        """Compute normalized bounding box for the volume"""
        # Normalize to [-1, 1] range
        bbox = torch.tensor([
            [-1.0, -1.0, -1.0],
            [1.0, 1.0, 1.0]
        ], dtype=torch.float32, device=self.device)
        return bbox
    
    def _create_model(self, bounding_box: torch.Tensor) -> nn.Module:
        """Create NeSVoR INR model with configuration"""
        if not NESVOR_AVAILABLE:
            raise RuntimeError(
                "NeSVoR library not available. "
                "Install with: pip install git+https://github.com/daviddmc/NeSVoR.git"
            )
        
        import argparse
        
        cfg = self.config
        volume_size = 2.0  # -1 to 1 range
        finest_res_spacing = volume_size / cfg.finest_res_grid
        level_scale = (cfg.finest_res_grid / cfg.base_res_grid) ** (1 / (cfg.n_levels - 1))
        
        args = argparse.Namespace(
            n_levels=cfg.n_levels,
            n_features_per_level=cfg.n_features_per_level,
            log2_hashmap_size=cfg.log2_hashmap_size,
            coarsest_resolution=cfg.base_res_grid,
            finest_resolution=finest_res_spacing,
            level_scale=level_scale,
            width=cfg.width,
            depth=cfg.depth,
            dtype=torch.float32,
            n_features_z=0,
            img_reg_autodiff=False
        )
        
        model = inr_models.INR(bounding_box, args)
        return model.to(self.device)
    
    def _prepare_training_data(
        self, 
        volume: np.ndarray
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        """
        Prepare coordinate-intensity pairs for training.
        
        Returns:
            coords: Tensor of shape (N, 3) with normalized coordinates
            values: Tensor of shape (N, 1) with intensity values
        """
        # Normalize volume to [0, 1]
        vol_min, vol_max = volume.min(), volume.max()
        if vol_max - vol_min > 0:
            volume_norm = (volume - vol_min) / (vol_max - vol_min)
        else:
            volume_norm = volume
        
        # Create coordinate grid
        shape = volume.shape
        x = np.linspace(-1, 1, shape[0])
        y = np.linspace(-1, 1, shape[1])
        z = np.linspace(-1, 1, shape[2])
        
        xx, yy, zz = np.meshgrid(x, y, z, indexing='ij')
        
        # Flatten
        coords = np.stack([xx.ravel(), yy.ravel(), zz.ravel()], axis=1)
        values = volume_norm.ravel()[:, np.newaxis]
        
        return (
            torch.tensor(coords, dtype=torch.float32, device=self.device),
            torch.tensor(values, dtype=torch.float32, device=self.device)
        )
    
    async def train(
        self,
        input_nifti_path: str,
        output_path: str,
        checkpoint_path: Optional[str] = None,
        progress_callback: Optional[callable] = None
    ) -> ReconstructionResult:
        """
        Train NeSVoR model on input volume and save reconstruction.
        
        Args:
            input_nifti_path: Path to input NIfTI file
            output_path: Path to save reconstructed NIfTI
            checkpoint_path: Optional path to save model checkpoint
            progress_callback: Optional callback for progress updates
            
        Returns:
            ReconstructionResult with training outcome
        """
        start_time = datetime.now()
        
        try:
            # Load input volume
            nii = nib.load(input_nifti_path)
            volume = nii.get_fdata().astype(np.float32)
            affine = nii.affine
            
            # Store original stats for denormalization
            vol_min, vol_max = volume.min(), volume.max()
            
            # Compute bounding box and create model
            self.bounding_box = self._compute_bounding_box(volume.shape)
            self.model = self._create_model(self.bounding_box)
            
            # Prepare training data
            coords, values = self._prepare_training_data(volume)
            
            # Create dataloader
            dataset = torch.utils.data.TensorDataset(coords, values)
            dataloader = torch.utils.data.DataLoader(
                dataset, 
                batch_size=self.config.batch_size, 
                shuffle=True
            )
            
            # Training setup
            criterion = nn.MSELoss()
            optimizer = optim.Adam(self.model.parameters(), lr=self.config.learning_rate)
            
            # Training loop
            self.model.train()
            step = 0
            final_loss = 0.0
            
            while step < self.config.max_steps:
                for batch_coords, batch_vals in dataloader:
                    if step >= self.config.max_steps:
                        break
                    
                    batch_coords.requires_grad_(True)
                    optimizer.zero_grad()
                    
                    # Forward pass
                    outputs = self.model(batch_coords)
                    if isinstance(outputs, tuple):
                        outputs = outputs[0]
                    if outputs.shape != batch_vals.shape:
                        outputs = outputs.view(batch_vals.shape)
                    
                    # MSE loss
                    mse_loss = criterion(outputs, batch_vals)
                    
                    # TV regularization (gradient penalty)
                    grads = torch.autograd.grad(
                        outputs,
                        batch_coords,
                        grad_outputs=torch.ones_like(outputs),
                        create_graph=True,
                        retain_graph=True
                    )[0]
                    grad_penalty = torch.mean(torch.abs(grads))
                    
                    # Total loss
                    loss = mse_loss + self.config.lambda_tv * grad_penalty
                    
                    # Backward
                    loss.backward()
                    optimizer.step()
                    
                    final_loss = loss.item()
                    step += 1
                    
                    # Progress callback
                    if progress_callback and step % 100 == 0:
                        await asyncio.sleep(0)  # Yield control
                        progress = int((step / self.config.max_steps) * 100)
                        progress_callback(progress, f"Training step {step}/{self.config.max_steps}")
            
            self._is_trained = True
            
            # Reconstruct volume
            reconstructed = await self._reconstruct_volume(volume.shape)
            
            # Denormalize
            reconstructed = reconstructed * (vol_max - vol_min) + vol_min
            
            # Save output
            output_path = Path(output_path)
            output_path.parent.mkdir(parents=True, exist_ok=True)
            
            recon_nii = nib.Nifti1Image(reconstructed, affine)
            nib.save(recon_nii, str(output_path))
            
            # Save checkpoint if requested
            checkpoint_saved = None
            if checkpoint_path:
                checkpoint_saved = await self.save_checkpoint(checkpoint_path)
            
            duration = (datetime.now() - start_time).total_seconds()
            
            return ReconstructionResult(
                success=True,
                output_path=output_path,
                model_checkpoint_path=checkpoint_saved,
                training_steps=step,
                final_loss=final_loss,
                duration_seconds=duration
            )
            
        except Exception as e:
            duration = (datetime.now() - start_time).total_seconds()
            return ReconstructionResult(
                success=False,
                output_path=None,
                model_checkpoint_path=None,
                training_steps=step if 'step' in locals() else 0,
                final_loss=final_loss if 'final_loss' in locals() else 0.0,
                duration_seconds=duration,
                error_message=str(e)
            )
    
    async def _reconstruct_volume(self, shape: Tuple[int, int, int]) -> np.ndarray:
        """Reconstruct volume using trained model"""
        if not self._is_trained or self.model is None:
            raise RuntimeError("Model must be trained before reconstruction")
        
        self.model.eval()
        
        # Create dense coordinate grid
        x = np.linspace(-1, 1, shape[0])
        y = np.linspace(-1, 1, shape[1])
        z = np.linspace(-1, 1, shape[2])
        
        # Reconstruct in batches to manage memory
        output = np.zeros(shape, dtype=np.float32)
        
        with torch.no_grad():
            for zi, zval in enumerate(z):
                xx, yy = np.meshgrid(x, y, indexing='ij')
                zz = np.full_like(xx, zval)
                
                coords = np.stack([xx.ravel(), yy.ravel(), zz.ravel()], axis=1)
                coords_t = torch.tensor(coords, dtype=torch.float32, device=self.device)
                
                preds = self.model(coords_t)
                if isinstance(preds, tuple):
                    preds = preds[0]
                
                output[:, :, zi] = preds.cpu().numpy().reshape(shape[0], shape[1])
        
        return output
    
    async def save_checkpoint(self, path: str) -> Path:
        """Save model checkpoint"""
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        
        checkpoint = {
            'model_state_dict': self.model.state_dict() if self.model else None,
            'config': {
                'n_levels': self.config.n_levels,
                'n_features_per_level': self.config.n_features_per_level,
                'log2_hashmap_size': self.config.log2_hashmap_size,
                'base_res_grid': self.config.base_res_grid,
                'finest_res_grid': self.config.finest_res_grid,
                'width': self.config.width,
                'depth': self.config.depth,
            },
            'bounding_box': self.bounding_box.cpu().numpy().tolist() if self.bounding_box is not None else None,
            'timestamp': datetime.now().isoformat()
        }
        
        torch.save(checkpoint, str(path))
        return path
    
    async def load_checkpoint(self, path: str) -> None:
        """Load model from checkpoint"""
        checkpoint = torch.load(path, map_location=self.device)
        
        # Restore config
        cfg = checkpoint.get('config', {})
        self.config = ReconstructionConfig(**cfg)
        
        # Restore bounding box
        if checkpoint.get('bounding_box'):
            self.bounding_box = torch.tensor(
                checkpoint['bounding_box'], 
                dtype=torch.float32, 
                device=self.device
            )
        
        # Create and load model
        if self.bounding_box is not None:
            self.model = self._create_model(self.bounding_box)
            self.model.load_state_dict(checkpoint['model_state_dict'])
            self._is_trained = True
    
    def reconstruct(self, input_volume: np.ndarray) -> np.ndarray:
        """
        Reconstruct volume using pre-trained model (synchronous).
        
        Args:
            input_volume: Input volume array
            
        Returns:
            Reconstructed volume array
        """
        if not self._is_trained:
            raise RuntimeError("Model must be trained or loaded before reconstruction")
        
        import asyncio
        return asyncio.get_event_loop().run_until_complete(
            self._reconstruct_volume(input_volume.shape)
        )


def list_available_models(models_dir: Optional[Path] = None) -> list:
    """
    List available pre-trained NeSVoR models.
    
    Returns:
        List of dicts with model info
    """
    models_dir = models_dir or NESVOR_MODELS_DIR
    
    if not models_dir.exists():
        return []
    
    models = []
    for pt_file in models_dir.glob("*.pt"):
        try:
            # Load just metadata without full model
            checkpoint = torch.load(pt_file, map_location='cpu')
            models.append({
                'path': str(pt_file),
                'name': pt_file.stem,
                'timestamp': checkpoint.get('timestamp', 'unknown'),
                'config': checkpoint.get('config', {})
            })
        except Exception:
            continue
    
    return sorted(models, key=lambda m: m.get('timestamp', ''), reverse=True)


async def run_nesvor_reconstruction(
    input_path: str,
    output_path: str,
    checkpoint_path: Optional[str] = None,
    pretrained_model_path: Optional[str] = None,
    progress_callback: Optional[callable] = None
) -> ReconstructionResult:
    """
    High-level function to run NeSVoR reconstruction.
    
    Args:
        input_path: Path to input NIfTI
        output_path: Path for output NIfTI
        checkpoint_path: Optional path to save new checkpoint
        pretrained_model_path: Optional path to load pre-trained model
        progress_callback: Optional progress callback
        
    Returns:
        ReconstructionResult
    """
    reconstructor = NeSVoRReconstructor()
    
    if pretrained_model_path:
        await reconstructor.load_checkpoint(pretrained_model_path)
        
        # Load input for reconstruction
        nii = nib.load(input_path)
        volume = nii.get_fdata().astype(np.float32)
        
        # Reconstruct
        reconstructed = await reconstructor._reconstruct_volume(volume.shape)
        
        # Save
        output_path = Path(output_path)
        recon_nii = nib.Nifti1Image(reconstructed, nii.affine)
        nib.save(recon_nii, str(output_path))
        
        return ReconstructionResult(
            success=True,
            output_path=output_path,
            model_checkpoint_path=Path(pretrained_model_path),
            training_steps=0,
            final_loss=0.0,
            duration_seconds=0.0
        )
    else:
        return await reconstructor.train(
            input_path, 
            output_path, 
            checkpoint_path,
            progress_callback
        )
