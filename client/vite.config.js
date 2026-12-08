import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const apiUrl = process.env.VITE_API_URL || viteEnv.VITE_API_URL;
  if (command === 'build' && process.env.VERCEL === '1' && !apiUrl?.trim()) {
    throw new Error('Set VITE_API_URL to the deployed Express backend origin for Vercel builds.');
  }

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5000',
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', (err, _req, res) => {
              if (res && !res.headersSent) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(
                  JSON.stringify({
                    data: null,
                    error: `Backend API unavailable (${err.code || 'starting'}); retrying...`,
                  })
                );
              }
            });
          },
        },
      },
    },
  };
});
