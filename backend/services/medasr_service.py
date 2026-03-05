"""
MedASR Medical Speech Recognition Service

Handles model loading, audio preprocessing, and CTC inference for medical
speech-to-text using Google's Medical ASR Conformer model (105M params).

Expects 16 kHz mono audio. Resampling from other rates is handled automatically.
"""

import numpy as np
import torch
import librosa
from pathlib import Path
from transformers import AutoModelForCTC, AutoProcessor

# ── Global singletons (loaded once at startup) ──────────────────────────────
_model = None
_processor = None
_device = None

MODEL_DIR = Path(__file__).parent.parent.parent / "models" / "MedASR"
TARGET_SAMPLE_RATE = 16_000


def _get_device() -> torch.device:
    """Select best available device: MPS -> CUDA -> CPU."""
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    if torch.cuda.is_available():
        return torch.device("cuda")
    return torch.device("cpu")


def load_model() -> None:
    """Load MedASR model and processor into global singletons.

    Called once from the FastAPI lifespan handler at startup.
    """
    global _model, _processor, _device

    if not MODEL_DIR.exists():
        raise FileNotFoundError(f"MedASR model not found at {MODEL_DIR}")

    _device = _get_device()
    print(f"[MedASR] Loading model from {MODEL_DIR} onto {_device}...")

    _processor = AutoProcessor.from_pretrained(str(MODEL_DIR))
    _model = AutoModelForCTC.from_pretrained(str(MODEL_DIR)).to(_device)
    _model.eval()

    print(
        f"[MedASR] Model loaded successfully "
        f"({sum(p.numel() for p in _model.parameters()) / 1e6:.1f}M params)"
    )


def transcribe(audio_array: np.ndarray, sample_rate: int = 48000) -> str:
    """Transcribe a raw PCM float32 audio array to text.

    Args:
        audio_array: 1-D numpy float32 array of audio samples.
        sample_rate: Sample rate of the input audio (resampled to 16 kHz if needed).

    Returns:
        Transcribed text string.

    Raises:
        RuntimeError: If model has not been loaded via load_model().
    """
    if _model is None or _processor is None:
        raise RuntimeError("MedASR model not loaded. Call load_model() first.")

    # ── Resample to 16 kHz if necessary ──────────────────────────────────────
    if sample_rate != TARGET_SAMPLE_RATE:
        audio_array = librosa.resample(
            audio_array.astype(np.float32),
            orig_sr=sample_rate,
            target_sr=TARGET_SAMPLE_RATE,
        )

    # ── Normalize amplitude ──────────────────────────────────────────────────
    peak = np.abs(audio_array).max()
    if peak > 0:
        audio_array = audio_array / peak

    # ── Prepare model inputs ─────────────────────────────────────────────────
    inputs = _processor(
        audio_array,
        sampling_rate=TARGET_SAMPLE_RATE,
        return_tensors="pt",
        padding=True,
    )
    inputs = {k: v.to(_device) for k, v in inputs.items()}

    # ── Run inference ────────────────────────────────────────────────────────
    with torch.no_grad():
        outputs = _model.generate(**inputs)

    decoded_text = _processor.batch_decode(outputs)[0]
    # Strip special tokens the model may emit (e.g. </s>, <s>, <pad>)
    decoded_text = decoded_text.replace("</s>", "").replace("<s>", "").replace("<pad>", "")
    return decoded_text.strip()
