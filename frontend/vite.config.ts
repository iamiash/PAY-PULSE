import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    // Allow the sandboxed dev-preview hostnames (development only).
    allowedHosts: true,
    proxy: {
      '/api': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:8000', changeOrigin: true },
      '/static': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:8000', changeOrigin: true },
    },
  },
  preview: { host: '0.0.0.0', port: 3000, allowedHosts: true },
  build: {
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/react-router')) return 'vendor-react';
          if (id.includes('node_modules/axios')) return 'vendor-api';
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          if (id.includes('/src/pages/Admin')) return 'admin-pages';
          if (id.includes('/src/pages/Reports') || id.includes('/src/pages/Analytics') || id.includes('/src/pages/SmartSavings')) return 'insights-pages';
          if (id.includes('/src/pages/Wallet') || id.includes('/src/pages/Subscriptions') || id.includes('/src/pages/Renewals') || id.includes('/src/pages/Categories')) return 'core-pages';
        },
      },
    },
  },
});