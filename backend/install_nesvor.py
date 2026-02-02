import os
import sys
import shutil
import glob
import subprocess

# Configure DLL directories for Windows CUDA support
os.add_dll_directory(sys.prefix)
os.add_dll_directory(os.path.join(sys.prefix, "Library", "bin"))
os.add_dll_directory(os.path.join(sys.prefix, "Lib", "site-packages", "torch", "lib"))

# Remove existing directory to ensure a clean start
if os.path.exists('NeSVoR'):
    shutil.rmtree('NeSVoR')

# Clone the repository
subprocess.run(['git', 'clone', 'https://github.com/daviddmc/NeSVoR.git'], check=True)

# Apply patch to fix compilation with newer PyTorch
# Replace .type() with .scalar_type() in CUDA and C++ files
# This addresses the 'at::DeprecatedTypeProperties' error in AT_DISPATCH macros
src_files = glob.glob('NeSVoR/nesvor/**/*.cu', recursive=True) + glob.glob('NeSVoR/nesvor/**/*.cpp', recursive=True)

for filepath in src_files:
    with open(filepath, 'r') as f:
        content = f.read()

    # Replace .type() with .scalar_type() which returns ScalarType expected by newer PyTorch macros
    new_content = content.replace('.type()', '.scalar_type()')

    if content != new_content:
        print(f"Patching {filepath}")
        with open(filepath, 'w') as f:
            f.write(new_content)

# Install build dependencies
subprocess.run(['pip', 'install', 'ninja', 'nibabel', 'SimpleITK'], check=True)

# Install NeSVoR using --no-build-isolation to use the installed PyTorch and our patched code
subprocess.run(['pip', 'install', '-v', './NeSVoR', '--no-build-isolation'], check=True)

# Verify installations
import nesvor
import nibabel as nib
import SimpleITK as sitk
import torch

print("NeSVoR version:", nesvor.__version__)
try:
    print("SimpleITK version:", sitk.__version__)
except AttributeError:
    print("SimpleITK version could not be retrieved via __version__")

print("Nibabel version:", nib.__version__)
print("PyTorch version:", torch.__version__)
print("CUDA available:", torch.cuda.is_available())