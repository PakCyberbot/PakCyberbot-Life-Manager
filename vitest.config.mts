import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// A single root config covers every workspace package — none of them have a build step (each
// package.json's "main" points straight at src/index.ts, same as the rest of this monorepo), so
// vitest can run their TypeScript directly via esbuild, and npm workspaces' own node_modules
// symlinks already make "@life-manager/*" imports resolve with zero extra alias config, exactly
// like electron-vite's own builds. Most tests need no page and run in plain Node (tests/setup.ts
// gives stores a window to hang window.api on); tests/screens.test.tsx asks for jsdom itself.
export default defineConfig({
  resolve: {
    // Lets a test anywhere under packages/*/src import the shared fakeApi helper as
    // "@test-utils/fakeApi" instead of a long, fragile "../../../../tests/fakeApi" relative path.
    alias: {
      '@test-utils': fileURLToPath(new URL('./tests', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    include: ['packages/*/src/**/*.test.ts', 'tests/**/*.test.{ts,tsx}'],
  },
});
