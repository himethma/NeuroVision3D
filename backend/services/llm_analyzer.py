"""
LLM Analyzer Service
Sends tumor slices to visual LLM for analysis
"""

import os
import json
import httpx
from pathlib import Path
from typing import Dict, Any, List
from dotenv import load_dotenv

load_dotenv()

# Expected JSON output structure template
OUTPUT_STRUCTURE = {
    "visual_summary": {
        "tumor_location": {
            "hemisphere": "left | right | midline | unclear",
            "lobe": ["frontal", "temporal"],
            "depth": "superficial | deep | mixed"
        },
        "shape_and_boundaries": {
            "shape": "regular | irregular"
        },
        "internal_appearance": {
            "heterogeneity": "homogeneous | heterogeneous",
            "necrotic_or_cystic_appearance": True
        }
    },
    "anatomical_context": {
        "proximity_to_ventricles": "near | far | unclear",
        "cortical_involvement": True,
        "midline_effect": "none | mild | noticeable | unclear",
        "mass_effect_description": "string"
    },
    "generated_report": {
        "radiology_style_summary": "string",
        "bullet_findings": ["string", "string"]
    },
    "layperson_explanation": {
        "enabled": True,
        "summary": "string"
    },
    "confidence_and_uncertainty": {
        "overall_confidence": "low | medium | high",
        "uncertainty_reasons": ["limited slices", "low contrast", "missing metadata"]
    },
    "recommended_next_steps_for_the_tumor": ["string", "string"]
}


def build_analysis_prompt() -> str:
    """Build the prompt for LLM analysis"""
    return f"""You are an expert neuroradiologist AI assistant analyzing brain tumor MRI segmentation results.

You are being shown three orthogonal slices (axial, coronal, and sagittal) through a brain tumor. 
The tumor regions are color-coded:
- RED: Necrotic/Core tumor tissue
- GREEN: Peritumoral edema
- YELLOW: Enhancing tumor (contrast-enhancing region)

Analyze these images and provide a detailed assessment in the following JSON format:

```json
{json.dumps(OUTPUT_STRUCTURE, indent=2)}
```

IMPORTANT INSTRUCTIONS:
1. Analyze the tumor location, size, and characteristics based on the visible segmentation
2. Provide both a professional radiology-style summary AND a layperson-friendly explanation
3. Be honest about uncertainty - if something is unclear from the images, say so
4. Suggest appropriate next steps based on the findings
5. Return ONLY valid JSON matching the structure above - no additional text

Analyze the provided brain tumor segmentation images now."""


async def call_vision_llm(
    images: List[Dict[str, str]], 
    config: Dict[str, Any]
) -> Dict[str, Any]:
    """
    Call OpenAI-compatible vision LLM API
    
    Args:
        images: List of dicts with 'plane' and 'image' (base64) keys
        config: LLM configuration
        
    Returns:
        Parsed JSON response from LLM
    """
    llm_config = config.get('llm', {})
    api_key = os.getenv('LLM_API_KEY')
    
    if not api_key or api_key == 'your_api_key_here':
        raise ValueError("LLM_API_KEY not configured. Please set it in .env file.")
    
    base_url = llm_config.get('base_url', 'https://api.openai.com/v1')
    model = llm_config.get('model', 'gpt-4o')
    max_tokens = llm_config.get('max_tokens', 2000)
    temperature = llm_config.get('temperature', 0.3)
    
    # Build message content with images
    content = [{"type": "text", "text": build_analysis_prompt()}]
    
    for img_data in images:
        content.append({
            "type": "text",
            "text": f"\n{img_data['plane'].upper()} view (slice {img_data['slice_index']}):"
        })
        content.append({
            "type": "image_url",
            "image_url": {
                "url": f"data:image/png;base64,{img_data['image']}",
                "detail": "high"
            }
        })
    
    messages = [{"role": "user", "content": content}]
    
    async with httpx.AsyncClient(timeout=120.0) as client:
        response = await client.post(
            f"{base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json"
            },
            json={
                "model": model,
                "messages": messages,
                "max_tokens": max_tokens,
                "temperature": temperature
            }
        )
        
        if response.status_code != 200:
            error_detail = response.text
            raise Exception(f"LLM API error ({response.status_code}): {error_detail}")
        
        result = response.json()
        
    # Extract and parse the response
    assistant_message = result['choices'][0]['message']['content']
    
    # Try to extract JSON from the response
    try:
        # Try to find JSON in the response
        json_start = assistant_message.find('{')
        json_end = assistant_message.rfind('}') + 1
        
        if json_start != -1 and json_end > json_start:
            json_str = assistant_message[json_start:json_end]
            parsed = json.loads(json_str)
            return parsed
        else:
            raise ValueError("No JSON found in response")
            
    except json.JSONDecodeError as e:
        # Return raw response if JSON parsing fails
        return {
            "error": "Failed to parse LLM response as JSON",
            "raw_response": assistant_message,
            "parse_error": str(e)
        }


async def run_llm_analysis_task(
    session_id: str,
    sessions: dict,
    results_dir: Path,
    config: Dict[str, Any]
):
    """
    Background task to run LLM analysis on tumor segmentation
    
    Args:
        session_id: Session identifier
        sessions: Session storage dictionary
        results_dir: Directory for results
        config: Configuration dictionary
    """
    try:
        from services.visualization import get_tumor_slices_for_llm
        
        sessions[session_id]["message"] = "Extracting tumor slices for analysis..."
        sessions[session_id]["progress"] = 20
        
        # Get tumor slices
        images = await get_tumor_slices_for_llm(session_id, sessions, results_dir)
        
        sessions[session_id]["message"] = "Sending to LLM for analysis..."
        sessions[session_id]["progress"] = 40
        
        # Call LLM
        analysis_result = await call_vision_llm(images, config)
        
        sessions[session_id]["message"] = "Analysis complete!"
        sessions[session_id]["progress"] = 100
        sessions[session_id]["status"] = "analysis_complete"
        sessions[session_id]["analysis_result"] = analysis_result
        
        # Save analysis result to file
        session_results = results_dir / session_id
        session_results.mkdir(parents=True, exist_ok=True)
        
        with open(session_results / "analysis_result.json", "w") as f:
            json.dump(analysis_result, f, indent=2)
        
    except Exception as e:
        sessions[session_id]["status"] = "error"
        sessions[session_id]["message"] = f"LLM analysis failed: {str(e)}"
        sessions[session_id]["progress"] = 0
        import traceback
        print(f"LLM analysis error: {traceback.format_exc()}")
