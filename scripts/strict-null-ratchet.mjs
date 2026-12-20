// Moves the code towards TypeScript's strictNullChecks one file at a time.
//
// Turning strictNullChecks on for part of the code doesn't work, because a strict
// file pulls in the files it imports and reports their errors too. So this script
// type-checks all of src with strictNullChecks on, counts the errors in each file
// and compares the counts with strict-null-baseline.json:
//
// - A file with more errors than its baseline fails the check. Fix the new ones.
// - A file with fewer errors also fails, until the baseline records the lower
//   count: run `npm run typecheck:strict-null -- --update` and commit the baseline
//   with the fix, so the count can't creep back up.
//
// Once every file is at 0, strictNullChecks goes into tsconfig.json and this
// script and its baseline are deleted.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = path.join(root, 'scripts', 'strict-null-baseline.json');

function countErrors() {
  const configPath = path.join(root, 'tsconfig.json');
  const { config } = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const program = ts.createProgram(parsed.fileNames, {
    ...parsed.options,
    strictNullChecks: true,
    noEmit: true,
  });

  const counts = {};
  for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
    const file = diagnostic.file
      ? path.relative(root, diagnostic.file.fileName).split(path.sep).join('/')
      : '(no file)';
    counts[file] = (counts[file] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

const counts = countErrors();
const total = Object.values(counts).reduce((sum, n) => sum + n, 0);

if (process.argv.includes('--update')) {
  fs.writeFileSync(baselinePath, JSON.stringify(counts, null, 2) + '\n');
  console.log(`strictNullChecks baseline written: ${total} errors.`);
  process.exit(0);
}

const baseline = fs.existsSync(baselinePath)
  ? JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
  : {};

const more = [];
const fewer = [];
for (const file of new Set([...Object.keys(baseline), ...Object.keys(counts)])) {
  const was = baseline[file] ?? 0;
  const now = counts[file] ?? 0;
  if (now > was) more.push(`  ${file}: ${was} -> ${now}`);
  if (now < was) fewer.push(`  ${file}: ${was} -> ${now}`);
}

if (more.length) {
  console.error('strictNullChecks: these files have more errors than their baseline.');
  console.error('Fix the new errors (see them with `npx tsc --noEmit --strictNullChecks`):');
  console.error(more.join('\n'));
}
if (fewer.length) {
  console.error('strictNullChecks: these files have fewer errors than their baseline. Good!');
  console.error(
    'Record it with `npm run typecheck:strict-null -- --update` and commit the baseline:'
  );
  console.error(fewer.join('\n'));
}
if (more.length || fewer.length) process.exit(1);

console.log(`strictNullChecks: ${total} errors, none new.`);
