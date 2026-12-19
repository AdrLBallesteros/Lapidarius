import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { mergeHooks } from '../core/hooks-config.ts';
import { DEFAULT_IGNORE, IGNORE_FILE } from '../core/ignore.ts';
import { writeBlocks, type Block } from '../core/project.ts';
import { lapDir, readConfig, userDir, writeConfig } from '../core/store.ts';
import { skillLapidarius } from './skill.ts';

const binDir = (): string => path.join(userDir(), 'bin');
const fwd = (p: string): string => p.split(path.sep).join('/');
export const hookPath = (): string => fwd(path.join(binDir(), 'hook.cjs'));
export const cliPath = (): string => fwd(path.join(binDir(), 'cli.cjs'));

function writeIfChanged(file: string, content: string | Buffer): void {
  try {
    if (Buffer.compare(fs.readFileSync(file), Buffer.from(content)) === 0) return;
  } catch {
    // does not exist yet
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function onPath(names: string[]): string | undefined {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (dir && fs.existsSync(full)) return full;
    }
  }
  return undefined;
}

/** `claude` for the summarizer: setting → PATH → the binary of the Claude Code extension for VS Code. */
export function resolveClaude(): string | undefined {
  const setting = vscode.workspace.getConfiguration('lapidarius').get<string>('claudePath')?.trim();
  if (setting) return setting;
  const exe = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const found = onPath(exe);
  if (found) return found;
  const ext = vscode.extensions.getExtension('anthropic.claude-code');
  const bin = ext && path.join(ext.extensionPath, 'resources', 'native-binary', exe[0]);
  if (bin && fs.existsSync(bin)) return bin;
  // If the extension is not loaded, look for the newest installed version.
  const extRoot = path.join(os.homedir(), '.vscode', 'extensions');
  const dirs = fs.existsSync(extRoot) ? fs.readdirSync(extRoot).filter(d => d.startsWith('anthropic.claude-code-')) : [];
  dirs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const d of dirs) {
    const candidate = path.join(extRoot, d, 'resources', 'native-binary', exe[0]);
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Prepares the machine: copies the hook and the CLI to ~/.lapidarius/bin (a path
 * that stays stable across extension updates) and stores the `claude` path.
 */
export function prepareMachine(context: vscode.ExtensionContext): void {
  for (const f of ['hook.cjs', 'cli.cjs']) {
    writeIfChanged(path.join(binDir(), f), fs.readFileSync(path.join(context.extensionPath, 'dist', f)));
  }
  const cfg = readConfig();
  const next = { claudePath: resolveClaude() ?? cfg.claudePath };
  if (JSON.stringify(next) !== JSON.stringify(cfg)) writeConfig(next);
}

const settingsPath = (folder: string): string => path.join(folder, '.claude', 'settings.local.json');

function readSettings(folder: string): Record<string, unknown> {
  const file = settingsPath(folder);
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    // Never overwrite a file we do not understand: the user would lose their settings.
    throw new Error(`Could not read ${file}: ${String(err)}`);
  }
}

const sameDir = (a: string, b: string): boolean => {
  const n = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  return n(a) === n(b);
};

/** Arguments of the Lapidarius hook in a folder's settings, or undefined if the folder has none. */
function ourHookArgs(folder: string): unknown[] | undefined {
  let settings: Record<string, unknown>;
  try {
    settings = readSettings(folder);
  } catch {
    return undefined;
  }
  for (const groups of Object.values((settings.hooks as Record<string, Array<{ hooks?: Array<{ args?: unknown }> }>>) ?? {})) {
    for (const g of groups ?? []) {
      for (const h of g.hooks ?? []) {
        const args = Array.isArray(h.args) ? (h.args as unknown[]) : [];
        if (typeof args[0] === 'string' && /[\\/]\.lapidarius[\\/]bin[\\/]hook\.cjs$/.test(args[0])) return args;
      }
    }
  }
  return undefined;
}

