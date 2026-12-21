import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { appendStrike, backfillPlans, lapDir, readJsonl, readStrikes, strikesPath } from '../src/core/store.ts';
import type { Strike } from '../src/core/types.ts';
import { tempProject } from './helpers.ts';

const strike = (id: string, ts: number, asked = 'p'): Strike => ({
  id, ts, sessionId: 's', kind: 'question', prompt: asked, asked, did: '', pieces: [], summaryState: 'pending',
});

test('corrupt lines are skipped and the last version of each strike wins', () => {
  const root = lapDir(tempProject());
  appendStrike(root, strike('a', 2, 'old'));
  fs.appendFileSync(strikesPath(root), '{"id": "broken', 'utf8');
  fs.appendFileSync(strikesPath(root), '\n', 'utf8');
  appendStrike(root, strike('b', 1));
  appendStrike(root, strike('a', 2, 'new'));
  const strikes = readStrikes(root);
  assert.deepEqual(strikes.map(s => s.id), ['b', 'a']);
  assert.equal(strikes[1].asked, 'new');
});

test('several processes writing at once do not interleave lines', () => {
  const root = tempProject();
  const file = path.join(root, '.lapidarius', 'concurrent.jsonl');
  const storeUrl = pathToFileURL(path.resolve('src/core/store.ts')).href;
  const big = 'x'.repeat(6000); // bigger than a typical pipe buffer
  const script = `import { appendJsonl } from ${JSON.stringify(storeUrl)};
    for (let i = 0; i < 100; i++) appendJsonl(${JSON.stringify(file)}, { w: process.argv[1], i, big: ${JSON.stringify(big)} });`;
  const children = Array.from({ length: 4 }, (_, w) =>
    new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script, String(w)], { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      child.stderr.on('data', d => (err += d));
      child.on('exit', code => (code === 0 ? resolve() : reject(new Error(err))));
    }),
  );
  return Promise.all(children).then(() => {
    const raw = fs.readFileSync(file, 'utf8').trim().split('\n');
    assert.equal(raw.length, 400);
    assert.equal(readJsonl(file).length, 400);
  });
});

test('old plans get their Markdown file once, redacted, and the strike records it', () => {
  const mem = lapDir(tempProject());
  appendStrike(mem, { ...strike('old', 1, 'Plan it'), kind: 'blueprint', plan: '# Old plan\ntoken = "abcdefgh1234"' });
  appendStrike(mem, strike('q', 2));
  assert.equal(backfillPlans(mem), 1);
  const [old, q] = readStrikes(mem);
  assert.match(old.planFile ?? '', /^plans\/\d{4}-\d{2}-\d{2}-old-plan\.md$/);
  assert.equal(q.planFile, undefined);
  const md = fs.readFileSync(path.join(mem, old.planFile!), 'utf8');
  assert.match(md, /# Old plan/);
  assert.doesNotMatch(md, /abcdefgh1234/);
  assert.equal(backfillPlans(mem), 0);
});
