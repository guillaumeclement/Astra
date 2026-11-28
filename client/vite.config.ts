import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Le moteur et le protocole sont importés directement depuis leurs sources.
      '@moteur': fileURLToPath(new URL('../moteur/src/index.ts', import.meta.url)),
      '@protocole': fileURLToPath(new URL('../serveur/src/protocole.ts', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
});
