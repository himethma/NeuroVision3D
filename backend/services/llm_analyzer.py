"""
LLM Analyzer Service
Sends tumor slices + radiomics context to a vision LLM for clinical assessment.
"""

import os
import json
import re
import asyncio
import httpx
from pathlib import Path
from typing import Dict, Any, List, Optional
from dotenv import load_dotenv

load_dotenv()


class LLMError(Exception):
    """Raised when the LLM API call fails in a categorized way."""
    def __init__(self, message: str, error_type: str):
        super().__init__(message)
        self.error_type = error_type


# ── Expected JSON output structure ────────────────────────────────────────
OUTPUT_STRUCTURE = {
    "tumor_classification": {
        "tumor_type": "glioma | meningioma | pituitary_adenoma | metastasis | other",
        "type_specific": {
            "glioma":            {"predicted_grade": "Grade I | Grade II | Grade III | Grade IV", "confidence_score": 0.0},
            "meningioma":        {"predicted_grade": "Grade I | Grade II | Grade III", "confidence_score": 0.0},
            "pituitary_adenoma": {"functional_status": "functional | non-functional", "confidence_score": 0.0},
            "metastasis":        {"primary_site": "lung | breast | melanoma | unknown", "number_of_lesions": 1, "size_of_largest_lesion_mm": 0.0, "confidence_score": 0.0}
        }
    },
    "tumor_location": {
        "hemisphere": "left | right | midline | bilateral",
        "lobe": "frontal | temporal | parietal | occipital | cerebellum | brainstem | other",
        "depth": "cortical | subcortical | deep | periventricular"
    },
    "anatomical_context": {
        "cortical_involvement": "positive | negative | indeterminate",
        "necrotic_cystic_appearance": "present | absent | indeterminate",
        "proximity_to_ventricles_mm": 0.0,
        "midline_shift_mm": 0.0
    },
    "prognostic_markers": {
        "risk_score": "low | moderate | high",
        "risk_tier": "Tier 1 | Tier 2 | Tier 3",
        "survival_estimate": "12-15 months"
    },
    "reports": {
        "key_findings": [
            {"title": "Finding Title", "detail": "One-sentence explanation."}
        ],
        "mass_effect_description": ["string"],
        "radiology_summary": "string",
        "layperson_summary": "string"
    },
    "recommended_next_steps_patient": ["string"],
    "recommended_next_steps_radiologist": ["string"],
    "suggested_patient_questions": ["string", "string", "string"],
    "suggested_radiologist_questions": ["string", "string", "string"]
}


_REASONING_BLOCK_PATTERNS = [
    re.compile(r"<unused\d+>\s*thought[\s\S]*?(?=<unused\d+>|$)", re.IGNORECASE),
    re.compile(r"<think>[\s\S]*?</think>", re.IGNORECASE),
    re.compile(r"<thinking>[\s\S]*?</thinking>", re.IGNORECASE),
    re.compile(r"<analysis>[\s\S]*?</analysis>", re.IGNORECASE),
]

_REASONING_TOKEN_PATTERN = re.compile(
    r"<unused\d+>|<\|(?:analysis|reasoning|thought|assistant|user|system)\|>",
    re.IGNORECASE,
)

_JSON_CODE_FENCE_PATTERN = re.compile(r"```(?:json)?\s*([\s\S]*?)\s*```", re.IGNORECASE)


