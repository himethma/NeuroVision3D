"""
Chat Agent Service
LangChain-based conversational AI agent for the NeuroVision Copilot chat.
Provides streaming SSE responses with access to analysis results and an
MRI slice annotation tool.

History model (multi-conversation):
  chat_store[session_id][conv_id] = {
      "id": str,
      "mode": "patient" | "radiologist",
      "title": str,          # derived from first user message
      "created_at": str,     # ISO timestamp
      "messages": [LangChain message, ...],
  }

Disk layout:  results/{session_id}/chats/{conv_id}.json
"""

import os
import re
import json
import uuid
import base64
from io import BytesIO
from pathlib import Path
from typing import Dict, Any, List, Optional, AsyncGenerator
from datetime import datetime, timezone

import numpy as np
import nibabel as nib
from PIL import Image
from dotenv import load_dotenv
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from skimage.measure import find_contours
from scipy.ndimage import center_of_mass as ndi_center_of_mass

from langchain_openai import ChatOpenAI
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage
from langchain_core.tools import tool
from langgraph.prebuilt import create_react_agent

load_dotenv()

# ── Multi-conversation store ──────────────────────────────────────────────
# chat_store[session_id][conv_id] = {id, mode, title, created_at, messages}

chat_store: Dict[str, Dict[str, dict]] = {}

# Track which sessions have been loaded from disk
_disk_loaded: set = set()

MAX_HISTORY_MESSAGES = 50


# ── Disk helpers ──────────────────────────────────────────────────────────

def _conv_dir(session_id: str, results_dir: Path) -> Path:
    """Return the chats directory for a session."""
    d = results_dir / session_id / "chats"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _conv_path(session_id: str, conv_id: str, results_dir: Path) -> Path:
    return _conv_dir(session_id, results_dir) / f"{conv_id}.json"


def _msg_to_dict(msg) -> dict:
    """Serialize a LangChain message to a plain dict."""
    role = "user" if isinstance(msg, HumanMessage) else "assistant"
    # timestamp stored in additional_kwargs if present
    ts = getattr(msg, "additional_kwargs", {}).get("timestamp", "")
    return {"role": role, "content": msg.content, "timestamp": ts}


def _dict_to_msg(d: dict):
    """Deserialize a plain dict back to a LangChain message."""
    ts = d.get("timestamp", "")
    kwargs = {"timestamp": ts} if ts else {}
    if d["role"] == "user":
        return HumanMessage(content=d["content"], additional_kwargs=kwargs)
    return AIMessage(content=d["content"], additional_kwargs=kwargs)


def _save_conv_to_disk(session_id: str, conv_id: str, results_dir: Path):
    """Serialize a single conversation to its JSON file."""
    if session_id not in chat_store or conv_id not in chat_store[session_id]:
        return
    conv = chat_store[session_id][conv_id]
    serialized = {
        "id": conv["id"],
        "mode": conv["mode"],
        "title": conv["title"],
        "created_at": conv["created_at"],
        "messages": [_msg_to_dict(m) for m in conv["messages"]],
    }
    path = _conv_path(session_id, conv_id, results_dir)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(serialized, f, ensure_ascii=False, indent=2)


def _load_all_from_disk(session_id: str, results_dir: Path):
    """Load all conversations from disk for a session (lazy, called once)."""
    if session_id in _disk_loaded:
        return
    _disk_loaded.add(session_id)
    conv_directory = results_dir / session_id / "chats"
    if not conv_directory.exists():
        return
    if session_id not in chat_store:
        chat_store[session_id] = {}
    for path in sorted(conv_directory.glob("*.json")):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            conv_id = data.get("id", path.stem)
            chat_store[session_id][conv_id] = {
                "id": conv_id,
                "mode": data.get("mode", "patient"),
                "title": data.get("title", "Conversation"),
                "created_at": data.get("created_at", ""),
                "messages": [_dict_to_msg(m) for m in data.get("messages", [])],
            }
        except Exception as e:
            print(f"[chat_agent] Failed to load conversation {path}: {e}")


# ── Conversation management ───────────────────────────────────────────────

def create_conversation(session_id: str, mode: str, results_dir: Path) -> str:
    """Create a new conversation for a session and persist it."""
    _load_all_from_disk(session_id, results_dir)
    if session_id not in chat_store:
        chat_store[session_id] = {}
    conv_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    chat_store[session_id][conv_id] = {
        "id": conv_id,
        "mode": mode,
        "title": "New conversation",
        "created_at": now,
        "messages": [],
    }
    _save_conv_to_disk(session_id, conv_id, results_dir)
    return conv_id


def get_conversation_list(session_id: str, results_dir: Path) -> list:
    """Return list of conversation summaries for a session, newest first."""
    _load_all_from_disk(session_id, results_dir)
    convs = chat_store.get(session_id, {}).values()
    result = [
        {
            "id": c["id"],
            "mode": c["mode"],
            "title": c["title"],
            "created_at": c["created_at"],
            "message_count": len(c["messages"]),
        }
        for c in convs
    ]
    result.sort(key=lambda x: x["created_at"], reverse=True)
    return result


