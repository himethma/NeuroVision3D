"""
Chat Agent Service
LangChain-based conversational AI agent for the NeuroVision Copilot chat.
Provides streaming SSE responses with access to analysis results and an
MRI slice annotation tool.
"""

import os
import re
import json
import base64
from io import BytesIO
from pathlib import Path
from typing import Dict, Any, List, Optional, AsyncGenerator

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

# ── In-memory chat history store ──────────────────────────────────────────

MAX_HISTORY_MESSAGES = 50

chat_histories: Dict[str, list] = {}


def get_chat_history(session_id: str) -> list:
    return chat_histories.get(session_id, [])


def append_to_history(session_id: str, message):
    if session_id not in chat_histories:
        chat_histories[session_id] = []
    chat_histories[session_id].append(message)
    # Cap history
    if len(chat_histories[session_id]) > MAX_HISTORY_MESSAGES:
        chat_histories[session_id] = chat_histories[session_id][-MAX_HISTORY_MESSAGES:]


def clear_chat_history(session_id: str):
    chat_histories.pop(session_id, None)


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
    """Extract a dict result from various tool output types.

    LangGraph's astream_events v2 may emit on_tool_end with data.output as
    a ToolMessage object, a JSON string, or a raw dict.  This helper
    normalises all of those to a plain dict (or {} on failure).
    """
    if isinstance(tool_output, dict):
        return tool_output

    # ToolMessage or similar object with a .content attribute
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

    # Plain JSON string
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
    """Load MRI + mask volumes, extract aligned 2D slices.

    Returns:
        (brain_norm_2d, mask_slice_2d, plane, slice_index, max_slices, modality)
        brain_norm_2d is a uint8 array normalised to 0-255.
    Raises:
        ValueError when the segmentation mask is not available.
    """
    ctx = _tool_context
    session = ctx["sessions"][ctx["session_id"]]

    # Load mask
    mask_path = session.get("mask_path")
    if not mask_path or not Path(mask_path).exists():
        raise ValueError("Segmentation mask not found")

    mask_nii = nib.load(mask_path)
    mask = mask_nii.get_fdata().astype(np.int8)

    # Load requested modality (fallback to flair)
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

    # Determine slice index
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

    # Extract 2D slices
    if plane == "axial":
        brain_slice = volume[:, :, slice_index]
        mask_slice = mask[:, :, slice_index]
    elif plane == "coronal":
        brain_slice = volume[:, slice_index, :]
        mask_slice = mask[:, slice_index, :]
    else:
        brain_slice = volume[slice_index, :, :]
        mask_slice = mask[slice_index, :, :]

    # Normalize brain to 0-255
    brain_norm = brain_slice.copy().astype(np.float64)
    if brain_norm.max() > 0:
        brain_norm = (brain_norm / brain_norm.max() * 255).astype(np.uint8)
    else:
        brain_norm = brain_norm.astype(np.uint8)

    return brain_norm, mask_slice, plane, slice_index, max_slices, modality


# ── render_segmented_mri_slice tool ──────────────────────────────────────────────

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

    # Create RGB
    brain_rgb = np.stack([brain_norm, brain_norm, brain_norm], axis=-1)

    # Overlay tumor colors
    for label, color in TUMOR_COLORMAP.items():
        if label > 0:
            brain_rgb[mask_slice == label] = color

    # Encode as base64 PNG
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


# ── annotate_mri_slice tool ─────────────────────────────────────────────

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

    # Build the figure
    h, w = brain_norm.shape
    fig, ax = plt.subplots(1, 1, figsize=(5, 5 * h / max(w, 1)), dpi=150)
    ax.imshow(brain_norm, cmap="gray", interpolation="bilinear")
    ax.axis("off")

    has_tumor = np.any(mask_slice > 0)

    if has_tumor:
        # Resolve which region (if any) to highlight
        highlight_label = None
        if highlight_region:
            for label, cfg in REGION_CONFIG.items():
                if cfg["short"] == highlight_region.lower().strip():
                    highlight_label = label
                    break

        # Draw contours and collect label positions
        label_positions: list[tuple[float, float, int]] = []

        for label, cfg in REGION_CONFIG.items():
            binary = (mask_slice == label).astype(np.float64)
            region_pixels = int(binary.sum())
            if region_pixels == 0:
                continue

            contours = find_contours(binary, level=0.5)

            # Determine line style based on highlight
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

            # Collect centroid for label placement (skip tiny regions)
            if show_labels and region_pixels >= 10:
                cy, cx = ndi_center_of_mass(binary)
                label_positions.append((cx, cy, label))

        # Place labels with simple collision avoidance
        if show_labels:
            placed: list[tuple[float, float]] = []
            for cx, cy, label in label_positions:
                cfg = REGION_CONFIG[label]

                # If highlighted, skip labels for non-highlighted regions
                if highlight_label is not None and label != highlight_label:
                    continue

                # Offset if too close to an already-placed label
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


# ── Hallucination guard: strip fake base64 image data from LLM text ────

