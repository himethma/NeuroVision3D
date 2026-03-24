/**
 * PDF report export utility for NeuroVision.
 * Uses jsPDF + jspdf-autotable with dynamic imports to keep the main bundle lean.
 */
import { getGradeAndConfidence, formatTumorType } from '../components/ai-analysis/llmHelpers';
import logoSvgRaw from '../assets/Logo.svg?raw';
import logoTextSvgRaw from '../../../logo/LogoText.svg?raw';

async function loadSvgAsImage(svgString, targetWidth, targetHeight) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const whiteSvg = svgString.replace(/#040728/g, '#FFFFFF');
    const blob = new Blob([whiteSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load SVG'));
    };
    img.src = url;
  });
}

// ── Constants ────────────────────────────────────────────────────────────────
const PW = 210;
const PH = 297;
const M  = 15;
const CW = PW - M * 2; // 180mm content width

// RGB tuples
const C = {
  headerDark:  [15,  23,  42],  // slate-900
  primary:     [59, 130, 246],  // blue-500
  primaryDark: [30,  64, 175],  // blue-800
  white:       [255, 255, 255],
  slate900:    [15,  23,  42],
  slate700:    [51,  65,  85],
  slate600:    [71,  85, 105],
  slate500:    [100, 116, 139],
  slate400:    [148, 163, 184],
  slate300:    [203, 213, 225],
  slate200:    [226, 232, 240],
  slate100:    [241, 245, 249],
  slate50:     [248, 250, 252],
  blue50:      [239, 246, 255],
  blue100:     [219, 234, 254],
  blue200:     [191, 219, 254],
  indigo100:   [224, 231, 255],
  purple100:   [243, 232, 255],
  amber50:     [255, 251, 235],
  amber100:    [254, 243, 199],
  amber400:    [251, 191,  36],
  amber700:    [180,  83,   9],
  amber800:    [146,  64,  14],
  emerald50:   [236, 253, 245],
  emerald500:  [ 16, 185, 129],
  emerald600:  [  5, 150, 105],
  rose50:      [255, 241, 242],
  rose100:     [255, 228, 230],
  rose600:     [225,  29,  72],
  rose700:     [190,  18,  60],
};

// ── Formatters ───────────────────────────────────────────────────────────────
function fmtComma(v) {
  if (v == null) return '\u2014';
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function fmtDec(v, d = 2) {
  if (v == null) return '\u2014';
  return Number(v).toFixed(d);
}

function capitalize(str) {
  if (!str) return '\u2014';
  return String(str).charAt(0).toUpperCase() + String(str).slice(1);
}

function safeStr(v) {
  return v == null || v === '' ? '\u2014' : String(v);
}

// ── Drawing helpers ──────────────────────────────────────────────────────────

/** Check if content fits; if not, add new page and reset y */
function checkBreak(doc, y, needed = 20) {
  if (y + needed > PH - M - 10) {
    doc.addPage();
    return M + 14;
  }
  return y;
}

/** Horizontal rule; returns y after + gap */
function rule(doc, y, color = C.slate200) {
  doc.setDrawColor(...color);
  doc.setLineWidth(0.3);
  doc.line(M, y, M + CW, y);
  return y + 5;
}

/** Section header with left accent bar; returns new y */
function sectionHeader(doc, title, y, color = C.primary) {
  doc.setFillColor(...color);
  doc.rect(M, y, 3, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...C.slate700);
  doc.text(title.toUpperCase(), M + 6, y + 4.8);
  return y + 13;
}

/** Continuation page header */
function pageHeader(doc, subtitle) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...C.slate500);
  doc.text('NeuroVision', M, M + 5);
  doc.setFont('helvetica', 'normal');
  doc.text(`  \u2022  ${subtitle}`, M + 22, M + 5);
  doc.setDrawColor(...C.slate200);
  doc.setLineWidth(0.3);
  doc.line(M, M + 7, M + CW, M + 7);
}

