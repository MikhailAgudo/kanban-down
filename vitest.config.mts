import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));
const fromRoot = (p: string) => path.resolve(root, p);

export default defineConfig({
  resolve: {
    alias: [
      { find: /^src\//, replacement: fromRoot('src') + '/' },
      // `obsidian` ships types only, so tests run against a small stand-in.
      { find: /^obsidian$/, replacement: fromRoot('tests/mocks/obsidian.ts') },
      // These packages `require('obsidian')` themselves, which the alias above can't reach.
      { find: /^obsidian-dataview$/, replacement: fromRoot('tests/mocks/obsidian-dataview.ts') },
      {
        find: /^obsidian-daily-notes-interface$/,
        replacement: fromRoot('tests/mocks/obsidian-daily-notes-interface.ts'),
      },
      // The build bundles this package's ES module, which imports `react` and so
      // gets the alias below. Its CommonJS file would load a second Preact.
      {
        find: /^react-cool-onclickoutside$/,
        replacement: fromRoot('node_modules/react-cool-onclickoutside/dist/index.esm.js'),
      },
      { find: /^react$/, replacement: 'preact/compat' },
      { find: /^react-dom$/, replacement: 'preact/compat' },
    ],
  },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  test: {
    environment: 'happy-dom',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    // Run it through Vite so its `react` import gets the alias.
    server: { deps: { inline: ['react-cool-onclickoutside'] } },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/components/Editor/flatpickr/**', 'src/lang/locale/**'],
      // `npm run test:coverage` fails if coverage of the parser, helpers, models,
      // obsidianInternals or StateManager falls below what the suite reached in
      // December 2026. New code in these places needs tests to keep the numbers up.
      // When tests raise coverage, raise these numbers to match. There's no goal for
      // the UI. Raised again on 2026-12-20 once the code behind the 22 removed
      // settings was deleted. obsidianInternals.ts stays at 100%: each private API
      // has a test with the API present and one with it missing.
      thresholds: {
        'src/parsers/**': { lines: 83, statements: 79, functions: 88, branches: 68 },
        'src/helpers/**': { lines: 89, statements: 88, functions: 94, branches: 82 },
        'src/models/**': { lines: 100, statements: 100, functions: 100, branches: 100 },
        'src/obsidianInternals.ts': { lines: 100, statements: 100, functions: 100, branches: 100 },
        'src/StateManager.ts': { lines: 92, statements: 90, functions: 88, branches: 89 },
      },
    },
  },
});
