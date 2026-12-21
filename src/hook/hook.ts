// Claude Code hook. Usage: node hook.cjs [--memory <dir>]          (the JSON input arrives on stdin)
//                         node hook.cjs __summarize <memDir> <strikeId>   (internal, background process)
//                         node hook.cjs __describe <memDir>               (internal: Project description)
// --memory is the Project's memory folder (it may be shared by several workspace
// folders). Without it, the memory is <session folder>/.lapidarius.
// Golden rule: never block or break the Claude session. Any error is logged to
// ~/.lapidarius/logs and the process exits with code 0.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pieceContext, projectIndex } from '../core/context.ts';
import { visibleDescription } from '../core/description.ts';
import { diffLines, lineOf } from '../core/diff.ts';
import { isIgnored, readIgnore } from '../core/ignore.ts';
import { blockOf, loadProject, pieceId, readBlocks, relToBlock, type Block } from '../core/project.ts';
import { MASK, redact } from '../core/redact.ts';
import { appendEvent, appendStrike, lapDir, logError, readEvents, writePlan, writeTrace } from '../core/store.ts';
import { buildStrike } from '../core/strike.ts';
import type { HookEvent, Hunk } from '../core/types.ts';
import { descriptionPath, refreshDescription } from './description.ts';
import { launchBackground, summarize } from './summarize.ts';

// A snapshot bigger than this is not kept: the Write is recorded as a full rewrite.
const MAX_SNAPSHOT = 512 * 1024;

export interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  prompt_id?: string;
  cwd?: string;
  permission_mode?: string;
  model?: string;
  prompt?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown; // PostToolUse: what the tool returned
  last_assistant_message?: string;
  source?: string; // SessionStart: startup, resume, clear or compact
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

// The Claude Code extension for VS Code adds IDE context to the prompt (<ide_opened_file>,
// <ide_selection>…). It is not what the user wrote, so it is not stored.
const stripIdeContext = (prompt: string): string => prompt.replace(/<(ide_[a-z_]+)>[\s\S]*?<\/\1>\s*/g, '').trim();

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

const contextOutput = (event: string, text: string): string | undefined =>
  text ? JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }) : undefined;

/** Lines of a file listed in .lapidariusignore: the +/- counts stay, the content does not. */
const maskHunks = (hunks: Hunk[]): Hunk[] => hunks.map(h => ({ ...h, lines: h.lines.map(l => l[0] + MASK) }));

/**
 * Hunks of an edit made by Claude, or undefined if the tool does not change files.
 * Both sides are redacted before diffing, so the diff stays consistent and holds no secrets.
 */
function editHunks(tool: string, input: Record<string, unknown>, absPath: string, mem: string, sessionId: string, block: string, rel: string): { hunks: Hunk[]; created: boolean } | undefined {
  const now = readText(absPath) ?? '';
  const diff = (before: string, after: string, start?: number) => diffLines(redact(before), redact(after), start, start);
  switch (tool) {
    case 'Edit':
      return { hunks: diff(str(input.old_string), str(input.new_string), lineOf(now, str(input.new_string))), created: false };
    case 'MultiEdit': {
      const edits = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [];
      return { hunks: edits.flatMap(e => diff(str(e.old_string), str(e.new_string), lineOf(now, str(e.new_string)))), created: false };
    }
    case 'Write': {
      const pre = readEvents(mem, sessionId)
        .reverse()
        .find((e): e is Extract<HookEvent, { t: 'pre' }> => e.t === 'pre' && e.block === block && e.path === rel);
      // The snapshot was redacted when it was taken.
      return { hunks: diffLines(pre?.content ?? '', redact(str(input.content))), created: pre ? !pre.existed : false };
    }
    case 'NotebookEdit':
      return { hunks: diff('', str(input.new_source)), created: false };
  }
  return undefined;
}

export interface HookOptions {
  /** The Project's memory folder (from --memory). Default: <session folder>/.lapidarius. */
  memory?: string;
  /** Called with every closed strike. By default it launches the summarizer in the background. */
  onStrike?: (mem: string, strikeId: string) => void;
  /** Called when a session starts. By default it refreshes the Project description in the background. */
  onSession?: (mem: string) => void;
}