/** Styled text box with background and border; returns y after */
function summaryBox(doc, text, y, bg = C.blue50, border = C.blue200, fontSize = 10) {
  const pad = 5;
  const inner = CW - pad * 2;
  doc.setFontSize(fontSize);
  doc.setFont('helvetica', 'normal');
  const lines = doc.splitTextToSize(text || '', inner);
  const lineH = 5;
  const boxH = lines.length * lineH + pad * 2 + 2;
  y = checkBreak(doc, y, boxH + 4);
  doc.setFillColor(...bg);
  doc.setDrawColor(...border);
  doc.setLineWidth(0.4);
  doc.roundedRect(M, y, CW, boxH, 2.5, 2.5, 'FD');
  doc.setTextColor(...C.slate700);
  doc.text(lines, M + pad, y + pad + 3.5);
  return y + boxH + 6;
}

/** Progress bar */
function progressBar(doc, x, y, width, height, pct, fillColor) {
  doc.setFillColor(...C.slate200);
  doc.roundedRect(x, y, width, height, height / 2, height / 2, 'F');
  const fw = Math.max(0, Math.min(1, pct || 0)) * width;
  if (fw > 0) {
    doc.setFillColor(...fillColor);
    doc.roundedRect(x, y, fw, height, height / 2, height / 2, 'F');
  }
}

/** Numbered list (circle numbers); returns y after */
function numberedList(doc, items, y) {
  if (!items?.length) return y;
  items.forEach((item, i) => {
    y = checkBreak(doc, y, 10);
    doc.setFillColor(...C.primary);
    doc.circle(M + 3, y - 1.8, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...C.white);
    doc.text(String(i + 1), M + 3, y - 0.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...C.slate700);
    const lines = doc.splitTextToSize(String(item), CW - 12);
    doc.text(lines, M + 9, y);
    y += lines.length * 5 + 2;
  });
  return y + 4;
}

/** Bullet list; returns y after */
function bulletList(doc, items, y, dotColor = C.amber400) {
  if (!items?.length) return y;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  items.forEach((item) => {
    y = checkBreak(doc, y, 9);
    const isObj = item && typeof item === 'object';
    const strong = isObj ? (item.strong || '') : '';
    const detail  = isObj ? (item.detail || '') : String(item);

    doc.setFillColor(...dotColor);
    doc.circle(M + 2.5, y - 1.2, 1.5, 'F');

    if (isObj && strong) {
      // draw bold label then normal detail on same line
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...C.slate800 || C.slate700);
      const strongW = doc.getTextWidth(strong) + 1.5;
      doc.text(strong, M + 7, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...C.slate700);
      const remaining = CW - 7 - strongW;
      const detailLines = doc.splitTextToSize(detail, remaining);
      doc.text(detailLines[0] || '', M + 7 + strongW, y);
      for (let i = 1; i < detailLines.length; i++) {
        y += 5;
        doc.text(detailLines[i], M + 7, y);
      }
    } else {
      doc.setTextColor(...C.slate700);
      const lines = doc.splitTextToSize(detail, CW - 10);
      doc.text(lines, M + 7, y);
      y += (lines.length - 1) * 5;
    }
    y += 6.5;
  });
  return y + 2;
}

/** Disclaimer amber box */
function disclaimerBox(doc, y) {
  const MSG = 'Important Disclaimer: This report is generated by an artificial intelligence system and is intended for informational purposes only. It does not constitute a professional medical diagnosis, clinical advice, or treatment recommendation. All findings must be reviewed and confirmed by a qualified healthcare professional.';
  const pad = 5;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  const lines = doc.splitTextToSize(MSG, CW - pad * 2);
  const lineH = 4.5;
  const boxH = lines.length * lineH + pad * 2 + 6;
  y = checkBreak(doc, y, boxH + 4);
  doc.setFillColor(...C.amber50);
  doc.setDrawColor(...C.amber400);
  doc.setLineWidth(0.5);
  doc.roundedRect(M, y, CW, boxH, 2.5, 2.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...C.amber700);
  doc.text('Important Disclaimer', M + pad, y + pad + 3.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...C.amber800);
  doc.text(lines, M + pad, y + pad + 8.5);
}

