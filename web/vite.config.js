import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// URL situs untuk tag Open Graph (gambar pratinjau WA/FB harus alamat lengkap).
// Vercel otomatis mengisi VERCEL_PROJECT_PRODUCTION_URL; bisa ditimpa dengan VITE_SITE_URL.
const site = (process.env.VITE_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '')).replace(/\/$/, '');

export default defineConfig({
  plugins: [react(), { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', site) }],
  build: { chunkSizeWarningLimit: 2000 }
});
