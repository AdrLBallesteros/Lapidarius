import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockClassCounts, classCounts, pieceCountsText, strikeClass, workedPieces } from '../src/core/model.ts';
import type { Kind, Role, Strike } from '../src/core/types.ts';

const strike = (id: string, ts: number, kind: Kind, role: Role): Strike => ({
  id, ts, sessionId: 's', kind, prompt: id, asked: id, did: '', summaryState: 'done',
  pieces: [
    { path: 'p/index.html', role, added: 1, removed: 0, created: false },
    { path: 'p/style.css', role: 'chisel', added: 1, removed: 0, created: false },
  ],
});

const plan = strike('plan', 1, 'blueprint', 'hammer');
const works = [strike('w1', 2, 'work', 'hammer'), strike('w2', 3, 'work', 'hammer')];

test('a Blueprint is a blueprint in every piece it changed', () => {
  assert.equal(strikeClass(plan, 'p/index.html'), 'blueprint');
  assert.equal(strikeClass(plan), 'blueprint');
  assert.equal(strikeClass(works[0], 'p/style.css'), 'chisel');
});

test('piece counts keep Blueprints apart from hammer and chisel', () => {
  const [index] = workedPieces([plan, ...works]).filter(p => p.path === 'p/index.html');
  assert.deepEqual([index.blueprint, index.hammer, index.chisel], [1, 2, 0]);
  assert.equal(pieceCountsText(index), '🗺️1 🔨2');
  // The plan counts once as 🗺️; only the other strikes add their file changes.
  assert.deepEqual(classCounts([plan, ...works]), { blueprint: 1, hammer: 2, chisel: 2, question: 0 });
});

test('a Block counts each prompt once: a Blueprint that changed many files is one 🗺️', () => {
  const side: Strike = { ...strike('w3', 4, 'work', 'chisel'), pieces: [{ path: 'p/style.css', role: 'chisel', added: 1, removed: 0, created: false }] };
  const question: Strike = { ...strike('q', 5, 'question', 'hammer'), pieces: [] };
  const counts = blockClassCounts([plan, ...works, side, question], 'p');
  assert.deepEqual(counts, { blueprint: 1, hammer: 2, chisel: 1, question: 1 });
  // The bar adds up to the number of prompts shown next to it.
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 5);
  // In a subfolder that only got the side change of a prompt, that prompt is a chisel there.
  const nested: Strike = { ...works[0], pieces: [...works[0].pieces, { path: 'p/sub/x.css', role: 'chisel', added: 1, removed: 0, created: false }] };
  assert.deepEqual(blockClassCounts([nested], 'p/sub'), { blueprint: 0, hammer: 0, chisel: 1, question: 0 });
  assert.deepEqual(blockClassCounts([nested], 'p'), { blueprint: 0, hammer: 1, chisel: 0, question: 0 });
});
