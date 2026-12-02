import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// base './' => works on GitHub Pages sub-path, localhost, and any static host.
export default defineConfig({ base: './', plugins: [react()], build: { chunkSizeWarningLimit: 1500 } });
