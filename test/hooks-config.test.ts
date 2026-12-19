import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeHooks } from '../src/core/hooks-config.ts';

const HOOK = 'C:/Users/x/.lapidarius/bin/hook.cjs';

test('keeps the user hooks and keys and adds ours', () => {
  const user = {
    permissions: { allow: ['Bash(ls)'] },
    hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo', args: ['hello'] }] }] },
  };
  const out = mergeHooks(user, 'node', HOOK) as { permissions: unknown; hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ args: string[] }> }>> };
  assert.deepEqual(out.permissions, user.permissions);
  assert.equal(out.hooks.PostToolUse.length, 2);
  assert.equal(out.hooks.PostToolUse[0].matcher, 'Bash');
  assert.deepEqual(out.hooks.PostToolUse[1].hooks[0].args, [HOOK]);
  for (const ev of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop']) assert.equal(out.hooks[ev].length, 1);
});

test('is idempotent and updates the hook path without duplicating', () => {
  const once = mergeHooks({}, 'node', HOOK);
  const twice = mergeHooks(once, 'C:/node/node.exe', 'D:\\home\\.lapidarius\\bin\\hook.cjs') as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> };
  for (const groups of Object.values(twice.hooks)) {
    assert.equal(groups.length, 1);
    assert.equal(groups[0].hooks[0].command, 'C:/node/node.exe');
  }
});
