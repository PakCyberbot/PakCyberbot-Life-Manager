import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Plain Vite (no electron-vite) — this is a browser/WebView target, not a
// Node main process + preload + renderer triad like apps/desktop. Capacitor
// just needs a normal static build in `dist/` (webDir in capacitor.config.ts).
export default defineConfig({
  plugins: [react()],
  resolve: {
    // The ordinary build needs a WebView from 2023 or later (Promise.withResolvers and others); on
    // an older phone no PDF would open. This one brings what's missing along.
    alias: [
      { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
      { find: /^pdfjs-dist\/build\//, replacement: 'pdfjs-dist/legacy/build/' },
    ],
  },
  server: {
    // Capacitor's live-reload (`cap run android -l`) needs the dev server
    // reachable from the emulator/device, not just localhost.
    host: '0.0.0.0',
  },
});