def get_conv_messages_serialized(
    session_id: str, conv_id: str, results_dir: Path
) -> list:
    """Return serialized messages for one conversation."""
    _load_all_from_disk(session_id, results_dir)
    conv = chat_store.get(session_id, {}).get(conv_id)
    if not conv:
        return []
    return [_msg_to_dict(m) for m in conv["messages"]]


def get_all_convs_serialized(session_id: str, results_dir: Path) -> dict:
    """Serialize all conversations to plain dicts (for .nvis export)."""
    _load_all_from_disk(session_id, results_dir)
    result = {}
    for conv_id, conv in chat_store.get(session_id, {}).items():
        result[conv_id] = {
            "id": conv["id"],
            "mode": conv["mode"],
            "title": conv["title"],
            "created_at": conv["created_at"],
            "messages": [_msg_to_dict(m) for m in conv["messages"]],
        }
    return result


def restore_from_export(session_id: str, export: dict, results_dir: Path):
    """Re-hydrate conversations from a .nvis export dict."""
    if session_id not in chat_store:
        chat_store[session_id] = {}
    _disk_loaded.add(session_id)  # prevent overwrite by lazy load
    for conv_id, data in export.items():
        chat_store[session_id][conv_id] = {
            "id": conv_id,
            "mode": data.get("mode", "patient"),
            "title": data.get("title", "Conversation"),
            "created_at": data.get("created_at", ""),
            "messages": [_dict_to_msg(m) for m in data.get("messages", [])],
        }
        _save_conv_to_disk(session_id, conv_id, results_dir)


def append_to_history(session_id: str, conv_id: str, message, results_dir: Path):
    """Append a message to a conversation and persist to disk."""
    if session_id not in chat_store or conv_id not in chat_store[session_id]:
        return
    conv = chat_store[session_id][conv_id]
    # Set timestamp on the message via additional_kwargs
    ts = datetime.now(timezone.utc).isoformat()
    if not hasattr(message, "additional_kwargs"):
        message.additional_kwargs = {}
    message.additional_kwargs["timestamp"] = ts

    conv["messages"].append(message)

    # Auto-title: derive from first user message
    if conv["title"] == "New conversation" and isinstance(message, HumanMessage):
        words = message.content.split()
        conv["title"] = " ".join(words[:6]) + ("…" if len(words) > 6 else "")

    # Cap history length
    if len(conv["messages"]) > MAX_HISTORY_MESSAGES:
        conv["messages"] = conv["messages"][-MAX_HISTORY_MESSAGES:]

    _save_conv_to_disk(session_id, conv_id, results_dir)


def clear_conversation(session_id: str, conv_id: str, results_dir: Path):
    """Delete a single conversation from memory and disk."""
    if session_id in chat_store and conv_id in chat_store[session_id]:
        del chat_store[session_id][conv_id]
    path = _conv_path(session_id, conv_id, results_dir)
    if path.exists():
        path.unlink()


def clear_all_conversations(session_id: str, results_dir: Optional[Path] = None):
    """Delete all conversations for a session from memory and disk."""
    chat_store.pop(session_id, None)
    _disk_loaded.discard(session_id)
    if results_dir is not None:
        conv_directory = results_dir / session_id / "chats"
        if conv_directory.exists():
            import shutil
            shutil.rmtree(conv_directory)


# ── Legacy shims (keep backward compat with older main.py call sites) ────

def get_chat_history(session_id: str) -> list:
    """Legacy: return most recent conversation messages as LangChain list."""
    convs = chat_store.get(session_id, {})
    if not convs:
        return []
    latest = max(convs.values(), key=lambda c: c["created_at"])
    return latest["messages"]


def clear_chat_history(session_id: str):
    """Legacy: clear in-memory history only (no disk path available)."""
    chat_store.pop(session_id, None)


# ── Tool context (set per-request before agent invocation) ────────────────

_tool_context: Dict[str, Any] = {}


def set_tool_context(session_id: str, sessions: dict, results_dir: Path):
    global _tool_context
    _tool_context = {
        "session_id": session_id,
        "sessions": sessions,
        "results_dir": results_dir,
    }


# ── Tumor overlay colormap ───────────────────────────────────────────────

TUMOR_COLORMAP = {
    0: (0, 0, 0),       # background
    1: (255, 0, 0),     # necrotic/core
    2: (0, 255, 0),     # edema
    3: (255, 255, 0),   # enhancing
}

MODALITY_KEYS = {
    "flair": "flair_path",
    "t1ce": "t1ce_path",
    "t2": "t2_path",
    "t1": "t1_path",
}

REGION_CONFIG = {
    1: {"name": "Necrotic Core", "color": "#FF4444", "short": "necrotic"},
    2: {"name": "Edema",         "color": "#44FF44", "short": "edema"},
    3: {"name": "Enhancing",     "color": "#FFFF44", "short": "enhancing"},
}