_HALLUCINATED_IMAGE_PATTERNS = [
    # Markdown image with data URI: ![alt text](data:image/png;base64,...)
    re.compile(r'!\[[^\]]*\]\(data:image/[^)]+\)', re.DOTALL),
    # HTML img tag with data URI: <img src="data:image/...">
    re.compile(r'<img[^>]*src=["\']data:image/[^"\']+["\'][^>]*/?\s*>', re.IGNORECASE | re.DOTALL),
    # Bare data URI: data:image/png;base64,AAAA...
    re.compile(r'data:image/[a-zA-Z+]+;base64,[A-Za-z0-9+/=\s]{50,}'),
]

_HALLUCINATION_NOTE = (
    "\n\n*I attempted to generate an image inline, which is not supported. "
    "To view an annotated MRI slice, please ask me to show you a specific "
    "view (e.g., \"show me an axial slice\") and I will use the visualization tool.*"
)


def sanitize_hallucinated_images(text: str) -> tuple:
    """Strip hallucinated base64 image data from LLM text output.

    Returns:
        (sanitized_text, was_modified) tuple.
    """
    if not text:
        return text, False

    modified = False
    for pattern in _HALLUCINATED_IMAGE_PATTERNS:
        new_text = pattern.sub('', text)
        if new_text != text:
            text = new_text
            modified = True

    if modified:
        # Collapse excessive blank lines left behind by removal
        text = re.sub(r'\n{3,}', '\n\n', text).strip()
        text += _HALLUCINATION_NOTE

    return text, modified


# ── Text-based ReAct: prompt augmentation & action parser ────────────────

_TEXT_REACT_TOOL_INSTRUCTIONS = """

TOOL CALLING INSTRUCTIONS:
You have access to the following tools that you MUST call when appropriate:

Tool 1: render_segmented_mri_slice
Description: Render an MRI brain slice with solid color-filled tumor segmentation overlay.
Parameters (JSON object):
  - plane (required, string): 'axial', 'coronal', or 'sagittal'
  - slice_index (optional, int): Specific slice number. Omit for tumor center of mass.
  - modality (optional, string): 'flair', 't1ce', 't2', or 't1'. Defaults to 'flair'.

Tool 2: annotate_mri_slice
Description: Render an MRI brain slice with tumor contour outlines and text labels.
Parameters (JSON object):
  - plane (required, string): 'axial', 'coronal', or 'sagittal'
  - slice_index (optional, int): Specific slice number. Omit for tumor center of mass.
  - modality (optional, string): 'flair', 't1ce', 't2', or 't1'. Defaults to 'flair'.
  - show_labels (optional, bool): Show text labels on tumor regions. Defaults to true.
  - highlight_region (optional, string): Highlight a specific region: 'necrotic', 'edema', or 'enhancing'.

Use render_segmented_mri_slice for quick color-filled overview, annotate_mri_slice for detailed contour annotation.

When you decide to use a tool, output EXACTLY this format on its own lines:

Action: <tool_name>
Action Input: <json_args>

Examples:
Action: render_segmented_mri_slice
Action Input: {"plane": "axial"}

Action: annotate_mri_slice
Action Input: {"plane": "coronal", "highlight_region": "edema"}

After you output the action, STOP generating text. The system will execute the tool and deliver the image to the user, then provide the result metadata as:

[Tool result: {metadata}]

After receiving the tool result, respond naturally to the user. Briefly acknowledge what was generated and add relevant context from the analysis data. Do NOT describe or interpret the image contents. Do NOT fabricate measurements or clinical findings.

CRITICAL RULES:
- When the user asks to SEE, SHOW, VISUALIZE, or DEMONSTRATE a slice/view/image, you MUST use the Action format above.
- Do NOT describe what an image would show — actually call the tool to generate it.
- The Action Input MUST be valid JSON.
- Output ONLY ONE Action per response.
- Do NOT output any text after the Action Input line."""


def _augment_prompt_for_text_react(system_prompt: str) -> str:
    """Append text-based ReAct tool-calling instructions to the system prompt."""
    return system_prompt + _TEXT_REACT_TOOL_INSTRUCTIONS


_ACTION_PATTERN = re.compile(
    r'Action\s*:\s*(\w+)\s*\n\s*Action\s*Input\s*:\s*(\{.*?\})',
    re.DOTALL,
)


def _parse_text_react_action(text: str):
    """Parse Action/Action Input from LLM text output.

    Returns (tool_name, tool_args_dict) or (None, None) if no action found.
    """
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
    """Remove the Action/Action Input block from text for display."""
    cleaned = _ACTION_PATTERN.sub('', text)
    return re.sub(r'\n{3,}', '\n\n', cleaned).strip()


# ── Agent factory ────────────────────────────────────────────────────────

