## Backend-Only Radiomics v1 (No Legacy Compatibility)

### Summary
Implement a strict new analysis pipeline that computes radiomics in the backend only, restore the Run AI Analysis gate in the analysis page, and replace backend-computable placeholders in `/Users/gamitha/Developer/NeuroVision3D/frontend/src/components/ai-analysis/AiAnalysisRadiologistPlaceholder.jsx`.  
No backward compatibility for old analysis payloads will be added.

### Implementation Steps

1. Add a new backend radiomics engine in `/Users/gamitha/Developer/NeuroVision3D/backend/services/radiomics_analyzer.py`.
1. Load and align `flair`, `t1ce`, `t1`, `t2` to mask space.
1. Compute morphology on whole tumor (`mask > 0`):
`volume_mm3`, `max_diameter_mm`, `surface_area_mm2`, `sphericity`, `compactness`, `irregularity`.
1. Compute per-sequence intensity stats:
`min`, `max`, `mean`, `median`, `std_dev`, `skewness`, `kurtosis`.
1. Compute per-sequence histograms:
`bin_edges`, `counts`, `normalized_counts`, `entropy`, `energy`.
1. Compute heterogeneity label from backend features only (`homogeneous` / `heterogeneous`).
1. Compute optional ratios:
`t1ce_flair_mean_ratio`, `t1ce_enhancement_index`, `mismatch_present`, and `ratio_map_base64`.
1. Compute texture for all available sequences:
`GLCM`, `GLRLM`, `GLSZM`, `NGTDM`, each with key metrics + `visual_map_base64`.

2. Replace analyze task wiring in `/Users/gamitha/Developer/NeuroVision3D/backend/main.py`.
1. `/api/analyze/{session_id}` will run backend radiomics task only.
1. Allowed trigger statuses: `segmentation_complete`, `analysis_complete`, `complete` (recompute allowed).
1. Keep async background/polling flow (`analyzing` -> `analysis_complete`).

3. Define strict v1 analysis payload (single supported schema).
1. Returned by `/api/analyze/{session_id}/result` as:
```json
{
  "schema_version": "backend_radiomics_v1",
  "backend_computations": {
    "available_sequences": [],
    "morphology": {},
    "heterogeneity": {},
    "intensity_by_sequence": {},
    "histograms_by_sequence": {},
    "texture_by_sequence": {},
    "ratios": {},
    "computation_metadata": {}
  }
}
```
1. No fallback translation for old `analysis_result` structures.

4. Restore Run AI Analysis gate in `/Users/gamitha/Developer/NeuroVision3D/frontend/src/pages/AiAnalysisPage.jsx`.
1. If no `analysisResult` or schema is not `backend_radiomics_v1`, show gate panel.
1. Gate button calls `startAnalysis`.
1. Show progress and errors from session context.
1. Render radiologist/patient components only when valid v1 payload exists.

5. Update session hook wording and flow in `/Users/gamitha/Developer/NeuroVision3D/frontend/src/hooks/useSession.js`.
1. Analysis status text uses backend-radiomics wording (not LLM wording).
1. Store only strict v1 analysis object in `analysisResult`.

6. Replace relevant placeholders in `/Users/gamitha/Developer/NeuroVision3D/frontend/src/components/ai-analysis/AiAnalysisRadiologistPlaceholder.jsx`.
1. Add sequence tabs for histogram (`FLAIR`, `T1ce`, `T1`, `T2`) driven by backend availability.
1. Replace morphology card values with backend real values.
1. Replace heterogeneity placeholder with backend label.
1. Replace histogram bars and all shown intensity stats with backend values.
1. Replace entropy/energy with backend histogram-derived values.
1. Replace texture panels with backend visual maps/metrics per selected sequence and texture type.
1. Replace intensity comparison map with backend ratio map and enhancement index.
1. Keep visual-LLM-only sections as static placeholders for now.

### Public API / Type Changes
1. `/api/analyze/{session_id}` is backend-radiomics only.
1. `/api/analyze/{session_id}/result` contract is strict `backend_radiomics_v1`.
1. Frontend components consume only `analysisResult.schema_version === "backend_radiomics_v1"`.

### Test Cases
1. Morphology numeric sanity on synthetic masks and real session mask.
1. Per-sequence intensity/histogram correctness on deterministic sample.
1. Texture outputs generated for each available sequence and each texture family.
1. Analyze endpoint lifecycle test: trigger, poll, fetch result.
1. UI gate test: appears before run, disappears after valid result.
1. Radiologist view test: all replaced backend fields render from payload.
1. Recompute test: rerunning analysis overwrites prior v1 result.

### Assumptions / Defaults
1. No backward compatibility for old backend analysis schemas.
1. Geometry formulas:
`sphericity = π^(1/3)(6V)^(2/3)/A`,
`compactness = 36πV²/A³`,
`irregularity = 1 - sphericity`.
1. Hist bins default to 64.
1. Texture visual maps are resized/capped to keep payload practical.
1. Visual LLM integration is intentionally out of scope for this phase.
