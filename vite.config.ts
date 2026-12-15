import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function stampServiceWorkerPlugin(): Plugin {
  return {
    name: 'stamp-sw-cache-version',
    closeBundle() {
      const swPath = path.resolve(__dirname, 'dist', 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const buildStamp = `kuhu-pwa-${Date.now().toString(36)}`;
      const source = fs.readFileSync(swPath, 'utf8');
      const stamped = source.replace(
        /const CACHE_NAME\s*=\s*['"][^'"]+['"];/,
        `const CACHE_NAME = '${buildStamp}';`
      );
      fs.writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

export default defineConfig({
  plugins: [react(), stampServiceWorkerPlugin()],
  base: './',
});
