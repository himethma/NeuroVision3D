const modeButtonClass = (isActive) =>
  `flex cursor-pointer h-full items-center justify-center overflow-hidden rounded px-3 text-xs font-medium transition-colors ${
    isActive
      ? 'bg-white text-primary font-bold shadow-sm border border-slate-200/50'
      : 'text-slate-500 hover:text-slate-900 border border-transparent'
  }`;

const quickStats = [
  {
    label: 'Volume',
    icon: 'square',
    iconClass: 'my-2 p-2 bg-blue-50 text-blue-600 rounded-full',
    value: '14,203',
    unit: 'mm³',
  },
  {
    label: 'Max Diameter',
    icon: 'straighten',
    iconClass: 'my-2 p-2 bg-indigo-50 text-indigo-600 rounded-full',
    value: '32.4',
    unit: 'mm',
  },
  {
    label: 'Internal Structure',
    icon: 'texture',
    iconClass: 'my-2 p-2 bg-purple-50 text-purple-600 rounded-full',
    value: 'Mixed',
    unit: 'Heterogeneous',
  },
  {
    label: 'Tumor Type',
    icon: 'category',
    iconClass: 'my-2 p-2 bg-amber-50 text-amber-600 rounded-full',
    value: 'Glioma',
    unit: 'Likely Classification',
  },
  {
    label: 'Predicted Grade',
    icon: 'warning',
    iconClass: 'my-2 p-2 bg-rose-50 text-rose-600 rounded-full',
    value: 'Grade IV',
    valueClass: 'text-xl font-bold text-rose-600',
    unit: 'High Risk',
  },
  {
    label: 'AI Confidence',
    icon: 'verified',
    iconClass: 'my-2 p-2 bg-emerald-50 text-emerald-600 rounded-full',
    value: '98.4%',
    valueClass: 'text-xl font-bold text-emerald-600',
    unit: 'Accuracy',
  },
];

const nextSteps = [
  'Schedule Neurosurgical Consultation',
  'Arrange Functional MRI',
  'Obtain Oncology Referral',
];

const doctorQuestions = [
  "Can you explain what 'Grade IV' means for my specific situation and treatment options?",
  'Is the location in the frontal lobe accessible for surgery, and what are the risks?',
  'What is the timeline for seeing a specialist and starting treatment?',
  'Are there any activities I should avoid while waiting for treatment?',
  'What are the potential side effects of the recommended surgery?',
];

