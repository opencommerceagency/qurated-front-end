// vite.config.js
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backendUrl = (env.API_BASE_URL || 'http://localhost:3000')
    .replace(/\/+$/, '')
    .replace(/\/api$/, '');
  const apiKey = env.API_KEY || '';
  const merchantId = env.MERCHANT_ID || '';

  const proxyConfig = {
    '/health': {
      target: backendUrl,
      changeOrigin: true,
    },
    '/api': {
      target: backendUrl,
      changeOrigin: true,
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyReq) => {
          if (apiKey) proxyReq.setHeader('x-api-key', apiKey);
          if (merchantId) proxyReq.setHeader('x-merchant-id', merchantId);
        });
      },
    },
  };

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: proxyConfig,
    },
    preview: {
      proxy: proxyConfig,
    },
  };
});
