import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mergeStrikes } from './model.ts';
import { redact } from './redact.ts';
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

/** "Add password reset!" → "add-password-reset"; accents are dropped. */
const slug = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '') || 'plan';

/**
 * Saves a strike's plan as Markdown in <mem>/plans/<YYYY-MM-DD>-<slug>.md and returns
 * that path relative to the memory folder. The marker with the strike id keeps the name
 * stable when the same prompt is saved again; another plan with the same day and title gets "-2", "-3"…
 */
export function writePlan(mem: string, strike: Strike): string | undefined {
  if (!strike.plan?.trim()) return undefined;
  const d = new Date(strike.ts);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const heading = /^#\s+(.+)$/m.exec(strike.plan)?.[1].trim();
  const title = heading || strike.asked;
  const marker = `<!-- lapidarius:strike ${strike.id} -->`;
  const base = `${day}-${slug(title)}`;
  let name = `${base}.md`;
  for (let n = 2; ; n++) {
    const existing = readText(path.join(mem, 'plans', name));
    if (existing === undefined || existing.includes(marker)) break;
    name = `${base}-${n}.md`;
  }
  // The hook already redacts what it records; this covers strikes recorded before masking existed.
  const plan = redact(strike.plan.trim());
  const prompt = redact(strike.prompt).split('\n').map(l => `> ${l}`).join('\n');
  // The plan comes first, under its own title when it has one; the prompt and the date close the file.
  const content = `${marker}\n${heading ? '' : `# ${title}\n\n`}${plan}\n\n---\n\n**Asked** · ${d.toLocaleString('en-US')} · session ${strike.sessionId}\n\n${prompt}\n`;
  fs.mkdirSync(path.join(mem, 'plans'), { recursive: true });
  fs.writeFileSync(path.join(mem, 'plans', name), content, 'utf8');
  return `plans/${name}`;
}

/**
 * Saves the plans of strikes recorded before plans were saved as Markdown, and records
 * their file in a new line of each strike. Returns how many were saved. Their bullets
 * stay empty: asking Haiku for every old plan would spend the user's usage without them asking.
 */
export function backfillPlans(mem: string): number {
  let n = 0;
  for (const s of readStrikes(mem)) {
    if (!s.plan?.trim() || s.planFile) continue;
    const planFile = writePlan(mem, s);
    if (!planFile) continue;
    appendStrike(mem, { ...s, planFile });
    n++;
  }
  return n;
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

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
