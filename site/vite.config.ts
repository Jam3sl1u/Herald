import { defineConfig } from 'vite';

export default defineConfig({
  // Relative, so the build works from any folder or host.
  base: './',
  // three.js alone is over the default limit.
  build: { chunkSizeWarningLimit: 900 },
});
