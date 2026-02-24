import { useState, useEffect, useCallback } from 'react';
import { LLM_PROVIDERS } from '../../config/llmProviders';

export default function LlmSettingsModal({ isOpen, onClose, settings, onApply }) {
  const [draftMode, setDraftMode] = useState(settings.mode);
  const [draftProvider, setDraftProvider] = useState(settings.provider);
  const [draftModel, setDraftModel] = useState(settings.model);
  const [draftToken, setDraftToken] = useState(settings.apiToken);
  const [validationError, setValidationError] = useState(null);

  // Reset draft state when modal opens
  useEffect(() => {
    if (isOpen) {
      setDraftMode(settings.mode);
      setDraftProvider(settings.provider);
      setDraftModel(settings.model);
      setDraftToken(settings.apiToken);
      setValidationError(null);
    }
  }, [isOpen, settings]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const selectedProviderConfig = LLM_PROVIDERS.find((p) => p.id === draftProvider);

  const handleProviderChange = useCallback((newProviderId) => {
    setDraftProvider(newProviderId);
    setValidationError(null);
    const providerConfig = LLM_PROVIDERS.find((p) => p.id === newProviderId);
    if (providerConfig?.models?.length) {
      setDraftModel(providerConfig.models[0].id);
    }
  }, []);

  const handleApply = useCallback(() => {
    if (draftMode === 'custom') {
      if (!draftProvider || !draftModel) {
        setValidationError('Provider and model are required.');
        return;
      }
      const provider = LLM_PROVIDERS.find((p) => p.id === draftProvider);
      if (provider?.requiresApiKey && !draftToken.trim()) {
        setValidationError('API token is required for this provider.');
        return;
      }
    }
    setValidationError(null);
    onApply({
      mode: draftMode,
      provider: draftProvider,
      model: draftModel,
      apiToken: draftToken,
    });
    onClose();
  }, [draftMode, draftProvider, draftModel, draftToken, onApply, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 rounded-lg text-primary">
              <span className="material-symbols-outlined text-xl">psychology</span>
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-lg">AI Model Configuration</h3>
              <p className="text-xs text-slate-500">Select the generative engine for analysis</p>
            </div>
          </div>
          <button
            className="text-slate-400 hover:text-slate-600 transition-colors"
            onClick={onClose}
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Standard card */}
            <label className="cursor-pointer relative group h-full">
              <input
                type="radio"
                name="model_selection"
                className="peer sr-only"
                checked={draftMode === 'standard'}
                onChange={() => {
                  setDraftMode('standard');
                  setValidationError(null);
                }}
              />
              <div className="h-full p-4 rounded-xl border-2 border-slate-200 hover:border-blue-200 bg-white transition-all peer-checked:border-primary peer-checked:bg-blue-50/30 flex flex-col">
                <div className="flex justify-between items-start mb-3">
                  <div className="p-2 bg-blue-100 rounded-lg text-primary">
                    <span className="material-symbols-outlined text-2xl">verified_user</span>
                  </div>
                  <div className="w-5 h-5 rounded-full border-2 border-slate-300 peer-checked:group-[]:border-primary peer-checked:group-[]:bg-primary flex items-center justify-center">
                    <div className="w-2 h-2 rounded-full bg-white opacity-0 peer-checked:group-[]:opacity-100"></div>
                  </div>
                </div>
                <h4 className="font-bold text-slate-900 mb-1">Standard</h4>
                <p className="text-xs text-slate-500 mb-4 flex-1">
                  Uses the server-configured model. No additional setup required.
                </p>
                <div className="mt-auto pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="material-symbols-outlined text-sm text-green-600">check_circle</span>
                    <span>No API key required</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1">
                    <span className="material-symbols-outlined text-sm text-green-600">check_circle</span>
                    <span>Zero data retention</span>
                  </div>
                </div>
              </div>
            </label>

            {/* Custom (BYOK) card */}
            <label className="cursor-pointer relative group h-full">
              <input
                type="radio"
                name="model_selection"
                className="peer sr-only"
                checked={draftMode === 'custom'}
                onChange={() => {
                  setDraftMode('custom');
                  setValidationError(null);
                }}
              />
              <div className="h-full p-4 rounded-xl border-2 border-slate-200 hover:border-blue-200 bg-white transition-all peer-checked:border-primary peer-checked:bg-blue-50/30 flex flex-col">
                <div className="flex justify-between items-start mb-3">
                  <div className="p-2 bg-indigo-100 rounded-lg text-indigo-600">
                    <span className="material-symbols-outlined text-2xl">extension</span>
                  </div>
                  <div className="w-5 h-5 rounded-full border-2 border-slate-300 peer-checked:group-[]:border-primary peer-checked:group-[]:bg-primary flex items-center justify-center">
                    <div className="w-2 h-2 rounded-full bg-white opacity-0 peer-checked:group-[]:opacity-100"></div>
                  </div>
                </div>
                <h4 className="font-bold text-slate-900 mb-1">Custom Model (BYOK)</h4>
                <p className="text-xs text-slate-500 mb-4 flex-1">
                  Connect external providers like OpenAI or Anthropic using your own API credentials.
                </p>
                <div className="mt-auto pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="material-symbols-outlined text-sm text-amber-600">key</span>
                    <span>API Key stored locally</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1">
                    <span className="material-symbols-outlined text-sm text-slate-400">settings</span>
                    <span>Advanced configuration</span>
                  </div>
                </div>
              </div>
            </label>
          </div>

          {/* BYOK expanded section */}
          {draftMode === 'custom' && (
            <div className="mt-6 pt-6 border-t border-slate-100 animate-[slideDown_0.3s_ease-out]">
              <h4 className="font-bold text-slate-800 text-sm mb-4">Provider Settings</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">
                    AI Provider
                  </label>
                  <div className="relative">
                    <select
                      className="block w-full rounded-lg border-slate-300 bg-white py-2.5 px-3 text-sm text-slate-900 shadow-sm focus:border-primary focus:ring-primary"
                      value={draftProvider}
                      onChange={(e) => handleProviderChange(e.target.value)}
                    >
                      {LLM_PROVIDERS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">
                    Model
                  </label>
                  <div className="relative">
                    <select
                      className="block w-full rounded-lg border-slate-300 bg-white py-2.5 px-3 text-sm text-slate-900 shadow-sm focus:border-primary focus:ring-primary"
                      value={draftModel}
                      onChange={(e) => {
                        setDraftModel(e.target.value);
                        setValidationError(null);
                      }}
                    >
                      {selectedProviderConfig?.models?.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">
                    API Token
                  </label>
                  <div className="relative">
                    <input
                      className="block w-full rounded-lg border-slate-300 py-2.5 px-3 text-sm shadow-sm focus:border-primary focus:ring-primary placeholder:text-slate-400 pr-10"
                      type="password"
                      placeholder={selectedProviderConfig?.requiresApiKey ? 'sk-...' : 'Optional for this provider'}
                      value={draftToken}
                      onChange={(e) => {
                        setDraftToken(e.target.value);
                        setValidationError(null);
                      }}
                    />
                    <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400">
                      <span className="material-symbols-outlined text-lg">key</span>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 flex items-center gap-1 mt-1">
                    <span className="material-symbols-outlined text-[12px]">lock</span>
                    Keys are stored locally in your browser and never sent to our servers.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Validation error */}
          {validationError && (
            <div className="mt-4 flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
              <span className="material-symbols-outlined text-red-500 text-sm">error</span>
              <span className="text-red-700 text-xs font-medium">{validationError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3 shrink-0">
          <button
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-200 transition-colors"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-primary hover:bg-blue-600 shadow-lg shadow-blue-500/20 transition-colors"
            onClick={handleApply}
          >
            Apply Changes
          </button>
        </div>
      </div>
    </div>
  );
}