# ── Tool result extraction helper ────────────────────────────────────────

def _extract_tool_result(tool_output) -> dict:
    """Extract a dict result from various tool output types."""
    if isinstance(tool_output, dict):
        return tool_output
    if hasattr(tool_output, "content"):
        content = tool_output.content
        if isinstance(content, dict):
            return content
        if isinstance(content, str):
            try:
                parsed = json.loads(content)
                if isinstance(parsed, dict):
                    return parsed
            except (json.JSONDecodeError, TypeError):
                pass
        return {}
    if isinstance(tool_output, str):
        try:
            parsed = json.loads(tool_output)
            if isinstance(parsed, dict):
                return parsed
        except (json.JSONDecodeError, TypeError):
            pass
    return {}


# ── Shared slice-extraction helper ──────────────────────────────────────

def _extract_mri_and_mask_slices(
    plane: str,
    slice_index: Optional[int],
    modality: str,
) -> tuple:
    """Load MRI + mask volumes, extract aligned 2D slices."""
    ctx = _tool_context
    session = ctx["sessions"][ctx["session_id"]]

    mask_path = session.get("mask_path")
    if not mask_path or not Path(mask_path).exists():
        raise ValueError("Segmentation mask not found")

    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)

    mod_key = MODALITY_KEYS.get(modality, "flair_path")
    mod_path = session.get(mod_key)
    if not mod_path or not Path(mod_path).exists():
        mod_path = session.get("flair_path")
        modality = "flair"

    if mod_path and Path(mod_path).exists():
        mod_nii = nib.load(mod_path)
        volume = mod_nii.get_fdata()
        if volume.shape != mask.shape:
            import scipy.ndimage
            zoom_factors = [m / v for m, v in zip(mask.shape, volume.shape)]
            volume = scipy.ndimage.zoom(volume, zoom_factors, order=1)
    else:
        volume = np.zeros_like(mask, dtype=np.float32)

    plane = plane.lower().strip()
    if plane not in ("axial", "coronal", "sagittal"):
        plane = "axial"

    axis_map = {"sagittal": 0, "coronal": 1, "axial": 2}
    axis = axis_map[plane]
    max_slices = mask.shape[axis]

    if slice_index is None:
        tumor_mask = mask > 0
        if tumor_mask.sum() > 0:
            coords = np.array(np.where(tumor_mask))
            center = coords.mean(axis=1).astype(int)
        else:
            center = np.array(mask.shape) // 2
        slice_index = int(center[axis])

    slice_index = max(0, min(slice_index, max_slices - 1))

    if plane == "axial":
        brain_slice = volume[:, :, slice_index]
        mask_slice = mask[:, :, slice_index]
    elif plane == "coronal":
        brain_slice = volume[:, slice_index, :]
        mask_slice = mask[:, slice_index, :]
    else:
        brain_slice = volume[slice_index, :, :]
        mask_slice = mask[slice_index, :, :]

    brain_norm = brain_slice.copy().astype(np.float64)
    if brain_norm.max() > 0:
        brain_norm = (brain_norm / brain_norm.max() * 255).astype(np.uint8)
    else:
        brain_norm = brain_norm.astype(np.uint8)

    return brain_norm, mask_slice, plane, slice_index, max_slices, modality


# ── render_segmented_mri_slice tool ─────────────────────────────────────

@tool
def render_segmented_mri_slice(
    plane: str,
    slice_index: Optional[int] = None,
    modality: str = "flair",
) -> dict:
    """Render an MRI brain slice with tumor segmentation overlay.

    Use this tool when the user asks to see a quick color-filled segmentation
    view of the tumor regions.

    Args:
        plane: The anatomical plane — one of 'axial', 'coronal', or 'sagittal'.
        slice_index: Optional specific slice number. If omitted, uses the
                     slice through the tumor center of mass.
        modality: MRI modality to use as the background image —
                  one of 'flair', 't1ce', 't2', 't1'. Defaults to 'flair'.

    Returns:
        Dictionary with 'image_base64' (PNG), 'plane', 'slice_index',
        'modality', and 'max_slices' for the chosen axis.
    """
    try:
        brain_norm, mask_slice, plane, slice_index, max_slices, modality = (
            _extract_mri_and_mask_slices(plane, slice_index, modality)
        )
    except ValueError as exc:
        return {"error": str(exc)}

    brain_rgb = np.stack([brain_norm, brain_norm, brain_norm], axis=-1)
    for label, color in TUMOR_COLORMAP.items():
        if label > 0:
            brain_rgb[mask_slice == label] = color

    img = Image.fromarray(brain_rgb.astype(np.uint8))
    buf = BytesIO()
    img.save(buf, format="PNG")
    image_b64 = base64.b64encode(buf.getvalue()).decode()

    return {
        "image_base64": image_b64,
        "plane": plane,
        "slice_index": slice_index,
        "modality": modality,
        "max_slices": max_slices,
    }


