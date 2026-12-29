import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const here = import.meta.dirname;
const pages = readdirSync(here).filter(file => file.endsWith('.html'));

export default defineConfig({
  // Relative, so the build works from any folder or host.
  base: './',
  resolve: {
    // The scoring rules are the bot's own files. These stand in for the two Node modules they use.
    alias: { 'node:url': resolve(here, 'src/kit/node-url.ts'), 'node:crypto': resolve(here, 'src/kit/node-crypto.ts') },
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: Object.fromEntries(pages.map(file => [file.replace('.html', ''), resolve(here, file)])) },
  },
});
