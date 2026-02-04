"""
Convert a NeSVoR model (.pt) to a NeuroVision project file (.nvis)

This script creates a minimal .nvis project file from a NeSVoR model checkpoint.
Optionally, you can include input NIfTI files to create a more complete project.

Usage:
    python convert_model_to_nvis.py <model.pt> [options]

Examples:
    # Model only (minimal project)
    python convert_model_to_nvis.py my_model.pt -o project.nvis

    # Model with input files
    python convert_model_to_nvis.py my_model.pt -o project.nvis \
        --flair flair.nii.gz --t1ce t1ce.nii.gz --t2 t2.nii.gz

    # Model with reconstructed volume
    python convert_model_to_nvis.py my_model.pt -o project.nvis \
        --reconstructed t2_reconstructed.nii.gz
"""

import argparse
import json
import zipfile
import sys
from pathlib import Path
from datetime import datetime


def create_manifest(
    model_path: Path,
    input_files: dict = None,
    reconstructed_path: Path = None,
    description: str = None
) -> dict:
    """Create manifest.json for the .nvis project."""
    manifest = {
        "format_version": "1.0.0",
        "created_at": datetime.now().isoformat(),
        "session_id": "imported",
        "upload_type": "imported",
        "status": "ready",
        "description": description or f"Imported from {model_path.name}",
        "files": {},
        "reconstruction": {
            "model_archive_path": "nesvor_model/model.pt",
            "status": "complete" if reconstructed_path else "model_only"
        },
        "segmentation": {},
        "analysis": {}
    }
    
    # Track input files
    if input_files:
        for modality, path in input_files.items():
            if path:
                manifest["files"][modality] = {
                    "original_path": str(path),
                    "archive_path": f"inputs/{modality}.nii.gz"
                }
    
    # Track reconstructed volume
    if reconstructed_path:
        manifest["reconstruction"]["output_archive_path"] = "reconstructed/t2_reconstructed.nii.gz"
    
    return manifest


def convert_model_to_nvis(
    model_path: Path,
    output_path: Path,
    input_files: dict = None,
    reconstructed_path: Path = None,
    description: str = None
) -> None:
    """
    Convert a NeSVoR model checkpoint to a .nvis project file.
    
    Args:
        model_path: Path to the .pt model checkpoint
        output_path: Output path for the .nvis file
        input_files: Dict of modality -> NIfTI path (flair, t1ce, t2, t1)
        reconstructed_path: Path to reconstructed volume (optional)
        description: Project description for manifest
    """
    if not model_path.exists():
        raise FileNotFoundError(f"Model file not found: {model_path}")
    
    if not model_path.suffix == '.pt':
        raise ValueError(f"Expected .pt file, got: {model_path.suffix}")
    
    # Ensure output has .nvis extension
    if output_path.suffix != '.nvis':
        output_path = output_path.with_suffix('.nvis')
    
    print(f"Creating .nvis project from: {model_path}")
    
    with zipfile.ZipFile(output_path, 'w', zipfile.ZIP_DEFLATED) as zf:
        # Create and write manifest
        manifest = create_manifest(
            model_path, 
            input_files, 
            reconstructed_path,
            description
        )
        zf.writestr("manifest.json", json.dumps(manifest, indent=2))
        print("  ✓ Created manifest.json")
        
        # Add the model checkpoint
        zf.write(model_path, "nesvor_model/model.pt")
        print(f"  ✓ Added model: {model_path.name}")
        
        # Add input files if provided
        if input_files:
            for modality, path in input_files.items():
                if path and Path(path).exists():
                    zf.write(path, f"inputs/{modality}.nii.gz")
                    print(f"  ✓ Added {modality}: {Path(path).name}")
        
        # Add reconstructed volume if provided
        if reconstructed_path and Path(reconstructed_path).exists():
            zf.write(reconstructed_path, "reconstructed/t2_reconstructed.nii.gz")
            print(f"  ✓ Added reconstructed volume: {Path(reconstructed_path).name}")
    
    # Get file size
    size_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"\n✅ Created: {output_path} ({size_mb:.2f} MB)")


def main():
    parser = argparse.ArgumentParser(
        description="Convert a NeSVoR model (.pt) to NeuroVision project (.nvis)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__
    )
    
    parser.add_argument(
        "model",
        type=Path,
        help="Path to the NeSVoR model checkpoint (.pt file)"
    )
    
    parser.add_argument(
        "-o", "--output",
        type=Path,
        default=None,
        help="Output path for .nvis file (default: same name as model)"
    )
    
    parser.add_argument(
        "-d", "--description",
        type=str,
        default=None,
        help="Project description for manifest"
    )
    
    # Optional input files
    parser.add_argument(
        "--flair",
        type=Path,
        default=None,
        help="FLAIR NIfTI file to include"
    )
    
    parser.add_argument(
        "--t1ce",
        type=Path,
        default=None,
        help="T1ce NIfTI file to include"
    )
    
    parser.add_argument(
        "--t2",
        type=Path,
        default=None,
        help="T2 NIfTI file to include"
    )
    
    parser.add_argument(
        "--t1",
        type=Path,
        default=None,
        help="T1 NIfTI file to include"
    )
    
    parser.add_argument(
        "--reconstructed",
        type=Path,
        default=None,
        help="Reconstructed T2 volume to include"
    )
    
    args = parser.parse_args()
    
    # Default output path
    if args.output is None:
        args.output = args.model.with_suffix('.nvis')
    
    # Collect input files
    input_files = {}
    if args.flair:
        input_files["flair"] = args.flair
    if args.t1ce:
        input_files["t1ce"] = args.t1ce
    if args.t2:
        input_files["t2"] = args.t2
    if args.t1:
        input_files["t1"] = args.t1
    
    try:
        convert_model_to_nvis(
            model_path=args.model,
            output_path=args.output,
            input_files=input_files if input_files else None,
            reconstructed_path=args.reconstructed,
            description=args.description
        )
    except Exception as e:
        print(f"\n❌ Error: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
