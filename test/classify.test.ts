import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyPieces, guessIntent, isMentioned } from '../src/core/classify.ts';

test('mentions: @path, path, file name; no substrings', () => {
  assert.ok(isMentioned('Change @src/a.ts to validate', 'src/a.ts'));
  assert.ok(isMentioned('cambia src/a.ts', 'src/a.ts'));
  assert.ok(isMentioned('in App.tsx add a button', 'web/App.tsx'));
  assert.ok(isMentioned('look at src\\a.ts', 'src/a.ts'));
  assert.ok(!isMentioned('fix metadata.ts', 'src/data.ts'));
  assert.ok(!isMentioned('fix data.tsx', 'src/data.ts'));
});

test('hammer = mentioned pieces; chisel = the rest', () => {
  const pieces = classifyPieces('Change @src/a.ts', [
    { block: 'b', path: 'src/a.ts', added: 1, removed: 0, created: false },
    { block: 'b', path: 'src/b.ts', added: 50, removed: 10, created: false },
  ]);
  assert.deepEqual(pieces.map(p => p.role), ['hammer', 'chisel']);
});

test('no mentions: hammer = the piece with the most changed lines', () => {
  const pieces = classifyPieces('improve performance', [
    { block: 'b', path: 'a.ts', added: 1, removed: 1, created: false },
    { block: 'b', path: 'b.ts', added: 30, removed: 2, created: false },
    { block: 'b', path: 'c.ts', added: 3, removed: 0, created: false },
  ]);
  assert.deepEqual(pieces.map(p => p.role), ['chisel', 'hammer', 'chisel']);
});

test('guessed intent works for prompts in English and Spanish', () => {
  const created = [{ block: 'b', path: 'x', role: 'hammer' as const, added: 3, removed: 0, created: true }];
  const existing = [{ block: 'b', path: 'x', role: 'hammer' as const, added: 3, removed: 1, created: false }];
  assert.equal(guessIntent('arregla el error del login', existing), 'fix');
  assert.equal(guessIntent('fix the crash', created), 'fix');
  assert.equal(guessIntent('create a module', created), 'create');
  assert.equal(guessIntent('change the color', existing), 'adjust');
});
