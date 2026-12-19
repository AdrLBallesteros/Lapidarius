import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countChanges, diffLines, lineOf } from '../src/core/diff.ts';

test('diff of one changed line with context', () => {
  const hunks = diffLines('a\nb\nc\nd\ne\n', 'a\nb\nX\nd\ne\n');
  assert.equal(hunks.length, 1);
  assert.deepEqual(hunks[0], { oldStart: 1, newStart: 1, lines: [' a', ' b', '-c', '+X', ' d', ' e'] });
  assert.deepEqual(countChanges(hunks), { added: 1, removed: 1 });
});

test('distant changes make separate hunks and close ones merge', () => {
  const before = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n');
  const far = before.replace('l1\n', 'L1\n').replace('l18', 'L18');
  assert.equal(diffLines(before, far).length, 2);
  const near = before.replace('l1\n', 'L1\n').replace('l5\n', 'L5\n');
  assert.equal(diffLines(before, near).length, 1);
});

test('new file: everything added; line offset for fragments', () => {
  const created = diffLines('', 'one\ntwo');
  assert.deepEqual(countChanges(created), { added: 2, removed: 0 });
  const frag = diffLines('x', 'y', 40, 40);
  assert.equal(frag[0].oldStart, 40);
  assert.equal(frag[0].newStart, 40);
});

test('CRLF and LF count as equal', () => {
  assert.equal(diffLines('a\r\nb\r\n', 'a\nb\n').length, 0);
});

test('lineOf finds a fragment', () => {
  assert.equal(lineOf('a\nb\nc', 'c'), 3);
  assert.equal(lineOf('a\nb', 'zz'), 1);
});
