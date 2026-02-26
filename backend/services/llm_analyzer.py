"""
LLM Analyzer Service
Sends tumor slices + radiomics context to a vision LLM for clinical assessment.
"""

import os
import json
import httpx
from pathlib import Path
from typing import Dict, Any, List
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

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                f"{base_url}/chat/completions",
                headers=headers,
                json={
                    "model": model,
                    "messages": messages,
                    "max_tokens": max_tokens,
                    "temperature": temperature
                }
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

    assistant_message = choice["message"]["content"]

    # Try to extract JSON from the response
    try:
        json_start = assistant_message.find('{')
        json_end = assistant_message.rfind('}') + 1

        if json_start != -1 and json_end > json_start:
            json_str = assistant_message[json_start:json_end]
            parsed = json.loads(json_str)
            return parsed
        else:
            raise ValueError("No JSON found in response")

    except json.JSONDecodeError as e:
        return {
            "error": "Failed to parse LLM response as JSON",
            "raw_response": assistant_message,
            "parse_error": str(e)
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
