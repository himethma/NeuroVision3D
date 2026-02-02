import os
import sys

os.add_dll_directory(sys.prefix)
os.add_dll_directory(os.path.join(sys.prefix, "Library", "bin"))
os.add_dll_directory(os.path.join(sys.prefix, "Lib", "site-packages", "torch", "lib"))

import nesvor.slice_acq_cuda
print("CUDA extension loaded OK")
