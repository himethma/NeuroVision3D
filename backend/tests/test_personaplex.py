"""
Test script for verifying PersonaPlex connectivity on RunPod.

Reads PERSONAPLEX_URL, PERSONAPLEX_VOICE_PROMPT, and PERSONAPLEX_SEED
from the .env file so you don't need to hardcode the pod URL.

Usage:
    python test_personaplex.py
"""

import asyncio
import os
import sys
import urllib.parse

from dotenv import load_dotenv

load_dotenv()

PERSONAPLEX_URL = os.getenv("PERSONAPLEX_URL", "")
PERSONAPLEX_VOICE_PROMPT = os.getenv("PERSONAPLEX_VOICE_PROMPT", "NATF2.pt")
PERSONAPLEX_SEED = int(os.getenv("PERSONAPLEX_SEED", "-1"))


async def test():
    if not PERSONAPLEX_URL or "your-runpod-pod-id" in PERSONAPLEX_URL:
        print("ERROR: Set PERSONAPLEX_URL in backend/.env to your RunPod pod URL.")
        print("  Example: PERSONAPLEX_URL=wss://<POD_ID>-8998.proxy.runpod.net")
        sys.exit(1)

    try:
        import websockets
    except ImportError:
        print("ERROR: websockets package not installed. Run: pip install websockets")
        sys.exit(1)

    params = urllib.parse.urlencode({
        "text_prompt": "Hello",
        "voice_prompt": PERSONAPLEX_VOICE_PROMPT,
        "seed": PERSONAPLEX_SEED,
    })
    upstream_base = PERSONAPLEX_URL.rstrip("/")
    if not upstream_base.endswith("/api/chat"):
        upstream_base = f"{upstream_base}/api/chat"
    separator = "&" if "?" in upstream_base else "?"
    uri = f"{upstream_base}{separator}{params}"

    print(f"Connecting to {upstream_base} ...")
    print(f"  voice_prompt: {PERSONAPLEX_VOICE_PROMPT}")
    print(f"  seed: {PERSONAPLEX_SEED}")
    print()

    try:
        async with websockets.connect(uri, open_timeout=30) as ws:
            msg = await asyncio.wait_for(ws.recv(), timeout=60)
            if isinstance(msg, bytes) and len(msg) > 0 and msg[0] == 0x00:
                print("SUCCESS: Handshake received (0x00). PersonaPlex is ready.")
            else:
                print(f"WARNING: Unexpected first message (type byte: {msg[0] if isinstance(msg, bytes) and msg else 'N/A'})")
                print(f"  Raw: {msg[:50]!r}")
    except asyncio.TimeoutError:
        print("ERROR: Timed out waiting for handshake (60s). The model may still be loading.")
    except ConnectionRefusedError:
        print("ERROR: Connection refused. Is the RunPod pod running?")
    except Exception as e:
        print(f"ERROR: {e}")
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(test())
