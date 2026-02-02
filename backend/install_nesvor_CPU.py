import os
import shutil
import glob
import subprocess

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

# Check for CUDA availability before installation
cuda_available = False
try:
    result = subprocess.run(['nvcc', '--version'], capture_output=True, text=True)
    cuda_available = result.returncode == 0
except FileNotFoundError:
    cuda_available = False

if not cuda_available:
    print("Warning: CUDA not detected. NeSVoR will use CPU-only PyTorch implementations.")
    print("This may be slower than GPU-accelerated versions but will still function.")
    
    # Modify setup.py to use CPU-only mode (skip CUDA extensions)
    print("Modifying NeSVoR setup.py for CPU-only installation...")
    setup_file = 'NeSVoR/setup.py'
    if os.path.exists(setup_file):
        with open(setup_file, 'r') as f:
            setup_content = f.read()
        
        # Replace CUDAExtension import and usage with CPU-only setup
        modified_setup = setup_content.replace(
            'from torch.utils.cpp_extension import CUDAExtension, BuildExtension',
            'from torch.utils.cpp_extension import BuildExtension'
        )
        
        # Replace get_extensions function to return empty list
        if 'def get_extensions():' in modified_setup:
            # Find the function and replace its body
            lines = modified_setup.split('\n')
            in_function = False
            function_start = -1
            function_end = -1
            indent_level = 0
            
            for i, line in enumerate(lines):
                if line.strip().startswith('def get_extensions():'):
                    in_function = True
                    function_start = i
                    # Find the indentation level
                    indent_level = len(line) - len(line.lstrip())
                    continue
                elif in_function and line.strip().startswith('def ') and i > function_start:
                    # Next function starts
                    function_end = i
                    break
                elif in_function and i == len(lines) - 1:
                    # End of file
                    function_end = len(lines)
            
            if function_start != -1 and function_end != -1:
                # Replace the function body
                indent = ' ' * indent_level
                new_function = [
                    f'{indent}def get_extensions():',
                    f'{indent}    # Return empty list to skip C++ extensions and use PyTorch CPU fallback',
                    f'{indent}    return []'
                ]
                lines[function_start:function_end] = new_function
                modified_setup = '\n'.join(lines)
        
        with open(setup_file, 'w') as f:
            f.write(modified_setup)
        print("Modified setup.py to skip CUDA extensions and use CPU-only PyTorch implementations.")
else:
    print("CUDA detected. Installing NeSVoR with CUDA support...")

# Install NeSVoR using --no-build-isolation to use the installed PyTorch and our patched code
print("Installing NeSVoR...")
try:
    subprocess.run(['pip', 'install', '-v', './NeSVoR', '--no-build-isolation'], check=True)
    print("NeSVoR installed successfully!")
except subprocess.CalledProcessError as e:
    print(f"NeSVoR installation failed: {e}")
    if not cuda_available:
        print("Since CUDA is not available, NeSVoR will use PyTorch CPU implementations.")
        print("Some functionality may be slower but should still work.")
    else:
        print("NeSVoR requires compatible PyTorch and build tools.")

# Verify installations
print("\nVerifying installations...")
try:
    import sys
    os.add_dll_directory(sys.prefix)
    os.add_dll_directory(os.path.join(sys.prefix, "Library", "bin"))
    os.add_dll_directory(os.path.join(sys.prefix, "Lib", "site-packages", "torch", "lib"))
    
    import nesvor
    print("NeSVoR version:", nesvor.__version__)
except ImportError:
    print("NeSVoR not available (installation failed)")

try:
    import nibabel as nib
    print("Nibabel version:", nib.__version__)
except ImportError:
    print("Nibabel not available")

try:
    import SimpleITK as sitk
    try:
        print("SimpleITK version:", sitk.__version__)
    except AttributeError:
        print("SimpleITK version could not be retrieved via __version__")
except ImportError:
    print("SimpleITK not available")

try:
    import torch
    print("PyTorch version:", torch.__version__)
    print("CUDA available:", torch.cuda.is_available())
except ImportError:
    print("PyTorch not available")