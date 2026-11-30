import { defineConfig } from 'vite';

// Relative base keeps the build working both at a domain root and under a
// GitHub Pages project subpath such as https://<user>.github.io/Stomplike/.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
