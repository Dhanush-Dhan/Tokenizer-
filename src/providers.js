// Each provider calls its official token counting endpoint directly from the browser.
// Keys are only ever placed in request headers - never in URLs, storage, or logs.

// Header values must be plain ASCII; pasted keys sometimes contain hidden/smart characters.
export const validKey = (k) => /^[\x21-\x7E]+$/.test(k);

// Catch keys pasted/autofilled into the wrong provider's field.
export const keyProblem = (pid, k) => {
  if (!k) return '';
  if (pid === 'openai' && k.startsWith('sk-ant-')) return 'This is an Anthropic key, not an OpenAI key (should start with sk-).';
  if (pid === 'openai' && !k.startsWith('sk-')) return 'OpenAI keys start with "sk-".';
  if (pid === 'anthropic' && !k.startsWith('sk-ant-')) return 'Anthropic keys start with "sk-ant-".';
  if (pid === 'gemini' && !k.startsWith('AIza')) return 'Gemini keys start with "AIza" (get one at aistudio.google.com/apikey).';
  return '';
};

export class ApiError extends Error {
  constructor(message, { status, kind } = {}) {
    super(message);
    this.status = status;
    this.kind = kind; // 'auth' | 'rate' | 'network' | 'request'
  }
}

async function request(url, init) {
  let res;
  try {
    res = await fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (e) {
    // Never include header values (the key) in messages.
    const detail = e?.message ? ` [${String(e.message).slice(0, 120)}]` : '';
    throw new ApiError(
      `Request could not be sent.${detail} If the page was open before the last update, hard-refresh it (Cmd+Shift+R) and restart "npm run dev".`,
      { kind: 'network' },
    );
  }
  let data = null;
  const raw = await res.text().catch(() => '');
  try {
    data = JSON.parse(raw);
  } catch {
    /* non-JSON body */
  }
  if (res.ok && data === null) {
    throw new ApiError(
      'Got a non-API response (likely the dev server was not restarted, so the /api proxy is missing). Stop and re-run "npm run dev".',
      { status: res.status, kind: 'request' },
    );
  }
  if (!res.ok) {
    const apiMsg = data?.error?.message || data?.message;
    if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(apiMsg || '') )) {
      throw new ApiError(`Key rejected (HTTP ${res.status}): ${apiMsg || 'invalid or unauthorized'}`, { status: res.status, kind: 'auth' });
    }
    if (res.status === 429) {
      throw new ApiError(`Rate/quota limit (HTTP 429): ${apiMsg || 'try again shortly'}`, { status: 429, kind: 'rate' });
    }
    throw new ApiError(apiMsg || `Request failed (HTTP ${res.status}).`, { status: res.status, kind: 'request' });
  }
  return data;
}

const anthropicHeaders = (apiKey) => ({
  'content-type': 'application/json',
  'x-api-key': apiKey,
  'anthropic-version': '2023-06-01',
  // Required by Anthropic to allow calls straight from a browser (user supplies their own key).
  'anthropic-dangerous-direct-browser-access': 'true',
});

export const PROVIDERS = {
  anthropic: {
    name: 'Anthropic',
    keyLabel: 'Anthropic API key',
    keyPlaceholder: 'sk-ant-...',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    docsUrl: 'https://docs.anthropic.com/en/docs/build-with-claude/token-counting',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1'],
    async listModels(apiKey) {
      const data = await request('https://api.anthropic.com/v1/models?limit=100', { headers: anthropicHeaders(apiKey) });
      return (data.data || []).map((m) => m.id);
    },
    async count(apiKey, model, text) {
      const data = await request('https://api.anthropic.com/v1/messages/count_tokens', {
        method: 'POST',
        headers: anthropicHeaders(apiKey),
        body: JSON.stringify({ model, messages: [{ role: 'user', content: text }] }),
      });
      return data.input_tokens;
    },
  },
  openai: {
    name: 'OpenAI',
    keyLabel: 'OpenAI API key',
    keyPlaceholder: 'sk-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    docsUrl: 'https://platform.openai.com/docs/api-reference/responses/input-tokens',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'],
    async listModels(apiKey) {
      const data = await request('/api/openai/v1/models', {
        headers: { authorization: `Bearer ${apiKey}` },
      });
      return (data.data || [])
        .map((m) => m.id)
        .filter((id) => /^(gpt-|o\d|chatgpt)/.test(id))
        .filter((id) => !/(audio|realtime|image|tts|transcribe|embedding|moderation|search|instruct|codex|preview|\d{4}-\d{2}-\d{2})/.test(id))
        .sort();
    },
    async count(apiKey, model, text) {
      const data = await request('/api/openai/v1/responses/input_tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, input: text }),
      });
      return data.input_tokens;
    },
  },
  gemini: {
    name: 'Google Gemini',
    keyLabel: 'Gemini API key',
    keyPlaceholder: 'AIza...',
    keyUrl: 'https://aistudio.google.com/apikey',
    docsUrl: 'https://ai.google.dev/api/tokens#method:-models.counttokens',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    async listModels(apiKey) {
      const data = await request('/api/gemini/v1beta/models?pageSize=200', {
        headers: { 'x-goog-api-key': apiKey },
      });
      return (data.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes('countTokens'))
        .map((m) => m.name.replace(/^models\//, ''))
        .filter((id) => id.startsWith('gemini-'))
        .sort();
    },
    async count(apiKey, model, text) {
      const data = await request(
        `/api/gemini/v1beta/models/${encodeURIComponent(model)}:countTokens`,
        {
          method: 'POST',
          // Header (not ?key=) so the key never appears in a URL.
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({ contents: [{ parts: [{ text }] }] }),
        },
      );
      return data.totalTokens;
    },
  },
};
