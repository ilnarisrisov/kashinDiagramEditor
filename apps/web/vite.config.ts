import { version } from './package.json';
import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __WINDOWS_INSTALLER__: JSON.stringify(mode === 'production' && existsSync('public/downloads/Kashin-x64.msi')
      ? '/downloads/Kashin-x64.msi' : null),
  },
  publicDir: mode === 'production' ? 'public' : false,
  build: mode === 'desktop' ? {
    outDir: 'dist/desktop',
    rollupOptions: {
      output: { entryFileNames: 'editor.js', assetFileNames: 'editor.[ext]' },
    },
  } : {},
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://api:3000',
        changeOrigin: true,
      },
    },
  },
}));
