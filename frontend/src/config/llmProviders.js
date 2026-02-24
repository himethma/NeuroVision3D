export const LLM_PROVIDERS = [
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    models: [
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
      { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1/',
    requiresApiKey: true,
    models: [
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      { id: 'claude-opus-4-6', name: 'Claude Opus 4.6' },
    ],
  },
  {
    id: 'google_deepmind',
    name: 'Google DeepMind',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresApiKey: true,
    models: [
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
      { id: 'gemini-2.5-pro-preview-05-06', name: 'Gemini 2.5 Pro' },
    ],
  },
  {
    id: 'xai',
    name: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    requiresApiKey: true,
    models: [
      { id: 'grok-2-vision-1212', name: 'Grok 2 Vision' },
      { id: 'grok-vision-beta', name: 'Grok Vision Beta' },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
    models: [
      { id: 'google/gemma-3-27b-it:free', name: 'Gemma 3 27B (Free)' },
      { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash (Free)' },
      { id: 'openai/gpt-4o', name: 'GPT-4o (via OR)' },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    requiresApiKey: false,
    models: [
      { id: 'llava', name: 'LLaVA' },
      { id: 'llava:13b', name: 'LLaVA 13B' },
      { id: 'bakllava', name: 'BakLLaVA' },
    ],
  },
];

export const DEFAULT_LLM_SETTINGS = {
  mode: 'standard',
  provider: 'openai',
  model: 'gpt-4o',
  apiToken: '',
};

export const LOCALSTORAGE_KEY = 'neurovision.llm_settings.v1';
