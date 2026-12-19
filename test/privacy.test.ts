import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { isIgnored, parseIgnore, DEFAULT_IGNORE } from '../src/core/ignore.ts';
import { redact } from '../src/core/redact.ts';
import { lapDir, readEvents, readStrikes, readTrace } from '../src/core/store.ts';
import { handleHook, type HookInput } from '../src/hook/hook.ts';
import { tempProject, write } from './helpers.ts';

test('known secret formats become ********, normal text stays', () => {
  const cases: Array<[string, string]> = [
    ['key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123', 'key ********'],
    ['AKIAIOSFODNN7EXAMPLE used', '******** used'],
    ['token ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'token ********'],
    ['Authorization: Bearer abcdefghijklmnopqrstuvwx', 'Authorization: Bearer ********'],
    ['password = hunter22', 'password = ********'],
    ['"api_key": "abcd1234"', '"api_key": "********"'],
    ['DB_PASSWORD=s3cr3t!', 'DB_PASSWORD=********'],
    ['-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----', '********'],
  ];
  for (const [input, expected] of cases) assert.equal(redact(input), expected, input);
  for (const code of [
    'Fix the token parser in src/auth.ts and the password form',
    '  password: string;',
    'const token = getToken();',
    'const password = form.password;',
    'if (secret === undefined) return;',
  ])
    assert.equal(redact(code), code, code);
});

test('.lapidariusignore follows .gitignore rules', () => {
  const rules = parseIgnore(`${DEFAULT_IGNORE}\n/build/out.txt\n**/*.secret\n!.env.example\n`);
  for (const p of ['.env', 'api/.env', '.env.local', 'certs/server.pem', 'secrets/db.json', 'build/out.txt', 'a/b/c.secret']) assert.ok(isIgnored(rules, p), p);
  for (const p of ['.env.example', 'src/env.ts', 'x/build/out.txt', 'secrets.md', 'README.md']) assert.ok(!isIgnored(rules, p), p);
});

function session(root: string) {
  return (event: string, extra: Partial<HookInput> = {}) => handleHook({ hook_event_name: event, session_id: 's', cwd: root, ...extra }, { onStrike: () => {} });
}

test('secrets in the prompt, the AI reply and the edits never reach the disk', () => {
  const root = tempProject();
  const send = session(root);
  const cfg = write(root, 'config.ts', "export const key = 'old';\n");
  send('UserPromptSubmit', { prompt: 'Use the key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123 in config.ts', prompt_id: 'k1' });
  fs.writeFileSync(cfg, "export const key = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123';\n");
  send('PostToolUse', {
    tool_name: 'Edit',
    tool_input: { file_path: cfg, old_string: "key = 'old'", new_string: "key = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123'" },
  });
  send('Stop', { last_assistant_message: 'Done: password=hunter22 set too.' });
  const mem = lapDir(root);
  const onDisk = [fs.readFileSync(path.join(mem, 'strikes.jsonl'), 'utf8'), JSON.stringify(readTrace(mem, 'k1')), JSON.stringify(readEvents(mem, 's'))].join('\n');
  assert.doesNotMatch(onDisk, /sk-ant-api03|hunter22/);
  const [s] = readStrikes(mem);
  assert.match(s.prompt, /Use the key \*\*\*\*\*\*\*\* in config\.ts/);
  assert.equal(s.pieces[0].role, 'hammer');
});

test('files in .lapidariusignore: the change is recorded, the content is ********, no snapshot is kept', () => {
  const root = tempProject();
  write(root, '.lapidariusignore', DEFAULT_IGNORE);
  const send = session(root);
  const env = write(root, '.env', 'A=1\nB=2\n');
  send('UserPromptSubmit', { prompt: 'Add C to .env', prompt_id: 'e1' });
  send('PreToolUse', { tool_name: 'Write', tool_input: { file_path: env, content: 'A=1\nB=2\nC=3\n' } });
  fs.writeFileSync(env, 'A=1\nB=2\nC=3\n');
  send('PostToolUse', { tool_name: 'Write', tool_input: { file_path: env, content: 'A=1\nB=2\nC=3\n' } });
  send('Stop', {});
  const mem = lapDir(root);
  const [s] = readStrikes(mem);
  assert.deepEqual([s.pieces[0].path, s.pieces[0].added, s.pieces[0].removed], ['.env', 3, 0]);
  const lines = Object.values(readTrace(mem, 'e1')?.pieces ?? {}).flat().flatMap(h => h.lines);
  assert.ok(lines.length && lines.every(l => l.slice(1) === '********'));
  const pre = readEvents(mem, 's').find(e => e.t === 'pre');
  assert.ok(pre && pre.t === 'pre' && pre.content === undefined);
  assert.doesNotMatch(JSON.stringify(readEvents(mem, 's')), /C=3/);
});
