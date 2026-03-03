"""
Applies NeuroVision patches to the PersonaPlex server.py source.

Run this from the personaplex repo root BEFORE `pip install moshi/.`:
    python apply_neurovision_patch.py

Changes:
  - Makes voice_prompt query param optional (defaults to NATF2.pt, falls back to first .pt file)
  - Makes text_prompt query param optional (defaults to empty string)
  - Fixes seed bug (request["seed"] -> request.query["seed"])
  - Updates logging to use local variables
"""

import sys
import os

SERVER_PY = os.path.join("moshi", "moshi", "server.py")

if not os.path.exists(SERVER_PY):
    print(f"ERROR: {SERVER_PY} not found. Run this from the personaplex repo root.")
    sys.exit(1)

with open(SERVER_PY, "r") as f:
    original = f.read()

content = original

# 1. Make voice_prompt optional with default
content = content.replace(
    'voice_prompt_filename = request.query["voice_prompt"]',
    'voice_prompt_filename = request.query.get("voice_prompt", "NATF2.pt") or "NATF2.pt"',
)

# 2. Make text_prompt optional
content = content.replace(
    'self.lm_gen.text_prompt_tokens = self.text_tokenizer.encode(wrap_with_system_tags(request.query["text_prompt"])) if len(request.query["text_prompt"]) > 0 else None',
    'text_prompt = request.query.get("text_prompt", "")\n        self.lm_gen.text_prompt_tokens = self.text_tokenizer.encode(wrap_with_system_tags(text_prompt)) if len(text_prompt) > 0 else None',
)

# 3. Fix seed bug: request["seed"] -> request.query["seed"]
content = content.replace(
    'seed = int(request["seed"]) if "seed" in request.query else None',
    'seed = int(request.query["seed"]) if "seed" in request.query else None',
)

# 4. Fix logging to use local variables
content = content.replace(
    'if len(request.query["text_prompt"]) > 0:',
    'if len(text_prompt) > 0:',
)
content = content.replace(
    """clog.log("info", f"text prompt: {request.query['text_prompt']}")""",
    """clog.log("info", f"text prompt: {text_prompt}")""",
)

if content == original:
    print("WARNING: No changes were made. The file may already be patched or the upstream has changed.")
    sys.exit(0)

with open(SERVER_PY, "w") as f:
    f.write(content)

print(f"Patched {SERVER_PY} successfully.")
print("Now run: pip install moshi/.")
