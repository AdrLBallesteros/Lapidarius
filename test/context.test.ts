import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionSummary, strikeBrief, strikeDetail } from '../src/core/context.ts';
import type { Strike } from '../src/core/types.ts';

const base: Strike = {
  id: 'e1', ts: new Date(2026, 11, 19, 18, 42).getTime(), sessionId: 's', kind: 'work', intent: 'fix', mode: 'auto',
  prompt: 'Corrige la suma en src/math.js\npara aceptar números escritos como texto',
  asked: 'Corrige la suma', did: 'Convirtió ambos argumentos con Number().', summaryState: 'done',
  pieces: [{ path: 'src/math.js', role: 'hammer', added: 1, removed: 1, created: false }],
};

test('the copied prompt shows what the panel shows, without the changed files', () => {
  assert.equal(
    strikeBrief(base),
    [
      'Lapidarius · prompt #e1',
      'Hammer · Fix · Sat, Dec 19, 06:42 PM · Mode: auto',
      '',
      'You asked:',
      'Corrige la suma en src/math.js\npara aceptar números escritos como texto',
      '',
      'AI did:',
      'Convirtió ambos argumentos con Number().',
    ].join('\n'),
  );
});

test('a question leaves out the empty sections and the default mode', () => {
  const brief = strikeBrief({ ...base, kind: 'question', intent: undefined, mode: 'default', did: '', pieces: [] });
  assert.equal(brief, 'Lapidarius · prompt #e1\nQuestion · Sat, Dec 19, 06:42 PM\n\nYou asked:\nCorrige la suma en src/math.js\npara aceptar números escritos como texto');
});

test('a plan points to its Markdown file and lists its bullets', () => {
  const plan: Strike = { ...base, kind: 'blueprint', plan: '# P', planFile: 'plans/2026-12-19-p.md', planSteps: ['Crear reset.ts', 'Añadir ruta'] };
  const tail = ['Plan file: D:/work/.lapidarius/plans/2026-12-19-p.md', 'Plan steps:', '- Crear reset.ts', '- Añadir ruta'].join('\n');
  assert.ok(strikeBrief(plan, 'D:\\work\\.lapidarius').includes(`AI did:\nConvirtió ambos argumentos con Number().\n\n${tail}`));
  assert.ok(strikeDetail(plan, undefined, 'D:/work/.lapidarius').includes(tail));
  assert.match(sessionSummary('s', [plan], 'D:/work/.lapidarius'), /Plan file: D:\/work\/\.lapidarius\/plans\/2026-12-19-p\.md/);
  // Without the memory folder there is no path to give, only the bullets.
  assert.doesNotMatch(strikeBrief(plan), /Plan file/);
});
