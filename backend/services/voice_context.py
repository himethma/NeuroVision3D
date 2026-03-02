"""
Build comprehensive medical context prompts for Personaplex voice conversations.

Extracts the full analysis data (LLM clinical assessment + backend radiomics)
and condenses it into a structured text prompt for the voice model's <system> tag.
"""


def _safe_get(d, *keys, default=None):
    """Safely traverse nested dicts."""
    for k in keys:
        if not isinstance(d, dict):
            return default
        d = d.get(k)
        if d is None:
            return default
    return d


def build_voice_text_prompt(
    session_id: str,
    sessions: dict,
    view_mode: str = "patient",
) -> str:
    session = sessions.get(session_id, {})
    analysis = session.get("analysis_result", {})
    llm = analysis.get("llm_analysis", {})
    backend = analysis.get("backend_computations", {})

    # If LLM analysis failed or is unavailable, fall back to radiomics only
    if not llm or llm.get("available") is False:
        return _build_radiomics_only_prompt(session_id, session, backend, view_mode)

    if view_mode == "patient":
        return _build_patient_prompt(session_id, session, llm, backend)
    else:
        return _build_radiologist_prompt(session_id, session, llm, backend)


def _build_patient_prompt(session_id, session, llm, backend):
    """Build a comprehensive but accessible prompt for patient-facing conversations."""
    parts = []

    parts.append(
        "You are NeuroVision AI, a compassionate neuroradiology assistant helping a patient "
        "understand their brain MRI results. You have access to the following analysis data "
        "from the patient's brain MRI scan. Use this information to answer their questions "
        "accurately. Speak clearly, avoid medical jargon, and explain technical terms simply. "
        "Be empathetic, supportive, and honest about uncertainty."
    )

    # --- Layperson summary (the most important piece for patients) ---
    layperson_summary = _safe_get(llm, "reports", "layperson_summary")
    if layperson_summary:
        parts.append(f"Summary of findings: {layperson_summary}")

    # --- Tumor classification ---
    tumor_type = _safe_get(llm, "tumor_classification", "tumor_type")
    if tumor_type:
        grade = None
        confidence = None
        type_specific = _safe_get(llm, "tumor_classification", "type_specific", tumor_type)
        if type_specific:
            grade = type_specific.get("predicted_grade")
            confidence = type_specific.get("confidence_score")
        classification = f"Tumor type: {tumor_type}"
        if grade:
            classification += f", {grade}"
        if confidence is not None:
            classification += f" (confidence: {confidence:.0%})"
        parts.append(classification)

    # --- Location ---
    loc = llm.get("tumor_location", {})
    loc_parts = []
    if loc.get("hemisphere"):
        loc_parts.append(f"{loc['hemisphere']} hemisphere")
    if loc.get("lobe"):
        loc_parts.append(f"{loc['lobe']} lobe")
    if loc.get("depth"):
        loc_parts.append(loc["depth"])
    if loc_parts:
        parts.append(f"Location: {', '.join(loc_parts)}")

    # --- Key findings ---
    key_findings = _safe_get(llm, "reports", "key_findings")
    if key_findings:
        findings_text = "; ".join(
            f"{f.get('title', '')}: {f.get('detail', '')}" for f in key_findings if isinstance(f, dict)
        )
        if findings_text:
            parts.append(f"Key findings: {findings_text}")

    # --- Mass effect ---
    mass_effect = _safe_get(llm, "reports", "mass_effect_description")
    if mass_effect and isinstance(mass_effect, list):
        parts.append(f"Mass effect: {'; '.join(mass_effect)}")

    # --- Anatomical context ---
    anat = llm.get("anatomical_context", {})
    anat_parts = []
    if anat.get("necrotic_cystic_appearance") == "present":
        anat_parts.append("areas of dead tissue (necrosis) are present")
    if anat.get("midline_shift_mm") is not None:
        anat_parts.append(f"midline shift of {anat['midline_shift_mm']} mm")
    if anat.get("proximity_to_ventricles_mm") is not None:
        anat_parts.append(f"{anat['proximity_to_ventricles_mm']} mm from ventricles")
    if anat_parts:
        parts.append(f"Anatomical details: {', '.join(anat_parts)}")

    # --- Prognostic markers ---
    prog = llm.get("prognostic_markers", {})
    if prog.get("risk_score"):
        prog_text = f"Risk assessment: {prog['risk_score']} risk"
        if prog.get("survival_estimate"):
            prog_text += f", typical survival estimate: {prog['survival_estimate']}"
        parts.append(prog_text)

    # --- Tumor size ---
    morph = backend.get("morphology", {})
    size_parts = []
    volume = morph.get("volume_mm3")
    if volume is not None:
        size_parts.append(f"volume {volume:.0f} mm\u00b3 ({volume/1000:.1f} cm\u00b3)")
    diameter = morph.get("max_diameter_mm")
    if diameter is not None:
        size_parts.append(f"max diameter {diameter:.1f} mm")
    if size_parts:
        parts.append(f"Tumor size: {', '.join(size_parts)}")

    # --- Recommended next steps ---
    next_steps = llm.get("recommended_next_steps_patient", [])
    if next_steps:
        parts.append(f"Recommended next steps: {'; '.join(next_steps)}")

    return " ".join(parts)


