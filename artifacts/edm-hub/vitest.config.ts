import path from 'path';
import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts, which insists on PORT/BASE_PATH being set and loads dev-only plugins.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
