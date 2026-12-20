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
      // `npm run test:coverage` fails if coverage of the parser, helpers, models or
      // StateManager falls below what the suite reached in December 2026. New code in
      // these places needs tests to keep the numbers up. When tests raise coverage,
      // raise these numbers to match. There's no goal for the UI. Lowered on 2026-12-20
      // when 22 settings were removed: the code behind them stays but no longer runs.
      thresholds: {
        'src/parsers/**': { lines: 73, statements: 70, functions: 81, branches: 55 },
        'src/helpers/**': { lines: 68, statements: 65, functions: 77, branches: 62 },
        'src/models/**': { lines: 100, statements: 100, functions: 100, branches: 100 },
        'src/StateManager.ts': { lines: 80, statements: 78, functions: 77, branches: 80 },
      },
    },
  },
});
