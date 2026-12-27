// Shared by the settings panel and server. Only Custom takes a URL from the form.
export const providers = {
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  anthropic: { name: 'Anthropic · Claude', base: 'https://api.anthropic.com/v1' },
  gemini: { name: 'Google · Gemini', base: 'https://generativelanguage.googleapis.com/v1beta' },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1' },
  groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1' },
  mistral: { name: 'Mistral', base: 'https://api.mistral.ai/v1' },
  ollama: { name: 'Ollama · local', base: 'http://127.0.0.1:11434/v1', optionalKey: true },
  lmstudio: { name: 'LM Studio · local', base: 'http://127.0.0.1:1234/v1', optionalKey: true },
  custom: { name: 'Custom · OpenAI compatible', optionalKey: true }
};
