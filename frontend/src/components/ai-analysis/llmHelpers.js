/**
 * Shared helpers for extracting LLM analysis fields.
 * Used by both AiAnalysisRadiologistPlaceholder and AiAnalysisPatientPlaceholder.
 */

function capitalize(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/**
 * Extract predicted grade and confidence score from the polymorphic
 * tumor_classification.type_specific structure.
 */
export function getGradeAndConfidence(llm) {
  if (!llm?.tumor_classification) return { grade: null, confidence: null };
  const type = llm.tumor_classification.tumor_type;
  const specific = llm.tumor_classification.type_specific?.[type];
  if (!specific) return { grade: null, confidence: null };

  let grade = null;
  if (type === 'glioma' || type === 'meningioma') {
    grade = specific.predicted_grade;
  } else if (type === 'pituitary_adenoma') {
    grade = specific.functional_status === 'functional' ? 'Functional' : 'Non-functional';
  } else if (type === 'metastasis') {
    const site = capitalize(specific.primary_site || 'unknown');
    const n = specific.number_of_lesions || '?';
    grade = `${site} (${n} lesion${n !== 1 ? 's' : ''})`;
  }
  return { grade, confidence: specific.confidence_score ?? null };
}

/**
 * Format a tumor_type slug into a display label.
 * e.g. "pituitary_adenoma" → "Pituitary Adenoma"
 */
export function formatTumorType(type) {
  if (!type) return '\u2014';
  return type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