# ── annotate_mri_slice tool ──────────────────────────────────────────────

@tool
def annotate_mri_slice(
    plane: str,
    slice_index: Optional[int] = None,
    modality: str = "flair",
    show_labels: bool = True,
    highlight_region: Optional[str] = None,
) -> dict:
    """Render an MRI brain slice with tumor contour outlines and text labels.

    Use this tool when you need to annotate specific tumor regions, explain
    boundaries between tissue types, or highlight a particular region of
    interest for the user.

    Args:
        plane: The anatomical plane — one of 'axial', 'coronal', or 'sagittal'.
        slice_index: Optional specific slice number. If omitted, uses the
                     slice through the tumor center of mass.
        modality: MRI modality to use as the background image —
                  one of 'flair', 't1ce', 't2', 't1'. Defaults to 'flair'.
        show_labels: Whether to draw text labels on each tumor region.
                     Defaults to True.
        highlight_region: Emphasise a specific region by name — one of
                          'necrotic', 'edema', or 'enhancing'. Other regions
                          are drawn with reduced opacity. Omit to treat all
                          regions equally.

    Returns:
        Dictionary with 'image_base64' (PNG), 'plane', 'slice_index',
        'modality', and 'max_slices' for the chosen axis.
    """
    try:
        brain_norm, mask_slice, plane, slice_index, max_slices, modality = (
            _extract_mri_and_mask_slices(plane, slice_index, modality)
        )
    except ValueError as exc:
        return {"error": str(exc)}

    h, w = brain_norm.shape
    fig, ax = plt.subplots(1, 1, figsize=(5, 5 * h / max(w, 1)), dpi=150)
    ax.imshow(brain_norm, cmap="gray", interpolation="bilinear")
    ax.axis("off")

    has_tumor = np.any(mask_slice > 0)

    if has_tumor:
        highlight_label = None
        if highlight_region:
            for label, cfg in REGION_CONFIG.items():
                if cfg["short"] == highlight_region.lower().strip():
                    highlight_label = label
                    break

        label_positions: list[tuple[float, float, int]] = []

        for label, cfg in REGION_CONFIG.items():
            binary = (mask_slice == label).astype(np.float64)
            region_pixels = int(binary.sum())
            if region_pixels == 0:
                continue

            contours = find_contours(binary, level=0.5)

            if highlight_label is not None:
                if label == highlight_label:
                    lw, alpha = 2.5, 1.0
                else:
                    lw, alpha = 1.0, 0.3
            else:
                lw, alpha = 1.5, 1.0

            for contour in contours:
                ax.plot(
                    contour[:, 1], contour[:, 0],
                    linewidth=lw, color=cfg["color"], alpha=alpha,
                )

            if show_labels and region_pixels >= 10:
                cy, cx = ndi_center_of_mass(binary)
                label_positions.append((cx, cy, label))

        if show_labels:
            placed: list[tuple[float, float]] = []
            for cx, cy, label in label_positions:
                cfg = REGION_CONFIG[label]
                if highlight_label is not None and label != highlight_label:
                    continue
                for px, py in placed:
                    if abs(cy - py) < 15 and abs(cx - px) < 30:
                        cy += 15
                placed.append((cx, cy))
                ax.annotate(
                    cfg["name"],
                    xy=(cx, cy),
                    fontsize=7,
                    color="white",
                    fontweight="bold",
                    ha="center", va="center",
                    bbox=dict(
                        boxstyle="round,pad=0.2",
                        facecolor=cfg["color"],
                        alpha=0.7,
                        edgecolor="none",
                    ),
                )
    else:
        ax.text(
            0.5, 0.5, "No tumor regions in this slice",
            transform=ax.transAxes,
            fontsize=9, color="white", ha="center", va="center",
            bbox=dict(boxstyle="round,pad=0.4", facecolor="black", alpha=0.6),
        )

    fig.subplots_adjust(left=0, right=1, top=1, bottom=0)
    buf = BytesIO()
    fig.savefig(buf, format="png", bbox_inches="tight", pad_inches=0.02, facecolor="black")
    plt.close(fig)
    buf.seek(0)
    image_b64 = base64.b64encode(buf.read()).decode()

    return {
        "image_base64": image_b64,
        "plane": plane,
        "slice_index": slice_index,
        "modality": modality,
        "max_slices": max_slices,
    }


# ── Tool dispatch registry ──────────────────────────────────────────────

AVAILABLE_TOOLS = {
    "render_segmented_mri_slice": render_segmented_mri_slice,
    "annotate_mri_slice": annotate_mri_slice,
}

_ALL_TOOL_LIST = list(AVAILABLE_TOOLS.values())


# ── System prompt builder ────────────────────────────────────────────────

