import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { run } from '../src/cli/cli.ts';
import { lapDir, readStrikes as readMem, readTrace as readTraceMem } from '../src/core/store.ts';
import { handleHook, type HookInput } from '../src/hook/hook.ts';
import { tempProject, write } from './helpers.ts';

// These tests use a single folder without --memory: the memory is <folder>/.lapidarius.
const readStrikes = (root: string) => readMem(lapDir(root));
const readTrace = (root: string, id: string) => readTraceMem(lapDir(root), id);

function session(root: string, sessionId = 'ses-1') {
  const closed: string[] = [];
  const described: string[] = [];
  const send = (event: string, extra: Partial<HookInput> = {}) =>
    handleHook({ hook_event_name: event, session_id: sessionId, cwd: root, ...extra }, { onStrike: (_r, id) => closed.push(id), onSession: m => described.push(m) });
  return { send, closed, described };
}

test('prompt with an @mention: hammer on the mentioned piece, chisel on the rest, new file detected', () => {
  const root = tempProject();
  const { send, closed } = session(root);
  const a = write(root, 'src/a.ts', 'export const a = 1;\n');
  const b = write(root, 'src/b.ts', 'one\ntwo\nthree\n');

  send('UserPromptSubmit', { prompt: 'Modifica @src/a.ts para exportar 2', prompt_id: 'p1', permission_mode: 'default' });
  fs.writeFileSync(a, 'export const a = 2;\n');
  send('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: a, old_string: 'export const a = 1;', new_string: 'export const a = 2;' } });
  fs.writeFileSync(b, 'one\nTWO\nTHREE\nfour\n');
  send('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: b, old_string: 'two\nthree', new_string: 'TWO\nTHREE\nfour' } });
  const c = path.join(root, 'src/c.ts');
  send('PreToolUse', { tool_name: 'Write', tool_input: { file_path: c, content: 'new\n' } });
  fs.writeFileSync(c, 'new\n');
  send('PostToolUse', { tool_name: 'Write', tool_input: { file_path: c, content: 'new\n' } });
  send('Stop', { last_assistant_message: 'He cambiado a, b y creado c.' });

  const [s] = readStrikes(root);
  assert.equal(s.id, 'p1');
  assert.equal(s.kind, 'work');
  assert.equal(s.intent, 'create');
  assert.equal(s.summaryState, 'pending');
  // The user's and the AI's words keep their language until (and after) the summary.
  assert.equal(s.asked, 'Modifica @src/a.ts para exportar 2');
  assert.equal(s.did, 'He cambiado a, b y creado c.');
  assert.deepEqual(
    s.pieces.map(p => [p.path, p.role, p.created]),
    [['src/a.ts', 'hammer', false], ['src/b.ts', 'chisel', false], ['src/c.ts', 'chisel', true]],
  );
  assert.deepEqual(closed, ['p1']);
  assert.ok(readTrace(root, 'p1')?.pieces[`${path.basename(root)}/src/b.ts`].length);
});

test('plan mode: blueprint with the plan text, also when edits follow in the same turn', () => {
  const root = tempProject();
  const { send } = session(root);
  send('UserPromptSubmit', { prompt: 'Plan the login', prompt_id: 'p2', permission_mode: 'plan' });
  send('PostToolUse', { tool_name: 'ExitPlanMode', tool_input: { plan: '1. Create auth.ts' } });
  const auth = path.join(root, 'auth.ts');
  send('PreToolUse', { tool_name: 'Write', tool_input: { file_path: auth, content: 'login\n' } });
  fs.writeFileSync(auth, 'login\n');
  send('PostToolUse', { tool_name: 'Write', tool_input: { file_path: auth, content: 'login\n' } });
  send('Stop', {});
  const [s] = readStrikes(root);
  assert.equal(s.kind, 'blueprint');
  assert.equal(s.plan, '1. Create auth.ts');
  assert.equal(s.mode, 'plan');
  assert.deepEqual(s.pieces.map(p => [p.path, p.role]), [['auth.ts', 'hammer']]);
  assert.ok(s.intent);
});

test('the plan text also comes from the ExitPlanMode response, as Claude Code now sends it', () => {
  const root = tempProject();
  const { send } = session(root);
  send('UserPromptSubmit', { prompt: 'Planifica la paleta', prompt_id: 'p9', permission_mode: 'plan' });
  // The model calls ExitPlanMode with an empty input; the plan arrives in the tool response.
  send('PostToolUse', { tool_name: 'ExitPlanMode', tool_input: {}, tool_response: { plan: '# Paleta Océano\n1. Cambiar colores', isAgent: false, filePath: 'C:/x/plan.md' } });
  send('Stop', {});
  const [s] = readStrikes(root);
  assert.equal(s.plan, '# Paleta Océano\n1. Cambiar colores');
  assert.ok(s.planFile && fs.existsSync(path.join(lapDir(root), s.planFile)));
});

test('the plan is saved as Markdown in plans/<date>-<slug>.md, with a stable name per strike', () => {
  const root = tempProject();
  const { send } = session(root);
  const plan = (id: string, text: string) => {
    send('UserPromptSubmit', { prompt: 'Planifica el reseteo', prompt_id: id, permission_mode: 'plan' });
    send('PostToolUse', { tool_name: 'ExitPlanMode', tool_input: { plan: text } });
    send('Stop', {});
  };
  plan('p1', '# Añadir reseteo de contraseña\n1. Crear reset.ts');
  const [s] = readStrikes(root);
  assert.match(s.planFile ?? '', /^plans\/\d{4}-\d{2}-\d{2}-anadir-reseteo-de-contrasena\.md$/);
  const md = fs.readFileSync(path.join(lapDir(root), s.planFile!), 'utf8');
  assert.match(md, /1\. Crear reset\.ts/);
  assert.match(md, /> Planifica el reseteo/);
  // Another Stop of the same prompt keeps its file; another plan with the same title and day gets "-2".
  send('Stop', {});
  plan('p2', '# Añadir reseteo de contraseña\n1. Revisado');
  const [again, other] = readStrikes(root);
  assert.equal(again.planFile, s.planFile);
  assert.equal(other.planFile, s.planFile!.replace(/\.md$/, '-2.md'));
});

test('/plan prompt is a blueprint; a prompt with no edits and no plan is a question', () => {
  const root = tempProject();
  const { send } = session(root);
  send('UserPromptSubmit', { prompt: '/plan migrate the database', prompt_id: 'p3' });
  send('Stop', {});
  send('UserPromptSubmit', { prompt: '¿Por qué es lento el test?', prompt_id: 'p4' });
  send('Stop', { last_assistant_message: 'Porque espera 2 s.' });
  const [plan, question] = readStrikes(root);
  assert.equal(plan.kind, 'blueprint');
  assert.equal(question.kind, 'question');
  assert.equal(question.intent, undefined);
});

test('IDE context blocks are stripped from the prompt; an empty prompt is not recorded', () => {
  const root = tempProject();
  const { send } = session(root);
  const ide = '<ide_opened_file>The user opened the file d:\\x\\index.html in the IDE.</ide_opened_file>';
  send('UserPromptSubmit', { prompt: `${ide}\n<ide_selection>lines 1-3</ide_selection>\n/lapidarius`, prompt_id: 'p5' });
  send('Stop', {});
  send('UserPromptSubmit', { prompt: ide, prompt_id: 'p6' });
  send('Stop', {});
  const strikes = readStrikes(root);
  assert.deepEqual(strikes.map(s => [s.id, s.prompt, s.kind]), [['p5', '/lapidarius', 'question']]);
});

test('files outside the project are not recorded as pieces', () => {
  const root = tempProject();
  const { send } = session(root);
  const outside = path.join(path.dirname(root), `plan-${path.basename(root)}.md`);
  send('UserPromptSubmit', { prompt: 'Write the plan', prompt_id: 'p7' });
  send('PreToolUse', { tool_name: 'Write', tool_input: { file_path: outside, content: '# Plan\n' } });
  fs.writeFileSync(outside, '# Plan\n');
  send('PostToolUse', { tool_name: 'Write', tool_input: { file_path: outside, content: '# Plan\n' } });
  send('Stop', {});
  fs.rmSync(outside);
  const [s] = readStrikes(root);
  assert.deepEqual(s.pieces, []);
  assert.equal(s.kind, 'question');
});

test('context for Claude: index on session start and timeline when reading a piece', () => {
  const root = tempProject();
  const { send, described } = session(root);
  const a = write(root, 'a.ts', 'x\n');
  send('UserPromptSubmit', { prompt: 'Arregla el bug de a.ts', prompt_id: 'p3' });
  fs.writeFileSync(a, 'y\n');
  send('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: a, old_string: 'x', new_string: 'y' } });
  send('Stop', {});

  const start = JSON.parse(send('SessionStart', { prompt: undefined }) ?? '{}');
  assert.match(start.hookSpecificOutput.additionalContext, /Arregla el bug de a\.ts/);
  assert.match(start.hookSpecificOutput.additionalContext, /what the user asked/);
  // Every session start refreshes the Project description, except a compaction in the middle of one.
  assert.deepEqual(described, [lapDir(root)]);
  send('SessionStart', { source: 'compact' });
  assert.equal(described.length, 1);
  const read = JSON.parse(send('PostToolUse', { tool_name: 'Read', tool_input: { file_path: a } }) ?? '{}');
  assert.equal(read.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(read.hookSpecificOutput.additionalContext, /#p3/);

  // The /lapidarius CLI finds the piece by its name.
  assert.match(run(['piece', 'a.ts'], root), /Arregla el bug/);
  assert.match(run(['strike', 'p3'], root), /-x\n\+y/);
});

test('CLI skill: session summary, file history and signal to open the bar', () => {
  const root = tempProject();
  const a = write(root, 'a.ts', 'x\n');
  const strike = (sessionId: string, id: string, prompt: string, next: string) => {
    const { send } = session(root, sessionId);
    const before = fs.readFileSync(a, 'utf8').trim();
    send('UserPromptSubmit', { prompt, prompt_id: id });
    fs.writeFileSync(a, next + '\n');
    send('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: a, old_string: before, new_string: next } });
    send('Stop', {});
  };
  strike('ses-old', 'v1', 'Prompt from another session', 'y');
  strike('ses-now', 'n1', 'Prompt from this session', 'z');

  const signal = path.join(root, '.lapidarius', 'open');
  const summary = run(['skill', 'ses-now', ''], root);
  assert.match(summary, /Prompt from this session/);
  assert.doesNotMatch(summary, /another session/);
  assert.match(summary, /🔨/);
  assert.ok(fs.existsSync(signal));

  fs.rmSync(signal);
  const history = run(['skill', 'ses-now', 'a.ts'], root);
  assert.match(history, /another session[\s\S]*this session/);
  assert.ok(fs.existsSync(signal));

  // A session with no strikes, or an empty id: notice plus the project's latest strikes.
  for (const id of ['ses-new', '']) {
    const empty = run(['skill', id, ''], root);
    assert.match(empty, /no recorded strikes yet[\s\S]*another session[\s\S]*this session/);
  }
});

test('project without .lapidarius: the hook does nothing', () => {
  const root = tempProject();
  fs.rmSync(path.join(root, '.lapidarius'), { recursive: true });
  const { send } = session(root);
  assert.equal(send('UserPromptSubmit', { prompt: 'hello' }), undefined);
  assert.equal(fs.existsSync(path.join(root, '.lapidarius')), false);
});