def _normalize_assistant_content(content: Any) -> str:
    """Normalize message content into a plain text string."""
    if isinstance(content, str):
        return content

    if isinstance(content, list):
        parts: List[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
                continue
            if isinstance(item, dict):
                text_value = item.get("text")
                if isinstance(text_value, str):
                    parts.append(text_value)
                    continue
                nested_content = item.get("content")
                if isinstance(nested_content, str):
                    parts.append(nested_content)
        return "\n".join(parts).strip()

    return str(content)


def _strip_reasoning_blocks(text: str) -> str:
    """Strip model reasoning/thinking wrappers that some providers emit."""
    if not text:
        return text

    cleaned = text
    for pattern in _REASONING_BLOCK_PATTERNS:
        cleaned = pattern.sub("", cleaned)

    cleaned = _REASONING_TOKEN_PATTERN.sub("", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def _extract_first_json_object(text: str) -> Optional[Dict[str, Any]]:
    """Extract the first valid JSON object from a model response string."""
    if not text:
        return None

    candidate = text.strip()

    fence_match = _JSON_CODE_FENCE_PATTERN.search(candidate)
    if fence_match:
        candidate = fence_match.group(1).strip()

    try:
        parsed = json.loads(candidate)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    decoder = json.JSONDecoder()
    for index, char in enumerate(candidate):
        if char != "{":
            continue
        try:
            parsed, _ = decoder.raw_decode(candidate[index:])
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            return parsed

    return None


def _build_chat_completion_payload(
    model: str,
    messages: List[Dict[str, Any]],
    max_tokens: int,
    temperature: float,
    use_json_mode: bool,
) -> Dict[str, Any]:
    """Build a chat completion payload with optional JSON response mode."""
    payload: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }

    if use_json_mode:
        payload["response_format"] = {"type": "json_object"}

    return payload


def _response_format_unsupported(status_code: int, body_text: str) -> bool:
    """Detect provider errors for unsupported response_format parameter."""
    if status_code != 400:
        return False

    lowered = (body_text or "").lower()
    has_param = "response_format" in lowered
    unsupported = any(
        token in lowered
        for token in (
            "unsupported",
            "not supported",
            "unknown",
            "unrecognized",
            "invalid parameter",
            "extra fields not permitted",
        )
    )
    return has_param and unsupported


async def _post_chat_with_optional_json_mode(
    client: httpx.AsyncClient,
    url: str,
    headers: Dict[str, str],
    payload: Dict[str, Any],
    retries: int = 2,
    backoff_seconds: float = 1.0,
) -> httpx.Response:
    """Post chat completion with basic retry and JSON-mode fallback compatibility."""
    attempts = max(1, retries + 1)
    response: Optional[httpx.Response] = None

    for attempt in range(attempts):
        try:
            response = await client.post(url, headers=headers, json=payload)
            break
        except (httpx.RemoteProtocolError, httpx.ReadError, httpx.WriteError) as exc:
            if attempt >= attempts - 1:
                raise exc
            await asyncio.sleep(backoff_seconds * (attempt + 1))

    if response is None:
        raise httpx.TransportError("No response received from LLM provider")

    if "response_format" in payload and _response_format_unsupported(response.status_code, response.text):
        fallback_payload = dict(payload)
        fallback_payload.pop("response_format", None)
        for attempt in range(attempts):
            try:
                response = await client.post(url, headers=headers, json=fallback_payload)
                break
            except (httpx.RemoteProtocolError, httpx.ReadError, httpx.WriteError) as exc:
                if attempt >= attempts - 1:
                    raise exc
                await asyncio.sleep(backoff_seconds * (attempt + 1))

    return response


async def _attempt_repair_to_json(
    raw_text: str,
    base_url: str,
    headers: Dict[str, str],
    model: str,
    max_tokens: int,
    use_json_mode: bool,
) -> Optional[Dict[str, Any]]:
    """Attempt a one-shot repair call to convert narrative output into strict JSON."""
    if not raw_text:
        return None

    repair_messages: List[Dict[str, str]] = [
        {
            "role": "system",
            "content": (
                "Convert the provided clinical report into a single valid JSON object that matches the given schema. "
                "Return ONLY JSON, with no markdown or extra text. "
                "If a field is unknown, use 'indeterminate' for enums, 0.0 for numeric estimates, and empty arrays where appropriate."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Target JSON schema example:\n{json.dumps(OUTPUT_STRUCTURE)}\n\n"
                f"Clinical report to convert:\n{raw_text}"
            ),
        },
    ]

    repair_payload = _build_chat_completion_payload(
        model=model,
        messages=repair_messages,
        max_tokens=max_tokens,
        temperature=0.0,
        use_json_mode=use_json_mode,
    )

    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            response = await _post_chat_with_optional_json_mode(
                client,
                f"{base_url}/chat/completions",
                headers,
                repair_payload,
            )
    except httpx.HTTPError:
        return None

    if response.status_code != 200:
        return None

    try:
        repair_result = response.json()
    except Exception:
        return None

    choices = repair_result.get("choices") or []
    if not choices:
        return None

    message = choices[0].get("message", {})
    repaired_text = _normalize_assistant_content(message.get("content", ""))
    repaired_text = _strip_reasoning_blocks(repaired_text)

    return _extract_first_json_object(repaired_text)


def _strip_radiomics_for_prompt(radiomics_data: Dict[str, Any]) -> Dict[str, Any]:
    """Remove base64 images and large arrays from radiomics data to save prompt tokens."""
    stripped = {}

    if "available_sequences" in radiomics_data:
        stripped["available_sequences"] = radiomics_data["available_sequences"]

    if "morphology" in radiomics_data:
        stripped["morphology"] = radiomics_data["morphology"]

    if "heterogeneity" in radiomics_data:
        stripped["heterogeneity"] = radiomics_data["heterogeneity"]

    if "intensity_by_sequence" in radiomics_data:
        stripped["intensity_by_sequence"] = radiomics_data["intensity_by_sequence"]

    if "ratios" in radiomics_data:
        stripped["ratios"] = {
            k: v for k, v in radiomics_data["ratios"].items()
            if not k.endswith("_base64")
        }

    return stripped


def build_analysis_prompt(radiomics_context: Dict[str, Any] = None) -> str:
    """Build the prompt for LLM analysis, optionally including radiomics data."""

    radiomics_section = ""
    if radiomics_context:
        radiomics_json = json.dumps(radiomics_context, indent=2, default=str)
        radiomics_section = f"""

QUANTITATIVE RADIOMICS DATA (computed from the segmentation mask):
```json
{radiomics_json}
```
Use the quantitative data above to support your classifications. Reference actual volume, diameter,
enhancement index, heterogeneity, and intensity statistics where relevant.
"""

    return f"""You are an expert neuroradiologist AI assistant analyzing brain tumor MRI segmentation results.

You are being shown three orthogonal slices (axial, coronal, and sagittal) through a brain tumor.
The tumor regions are color-coded:
- RED: Necrotic/Core tumor tissue
- GREEN: Peritumoral edema
- YELLOW: Enhancing tumor (contrast-enhancing region)
{radiomics_section}
Analyze these images and provide a detailed clinical assessment in the following JSON format:

```json
{json.dumps(OUTPUT_STRUCTURE, indent=2)}
```

CRITICAL INSTRUCTIONS:
1. For tumor_classification: choose ONE tumor_type, then ONLY populate the matching sub-key inside
   type_specific. Leave the other type_specific entries empty or omit them entirely.
   confidence_score is a float between 0.0 and 1.0.
2. For key_findings: provide EXACTLY 3 findings, each with a short bold-worthy "title" and a
   one-sentence "detail".
3. For mass_effect_description: provide 1-3 bullet strings.
4. For recommended_next_steps_patient: provide 3 actionable steps appropriate for a patient/layperson.
5. For recommended_next_steps_radiologist: provide 3 actionable steps appropriate for a radiologist.
6. For suggested_patient_questions: provide EXACTLY 3 follow-up questions a patient could ask an AI chatbot.
7. For suggested_radiologist_questions: provide EXACTLY 3 follow-up questions a radiologist could ask an AI chatbot.
8. survival_estimate is a human-readable string like "12-15 months" or "24+ months".
9. proximity_to_ventricles_mm and midline_shift_mm are numeric estimates in millimetres.
10. Be honest about uncertainty — if something is unclear from the images, indicate "indeterminate".
11. Return ONLY valid JSON matching the structure above — no markdown fences, no additional text.
12. Do NOT include any thinking/reasoning blocks or tags (for example: <think>, <analysis>, <unused...>thought).
13. The response must be a SINGLE JSON object beginning with '{' and ending with '}'.

Analyze the provided brain tumor segmentation images now."""


async def call_vision_llm(
    images: List[Dict[str, str]],
    config: Dict[str, Any],
    radiomics_context: Dict[str, Any] = None
) -> Dict[str, Any]:
    """
    Call OpenAI-compatible vision LLM API.

    Args:
        images: List of dicts with 'plane' and 'image' (base64) keys
        config: LLM configuration
        radiomics_context: Stripped radiomics data to embed in the prompt

    Returns:
        Parsed JSON response from LLM
    """
    llm_config = config.get('llm', {})
    # Check config-provided key first (from custom mode), then env var
    api_key = llm_config.get('api_key') or os.getenv('LLM_API_KEY')
    requires_key = llm_config.get('requires_api_key', True)

    if requires_key and (not api_key or api_key == 'your_api_key_here'):
        raise ValueError("LLM_API_KEY not configured. Please set it in .env file or provide a custom API token.")

    base_url = llm_config.get('base_url', 'https://api.openai.com/v1')
    model = llm_config.get('model', 'gpt-4o')
    max_tokens = llm_config.get('max_tokens', 4000)
    temperature = llm_config.get('temperature', 0.3)
    use_json_mode = llm_config.get('json_response_format', True)

    # Build message content with images
    content = [{"type": "text", "text": build_analysis_prompt(radiomics_context)}]

    for img_data in images:
        content.append({
            "type": "text",
            "text": f"\n{img_data['plane'].upper()} view (slice {img_data['slice_index']}):"
        })
        content.append({
            "type": "image_url",
            "image_url": {
                "url": f"data:image/png;base64,{img_data['image']}",
                "detail": "auto"
            }
        })

    messages = [{"role": "user", "content": content}]

    headers = {"Content-Type": "application/json"}
    if api_key and api_key != 'your_api_key_here':
        headers["Authorization"] = f"Bearer {api_key}"

    payload = _build_chat_completion_payload(
        model=model,
        messages=messages,
        max_tokens=max_tokens,
        temperature=temperature,
        use_json_mode=use_json_mode,
    )

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await _post_chat_with_optional_json_mode(
                client,
                f"{base_url}/chat/completions",
                headers,
                payload,
            )
    except httpx.TimeoutException:
        raise LLMError(
            "Connection to LLM API timed out. The server may be overloaded.",
            error_type="network_error"
        )
    except httpx.ConnectError:
        raise LLMError(
            "Could not connect to LLM API. Check your network or API URL.",
            error_type="network_error"
        )
    except httpx.RemoteProtocolError:
        raise LLMError(
            "LLM server closed the connection before responding. This usually indicates an unstable or incompatible endpoint. Verify llm.base_url and model, then retry.",
            error_type="network_error"
        )
    except httpx.HTTPError as e:
        raise LLMError(
            f"Network error while contacting LLM API: {str(e)}",
            error_type="network_error"
        )

    # ── Classify HTTP-level errors ──
    status = response.status_code
    if status != 200:
        error_detail = response.text[:500]
        if status in (401, 403):
            raise LLMError(
                "Invalid or missing API key. Check your LLM_API_KEY or custom token.",
                error_type="auth_error"
            )
        elif status == 429:
            raise LLMError(
                "Rate limit exceeded. Please wait a moment and try again.",
                error_type="rate_limit"
            )
        else:
            raise LLMError(
                f"LLM API returned status {status}: {error_detail}",
                error_type="api_error"
            )

    # ── Parse JSON body ──
    try:
        result = response.json()
    except Exception:
        raise LLMError(
            "LLM API returned a non-JSON response.",
            error_type="parse_error"
        )

    # ── Check for error object in body (e.g. OpenRouter can return 200 with error) ──
    if "error" in result:
        err_msg = result["error"]
        if isinstance(err_msg, dict):
            err_msg = err_msg.get("message", str(err_msg))
        raise LLMError(f"LLM API error: {err_msg}", error_type="api_error")

    # ── Validate expected response structure ──
    if "choices" not in result or not result["choices"]:
        raise LLMError(
            "Unexpected response format from LLM API (no 'choices' in response).",
            error_type="parse_error"
        )

    choice = result["choices"][0]
    if "message" not in choice or "content" not in choice.get("message", {}):
        raise LLMError(
            "Unexpected response format from LLM API (missing message content).",
            error_type="parse_error"
        )

    assistant_message = _normalize_assistant_content(choice["message"]["content"])
    assistant_message = _strip_reasoning_blocks(assistant_message)

    parsed = _extract_first_json_object(assistant_message)
    if parsed is not None:
        return parsed

    repaired = await _attempt_repair_to_json(
        raw_text=assistant_message,
        base_url=base_url,
        headers=headers,
        model=model,
        max_tokens=max_tokens,
        use_json_mode=use_json_mode,
    )
    if repaired is not None:
        return repaired

    return {
        "error": "Failed to parse LLM response as JSON",
        "raw_response": assistant_message,
        "parse_error": "No JSON object found in response",
    }


async def run_llm_analysis(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    config: Dict[str, Any],
    radiomics_data: Dict[str, Any]
) -> Dict[str, Any]:
    """
    Run LLM analysis on tumor segmentation slices with radiomics context.

    Called by the orchestrator in main.py — does NOT set session status
    or save to disk (the caller handles that).

    Args:
        session_id: Session identifier
        sessions: Session storage dictionary
        results_dir: Directory for results
        config: Configuration dictionary
        radiomics_data: The backend_computations dict from radiomics analysis

    Returns:
        Parsed LLM result dict
    """
    from services.visualization import get_tumor_slices_for_llm

    sessions[session_id]["message"] = "Extracting tumor slices for AI assessment..."
    sessions[session_id]["progress"] = 72

    # Get tumor slices (3 orthogonal views)
    images = await get_tumor_slices_for_llm(session_id, sessions, results_dir)

    sessions[session_id]["message"] = "Sending to AI for clinical assessment..."
    sessions[session_id]["progress"] = 78

    # Strip large fields from radiomics to save prompt tokens
    stripped_context = _strip_radiomics_for_prompt(radiomics_data)

    # Call LLM
    llm_result = await call_vision_llm(images, config, radiomics_context=stripped_context)

    sessions[session_id]["message"] = "AI clinical assessment complete."
    sessions[session_id]["progress"] = 95

    return llm_result