def _strip_radiomics_for_prompt(radiomics_data: Dict[str, Any]) -> Dict[str, Any]:
    """Remove base64 images and large arrays from radiomics data to save tokens."""
    stripped = {}
    for key in ("available_sequences", "morphology", "heterogeneity", "intensity_by_sequence"):
        if key in radiomics_data:
            stripped[key] = radiomics_data[key]
    if "ratios" in radiomics_data:
        stripped["ratios"] = {
            k: v for k, v in radiomics_data["ratios"].items()
            if not k.endswith("_base64")
        }
    return stripped


def build_chat_system_prompt(
    session_id: str,
    sessions: dict,
    view_mode: str = "patient",
) -> str:
    session = sessions[session_id]
    analysis = session.get("analysis_result", {})
    llm_analysis = analysis.get("llm_analysis", {})
    backend_computations = analysis.get("backend_computations", {})

    stripped_radiomics = _strip_radiomics_for_prompt(backend_computations)

    context_json = json.dumps(
        {"llm_analysis": llm_analysis, "radiomics": stripped_radiomics},
        indent=2,
        default=str,
    )

    if view_mode == "patient":
        tone = (
            "You are speaking to a patient or their family. Use clear, empathetic, "
            "layperson-friendly language. Avoid medical jargon — when you must use "
            "a technical term, explain it simply in parentheses. Be supportive but "
            "honest about uncertainty."
        )
    else:
        tone = (
            "You are speaking to a radiologist or medical professional. Use precise "
            "medical terminology. Reference specific radiomics features, texture "
            "metrics, and imaging characteristics. Be concise and evidence-based."
        )

    return f"""You are NeuroVision AI Copilot, a neuroradiology assistant embedded in a brain tumor analysis platform.
You have access to the complete analysis results for the current patient scan (session {session_id[:8]}).

CONTEXT MODE: {view_mode}
{tone}

ANALYSIS CONTEXT:
```json
{context_json}
```

AVAILABLE TOOLS:
You have access to two visualization tools:

1. `render_segmented_mri_slice` — Renders MRI slices with color-filled tumor segmentation overlay.
   Best for a quick overview of tumor regions with solid color fills.
   Parameters: plane ('axial', 'coronal', 'sagittal'), optional slice_index (int), optional modality ('flair', 't1ce', 't2', 't1').

2. `annotate_mri_slice` — Renders MRI slices with tumor contour outlines and text labels.
   Best for pointing out specific regions, explaining boundaries, or highlighting a particular region.
   Parameters: plane (required), optional slice_index, optional modality, show_labels (bool, default true), highlight_region (optional: 'necrotic', 'edema', 'enhancing').

Choose `render_segmented_mri_slice` for basic visualization and `annotate_mri_slice` for detailed annotation.
If slice_index is omitted, both tools default to the slice through the tumor center of mass.

RESPONSE GUIDELINES:
- Use markdown formatting for rich text
- Bold important findings with **text**
- Use bullet lists for multiple points
- When the tool returns an image, describe what the user should observe in it
- Always maintain the appropriate {view_mode} tone
- Be honest about uncertainty
- Do not fabricate data — only reference values from the analysis context above
- NEVER output base64 data, data URIs, or binary-encoded image content in your text. Images are ONLY provided through tool results.
- NEVER use markdown image syntax like ![alt](data:...). If you want to show an image, call one of the visualization tools instead.
- Keep responses focused and relevant to the question asked"""


# ── Hallucination guard ──────────────────────────────────────────────────

_REASONING_BLOCK_PATTERNS = [
    re.compile(r'<unused\d+>\s*thought[\s\S]*?(?=<unused\d+>|$)', re.IGNORECASE),
    re.compile(r'<think>[\s\S]*?</think>', re.IGNORECASE),
    re.compile(r'<thinking>[\s\S]*?</thinking>', re.IGNORECASE),
    re.compile(r'<analysis>[\s\S]*?</analysis>', re.IGNORECASE),
]

_REASONING_TOKEN_PATTERN = re.compile(
    r'<unused\d+>|<\|(?:analysis|reasoning|thought|assistant|user|system)\|>',
    re.IGNORECASE,
)

_HALLUCINATED_IMAGE_PATTERNS = [
    re.compile(r'!\[[^\]]*\]\(data:image/[^)]+\)', re.DOTALL),
    re.compile(r'<img[^>]*src=["\']data:image/[^"\']+["\'][^>]*/?\\s*>', re.IGNORECASE | re.DOTALL),
    re.compile(r'data:image/[a-zA-Z+]+;base64,[A-Za-z0-9+/=\s]{50,}'),
]

_HALLUCINATION_NOTE = (
    "\n\n*I attempted to generate an image inline, which is not supported. "
    "To view an annotated MRI slice, please ask me to show you a specific "
    "view (e.g., \"show me an axial slice\") and I will use the visualization tool.*"
)


def sanitize_hallucinated_images(text: str) -> tuple:
    if not text:
        return text, False
    modified = False
    for pattern in _HALLUCINATED_IMAGE_PATTERNS:
        new_text = pattern.sub('', text)
        if new_text != text:
            text = new_text
            modified = True
    if modified:
        text = re.sub(r'\n{3,}', '\n\n', text).strip()
        text += _HALLUCINATION_NOTE
    return text, modified