/** Page footer with report title and page number */
function addFooter(doc, reportTitle) {
  const pageNum = doc.internal.getCurrentPageInfo().pageNumber;
  const totalPages = doc.internal.getNumberOfPages();
  doc.setFillColor(...C.headerDark);
  doc.rect(0, PH - 9, PW, 9, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...C.slate400);
  doc.text(`NeuroVision  \u2022  ${reportTitle}  \u2022  CONFIDENTIAL`, M, PH - 3.5);
  doc.text(`Page ${pageNum} of ${totalPages}`, PW - M, PH - 3.5, { align: 'right' });
}

/** Apply footer to all pages */
function applyFooters(doc, reportTitle) {
  const total = doc.internal.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    addFooter(doc, reportTitle);
  }
}

// ── Patient Report ────────────────────────────────────────────────────────────
export async function exportPatientReport(analysisResult) {
  const { default: jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');

  const [logoPng, logoTextPng] = await Promise.all([
    loadSvgAsImage(logoSvgRaw, 456, 380),
    loadSvgAsImage(logoTextSvgRaw, 886, 123)
  ]);

  const bc    = analysisResult?.backend_computations;
  const llm   = analysisResult?.llm_analysis;
  const llmOk = llm && !llm.error;
  const { grade, confidence } = getGradeAndConfidence(llm);
  const morph = bc?.morphology;
  const het   = bc?.heterogeneity;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // ── Page 1 ─────────────────────────────────────────────────────────

  // Header band
  doc.setFillColor(...C.headerDark);
  doc.rect(0, 0, PW, 32, 'F');
  // Accent stripe
  doc.setFillColor(...C.primary);
  doc.rect(0, 32, PW, 2, 'F');
  // Logos
  doc.addImage(logoPng, 'PNG', M, 8.5, 18, 15);
  doc.addImage(logoTextPng, 'PNG', M + 22, 11, 43, 6);
  // Subtitle
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184);
  doc.text('PATIENT DIAGNOSTIC REPORT', M + 22, 24);
  // Right side
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), PW - M, 16, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...C.white);
  doc.setFontSize(9.5);
  doc.text('ID: PT-2024-8832', PW - M, 24, { align: 'right' });

  let y = 44;

  // Scan Summary
  y = sectionHeader(doc, 'AI Assessment Summary', y);
  const summary = llmOk && llm.reports?.layperson_summary
    ? llm.reports.layperson_summary
    : 'No AI summary available. Please ensure the analysis has completed successfully.';
  y = summaryBox(doc, summary, y);

  // AI Confidence bar (inline after summary)
  if (confidence != null) {
    y = checkBreak(doc, y, 18);
    const confPct = confidence * 100;
    progressBar(doc, M, y, CW, 6, confidence, C.emerald500);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...C.emerald600);
    doc.text(`${confPct.toFixed(1)}% AI Confidence`, M + CW, y + 4.5, { align: 'right' });
    y += 14;
  }

  // Key Statistics grid
  y = checkBreak(doc, y, 70);
  y = sectionHeader(doc, 'Key Statistics', y);

  const structureVal  = het?.label === 'heterogeneous' ? 'Mixed' : het?.label === 'homogeneous' ? 'Uniform' : '\u2014';
  const structureUnit = het?.label ? capitalize(het.label) : '\u2014';

  const stats = [
    {
      label: 'Volume',
      value: morph ? fmtComma(morph.volume_mm3) : '\u2014',
      unit: 'mm\u00B3',
      bg: C.blue100,
    },
    {
      label: 'Max Diameter',
      value: morph ? fmtDec(morph.max_diameter_mm, 1) : '\u2014',
      unit: 'mm',
      bg: C.indigo100,
    },
    {
      label: 'Internal Structure',
      value: structureVal,
      unit: structureUnit,
      bg: C.purple100,
    },
    {
      label: 'Tumor Type',
      value: llmOk ? formatTumorType(llm.tumor_classification?.tumor_type) : '\u2014',
      unit: 'Classification',
      bg: C.amber100,
    },
    {
      label: 'Predicted Grade',
      value: grade || '\u2014',
      unit: 'AI Assessment',
      bg: C.rose100,
    },
    {
      label: 'AI Confidence',
      value: confidence != null ? `${(confidence * 100).toFixed(1)}%` : '\u2014',
      unit: 'Accuracy',
      bg: C.emerald50,
    },
  ];

  const gap   = 4;
  const cardW = (CW - gap * 2) / 3;
  const cardH = 28;

  stats.forEach((stat, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const cx  = M + col * (cardW + gap);
    const cy  = y + row * (cardH + 4);

    doc.setFillColor(...stat.bg);
    doc.setDrawColor(...C.slate200);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, cy, cardW, cardH, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...C.slate500);
    doc.text(stat.label, cx + cardW / 2, cy + 6.5, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...C.slate900);
    const valLines = doc.splitTextToSize(stat.value, cardW - 4);
    doc.text(valLines[0], cx + cardW / 2, cy + 17, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...C.slate400);
    doc.text(stat.unit, cx + cardW / 2, cy + 24, { align: 'center' });
  });

  y += 2 * (cardH + 4) + 8;

  // Location & Context table
  y = checkBreak(doc, y, 60);
  y = sectionHeader(doc, 'Location & Context', y);

  const midlineVal  = llmOk && llm.anatomical_context?.midline_shift_mm != null
    ? `${llm.anatomical_context.midline_shift_mm} mm` : '\u2014';
  const proxVentVal = llmOk && llm.anatomical_context?.proximity_to_ventricles_mm != null
    ? `${llm.anatomical_context.proximity_to_ventricles_mm} mm` : '\u2014';

  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Property', 'Value']],
    body: [
      ['Location',               llmOk && llm.tumor_location
        ? `${capitalize(llm.tumor_location.hemisphere)} Hemisphere, ${capitalize(llm.tumor_location.lobe)} Lobe`
        : '\u2014'],
      ['Depth',                  llmOk ? capitalize(llm.tumor_location?.depth) : '\u2014'],
      ['Brain Shift (Midline)',   midlineVal],
      ['Proximity to Ventricles',proxVentVal],
      ['Surface Area',           morph ? `${fmtComma(morph.surface_area_mm2)} mm\u00B2` : '\u2014'],
    ],
    styles: {
      fontSize: 9.5,
      cellPadding: 3,
      lineColor: C.slate200,
      lineWidth: 0.3,
      textColor: C.slate700,
    },
    headStyles:  { fillColor: C.primary, textColor: C.white, fontStyle: 'bold', fontSize: 9 },
    alternateRowStyles: { fillColor: C.slate50 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 70 } },
  });
  y = doc.lastAutoTable.finalY + 8;

  // ── Page 2 ─────────────────────────────────────────────────────────
  doc.addPage();
  pageHeader(doc, 'Patient Report \u2014 Continued');
  y = M + 18;

  // Next Steps
  y = sectionHeader(doc, 'Recommended Next Steps', y, C.emerald600);
  const nextSteps = llmOk ? (llm.recommended_next_steps_patient || []) : [];
  if (nextSteps.length > 0) {
    y = numberedList(doc, nextSteps, y);
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C.slate400);
    doc.text('No next steps are available for this report.', M, y);
    y += 10;
  }

  y += 6;

  // Questions for your doctor
  y = checkBreak(doc, y, 30);
  y = sectionHeader(doc, 'Questions for Your Doctor', y);
  const questions = llmOk ? (llm.suggested_patient_questions || []) : [];
  if (questions.length > 0) {
    y = numberedList(doc, questions, y);
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C.slate400);
    doc.text('No questions are available for this report.', M, y);
    y += 10;
  }

  y += 10;
  disclaimerBox(doc, y);

  applyFooters(doc, 'Patient Diagnostic Report');
  doc.save(`NeuroVision_Patient_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// ── Radiologist Report ────────────────────────────────────────────────────────
export async function exportRadiologistReport(analysisResult) {
  const { default: jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');

  const [logoPng, logoTextPng] = await Promise.all([
    loadSvgAsImage(logoSvgRaw, 456, 380),
    loadSvgAsImage(logoTextSvgRaw, 886, 123)
  ]);

  const bc    = analysisResult?.backend_computations;
  const llm   = analysisResult?.llm_analysis;
  const llmOk = llm && !llm.error;
  const { grade, confidence } = getGradeAndConfidence(llm);
  const confLabel = confidence != null ? `${(confidence * 100).toFixed(1)}%` : '\u2014';
  const morph         = bc?.morphology;
  const het           = bc?.heterogeneity;
  const ratios        = bc?.ratios;
  const availSeqs     = bc?.available_sequences || [];
  const seqLabels     = { flair: 'FLAIR', t1ce: 'T1ce', t1: 'T1', t2: 'T2' };
  const computedAt    = bc?.computation_metadata?.computed_at
    ? new Date(bc.computation_metadata.computed_at).toLocaleString()
    : 'N/A';

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // ── Page 1 ─────────────────────────────────────────────────────────

  // Technical header
  doc.setFillColor(...C.headerDark);
  doc.rect(0, 0, PW, 35, 'F');
  doc.setFillColor(...C.primary);
  doc.rect(0, 35, PW, 2, 'F');
  // Logos
  doc.addImage(logoPng, 'PNG', M, 10.5, 18, 15);
  doc.addImage(logoTextPng, 'PNG', M + 22, 12, 43, 6);
  // Subtitle
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184);
  doc.text('RADIOLOGIST REPORT  \u2022  MULTI-PARAMETRIC MRI RADIOMICS', M + 22, 24);
  doc.setFontSize(7.5);
  doc.text('Radiomics v2.1', M + 22, 31);
  // Right side metadata
  doc.setFontSize(8);
  doc.setTextColor(...C.white);
  doc.text(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), PW - M, 17, { align: 'right' });
  doc.setTextColor(148, 163, 184);
  doc.setFontSize(7.5);
  doc.text(`Computed: ${computedAt}`, PW - M, 24, { align: 'right' });
  if (availSeqs.length > 0) {
    doc.text(`Sequences: ${availSeqs.map(s => seqLabels[s] || s.toUpperCase()).join(', ')}`, PW - M, 31, { align: 'right' });
  }

  let y = 47;

  // Clinical Markers
  y = sectionHeader(doc, 'Clinical Markers', y, C.headerDark);
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Parameter', 'Value']],
    body: [
      ['Tumor Type',             llmOk ? formatTumorType(llm.tumor_classification?.tumor_type) : '\u2014'],
      ['Predicted Grade',        safeStr(grade)],
      ['Confidence Score',       confLabel],
      ['Hemisphere',             llmOk ? capitalize(llm.tumor_location?.hemisphere) : '\u2014'],
      ['Lobe',                   llmOk ? capitalize(llm.tumor_location?.lobe) : '\u2014'],
      ['Depth',                  llmOk ? capitalize(llm.tumor_location?.depth) : '\u2014'],
      ['Cortical Involvement',   llmOk ? capitalize(llm.anatomical_context?.cortical_involvement) : '\u2014'],
      ['Necrotic / Cystic',      llmOk ? capitalize(llm.anatomical_context?.necrotic_cystic_appearance) : '\u2014'],
      ['Heterogeneity',          capitalize(het?.label)],
      ['Proximity to Ventricles',llmOk && llm.anatomical_context?.proximity_to_ventricles_mm != null
        ? `${llm.anatomical_context.proximity_to_ventricles_mm} mm` : '\u2014'],
      ['Midline Shift',          llmOk && llm.anatomical_context?.midline_shift_mm != null
        ? `${llm.anatomical_context.midline_shift_mm} mm` : '\u2014'],
    ],
    styles: {
      fontSize: 9.5,
      cellPadding: 3,
      lineColor: C.slate200,
      lineWidth: 0.3,
      textColor: C.slate700,
    },
    headStyles:  { fillColor: C.headerDark, textColor: C.white, fontStyle: 'bold', fontSize: 9 },
    alternateRowStyles: { fillColor: C.slate50 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 75 } },
  });
  y = doc.lastAutoTable.finalY + 8;

  // Morphology
  y = checkBreak(doc, y, 55);
  y = sectionHeader(doc, 'Morphology', y, C.headerDark);
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Property', 'Value', 'Unit']],
    body: [
      ['Volume',       morph ? fmtComma(morph.volume_mm3) : '\u2014',          'mm\u00B3'],
      ['Surface Area', morph ? fmtComma(morph.surface_area_mm2) : '\u2014',    'mm\u00B2'],
      ['Max Diameter', morph ? fmtDec(morph.max_diameter_mm, 1) : '\u2014',    'mm'],
      ['Sphericity',   morph ? fmtDec(morph.sphericity, 2) : '\u2014',         'index'],
      ['Compactness',  morph ? fmtDec(morph.compactness, 4) : '\u2014',        'index'],
      ['Irregularity', morph ? fmtDec(morph.irregularity, 2) : '\u2014',       'index'],
    ],
    styles: {
      fontSize: 9.5,
      cellPadding: 3,
      lineColor: C.slate200,
      lineWidth: 0.3,
      textColor: C.slate700,
    },
    headStyles:  { fillColor: C.headerDark, textColor: C.white, fontStyle: 'bold', fontSize: 9 },
    alternateRowStyles: { fillColor: C.slate50 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 55 },
      1: { halign: 'right',   cellWidth: 35 },
      2: { halign: 'left',    cellWidth: 30 },
    },
  });
  y = doc.lastAutoTable.finalY + 8;

  // Key Findings
  y = checkBreak(doc, y, 30);
  y = sectionHeader(doc, 'Key Findings', y, C.amber700);
  const findings = llmOk ? (llm.reports?.key_findings || []) : [];
  if (findings.length > 0) {
    y = bulletList(doc, findings, y, C.amber400);
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C.slate400);
    doc.text('No key findings available.', M, y);
    y += 10;
  }

  // Radiology Summary
  y = checkBreak(doc, y, 30);
  y = sectionHeader(doc, 'Radiology Summary', y, C.headerDark);
  const radSummary = llmOk && llm.reports?.radiology_summary
    ? llm.reports.radiology_summary
    : 'No radiology summary available.';
  y = summaryBox(doc, radSummary, y, C.slate100, C.slate300, 9.5);

  // Mass Effect
  y = checkBreak(doc, y, 25);
  y = sectionHeader(doc, 'Mass Effect Description', y, C.headerDark);
  const massEffect = llmOk ? (llm.reports?.mass_effect_description || []) : [];
  if (massEffect.length > 0) {
    y = bulletList(doc, massEffect, y, C.slate400);
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C.slate400);
    doc.text('No mass effect description available.', M, y);
    y += 10;
  }

  // ── Page 2 ─────────────────────────────────────────────────────────
  doc.addPage();
  pageHeader(doc, 'Radiologist Report \u2014 Continued');
  y = M + 18;

  // Intensity Statistics
  y = sectionHeader(doc, 'Intensity Statistics by Sequence', y, C.headerDark);
  if (availSeqs.length > 0) {
    const intBody = availSeqs.map((seq) => {
      const s = bc?.intensity_by_sequence?.[seq];
      return [
        seqLabels[seq] || seq.toUpperCase(),
        fmtDec(s?.min, 1),
        fmtDec(s?.max, 1),
        fmtDec(s?.mean, 1),
        fmtDec(s?.median, 1),
        fmtDec(s?.std_dev, 2),
        fmtDec(s?.skewness, 2),
        fmtDec(s?.kurtosis, 2),
      ];
    });
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [['Sequence', 'Min', 'Max', 'Mean', 'Median', 'StdDev', 'Skew', 'Kurt']],
      body: intBody,
      styles: {
        fontSize: 9,
        cellPadding: 3,
        halign: 'right',
        lineColor: C.slate200,
        lineWidth: 0.3,
        textColor: C.slate700,
      },
      headStyles:  { fillColor: C.headerDark, textColor: C.white, fontStyle: 'bold', halign: 'center', fontSize: 8.5 },
      alternateRowStyles: { fillColor: C.slate50 },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 26 } },
    });
    y = doc.lastAutoTable.finalY + 8;
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C.slate400);
    doc.text('No sequence intensity data available.', M, y);
    y += 12;
  }

  // Histogram entropy/energy (if available)
  const histSeqs = availSeqs.filter((s) => bc?.histograms_by_sequence?.[s]);
  if (histSeqs.length > 0) {
    y = checkBreak(doc, y, 40);
    y = sectionHeader(doc, 'Histogram Features by Sequence', y, C.headerDark);
    const histBody = histSeqs.map((seq) => {
      const h = bc.histograms_by_sequence[seq];
      return [
        seqLabels[seq] || seq.toUpperCase(),
        fmtDec(h?.entropy, 3),
        fmtDec(h?.energy, 6),
      ];
    });
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [['Sequence', 'Entropy', 'Energy']],
      body: histBody,
      styles:      { fontSize: 9.5, cellPadding: 3, lineColor: C.slate200, lineWidth: 0.3, textColor: C.slate700 },
      headStyles:  { fillColor: C.headerDark, textColor: C.white, fontStyle: 'bold', fontSize: 9 },
      alternateRowStyles: { fillColor: C.slate50 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 30 } },
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // T1ce / FLAIR Ratios
  if (ratios) {
    y = checkBreak(doc, y, 40);
    y = sectionHeader(doc, 'T1ce / FLAIR Ratios', y, C.headerDark);
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [['Metric', 'Value']],
      body: [
        ['T1ce / FLAIR Mean Ratio', ratios.t1ce_flair_mean_ratio != null ? fmtDec(ratios.t1ce_flair_mean_ratio, 2) : '\u2014'],
        ['Enhancement Index',       ratios.t1ce_enhancement_index != null ? fmtDec(ratios.t1ce_enhancement_index, 2) : '\u2014'],
        ['Mismatch Present',        ratios.mismatch_present != null ? (ratios.mismatch_present ? 'Present' : 'Absent') : '\u2014'],
      ],
      styles:      { fontSize: 9.5, cellPadding: 3, lineColor: C.slate200, lineWidth: 0.3, textColor: C.slate700 },
      headStyles:  { fillColor: C.headerDark, textColor: C.white, fontStyle: 'bold', fontSize: 9 },
      alternateRowStyles: { fillColor: C.slate50 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 75 } },
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // Prognostic Markers
  y = checkBreak(doc, y, 35);
  y = sectionHeader(doc, 'Prognostic Markers', y, C.rose700);
  const riskScore = llmOk ? safeStr(llm.prognostic_markers?.risk_score) : '\u2014';
  const riskTier  = llmOk ? safeStr(llm.prognostic_markers?.risk_tier) : '\u2014';
  const survEst   = llmOk ? safeStr(llm.prognostic_markers?.survival_estimate) : '\u2014';
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Risk Score', 'Risk Tier', 'Survival Estimate']],
    body: [[riskScore, riskTier, survEst]],
    styles: {
      fontSize: 11,
      cellPadding: 5,
      halign: 'center',
      lineColor: C.slate200,
      lineWidth: 0.3,
      textColor: C.slate700,
      fontStyle: 'bold',
    },
    headStyles: {
      fillColor: C.rose50,
      textColor: C.rose700,
      fontStyle: 'bold',
      fontSize: 9,
      halign: 'center',
    },
  });
  y = doc.lastAutoTable.finalY + 8;

  // Recommended Next Steps
  y = checkBreak(doc, y, 30);
  y = sectionHeader(doc, 'Recommended Next Steps', y, C.headerDark);
  const recSteps = llmOk ? (llm.recommended_next_steps_radiologist || []) : [];
  if (recSteps.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    recSteps.forEach((step) => {
      y = checkBreak(doc, y, 9);
      doc.setDrawColor(...C.slate400);
      doc.setLineWidth(0.4);
      doc.rect(M, y - 3.2, 3.5, 3.5, 'S');
      doc.setTextColor(...C.slate700);
      const lines = doc.splitTextToSize(String(step), CW - 12);
      doc.text(lines, M + 7, y);
      y += lines.length * 5 + 3;
    });
    y += 4;
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C.slate400);
    doc.text('No next steps available for this report.', M, y);
    y += 10;
  }

  y += 6;
  disclaimerBox(doc, y);

  applyFooters(doc, 'Radiologist Diagnostic Report');
  doc.save(`NeuroVision_Radiologist_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}