def _build_radiologist_prompt(session_id, session, llm, backend):
    """Build a comprehensive technical prompt for radiologist-facing conversations."""
    parts = []

    parts.append(
        "You are NeuroVision AI, a neuroradiology copilot assisting a radiologist. "
        "You have access to the complete analysis data from this brain MRI scan. "
        "Provide concise, evidence-based analysis. Use precise medical terminology. "
        "Reference specific radiomics features and quantitative metrics when relevant."
    )

    # --- Radiology summary ---
    rad_summary = _safe_get(llm, "reports", "radiology_summary")
    if rad_summary:
        parts.append(f"Radiology summary: {rad_summary}")

    # --- Tumor classification ---
    tumor_type = _safe_get(llm, "tumor_classification", "tumor_type")
    if tumor_type:
        grade = None
        confidence = None
        type_specific = _safe_get(llm, "tumor_classification", "type_specific", tumor_type)
        if type_specific:
            grade = type_specific.get("predicted_grade")
            confidence = type_specific.get("confidence_score")
        classification = f"Classification: {tumor_type}"
        if grade:
            classification += f", {grade}"
        if confidence is not None:
            classification += f" (confidence: {confidence:.0%})"
        parts.append(classification)

    # --- Location ---
    loc = llm.get("tumor_location", {})
    loc_parts = []
    if loc.get("hemisphere"):
        loc_parts.append(loc["hemisphere"])
    if loc.get("lobe"):
        loc_parts.append(f"{loc['lobe']} lobe")
    if loc.get("depth"):
        loc_parts.append(loc["depth"])
    if loc_parts:
        parts.append(f"Location: {', '.join(loc_parts)}")

    # --- Key findings ---
    key_findings = _safe_get(llm, "reports", "key_findings")
    if key_findings:
        findings_text = "; ".join(
            f"{f.get('title', '')}: {f.get('detail', '')}" for f in key_findings if isinstance(f, dict)
        )
        if findings_text:
            parts.append(f"Key findings: {findings_text}")

    # --- Mass effect ---
    mass_effect = _safe_get(llm, "reports", "mass_effect_description")
    if mass_effect and isinstance(mass_effect, list):
        parts.append(f"Mass effect: {'; '.join(mass_effect)}")

    # --- Anatomical context ---
    anat = llm.get("anatomical_context", {})
    anat_parts = []
    if anat.get("cortical_involvement"):
        anat_parts.append(f"cortical involvement: {anat['cortical_involvement']}")
    if anat.get("necrotic_cystic_appearance"):
        anat_parts.append(f"necrosis/cystic: {anat['necrotic_cystic_appearance']}")
    if anat.get("midline_shift_mm") is not None:
        anat_parts.append(f"midline shift: {anat['midline_shift_mm']} mm")
    if anat.get("proximity_to_ventricles_mm") is not None:
        anat_parts.append(f"ventricle proximity: {anat['proximity_to_ventricles_mm']} mm")
    if anat_parts:
        parts.append(f"Anatomical context: {', '.join(anat_parts)}")

    # --- Prognostic markers ---
    prog = llm.get("prognostic_markers", {})
    prog_parts = []
    if prog.get("risk_score"):
        prog_parts.append(f"risk: {prog['risk_score']}")
    if prog.get("risk_tier"):
        prog_parts.append(prog["risk_tier"])
    if prog.get("survival_estimate"):
        prog_parts.append(f"survival estimate: {prog['survival_estimate']}")
    if prog_parts:
        parts.append(f"Prognostic markers: {', '.join(prog_parts)}")

    # --- Morphology ---
    morph = backend.get("morphology", {})
    morph_parts = []
    if morph.get("volume_mm3") is not None:
        morph_parts.append(f"volume: {morph['volume_mm3']:.0f} mm\u00b3")
    if morph.get("surface_area_mm2") is not None:
        morph_parts.append(f"surface area: {morph['surface_area_mm2']:.1f} mm\u00b2")
    if morph.get("max_diameter_mm") is not None:
        morph_parts.append(f"max diameter: {morph['max_diameter_mm']:.1f} mm")
    if morph.get("sphericity") is not None:
        morph_parts.append(f"sphericity: {morph['sphericity']:.3f}")
    if morph.get("irregularity") is not None:
        morph_parts.append(f"irregularity: {morph['irregularity']:.3f}")
    if morph_parts:
        parts.append(f"Morphology: {', '.join(morph_parts)}")

    # --- Heterogeneity ---
    het = backend.get("heterogeneity", {})
    if het.get("label"):
        het_text = f"Heterogeneity: {het['label']}"
        if het.get("coefficient_of_variation") is not None:
            het_text += f" (CV: {het['coefficient_of_variation']:.4f})"
        parts.append(het_text)

    # --- Ratios ---
    ratios = backend.get("ratios", {})
    ratio_parts = []
    if ratios.get("t1ce_enhancement_index") is not None:
        ratio_parts.append(f"T1CE enhancement index: {ratios['t1ce_enhancement_index']:.4f}")
    if ratios.get("t1ce_flair_mean_ratio") is not None:
        ratio_parts.append(f"T1CE/FLAIR ratio: {ratios['t1ce_flair_mean_ratio']:.4f}")
    if ratios.get("mismatch_present") is not None:
        ratio_parts.append(f"mismatch: {'present' if ratios['mismatch_present'] else 'absent'}")
    if ratio_parts:
        parts.append(f"Signal ratios: {', '.join(ratio_parts)}")

    # --- Intensity stats (summary per sequence) ---
    intensity = backend.get("intensity_by_sequence", {})
    for seq in ("flair", "t1ce", "t2", "t1"):
        stats = intensity.get(seq, {})
        if stats:
            parts.append(
                f"{seq.upper()} intensity: mean={stats.get('mean', 0):.1f}, "
                f"std={stats.get('std_dev', 0):.1f}, "
                f"skewness={stats.get('skewness', 0):.3f}, "
                f"kurtosis={stats.get('kurtosis', 0):.3f}"
            )

    # --- Available sequences ---
    seqs = backend.get("available_sequences", [])
    if seqs:
        parts.append(f"Available sequences: {', '.join(s.upper() for s in seqs)}")

    # --- Recommended next steps ---
    next_steps = llm.get("recommended_next_steps_radiologist", [])
    if next_steps:
        parts.append(f"Recommended next steps: {'; '.join(next_steps)}")

    return " ".join(parts)


