"""
Build concise medical context prompts for Personaplex voice conversations.
"""

import json


def build_voice_text_prompt(
    session_id: str,
    sessions: dict,
    view_mode: str = "patient",
) -> str:
    """Build a concise text prompt for Personaplex from session analysis data.

    Unlike the full chat system prompt (which includes tool instructions and
    markdown formatting guidance), this produces a short ~100-200 word paragraph
    suitable for the voice model's <system> tag.
    """
    session = sessions.get(session_id, {})
    analysis = session.get("analysis_result", {})
    llm_analysis = analysis.get("llm_analysis", {})
    backend = analysis.get("backend_computations", {})

    # Extract key findings from LLM analysis
    findings_parts = []

    tumor_type = llm_analysis.get("tumor_type") or llm_analysis.get("diagnosis")
    if tumor_type:
        findings_parts.append(f"Diagnosis: {tumor_type}")

    location = llm_analysis.get("location") or llm_analysis.get("tumor_location")
    if location:
        findings_parts.append(f"Location: {location}")

    who_grade = llm_analysis.get("who_grade") or llm_analysis.get("grade")
    if who_grade:
        findings_parts.append(f"WHO grade: {who_grade}")

    # Extract key radiomics from backend computations
    morphology = backend.get("morphology", {})
    volume = morphology.get("total_tumor_volume_cm3")
    if volume is not None:
        findings_parts.append(f"Tumor volume: {volume:.1f} cm3")

    max_diameter = morphology.get("max_diameter_mm")
    if max_diameter is not None:
        findings_parts.append(f"Max diameter: {max_diameter:.1f} mm")

    # Ratios
    ratios = backend.get("ratios", {})
    enh_necr = ratios.get("enhancing_to_necrotic_ratio")
    if enh_necr is not None:
        findings_parts.append(f"Enhancing/necrotic ratio: {enh_necr:.2f}")

    heterogeneity = backend.get("heterogeneity", {})
    het_index = heterogeneity.get("heterogeneity_index")
    if het_index is not None:
        findings_parts.append(f"Heterogeneity index: {het_index:.2f}")

    # Available modalities
    modalities = []
    for mod in ("flair", "t1ce", "t2", "t1"):
        if session.get(f"{mod}_path"):
            modalities.append(mod.upper())
    if modalities:
        findings_parts.append(f"Available sequences: {', '.join(modalities)}")

    findings_text = ". ".join(findings_parts) + "." if findings_parts else "No analysis data available yet."

    # Build the prompt based on view mode
    if view_mode == "patient":
        return (
            f"You are NeuroVision AI, a compassionate neuroradiology assistant helping a patient "
            f"understand their brain MRI results. {findings_text} "
            f"Speak clearly and avoid medical jargon. When you must use a technical term, "
            f"explain it simply. Be empathetic and supportive but honest about uncertainty."
        )
    else:
        return (
            f"You are NeuroVision AI, a neuroradiology copilot assisting a radiologist. "
            f"Session {session_id[:8]} data: {findings_text} "
            f"Provide concise, evidence-based analysis. Use precise medical terminology. "
            f"Reference specific radiomics features when relevant."
        )