/** The memory folder a folder's Lapidarius hooks point to (--memory), if they name one. */
export function linkedMemory(folder: string): string | undefined {
  const args = ourHookArgs(folder) ?? [];
  const i = args.indexOf('--memory');
  return i >= 0 && typeof args[i + 1] === 'string' ? (args[i + 1] as string) : undefined;
}

/**
 * Where the Project memory lives for this window:
 * - a saved workspace (.code-workspace): next to that file;
 * - a single folder: the memory its hooks already point to (so a folder opened alone
 *   still sees its workspace's memory), or <folder>/.lapidarius;
 * - several folders in an unsaved workspace: undefined (the workspace must be saved first).
 */
export function resolveMemory(folders: Block[], workspaceFile: vscode.Uri | undefined): string | undefined {
  if (workspaceFile?.scheme === 'file') return path.join(path.dirname(workspaceFile.fsPath), '.lapidarius');
  if (folders.length !== 1) return undefined;
  const linked = linkedMemory(folders[0].root);
  return linked && fs.existsSync(linked) ? path.resolve(linked) : lapDir(folders[0].root);
}

/** Whether a folder records into this memory. */
export function folderEnabled(folder: string, mem: string): boolean {
  const args = ourHookArgs(folder);
  if (!args) return false;
  const linked = linkedMemory(folder);
  // Hooks from before --memory existed record into <folder>/.lapidarius.
  return sameDir(linked ?? lapDir(folder), mem);
}

/** Workspace folders as Blocks. Duplicate folder names get a number, since names identify Blocks. */
export function foldersAsBlocks(folders: readonly vscode.WorkspaceFolder[]): Block[] {
  const seen = new Map<string, number>();
  return folders.map(f => {
    const n = (seen.get(f.name) ?? 0) + 1;
    seen.set(f.name, n);
    return { name: n === 1 ? f.name : `${f.name} (${n})`, root: f.uri.fsPath };
  });
}

/** Creates the memory folder and records which Blocks it serves. Idempotent. */
export function prepareMemory(mem: string, blocks: Block[]): void {
  fs.mkdirSync(mem, { recursive: true });
  writeIfChanged(
    path.join(mem, '.gitignore'),
    '# Raw events of each session, the /lapidarius signal and this machine\'s folder paths: no need to commit them.\nevents/\nopen\nblocks.json\n',
  );
  writeBlocks(mem, blocks);
  // The Project description used to be called block.md.
  const old = path.join(mem, 'block.md');
  const now = path.join(mem, 'project.md');
  if (fs.existsSync(old) && !fs.existsSync(now)) fs.renameSync(old, now);
}

/** Writes a folder's hooks, skill and .lapidariusignore, all pointing to the Project memory. Idempotent. */
export function enableFolder(folder: string, mem: string): void {
  const memArg = fwd(mem);
  const node = vscode.workspace.getConfiguration('lapidarius').get<string>('nodePath')?.trim() || 'node';
  writeIfChanged(settingsPath(folder), JSON.stringify(mergeHooks(readSettings(folder), node, hookPath(), memArg), null, 2) + '\n');
  const skills = path.join(folder, '.claude', 'skills');
  writeIfChanged(path.join(skills, 'lapidarius', 'SKILL.md'), skillLapidarius(cliPath(), memArg));
  const ignoreFile = path.join(folder, IGNORE_FILE);
  if (!fs.existsSync(ignoreFile)) fs.writeFileSync(ignoreFile, DEFAULT_IGNORE);

  // /magister (v0.1) became /lapidarius. It is removed only if Lapidarius generated it,
  // so a user skill with the same name is never touched.
  const old = path.join(skills, 'magister');
  try {
    const content = fs.readFileSync(path.join(old, 'SKILL.md'), 'utf8');
    if (/^---\r?\nname: magister\r?\n/.test(content) && content.includes(cliPath())) fs.rmSync(old, { recursive: true });
  } catch {
    // does not exist: nothing to migrate
  }
}
