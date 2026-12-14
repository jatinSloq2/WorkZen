import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { server: 'src/server.ts', worker: 'src/jobs/worker.ts' },
  format: ['cjs'],
  target: 'node22',
  clean: true,
  sourcemap: true,
  // The shared package ships TypeScript source, so bundle it in.
  noExternal: ['@work/shared'],
});
