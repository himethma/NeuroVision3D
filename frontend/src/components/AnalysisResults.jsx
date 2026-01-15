import { useState } from 'react';
import {
    FileText,
    MapPin,
    Activity,
    Stethoscope,
    MessageSquare,
    AlertTriangle,
    ChevronDown,
    ChevronUp,
    User,
    Briefcase
} from 'lucide-react';
import './AnalysisResults.css';

export default function AnalysisResults({ analysis }) {
    const [viewMode, setViewMode] = useState('professional'); // 'professional' or 'simple'
    const [expandedSections, setExpandedSections] = useState({
        location: true,
        appearance: true,
        anatomy: true,
        report: true,
        nextSteps: true,
    });

    if (!analysis) {
        return (
            <div className="card analysis-results empty">
                <div className="empty-state">
                    <FileText size={48} />
                    <p>No analysis results yet</p>
                    <span className="text-muted">Complete segmentation and run AI analysis to see results</span>
                </div>
            </div>
        );
    }

    // Handle error case
    if (analysis.error) {
        return (
            <div className="card analysis-results error">
                <div className="error-state">
                    <AlertTriangle size={48} />
                    <p>Analysis Error</p>
                    <span className="text-muted">{analysis.error}</span>
                    {analysis.raw_response && (
                        <details className="raw-response">
                            <summary>View raw response</summary>
                            <pre>{analysis.raw_response}</pre>
                        </details>
                    )}
                </div>
            </div>
        );
    }

    const toggleSection = (section) => {
        setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
    };

    const {
        visual_summary,
        anatomical_context,
        generated_report,
        layperson_explanation,
        confidence_and_uncertainty,
        recommended_next_steps_for_the_tumor
    } = analysis;

    return (
        <div className="card analysis-results">
            <div className="card-header">
                <h3 className="card-title">
                    <Stethoscope size={20} />
                    AI Analysis Report
                </h3>
                <div className="view-toggle">
                    <button
                        className={`toggle-btn ${viewMode === 'professional' ? 'active' : ''}`}
                        onClick={() => setViewMode('professional')}
                    >
                        <Briefcase size={14} />
                        Professional
                    </button>
                    <button
                        className={`toggle-btn ${viewMode === 'simple' ? 'active' : ''}`}
                        onClick={() => setViewMode('simple')}
                    >
                        <User size={14} />
                        Simple
                    </button>
                </div>
            </div>

            {/* Confidence Badge */}
            {confidence_and_uncertainty && (
                <div className={`confidence-badge ${confidence_and_uncertainty.overall_confidence}`}>
                    <span>Confidence: {confidence_and_uncertainty.overall_confidence}</span>
                    {confidence_and_uncertainty.uncertainty_reasons?.length > 0 && (
                        <span className="uncertainty-note">
                            ({confidence_and_uncertainty.uncertainty_reasons.join(', ')})
                        </span>
                    )}
                </div>
            )}

            {viewMode === 'simple' ? (
                // Layperson View
                <div className="simple-view animate-fade-in">
                    {layperson_explanation?.summary && (
                        <div className="simple-summary">
                            <MessageSquare size={24} className="summary-icon" />
                            <p>{layperson_explanation.summary}</p>
                        </div>
                    )}

                    {recommended_next_steps_for_the_tumor?.length > 0 && (
                        <div className="simple-next-steps">
                            <h4>Recommended Next Steps</h4>
                            <ul>
                                {recommended_next_steps_for_the_tumor.map((step, idx) => (
                                    <li key={idx}>{step}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            ) : (
                // Professional View
                <div className="professional-view animate-fade-in">
                    {/* Tumor Location */}
                    {visual_summary?.tumor_location && (
                        <div className="result-section">
                            <button
                                className="section-header"
                                onClick={() => toggleSection('location')}
                            >
                                <div className="section-title">
                                    <MapPin size={18} />
                                    Tumor Location
                                </div>
                                {expandedSections.location ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </button>
                            {expandedSections.location && (
                                <div className="section-content">
                                    <div className="info-grid">
                                        <div className="info-item">
                                            <span className="info-label">Hemisphere</span>
                                            <span className="info-value">{visual_summary.tumor_location.hemisphere}</span>
                                        </div>
                                        <div className="info-item">
                                            <span className="info-label">Lobe(s)</span>
                                            <span className="info-value">
                                                {Array.isArray(visual_summary.tumor_location.lobe)
                                                    ? visual_summary.tumor_location.lobe.join(', ')
                                                    : visual_summary.tumor_location.lobe}
                                            </span>
                                        </div>
                                        <div className="info-item">
                                            <span className="info-label">Depth</span>
                                            <span className="info-value">{visual_summary.tumor_location.depth}</span>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Internal Appearance */}
                    {visual_summary && (
                        <div className="result-section">
                            <button
                                className="section-header"
                                onClick={() => toggleSection('appearance')}
                            >
                                <div className="section-title">
                                    <Activity size={18} />
                                    Tumor Characteristics
                                </div>
                                {expandedSections.appearance ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </button>
                            {expandedSections.appearance && (
                                <div className="section-content">
                                    <div className="info-grid">
                                        {visual_summary.shape_and_boundaries && (
                                            <div className="info-item">
                                                <span className="info-label">Shape</span>
                                                <span className="info-value">{visual_summary.shape_and_boundaries.shape}</span>
                                            </div>
                                        )}
                                        {visual_summary.internal_appearance && (
                                            <>
                                                <div className="info-item">
                                                    <span className="info-label">Heterogeneity</span>
                                                    <span className="info-value">{visual_summary.internal_appearance.heterogeneity}</span>
                                                </div>
                                                <div className="info-item">
                                                    <span className="info-label">Necrotic/Cystic</span>
                                                    <span className="info-value">
                                                        {visual_summary.internal_appearance.necrotic_or_cystic_appearance ? 'Yes' : 'No'}
                                                    </span>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Anatomical Context */}
                    {anatomical_context && (
                        <div className="result-section">
                            <button
                                className="section-header"
                                onClick={() => toggleSection('anatomy')}
                            >
                                <div className="section-title">
                                    <MapPin size={18} />
                                    Anatomical Context
                                </div>
                                {expandedSections.anatomy ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </button>
                            {expandedSections.anatomy && (
                                <div className="section-content">
                                    <div className="info-grid">
                                        <div className="info-item">
                                            <span className="info-label">Ventricle Proximity</span>
                                            <span className="info-value">{anatomical_context.proximity_to_ventricles}</span>
                                        </div>
                                        <div className="info-item">
                                            <span className="info-label">Cortical Involvement</span>
                                            <span className="info-value">{anatomical_context.cortical_involvement ? 'Yes' : 'No'}</span>
                                        </div>
                                        <div className="info-item">
                                            <span className="info-label">Midline Effect</span>
                                            <span className="info-value">{anatomical_context.midline_effect}</span>
                                        </div>
                                    </div>
                                    {anatomical_context.mass_effect_description && (
                                        <p className="mass-effect-desc">{anatomical_context.mass_effect_description}</p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Radiology Report */}
                    {generated_report && (
                        <div className="result-section">
                            <button
                                className="section-header"
                                onClick={() => toggleSection('report')}
                            >
                                <div className="section-title">
                                    <FileText size={18} />
                                    Radiology Report
                                </div>
                                {expandedSections.report ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </button>
                            {expandedSections.report && (
                                <div className="section-content">
                                    <p className="report-summary">{generated_report.radiology_style_summary}</p>
                                    {generated_report.bullet_findings?.length > 0 && (
                                        <ul className="findings-list">
                                            {generated_report.bullet_findings.map((finding, idx) => (
                                                <li key={idx}>{finding}</li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Next Steps */}
                    {recommended_next_steps_for_the_tumor?.length > 0 && (
                        <div className="result-section">
                            <button
                                className="section-header"
                                onClick={() => toggleSection('nextSteps')}
                            >
                                <div className="section-title">
                                    <AlertTriangle size={18} />
                                    Recommended Next Steps
                                </div>
                                {expandedSections.nextSteps ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </button>
                            {expandedSections.nextSteps && (
                                <div className="section-content">
                                    <ul className="next-steps-list">
                                        {recommended_next_steps_for_the_tumor.map((step, idx) => (
                                            <li key={idx}>{step}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            <div className="disclaimer">
                <AlertTriangle size={14} />
                <span>
                    This AI-generated analysis is for informational purposes only and should not replace
                    professional medical diagnosis. Always consult with qualified healthcare providers.
                </span>
            </div>
        </div>
    );
}