def _build_radiomics_only_prompt(session_id, session, backend, view_mode):
    """Fallback when LLM analysis is unavailable — use raw radiomics data."""
    parts = []

    role = (
        "a compassionate neuroradiology assistant helping a patient understand their MRI results"
        if view_mode == "patient"
        else "a neuroradiology copilot assisting a radiologist"
    )
    parts.append(
        f"You are NeuroVision AI, {role}. "
        "The AI clinical assessment is not yet available, but quantitative radiomics data "
        "from the brain MRI is available. Use it to provide preliminary information."
    )

    morph = backend.get("morphology", {})
    if morph.get("volume_mm3") is not None:
        parts.append(f"Tumor volume: {morph['volume_mm3']:.0f} mm\u00b3 ({morph['volume_mm3']/1000:.1f} cm\u00b3)")
    if morph.get("max_diameter_mm") is not None:
        parts.append(f"Max diameter: {morph['max_diameter_mm']:.1f} mm")

    het = backend.get("heterogeneity", {})
    if het.get("label"):
        parts.append(f"Tumor appears {het['label']}")

    ratios = backend.get("ratios", {})
    if ratios.get("mismatch_present") is not None:
        parts.append(f"T1CE-FLAIR mismatch: {'present' if ratios['mismatch_present'] else 'absent'}")

    seqs = backend.get("available_sequences", [])
    if seqs:
        parts.append(f"Available sequences: {', '.join(s.upper() for s in seqs)}")

    return " ".join(parts)
