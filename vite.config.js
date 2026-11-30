import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Same-origin proxies so the browser isn't blocked by CORS (OpenAI doesn't send
// CORS headers on its API responses). Requests are forwarded as-is; nothing is logged or stored.
const proxy = (target) => ({
  target,
  changeOrigin: true,
  secure: true,
  configure: (p) =>
    p.on('proxyReq', (req) => {
      req.removeHeader('origin');
      req.removeHeader('referer');
    }),
});
const proxies = {
  '/api/openai': { ...proxy('https://api.openai.com'), rewrite: (p) => p.replace(/^\/api\/openai/, '') },
  '/api/gemini': { ...proxy('https://generativelanguage.googleapis.com'), rewrite: (p) => p.replace(/^\/api\/gemini/, '') },
};

export default defineConfig({
  plugins: [react()],
  server: { proxy: proxies },
  preview: { proxy: proxies },
});