export default function AiAnalysisPatientPlaceholder({ viewMode, setViewMode }) {
  return (
    <>
      <div className="flex-1 overflow-y-auto p-4 lg:p-6 pb-48 ai-analysis-placeholder-scroll">
        <div className="max-w-[1400px] mx-auto w-full">
          <div className="flex flex-col md:flex-row justify-between items-start mb-8 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="bg-emerald-50 text-emerald-700 text-xs font-bold px-3 py-1 rounded-full border border-emerald-200 uppercase tracking-wider flex items-center gap-1 w-fit">
                  <span className="material-symbols-outlined text-sm">verified_user</span>
                  Patient Friendly View
                </span>
                <span className="text-slate-500 text-xs font-mono bg-white px-2 py-0.5 rounded border border-slate-200">
                  ID: PT-2024-8832
                </span>
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 mb-1">Diagnostic Assessment</h1>
              <p className="text-slate-500 text-sm">
                Simplified summary of your MRI scan results powered by AI.
              </p>
            </div>
            <div className="flex h-9 items-center justify-center rounded-lg bg-slate-100 p-1 border border-slate-200">
              <button
                className={modeButtonClass(viewMode === 'patient')}
                onClick={() => setViewMode('patient')}
                type="button"
              >
                <span className="truncate">Patient Mode</span>
              </button>
              <button
                className={modeButtonClass(viewMode === 'radiologist')}
                onClick={() => setViewMode('radiologist')}
                type="button"
              >
                <span className="truncate">Radiologist Mode</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-8">
            <div className="col-span-12">
              <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">monitoring</span>
                Quick Stats
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                {quickStats.map((stat) => (
                  <div
                    className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center text-center hover:shadow-md transition-shadow"
                    key={stat.label}
                  >
                    <span className="text-xs text-slate-500 uppercase tracking-wide font-medium">
                      {stat.label}
                    </span>
                    <div className={stat.iconClass}>
                      <span className="material-symbols-outlined">{stat.icon}</span>
                    </div>
                    <span className={stat.valueClass || 'text-xl font-bold text-slate-800'}>{stat.value}</span>
                    <span className="text-[10px] text-slate-400">{stat.unit}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="col-span-12 lg:col-span-8 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 px-6 py-4 border-b border-blue-100 flex justify-between items-center">
                  <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary">psychology_alt</span>
                    Scan Summary
                  </h3>
                </div>
                <div className="p-6 md:p-8 space-y-6">
                  <div className="prose prose-slate max-w-none">
                    <p className="text-lg text-slate-800 leading-relaxed font-normal">
                      The MRI scan has identified a specific area of concern in the <strong>left frontal lobe</strong>{' '}
                      of the brain.
                    </p>
                    <p className="text-slate-800 leading-relaxed mt-4 font-normal">
                      Think of the brain like a house with different rooms for different functions. The scan shows a
                      "localized growth" in the front-left room, which helps control movement and speech. This growth
                      is roughly the size of a <strong>walnut (3.2 cm)</strong>.
                    </p>
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-5 mt-6">
                      <h4 className="font-bold text-slate-800 mb-3 flex items-center gap-2">
                        <span className="material-symbols-outlined text-slate-400">help</span>
                        Confidence Levels
                      </h4>
                      <p className="text-sm text-slate-600 mb-3">
                        Our AI system is highly confident in this assessment based on thousands of similar cases.
                      </p>
                      <div className="flex items-center gap-4">
                        <div className="flex-1 h-3 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-500 w-[98.4%] rounded-full" />
                        </div>
                        <span className="text-sm font-bold text-emerald-600">98.4% Certainty</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <h3 className="font-bold text-slate-800 text-lg mb-4 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">analytics</span>
                  Detailed Insights
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Precise Location</p>
                        <p className="text-sm font-bold text-slate-800">Left Hemisphere, Frontal Lobe</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">location_on</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Depth</p>
                        <p className="text-sm font-bold text-slate-800">Subcortical</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">layers</span>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Brain Shift</p>
                        <p className="text-sm font-bold text-slate-800">1.2 mm</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">compare_arrows</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500 font-medium">Surface Area Involvement</p>
                        <p className="text-sm font-bold text-slate-800">3,842 mm²</p>
                      </div>
                      <span className="material-symbols-outlined text-slate-300">grid_on</span>
                    </div>
                  </div>
                  <div className="col-span-1 md:col-span-2 mt-2">
                    <div className="p-3 bg-amber-50 rounded-lg border border-amber-100 flex items-center justify-between">
                      <div>
                        <p className="text-xs text-amber-800 font-medium mb-1">
                          Proximity to Key Structures (Ventricles)
                        </p>
                      </div>
                      <span className="text-sm font-bold text-amber-900">12 mm</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="col-span-12 lg:col-span-4 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-emerald-50/50 flex justify-between items-center">
                  <h3 className="font-bold text-slate-800 text-md flex items-center gap-2">
                    <span className="material-symbols-outlined text-emerald-600">assignment_turned_in</span>
                    Next Steps
                  </h3>
                </div>
                <div className="p-4">
                  <ul className="space-y-3">
                    {nextSteps.map((step) => (
                      <li className="flex items-center gap-3" key={step}>
                        <span className="material-symbols-outlined text-emerald-500 text-lg">check_circle</span>
                        <span className="text-sm text-slate-700 font-medium">{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 h-full">
                <h3 className="font-bold text-slate-800 text-lg mb-4 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">forum</span>
                  Questions for your Doctor
                </h3>
                <div className="space-y-3">
                  {doctorQuestions.map((question, index) => (
                    <div
                      className="p-3 bg-slate-50 rounded-lg border border-slate-100 hover:bg-white hover:shadow-sm transition-all cursor-pointer group"
                      key={question}
                    >
                      <div className="flex items-start gap-3">
                        <span className="flex-none bg-blue-100 text-primary rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-bold mt-0.5">
                          {index + 1}
                        </span>
                        <p className="text-sm text-slate-700">{question}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute bottom-0 left-0 right-0 p-4 pointer-events-none z-40 transition-all duration-300">
        <div className="absolute inset-0 bg-gradient-to-t from-white via-white/95 to-transparent h-[140%] -top-[40%]" />
        <div className="max-w-4xl mx-auto pointer-events-auto relative z-10">
          <div className="flex justify-center gap-2 mb-4 flex-wrap">
            <button className="bg-white hover:bg-slate-50 text-slate-600 text-xs px-3 py-1.5 rounded-full border border-slate-200 shadow-sm transition-colors">
              &quot;What does this mean for me?&quot;
            </button>
            <button className="bg-white hover:bg-slate-50 text-slate-600 text-xs px-3 py-1.5 rounded-full border border-slate-200 shadow-sm transition-colors">
              &quot;Explain the findings in simple words&quot;
            </button>
            <button className="bg-white hover:bg-slate-50 text-slate-600 text-xs px-3 py-1.5 rounded-full border border-slate-200 shadow-sm transition-colors">
              &quot;Is this treatable?&quot;
            </button>
          </div>

          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-primary to-blue-400 rounded-xl blur opacity-20 group-hover:opacity-40 transition duration-500" />
            <div className="relative flex flex-col gap-2 bg-white p-3 rounded-xl border border-slate-200 shadow-xl">
              <div className="flex justify-between items-center mb-1 px-1">
                <div className="flex items-center gap-2">
                  <div className="size-2 bg-green-500 rounded-full animate-pulse" />
                  <span className="text-xs font-medium text-slate-500">NeuroScout Copilot</span>
                  <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 rounded">Patient Assistant</span>
                </div>
                <button className="text-slate-400 hover:text-primary transition-colors" type="button">
                  <span className="material-symbols-outlined text-lg">open_in_full</span>
                </button>
              </div>
              <div className="flex gap-2">
                <div className="flex-1 relative">
                  <input
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-4 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder-slate-400"
                    placeholder="Ask a question about your results..."
                    type="text"
                  />
                </div>
                <button className="bg-primary hover:bg-blue-600 text-white rounded-lg px-4 py-2 text-sm font-bold transition-colors flex items-center gap-2 shadow-lg shadow-blue-500/20 whitespace-nowrap">
                  <span>Analyze</span>
                  <span className="material-symbols-outlined text-sm">send</span>
                </button>
              </div>
            </div>
          </div>

          <div className="text-center mt-2">
            <p className="text-[10px] text-slate-400">
              AI insights are adjunctive. Final diagnosis requires pathological confirmation.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
