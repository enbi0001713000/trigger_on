import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: { exclude: ['@babylonjs/havok'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4096 },
});