def sanitize_reasoning_output(text: str) -> tuple:
    """Remove model reasoning wrappers/tokens before user-visible output."""
    if not text:
        return text, False

    modified = False
    for pattern in _REASONING_BLOCK_PATTERNS:
        new_text = pattern.sub('', text)
        if new_text != text:
            text = new_text
            modified = True

    new_text = _REASONING_TOKEN_PATTERN.sub('', text)
    if new_text != text:
        text = new_text
        modified = True

    if modified:
        text = re.sub(r'\n{3,}', '\n\n', text).strip()

    return text, modified


def sanitize_assistant_output(text: str) -> tuple:
    text, modified_reasoning = sanitize_reasoning_output(text)
    text, modified_images = sanitize_hallucinated_images(text)
    return text, (modified_reasoning or modified_images)


# ── Text-based ReAct ────────────────────────────────────────────────────

TOOL_PROMPT_SPECS: Dict[str, Dict[str, Any]] = {
    "render_segmented_mri_slice": {
        "description": "Render an MRI brain slice with solid color-filled tumor segmentation overlay.",
        "parameters": [
            "plane (required, string): 'axial', 'coronal', or 'sagittal'",
            "slice_index (optional, int): Specific slice number. Omit for tumor center of mass.",
            "modality (optional, string): 'flair', 't1ce', 't2', or 't1'. Defaults to 'flair'.",
        ],
        "example": '{"plane": "axial"}',
    },
    "annotate_mri_slice": {
        "description": "Render an MRI brain slice with tumor contour outlines and text labels.",
        "parameters": [
            "plane (required, string): 'axial', 'coronal', or 'sagittal'",
            "slice_index (optional, int): Specific slice number. Omit for tumor center of mass.",
            "modality (optional, string): 'flair', 't1ce', 't2', or 't1'. Defaults to 'flair'.",
            "show_labels (optional, bool): Show text labels on tumor regions. Defaults to true.",
            "highlight_region (optional, string): Highlight a specific region: 'necrotic', 'edema', or 'enhancing'.",
        ],
        "example": '{"plane": "coronal", "highlight_region": "edema"}',
    },
}


def _build_text_react_tool_instructions(active_tool_dict: Dict[str, Any], forced_tool_name: Optional[str] = None) -> str:
    tool_names = list(active_tool_dict.keys())
    if not tool_names:
        return "\n\nTOOL CALLING INSTRUCTIONS:\nNo tools are available for this request."

    tool_blocks = []
    for idx, tool_name in enumerate(tool_names, start=1):
        spec = TOOL_PROMPT_SPECS.get(tool_name, {})
        description = spec.get("description", "No description available.")
        params = spec.get("parameters", [])
        params_text = "\n".join([f"  - {p}" for p in params]) if params else "  - None"
        example_args = spec.get("example", "{}")
        tool_blocks.append(
            f"Tool {idx}: {tool_name}\n"
            f"Description: {description}\n"
            f"Parameters (JSON object):\n{params_text}\n"
            f"Example:\nAction: {tool_name}\nAction Input: {example_args}"
        )

    selected_rule = ""
    if forced_tool_name and forced_tool_name in active_tool_dict:
        selected_rule = (
            f"\n- The user explicitly selected '{forced_tool_name}'. "
            "You MUST call that tool in this response before finalizing your answer."
        )

    tools_section = "\n\n".join(tool_blocks)
    return (
        "\n\nTOOL CALLING INSTRUCTIONS:\n"
        "You have access to the following tools:\n\n"
        f"{tools_section}\n\n"
        "When you decide to use a tool, output EXACTLY this format on its own lines:\n\n"
        "Action: <tool_name>\n"
        "Action Input: <json_args>\n\n"
        "After you output the action, STOP generating text. The system will execute the tool and deliver the image to the user, then provide metadata as:\n\n"
        "[Tool result: {metadata}]\n\n"
        "After receiving the tool result, respond naturally to the user. Briefly acknowledge what was generated and add relevant context from the analysis data. Do NOT describe or interpret the image contents. Do NOT fabricate measurements or clinical findings.\n\n"
        "CRITICAL RULES:\n"
        "- When the user asks to SEE, SHOW, VISUALIZE, or DEMONSTRATE a slice/view/image, use the Action format above.\n"
        "- Do NOT describe what an image would show — call a tool to generate it.\n"
        "- Do NOT output internal reasoning, thought traces, or tags like <unused...>, <think>, or <analysis>.\n"
        "- The Action Input MUST be valid JSON.\n"
        "- Output ONLY ONE Action per response.\n"
        "- Do NOT output any text after the Action Input line."
        f"{selected_rule}"
    )


