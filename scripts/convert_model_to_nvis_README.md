# NeuroVision Scripts

## convert_model_to_nvis.py

Convert a standalone NeSVoR model checkpoint (`.pt`) into a NeuroVision project file (`.nvis`).

### Usage

```bash
python convert_model_to_nvis.py <model.pt> [options]
```

### Options

| Option | Description |
|--------|-------------|
| `-o, --output` | Output path for .nvis file (default: same name as model) |
| `-d, --description` | Project description for manifest |
| `--flair` | FLAIR NIfTI file to include |
| `--t1ce` | T1ce NIfTI file to include |
| `--t2` | T2 NIfTI file to include |
| `--t1` | T1 NIfTI file to include |
| `--reconstructed` | Reconstructed T2 volume to include |

### Examples

**Model only (minimal project):**
```bash
python convert_model_to_nvis.py my_model.pt -o project.nvis
```

**Model with input files:**
```bash
python convert_model_to_nvis.py my_model.pt -o project.nvis \
    --flair flair.nii.gz --t1ce t1ce.nii.gz --t2 t2.nii.gz
```

**Model with reconstructed volume:**
```bash
python convert_model_to_nvis.py my_model.pt -o project.nvis \
    --reconstructed t2_reconstructed.nii.gz
```

### Notes

- A `.nvis` file created from only a `.pt` model will be **minimal** - it won't contain input files or segmentation results
- To create a fully loadable project, include the input NIfTI files with `--flair`, `--t1ce`, etc.
- The `.nvis` format is a ZIP archive - you can inspect contents with any ZIP tool
