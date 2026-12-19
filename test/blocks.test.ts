import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockName, blockOfPiece, directPieces, inBlock, subBlocks } from '../src/core/model.ts';

const ids = ['App/README.md', 'App/src/index.ts', 'App/src/core/model.ts', 'App/src/core/store.ts', 'App/src/core2/x.ts', 'App/test/a.test.ts', 'Lib/util.js'];

test('every folder is a Block: the folder of a piece and its name', () => {
  assert.equal(blockOfPiece('App/src/core/model.ts'), 'App/src/core');
  assert.equal(blockOfPiece('App/README.md'), 'App');
  assert.equal(blockName('App/src/core'), 'core');
  assert.equal(blockName('App'), 'App');
});

test('inBlock covers subfolders and does not confuse similar names', () => {
  assert.ok(inBlock('App/src/core/model.ts', 'App/src'));
  assert.ok(inBlock('App/src/core/model.ts', 'App/src/core'));
  assert.ok(!inBlock('App/src/core2/x.ts', 'App/src/core'));
  assert.ok(!inBlock('Lib/util.js', 'App'));
});

test('a Block lists its direct subfolders and its direct files', () => {
  assert.deepEqual(subBlocks('App', ids).sort(), ['App/src', 'App/test']);
  assert.deepEqual(subBlocks('App/src', ids).sort(), ['App/src/core', 'App/src/core2']);
  assert.deepEqual(subBlocks('App/src/core', ids), []);
  assert.deepEqual(directPieces('App', ids), ['App/README.md']);
  assert.deepEqual(directPieces('App/src/core', ids), ['App/src/core/model.ts', 'App/src/core/store.ts']);
});
