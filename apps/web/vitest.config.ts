import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Tests render components to strings, so JSX must be compiled rather than left for Next.
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node' },
});