def create_chat_agent(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    config: dict,
    view_mode: str = "patient",
):
    """Create a chat agent configured for this session.

    Returns:
        (agent_or_llm, system_prompt, use_text_react) tuple.
        When *use_text_react* is True the caller should run the text-based
        ReAct loop instead of the native LangGraph agent.
    """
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

    if tool_calling_mode == "text_react":
        return llm, system_prompt, True

    if tool_calling_mode == "native":
        agent = create_react_agent(llm, _ALL_TOOL_LIST, prompt=system_prompt)
        return agent, system_prompt, False

    # auto — try native, fall back to text-based
    try:
        agent = create_react_agent(llm, _ALL_TOOL_LIST, prompt=system_prompt)
        return agent, system_prompt, False
    except Exception as exc:
        print(f"[chat_agent] Native tool calling unavailable ({exc}), using text-based ReAct")
        return llm, system_prompt, True


# ── SSE streaming generator ─────────────────────────────────────────────

async def _stream_text_react_response(
    llm: ChatOpenAI,
    system_prompt: str,
    input_messages: list,
    session_id: str,
) -> AsyncGenerator[str, None]:
    """Text-based ReAct loop for models without native tool calling.

    Collects the full first response to detect Action/Action Input, calls the
    tool programmatically if found, feeds the observation back, then streams
    the final response token-by-token.

    Yields SSE-formatted strings identical to the native agent path.
    """
    augmented_prompt = _augment_prompt_for_text_react(system_prompt)
    messages = [SystemMessage(content=augmented_prompt)] + input_messages

    full_content = ""
    tool_results_collected = []
    max_iterations = 3

    for iteration in range(max_iterations):
        accumulated = ""
        is_final_iteration = iteration > 0  # after tool call, stream tokens

        if is_final_iteration:
            # Stream tokens in real-time for the final descriptive response
            async for chunk in llm.astream(messages):
                if hasattr(chunk, "content") and chunk.content:
                    token = chunk.content
                    accumulated += token
                    yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
            full_content += accumulated
            break
        else:
            # Collect full response to check for Action block
            async for chunk in llm.astream(messages):
                if hasattr(chunk, "content") and chunk.content:
                    accumulated += chunk.content

            tool_name, tool_args = _parse_text_react_action(accumulated)

            if tool_name and tool_name in AVAILABLE_TOOLS:
                # Emit any text before the action block
                pre_action = _strip_action_block(accumulated)
                if pre_action:
                    yield f"data: {json.dumps({'type': 'token', 'content': pre_action})}\n\n"
                    full_content += pre_action

                # Emit tool_call event
                yield f"data: {json.dumps({'type': 'tool_call', 'name': tool_name, 'args': tool_args})}\n\n"

                # Call the tool
                try:
                    raw_result = AVAILABLE_TOOLS[tool_name].invoke(tool_args)
                    result = raw_result if isinstance(raw_result, dict) else _extract_tool_result(raw_result)
                except Exception as exc:
                    result = {"error": str(exc)}

                tool_results_collected.append({"name": tool_name, "result": result})
                yield f"data: {json.dumps({'type': 'tool_result', 'name': tool_name, 'result': result})}\n\n"

                # Build observation for next LLM turn (strip image_base64 to save tokens)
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
                # No tool call detected — emit the full text and finish
                yield f"data: {json.dumps({'type': 'token', 'content': accumulated})}\n\n"
                full_content += accumulated
                break

    # Hallucination guard
    full_content, _ = sanitize_hallucinated_images(full_content)
    append_to_history(session_id, AIMessage(content=full_content))
    yield f"data: {json.dumps({'type': 'done', 'content': full_content, 'tool_results': tool_results_collected})}\n\n"


async def stream_chat_response(
    session_id: str,
    user_message: str,
    sessions: dict,
    results_dir: Path,
    config: dict,
    view_mode: str = "patient",
) -> AsyncGenerator[str, None]:
    """Stream agent response as SSE events.

    Yields SSE-formatted strings: 'data: {json}\\n\\n'

    Event types emitted:
    - {"type": "token", "content": "..."} — streamed text token
    - {"type": "tool_call", "name": "...", "args": {...}} — tool invocation
    - {"type": "tool_result", "name": "...", "result": {...}} — tool result
    - {"type": "done", "content": "..."} — full assembled response
    - {"type": "error", "message": "..."} — error
    """
    try:
        # Set tool context for this request
        set_tool_context(session_id, sessions, results_dir)

        # Create agent (returns 3-tuple now)
        agent_or_llm, system_prompt, use_text_react = create_chat_agent(
            session_id, sessions, results_dir, config, view_mode
        )

        # Build message list
        history = get_chat_history(session_id)
        human_msg = HumanMessage(content=user_message)
        append_to_history(session_id, human_msg)

        input_messages = list(history)  # includes the just-appended HumanMessage

        if use_text_react:
            # ── Text-based ReAct path ──
            async for event_str in _stream_text_react_response(
                llm=agent_or_llm,
                system_prompt=system_prompt,
                input_messages=input_messages,
                session_id=session_id,
            ):
                yield event_str
        else:
            # ── Native agent path ──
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
                        yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"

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

            # Hallucination guard
            full_content, _ = sanitize_hallucinated_images(full_content)
            append_to_history(session_id, AIMessage(content=full_content))
            yield f"data: {json.dumps({'type': 'done', 'content': full_content, 'tool_results': tool_results_collected})}\n\n"

    except Exception as e:
        import traceback
        traceback.print_exc()
        yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
