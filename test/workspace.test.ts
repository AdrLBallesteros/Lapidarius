import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { run } from '../src/cli/cli.ts';
import { mergeHooks } from '../src/core/hooks-config.ts';
import { blockOf, loadProject, normalizeStrikes, readBlocks, writeBlocks } from '../src/core/project.ts';
import { readStrikes } from '../src/core/store.ts';
import type { Strike } from '../src/core/types.ts';
import { handleHook, type HookInput } from '../src/hook/hook.ts';
import { write } from './helpers.ts';

/** A saved workspace: home/app.code-workspace with its memory at home/.lapidarius, folder A inside home, B elsewhere. */
function workspace() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lapidarius-ws-'));
  const a = path.join(home, 'A');
  const b = fs.mkdtempSync(path.join(os.tmpdir(), 'lapidarius-b-'));
  fs.mkdirSync(a);
  const mem = path.join(home, '.lapidarius');
  fs.mkdirSync(mem);
  process.env.LAPIDARIUS_HOME = path.join(home, '.home');
  delete process.env.CLAUDE_PROJECT_DIR;
  writeBlocks(mem, [
    { name: 'A', root: a },
    { name: 'B', root: b },
  ]);
  const session = (cwd: string, sessionId = 'ses') => (event: string, extra: Partial<HookInput> = {}) =>
    handleHook({ hook_event_name: event, session_id: sessionId, cwd, ...extra }, { memory: mem, onStrike: () => {}, onSession: () => {} });
  return { home, a, b, mem, session };
}

test('blocks.json keeps paths relative to the workspace when it can, and blockOf picks the deepest folder', () => {
  const { a, b, mem } = workspace();
  const stored = JSON.parse(fs.readFileSync(path.join(mem, 'blocks.json'), 'utf8'));
  assert.equal(stored[0].path, 'A');
  assert.deepEqual(readBlocks(mem).map(x => x.root), [a, b]);
  const nested = [{ name: 'outer', root: a }, { name: 'inner', root: path.join(a, 'pkg') }];
  assert.equal(blockOf(path.join(a, 'pkg', 'x.ts'), nested)?.name, 'inner');
  assert.equal(blockOf(path.join(a, 'y.ts'), nested)?.name, 'outer');
  assert.equal(blockOf(path.join(os.tmpdir(), 'elsewhere.ts'), nested), undefined);
});

test('data recorded before Blocks existed belongs to the first Block; ids are <block>/<path>', () => {
  const legacy: Strike = {
    id: 'old', ts: 1, sessionId: 's', kind: 'work', prompt: 'p', asked: 'p', did: '', summaryState: 'done',
    pieces: [{ path: 'src/a.ts', role: 'hammer', added: 1, removed: 0, created: false }],
  };
  const fresh: Strike = { ...legacy, id: 'new', block: 'B', pieces: [{ ...legacy.pieces[0], block: 'B' }] };
  const [o, n] = normalizeStrikes([legacy, fresh], [{ name: 'A', root: '/a' }, { name: 'B', root: '/b' }]);
  assert.equal(o.block, 'A');
  assert.equal(o.pieces[0].path, 'A/src/a.ts');
  assert.equal(n.pieces[0].path, 'B/src/a.ts');
});

test('one memory for the workspace: edits in both folders, files elsewhere ignored, context covers every Block', () => {
  const { a, b, mem, session } = workspace();
  const send = session(a);
  const fa = write(a, 'src/a.ts', 'x\n');
  const fb = write(b, 'lib/b.ts', 'y\n');
  const elsewhere = path.join(os.tmpdir(), `plan-${path.basename(mem)}-${Date.now()}.md`);
  send('UserPromptSubmit', { prompt: 'Cambia @src/a.ts y lib/b.ts', prompt_id: 'w1' });
  fs.writeFileSync(fa, 'X\n');
  send('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: fa, old_string: 'x', new_string: 'X' } });
  fs.writeFileSync(fb, 'Y\n');
  send('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: fb, old_string: 'y', new_string: 'Y' } });
  fs.writeFileSync(elsewhere, '# plan\n');
  send('PostToolUse', { tool_name: 'Write', tool_input: { file_path: elsewhere, content: '# plan\n' } });
  fs.rmSync(elsewhere);
  send('Stop', {});

  const [raw] = readStrikes(mem);
  assert.equal(raw.block, 'A');
  assert.deepEqual(raw.pieces.map(p => [p.block, p.path]), [['A', 'src/a.ts'], ['B', 'lib/b.ts']]);
  assert.deepEqual(loadProject(mem).strikes[0].pieces.map(p => p.path), ['A/src/a.ts', 'B/lib/b.ts']);

  // A session started in B sees the whole workspace.
  const start = JSON.parse(session(b, 'ses-2')('SessionStart') ?? '{}').hookSpecificOutput.additionalContext;
  assert.match(start, /workspace folders \(top-level blocks; every subfolder is a block too\): A → .*; B → /);
  assert.match(start, /A\/src\/a\.ts/);
  const read = JSON.parse(session(b, 'ses-2')('PostToolUse', { tool_name: 'Read', tool_input: { file_path: fa } }) ?? '{}');
  assert.match(read.hookSpecificOutput.additionalContext, /history of A\/src\/a\.ts/);

  // The CLI with --memory finds a file of the other Block, from either folder.
  assert.match(run(['--memory', mem, 'piece', 'b.ts'], a), /history of B\/lib\/b\.ts/);
  assert.match(run(['--memory', mem, 'skill', 'ses', ''], b), /Cambia @src\/a\.ts/);
  assert.ok(fs.existsSync(path.join(mem, 'open')));
});

test('hooks point to the shared memory with --memory and stay idempotent', () => {
  const once = mergeHooks({}, 'node', 'C:/u/.lapidarius/bin/hook.cjs', 'D:/ws/.lapidarius');
  const twice = mergeHooks(once, 'node', 'C:/u/.lapidarius/bin/hook.cjs', 'D:/ws/.lapidarius') as { hooks: Record<string, Array<{ hooks: Array<{ args: string[] }> }>> };
  for (const groups of Object.values(twice.hooks)) {
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].hooks[0].args, ['C:/u/.lapidarius/bin/hook.cjs', '--memory', 'D:/ws/.lapidarius']);
  }
});
