## Dashboard LLM Settings Modal + Runtime Provider Selection

### Summary
Implement a dashboard-level LLM settings modal (from the Stitch screen) that is reachable from both dashboard headers, supports `Standard` and `Custom` modes, persists user choices in browser `localStorage`, and applies the chosen config at analysis runtime without changing the existing standard YAML behavior.

### Implementation Plan
1. Add the missing Stitch reference assets for the requested screen into the existing Stitch folder.
   - Download HTML to `/Users/gamitha/Developer/NeuroVision3D/frontend/src/design/stitch/9097235232349747963/6d79c187b93c40b3a7eab24feb26c3cb.ai-model-configuration-modal.html`.
   - Download screenshot to `/Users/gamitha/Developer/NeuroVision3D/frontend/src/design/stitch/9097235232349747963/6d79c187b93c40b3a7eab24feb26c3cb.ai-model-configuration-modal.png`.
   - Update `/Users/gamitha/Developer/NeuroVision3D/frontend/src/design/stitch/9097235232349747963/README.md` with the new screen entry and source URLs.
   - Use `curl -L` commands exactly during implementation.

2. Add a new frontend LLM settings config module with provider and model metadata.
   - Create `/Users/gamitha/Developer/NeuroVision3D/frontend/src/config/llmProviders.js`.
   - Include provider list (exact order): `OpenAI`, `Anthropic`, `Google DeepMind`, `xAI`, `OpenRouter`, `Ollama`.
   - Include per-provider OpenAI-compatible base URL mapping:
     - `openai`: `https://api.openai.com/v1`
     - `anthropic`: `https://api.anthropic.com/v1`
     - `google_deepmind`: `https://generativelanguage.googleapis.com/v1beta/openai`
     - `xai`: `https://api.x.ai/v1`
     - `openrouter`: `https://openrouter.ai/api/v1`
     - `ollama`: `http://localhost:11434/v1`
   - Include curated vision-capable model lists per provider plus support for manual model override (user-selected “List + custom input”).

3. Build a reusable modal component based on the Stitch structure/styles.
   - Create `/Users/gamitha/Developer/NeuroVision3D/frontend/src/components/llm/LlmSettingsModal.jsx`.
   - Reproduce the Stitch sections: title/header, Standard card, Custom card, Provider/Model/API Token fields, Cancel/Apply footer.
   - Show provider/model/token fields only when `Custom` is selected.
   - Add a custom model text input that overrides dropdown selection when non-empty.
   - Validate on Apply:
     - `Standard`: always valid.
     - `Custom`: provider required, effective model required, token required except for `Ollama`.
   - Keep modal close behaviors: Cancel button, close icon, backdrop click, Escape key.

4. Persist settings in frontend session state + localStorage (chosen behavior).
   - Extend `/Users/gamitha/Developer/NeuroVision3D/frontend/src/hooks/useSession.js` with `llmSettings` and `updateLlmSettings`.
   - Store settings under a versioned key (for example `neurovision.llm_settings.v1`) in `localStorage`.
   - On app load, hydrate settings from `localStorage`; fallback to `Standard`.
   - Expose `llmSettings` and updater through `/Users/gamitha/Developer/NeuroVision3D/frontend/src/context/SessionContext.jsx`.

5. Wire modal open triggers into both dashboard headers.
   - In `/Users/gamitha/Developer/NeuroVision3D/frontend/src/pages/MriViewPage.jsx`, add a settings button in the header actions.
   - In `/Users/gamitha/Developer/NeuroVision3D/frontend/src/pages/AiAnalysisPage.jsx`, add the same settings button in the header actions.
   - Manage modal open/close state in `/Users/gamitha/Developer/NeuroVision3D/frontend/src/pages/DashboardShell.jsx` so both pages share one modal instance and one current settings source.

6. Send selected LLM settings when running analysis.
   - Update `/Users/gamitha/Developer/NeuroVision3D/frontend/src/services/api.js`:
     - `runAnalysis(sessionId, llmSettings)` posts JSON body.
   - Update `/Users/gamitha/Developer/NeuroVision3D/frontend/src/hooks/useSession.js`:
     - `startAnalysis()` sends `llm_settings` payload derived from persisted settings.

7. Add backend request schema and runtime config selection.
   - Update `/Users/gamitha/Developer/NeuroVision3D/backend/main.py`:
     - Add Pydantic models for request body:
       - `mode`: `standard | custom`
       - `provider`: optional enum
       - `model`: optional string
       - `api_token`: optional string
     - Accept optional body on `POST /api/analyze/{session_id}`.
     - Build `effective_config` per request using deep copy of YAML config.
     - `standard` mode: unchanged current behavior (YAML + env key).
     - `custom` mode: apply provider base URL + selected model + request token to `effective_config["llm"]`.
     - Reject invalid custom payloads with `400`.
   - Do not persist token to session dict or results JSON.

8. Update LLM caller to honor runtime token/base URL safely.
   - Update `/Users/gamitha/Developer/NeuroVision3D/backend/services/llm_analyzer.py`:
     - Resolve API key as `config llm.api_key` first, then `LLM_API_KEY`.
     - Only add `Authorization` header if key exists.
     - Enforce key required for non-Ollama providers via `requires_api_key` flag in config.

### Public API / Interface Changes
1. `POST /api/analyze/{session_id}` now accepts optional JSON body:
   ```json
   {
     "llm_settings": {
       "mode": "standard",
       "provider": "openai",
       "model": "gpt-4o",
       "api_token": "..."
     }
   }
   ```
2. Frontend `runAnalysis` API client signature changes to `runAnalysis(sessionId, llmSettings)`.
3. Session context shape adds `llmSettings` and `updateLlmSettings`.

### Test Cases and Scenarios
1. UI visibility: settings button appears in both `/dashboard/mri` and `/dashboard/analysis` headers.
2. Modal behavior: opens/closes correctly; Custom fields expand only in Custom mode; Cancel discards draft; Apply persists.
3. Persistence: after reload, chosen mode/provider/model/token restore from `localStorage`.
4. Standard regression: with Standard selected, backend still uses YAML config behavior; existing flow remains unchanged.
5. Custom validation:
   - Missing provider/model returns client-side error.
   - Missing token for non-Ollama returns validation error.
   - Ollama accepts blank token.
6. Runtime request correctness: network payload contains `llm_settings` matching UI selections.
7. Backend validation: unsupported provider/model payload gets HTTP 400.
8. Backend runtime override: custom provider/model routes through custom base URL/model and does not mutate global YAML config object.
9. Build/lint smoke:
   - `frontend`: `npm run lint` and `npm run build`
   - `backend`: import/compile smoke for updated files.

### Assumptions and Defaults
1. “model” in your request is interpreted as “modal”.
2. Provider integrations use OpenAI-compatible chat completions endpoints for all six providers.
3. Model picker uses curated vision-capable defaults plus manual override text input (your selected mode).
4. LLM setting scope is browser-persistent across sessions (your selected mode).
5. API token is intentionally persisted in `localStorage` (your selected mode), despite plain-text storage tradeoff.
6. Standard mode must remain exactly the current YAML-driven path.
