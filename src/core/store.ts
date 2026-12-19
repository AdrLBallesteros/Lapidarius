import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mergeStrikes } from './model.ts';
import type { HookEvent, Strike, Trace } from './types.ts';

/**
 * Default memory folder of a project folder. Memory functions below take the memory
 * folder itself (`mem`): in a multi-folder workspace it lives next to the .code-workspace file.
 */
export const lapDir = (root: string): string => path.join(root, '.lapidarius');
/** Machine data: binaries, config, logs. Never committed. */
export const userDir = (): string => process.env.LAPIDARIUS_HOME || path.join(os.homedir(), '.lapidarius');

const strikesFile = (mem: string) => path.join(mem, 'strikes.jsonl');
const traceFile = (mem: string, id: string) => path.join(mem, 'traces', `${safeName(id)}.json`);
const eventsFile = (mem: string, sessionId: string) => path.join(mem, 'events', `${safeName(sessionId)}.jsonl`);

function safeName(s: string): string {
  return s.replace(/[^\w.-]/g, '_').slice(0, 120);
}

/**
 * Appends one JSON line. appendFileSync opens with O_APPEND (FILE_APPEND_DATA on
 * Windows) and writes the line in a single call, so two sessions writing at the
 * same time do not interleave lines. That is why no lock is needed.
 */
export function appendJsonl(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(value) + '\n', 'utf8');
}

/** Reads a JSONL file, skipping corrupt lines (for example, a cut-off write). */
export function readJsonl<T>(file: string): T[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out: T[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      // corrupt line: skipped
    }
  }
  return out;
}

/** Atomic write: temporary file + rename. */
export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value), 'utf8');
  fs.renameSync(tmp, file);
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

/** Each update of a strike is a new line with the same id; the last one wins. */
export const appendStrike = (mem: string, strike: Strike): void => appendJsonl(strikesFile(mem), strike);
export const readStrikes = (mem: string): Strike[] => mergeStrikes(readJsonl<Strike>(strikesFile(mem)));
export const strikesPath = strikesFile;

export const writeTrace = (mem: string, trace: Trace): void => writeJsonAtomic(traceFile(mem, trace.strikeId), trace);
export const readTrace = (mem: string, id: string): Trace | undefined => readJson<Trace>(traceFile(mem, id));

export const appendEvent = (mem: string, sessionId: string, ev: HookEvent): void => appendJsonl(eventsFile(mem, sessionId), ev);
export const readEvents = (mem: string, sessionId: string): HookEvent[] => readJsonl<HookEvent>(eventsFile(mem, sessionId));

export interface UserConfig {
  claudePath?: string;
}
export const readConfig = (): UserConfig => readJson<UserConfig>(path.join(userDir(), 'config.json')) ?? {};
export const writeConfig = (cfg: UserConfig): void => writeJsonAtomic(path.join(userDir(), 'config.json'), cfg);

/** Machine error log: hooks must never fail loudly. */
export function logError(where: string, err: unknown): void {
  try {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    appendJsonl(path.join(userDir(), 'logs', 'errors.jsonl'), { ts: new Date().toISOString(), where, msg });
  } catch {
    // nowhere to write: nothing else to do
  }
}