/** Handles one hook event and returns what to write to stdout (if anything). */
export function handleHook(input: HookInput, opts: HookOptions = {}): string | undefined {
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  if (!root) return undefined;
  const mem = opts.memory || lapDir(root);
  if (!fs.existsSync(mem)) return undefined;
  const blocks = readBlocks(mem);
  const event = input.hook_event_name ?? '';
  const sessionId = input.session_id || 'no-session';
  const ts = Date.now();
  const tool = input.tool_name ?? '';
  const toolInput = input.tool_input ?? {};
  const filePath = str(toolInput.file_path) || str(toolInput.notebook_path);

  /** The Block and path of a file Claude touched, or undefined if it is not a Project file. */
  const locate = (file: string): { block: Block; rel: string; abs: string } | undefined => {
    const abs = path.resolve(input.cwd ?? root, file);
    const inMemory = path.relative(mem, abs);
    if (!inMemory.startsWith('..') && !path.isAbsolute(inMemory)) return undefined;
    // Files outside every Block (for example the plans Claude writes to ~/.claude/plans) are not pieces.
    const block = blockOf(abs, blocks);
    return block && { block, rel: relToBlock(abs, block), abs };
  };
  const ignored = (block: Block, rel: string) => isIgnored(readIgnore(block.root), rel);

  switch (event) {
    case 'SessionStart': {
      // A compaction fires SessionStart in the middle of a session: not a new session.
      // The context below still carries the current description; the new one serves the panel and the next session.
      if (input.source !== 'compact') (opts.onSession ?? (m => launchBackground(__filename, '__describe', m)))(mem);
      const project = loadProject(mem);
      return contextOutput(event, projectIndex(project.strikes, visibleDescription(readText(descriptionPath(mem))), 10, blocks));
    }

    case 'UserPromptSubmit': {
      const prompt = redact(stripIdeContext(input.prompt ?? ''));
      if (prompt) {
        appendEvent(mem, sessionId, {
          t: 'prompt',
          id: input.prompt_id || `${sessionId.slice(0, 8)}-${ts}`,
          ts,
          prompt,
          block: blockOf(root, blocks)?.name,
          mode: input.permission_mode,
          model: input.model,
        });
      }
      return undefined;
    }

    case 'PreToolUse': {
      const at = tool === 'Write' && filePath ? locate(filePath) : undefined;
      if (at) {
        const existed = fs.existsSync(at.abs);
        // Files in .lapidariusignore: only whether the file existed, never its content.
        const content = existed && !ignored(at.block, at.rel) ? readText(at.abs) : undefined;
        appendEvent(mem, sessionId, {
          t: 'pre',
          ts,
          block: at.block.name,
          path: at.rel,
          existed,
          content: content !== undefined && content.length <= MAX_SNAPSHOT ? redact(content) : undefined,
        });
      }
      return undefined;
    }

    case 'PostToolUse': {
      if (tool === 'ExitPlanMode') {
        // Claude Code now calls ExitPlanMode with an empty input and returns the plan in its response.
        const response = input.tool_response && typeof input.tool_response === 'object' ? (input.tool_response as Record<string, unknown>) : {};
        appendEvent(mem, sessionId, { t: 'plan', ts, plan: redact(str(toolInput.plan) || str(response.plan)) });
        return undefined;
      }
      const at = filePath ? locate(filePath) : undefined;
      if (!at) return undefined;
      if (tool === 'Read') return contextOutput(event, pieceContext(pieceId(at.block.name, at.rel), loadProject(mem).strikes));
      const edit = editHunks(tool, toolInput, at.abs, mem, sessionId, at.block.name, at.rel);
      if (edit && edit.hunks.length) {
        const hunks = ignored(at.block, at.rel) ? maskHunks(edit.hunks) : edit.hunks;
        appendEvent(mem, sessionId, { t: 'edit', ts, block: at.block.name, path: at.rel, hunks, created: edit.created });
      }
      return undefined;
    }

    case 'Stop': {
      appendEvent(mem, sessionId, { t: 'stop', ts, last: redact(input.last_assistant_message) });
      const built = buildStrike(readEvents(mem, sessionId), sessionId);
      if (!built) return undefined;
      writeTrace(mem, built.trace);
      try {
        built.strike.planFile = writePlan(mem, built.strike);
      } catch (err) {
        // Without its Markdown file the plan stays in the strike: never lose the strike for it.
        logError('plan', err);
      }
      appendStrike(mem, built.strike);
      (opts.onStrike ?? ((m, id) => launchBackground(__filename, '__summarize', m, id)))(mem, built.strike.id);
      return undefined;
    }
  }
  return undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const [cmd, a, b] = args;
  if (cmd === '__summarize') {
    summarize(a, b);
    return;
  }
  if (cmd === '__describe') {
    refreshDescription(a);
    return;
  }
  // The summarizer's own `claude -p` must not record itself.
  if (process.env.LAPIDARIUS_INTERNAL === '1') return;
  const m = args.indexOf('--memory');
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const out = handleHook(JSON.parse(raw) as HookInput, { memory: m >= 0 ? args[m + 1] : undefined });
  if (out) process.stdout.write(out);
}

// Only as the bundled script (CJS); when tests import it (ESM) there is no `require`.
// No process.exit: it could cut off the stdout write, which can be asynchronous on Windows.
if (typeof require !== 'undefined' && require.main === module) {
  main()
    .catch(err => logError(`hook ${process.argv[2] ?? ''}`, err))
    .finally(() => {
      process.exitCode = 0;
    });
}