def _augment_prompt_for_text_react(
    system_prompt: str,
    active_tool_dict: Dict[str, Any],
    forced_tool_name: Optional[str] = None,
) -> str:
    return system_prompt + _build_text_react_tool_instructions(active_tool_dict, forced_tool_name)


_ACTION_PATTERN = re.compile(
    r'Action\s*:\s*(\w+)\s*\n\s*Action\s*Input\s*:\s*(\{.*?\})',
    re.DOTALL,
)


def _parse_text_react_action(text: str):
    match = _ACTION_PATTERN.search(text)
    if not match:
        return None, None
    tool_name = match.group(1).strip()
    try:
        tool_args = json.loads(match.group(2))
    except json.JSONDecodeError:
        return None, None
    return tool_name, tool_args


def _strip_action_block(text: str) -> str:
    cleaned = _ACTION_PATTERN.sub('', text)
    return re.sub(r'\n{3,}', '\n\n', cleaned).strip()


# ── Agent factory ────────────────────────────────────────────────────────

def create_chat_agent(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    config: dict,
    view_mode: str = "patient",
    tool_name: Optional[str] = None,
):
    """Create a chat agent configured for this session."""
    llm_config = config.get("llm", {})
    api_key = llm_config.get("api_key") or os.getenv("LLM_API_KEY") or "not-needed"
    base_url = llm_config.get("base_url", "https://api.openai.com/v1")
    model = llm_config.get("model", "gpt-4o")
    tool_calling_mode = llm_config.get("tool_calling", "auto")

    llm = ChatOpenAI(
        base_url=base_url,
        model=model,
        api_key=api_key,
        temperature=0.4,
        streaming=True,
        max_tokens=2000,
    )

    system_prompt = build_chat_system_prompt(session_id, sessions, view_mode)

    if tool_name and tool_name in AVAILABLE_TOOLS:
        active_tool_dict = {tool_name: AVAILABLE_TOOLS[tool_name]}
        forced_tool_name = tool_name
    else:
        active_tool_dict = dict(AVAILABLE_TOOLS)
        forced_tool_name = None

    active_tools = list(active_tool_dict.values())

    if forced_tool_name:
        system_prompt += (
            "\n\nIMPORTANT TOOL SELECTION:\n"
            f"The user explicitly selected '{forced_tool_name}'. "
            "You MUST call this tool in your next response before finalizing your answer."
        )

    if tool_calling_mode == "text_react":
        return llm, system_prompt, True, active_tool_dict, forced_tool_name

    if tool_calling_mode == "native":
        agent = create_react_agent(llm, active_tools, prompt=system_prompt)
        return agent, system_prompt, False, active_tool_dict, forced_tool_name

    try:
        agent = create_react_agent(llm, active_tools, prompt=system_prompt)
        return agent, system_prompt, False, active_tool_dict, forced_tool_name
    except Exception as exc:
        print(f"[chat_agent] Native tool calling unavailable ({exc}), using text-based ReAct")
        return llm, system_prompt, True, active_tool_dict, forced_tool_name


# ── SSE streaming generator ─────────────────────────────────────────────

async def _stream_text_react_response(
    llm: ChatOpenAI,
    system_prompt: str,
    input_messages: list,
    active_tool_dict: Dict[str, Any],
    forced_tool_name: Optional[str],
    session_id: str,
    conv_id: str,
    results_dir: Path,
) -> AsyncGenerator[str, None]:
    """Text-based ReAct loop for models without native tool calling."""
    augmented_prompt = _augment_prompt_for_text_react(system_prompt, active_tool_dict, forced_tool_name)
    messages = [SystemMessage(content=augmented_prompt)] + input_messages

    full_content = ""
    tool_results_collected = []
    max_iterations = 3

    for iteration in range(max_iterations):
        accumulated = ""
        is_final_iteration = iteration > 0

        if is_final_iteration:
            async for chunk in llm.astream(messages):
                if hasattr(chunk, "content") and chunk.content:
                    token = chunk.content
                    accumulated += token
            accumulated, _ = sanitize_reasoning_output(accumulated)
            if accumulated:
                yield f"data: {json.dumps({'type': 'token', 'content': accumulated})}\n\n"
            full_content += accumulated
            break
        else:
            async for chunk in llm.astream(messages):
                if hasattr(chunk, "content") and chunk.content:
                    accumulated += chunk.content

            tool_name, tool_args = _parse_text_react_action(accumulated)

            if tool_name and tool_name in active_tool_dict:
                pre_action = _strip_action_block(accumulated)
                pre_action, _ = sanitize_reasoning_output(pre_action)
                if pre_action:
                    yield f"data: {json.dumps({'type': 'token', 'content': pre_action})}\n\n"
                    full_content += pre_action

                yield f"data: {json.dumps({'type': 'tool_call', 'name': tool_name, 'args': tool_args})}\n\n"

                try:
                    raw_result = active_tool_dict[tool_name].invoke(tool_args)
                    result = raw_result if isinstance(raw_result, dict) else _extract_tool_result(raw_result)
                except Exception as exc:
                    result = {"error": str(exc)}

                tool_results_collected.append({"name": tool_name, "result": result})
                yield f"data: {json.dumps({'type': 'tool_result', 'name': tool_name, 'result': result})}\n\n"

                obs = {k: v for k, v in result.items() if k != "image_base64"}
                if "image_base64" in result:
                    obs["image_generated"] = True

                messages.append(AIMessage(content=accumulated))
                messages.append(HumanMessage(
                    content=f"[Tool result: {json.dumps(obs)}]\n\n"
                    "The image has been delivered to the user. "
                    "Respond naturally — briefly acknowledge what was generated "
                    f"(a {obs.get('plane', '')} {obs.get('modality', '')} slice) "
                    "and add any relevant context from the ANALYSIS CONTEXT. "
                    "Do NOT describe or interpret the image itself. "
                    "Do NOT fabricate measurements or findings. "
                    "Do NOT call any more tools."
                ))
                continue
            else:
                accumulated, _ = sanitize_reasoning_output(accumulated)
                if accumulated:
                    yield f"data: {json.dumps({'type': 'token', 'content': accumulated})}\n\n"
                    full_content += accumulated
                break

    full_content, _ = sanitize_assistant_output(full_content)
    append_to_history(session_id, conv_id, AIMessage(content=full_content), results_dir)
    yield f"data: {json.dumps({'type': 'done', 'content': full_content, 'tool_results': tool_results_collected, 'conversation_id': conv_id})}\n\n"


