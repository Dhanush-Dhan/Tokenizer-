# Token Counter

A React (Vite) app that shows token counts for predefined text samples using the **official token counting APIs** of three providers:

| Provider | Endpoint |
|---|---|
| Anthropic | `POST /v1/messages/count_tokens` ([docs](https://docs.anthropic.com/en/docs/build-with-claude/token-counting)) |
| OpenAI | `POST /v1/responses/input_tokens` ([docs](https://platform.openai.com/docs/api-reference/responses/input-tokens)) |
| Google Gemini | `POST /v1beta/models/{model}:countTokens` ([docs](https://ai.google.dev/api/tokens#method:-models.counttokens)) |

## Setup

Requires Node.js 18+.

```bash
npm install
npm run dev      # open the printed http://localhost:5173 URL
```

Production build: `npm run build` (output in `dist/`), preview with `npm run preview`.

## Usage

1. Enter an API key for one or more providers (Anthropic / OpenAI / Gemini). Only providers with a key are used.
2. Click **Verify key & load my models** to fetch the models your key can actually use, then tick the models to compare.
3. Optionally type or paste your own text.
4. Click **Count Tokens**. A comparison table shows every text (yours + samples) against every selected model, with the lowest count highlighted green, the highest red, plus totals.

If a model fails, the exact provider error is listed under the table (e.g. wrong model name, no access, quota).

## CORS / proxy

OpenAI's API doesn't allow direct browser calls (CORS), so OpenAI and Gemini requests go through a built-in Vite proxy (`/api/openai`, `/api/gemini` in `vite.config.js`). It works with `npm run dev` and `npm run preview`. **Restart the dev server after changing `vite.config.js`.** For a static deployment you'd need to host an equivalent proxy.

## Security

- Keys are **never hardcoded**, written to `localStorage`/cookies, or logged. They live in React state (tab memory) only and are cleared when you switch provider or reload.
- Keys are sent only to the selected provider's API over HTTPS, in request headers (not URLs). Requests use `credentials: 'omit'` and `no-referrer`.
- The input is a password field with autocomplete disabled.
- Calls go directly from the browser (no backend). Anthropic requires the `anthropic-dangerous-direct-browser-access` header for this; it's acceptable here because each user supplies their own key. Don't ship a shared key in a browser app.

## Error handling

- Missing key → inline message before any request.
- Invalid/unauthorized key (401/403) → clear banner.
- Rate limit (429), network failure, or other API errors → shown per sample, with the provider's message when available.
- Loading spinners per sample and on the button; inputs are disabled while counting.

## Customizing

- Edit samples in `src/samples.js`.
- Edit models or add providers in `src/providers.js` (each provider is `{ name, models, count(apiKey, model, text) }`).

## Notes

Token counts include provider-specific message framing overhead, so the same text yields different counts across providers/models. Model names change over time; update the lists in `src/providers.js` if one is retired.
