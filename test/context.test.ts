import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strikeBrief } from '../src/core/context.ts';
import type { Strike } from '../src/core/types.ts';

const base: Strike = {
  id: 'e1', ts: new Date(2026, 11, 19, 18, 42).getTime(), sessionId: 's', kind: 'work', intent: 'fix', mode: 'auto',
  prompt: 'Corrige la suma en src/math.js\npara aceptar números escritos como texto',
  asked: 'Corrige la suma', did: 'Convirtió ambos argumentos con Number().', summaryState: 'done',
  pieces: [{ path: 'src/math.js', role: 'hammer', added: 1, removed: 1, created: false }],
};

test('the copied prompt shows what the panel shows plus the changed files', () => {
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
      '',
      'Files changed:',
      '- ⚒️ src/math.js (hammer, +1/-1)',
    ].join('\n'),
  );
});

test('a question leaves out the empty sections and the default mode', () => {
  const brief = strikeBrief({ ...base, kind: 'question', intent: undefined, mode: 'default', did: '', pieces: [] });
  assert.equal(brief, 'Lapidarius · prompt #e1\nQuestion · Sat, Dec 19, 06:42 PM\n\nYou asked:\nCorrige la suma en src/math.js\npara aceptar números escritos como texto');
});