async def stream_chat_response(
    session_id: str,
    user_message: str,
    sessions: dict,
    results_dir: Path,
    config: dict,
    view_mode: str = "patient",
    conversation_id: Optional[str] = None,
    tool: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """Stream agent response as SSE events.

    Yields SSE-formatted strings: 'data: {json}\\n\\n'

    Event types emitted:
    - {"type": "token", "content": "..."}           — streamed text token
    - {"type": "tool_call", "name": "...", "args": {...}} — tool invocation
    - {"type": "tool_result", "name": "...", "result": {...}} — tool result
    - {"type": "done", "content": "...", "conversation_id": "..."} — full response
    - {"type": "error", "message": "..."}           — error
    """
    try:
        # Lazy-load history from disk
        _load_all_from_disk(session_id, results_dir)

        # Resolve or create conversation
        if conversation_id and session_id in chat_store and conversation_id in chat_store[session_id]:
            conv_id = conversation_id
        else:
            conv_id = create_conversation(session_id, view_mode, results_dir)

        # Set tool context for this request
        set_tool_context(session_id, sessions, results_dir)

        # Create agent
        agent_or_llm, system_prompt, use_text_react, active_tool_dict, forced_tool_name = create_chat_agent(
            session_id, sessions, results_dir, config, view_mode, tool_name=tool
        )

        # Append user message to history
        human_msg = HumanMessage(content=user_message)
        append_to_history(session_id, conv_id, human_msg, results_dir)

        # Build input message list (conversation history)
        conv_messages = chat_store[session_id][conv_id]["messages"]
        input_messages = list(conv_messages)

        if use_text_react:
            async for event_str in _stream_text_react_response(
                llm=agent_or_llm,
                system_prompt=system_prompt,
                input_messages=input_messages,
                active_tool_dict=active_tool_dict,
                forced_tool_name=forced_tool_name,
                session_id=session_id,
                conv_id=conv_id,
                results_dir=results_dir,
            ):
                yield event_str
        else:
            full_content = ""
            tool_results_collected = []

            async for event in agent_or_llm.astream_events(
                {"messages": input_messages},
                version="v2",
            ):
                kind = event.get("event", "")

                if kind == "on_chat_model_stream":
                    chunk = event.get("data", {}).get("chunk")
                    if chunk and hasattr(chunk, "content") and chunk.content:
                        token = chunk.content
                        full_content += token

                elif kind == "on_tool_start":
                    tool_name = event.get("name", "")
                    tool_input = event.get("data", {}).get("input", {})
                    yield f"data: {json.dumps({'type': 'tool_call', 'name': tool_name, 'args': tool_input})}\n\n"

                elif kind == "on_tool_end":
                    tool_name = event.get("name", "")
                    tool_output = event.get("data", {}).get("output")
                    result = _extract_tool_result(tool_output)
                    tool_results_collected.append({"name": tool_name, "result": result})
                    yield f"data: {json.dumps({'type': 'tool_result', 'name': tool_name, 'result': result})}\n\n"

            full_content, _ = sanitize_assistant_output(full_content)
            if full_content:
                yield f"data: {json.dumps({'type': 'token', 'content': full_content})}\n\n"
            append_to_history(session_id, conv_id, AIMessage(content=full_content), results_dir)
            yield f"data: {json.dumps({'type': 'done', 'content': full_content, 'tool_results': tool_results_collected, 'conversation_id': conv_id})}\n\n"

    except Exception as e:
        import traceback
        traceback.print_exc()
        yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
