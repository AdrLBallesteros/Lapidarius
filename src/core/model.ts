// Pure functions over strikes, with no Node dependencies: used by the hook, the CLI, the extension and the webview.
import type { Role, Strike } from './types.ts';

/** Merges updates by id (the last line wins) and sorts by date. */
export function mergeStrikes(lines: Strike[]): Strike[] {
  const byId = new Map<string, Strike>();
  for (const s of lines) {
    if (s && typeof s.id === 'string') byId.set(s.id, s);
  }
  return [...byId.values()].sort((a, b) => a.ts - b.ts);
}

/** Strikes per piece, in chronological order. */
export function indexByPiece(strikes: Strike[]): Map<string, Strike[]> {
  const idx = new Map<string, Strike[]>();
  for (const s of strikes) {
    for (const p of s.pieces) {
      let list = idx.get(p.path);
      if (!list) idx.set(p.path, (list = []));
      list.push(s);
    }
  }
  return idx;
}

/** Piece id used everywhere in memory: "<block>/<path>" (Block = workspace folder). */
export const pieceId = (block: string, rel: string): string => `${block}/${rel}`;

/** Splits a piece id into its Block and its path inside the Block. */
export function splitPieceId(id: string): { block: string; path: string } {
  const i = id.indexOf('/');
  return i < 0 ? { block: '', path: id } : { block: id.slice(0, i), path: id.slice(i + 1) };
}

// Blocks are folders at any level: a Block id is a folder prefix of piece ids
// ("Lapidarius", "Lapidarius/src", "Lapidarius/src/core"). The top Blocks are the workspace folders.

/** The folder (Block id) that holds a piece. */
export const blockOfPiece = (id: string): string => id.slice(0, Math.max(0, id.lastIndexOf('/')));

/** The last segment of a Block or piece id: what a tree shows. */
export const blockName = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

/** Whether a piece is inside a Block, directly or in one of its subfolders. */
export const inBlock = (pieceId: string, blockId: string): boolean => pieceId.startsWith(blockId + '/');

/** Direct subfolders of a Block that hold at least one of the pieces. */
export function subBlocks(blockId: string, pieceIds: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const id of pieceIds) {
    if (!inBlock(id, blockId)) continue;
    const rest = id.slice(blockId.length + 1);
    const i = rest.indexOf('/');
    if (i > 0) out.add(`${blockId}/${rest.slice(0, i)}`);
  }
  return [...out];
}

/** Pieces that sit directly in a Block (not in its subfolders). */
export function directPieces(blockId: string, pieceIds: Iterable<string>): string[] {
  return [...pieceIds].filter(id => blockOfPiece(id) === blockId);
}

export function roleIn(strike: Strike, path: string): Role | undefined {
  return strike.pieces.find(p => p.path === path)?.role;
}

/** The previous strike that touched any hammer piece of this one: what a fix fixes. */
export function fixedStrike(strike: Strike, strikes: Strike[]): Strike | undefined {
  if (strike.intent !== 'fix') return undefined;
  const targets = new Set(strike.pieces.filter(p => p.role === 'hammer').map(p => p.path));
  for (let i = strikes.length - 1; i >= 0; i--) {
    const s = strikes[i];
    if (s.ts < strike.ts && s.pieces.some(p => targets.has(p.path))) return s;
  }
  return undefined;
}

export interface PieceStats {
  path: string;
  blueprint: number;
  hammer: number;
  chisel: number;
  last: Strike;
}

/** Pieces from most to least worked. */
export function workedPieces(strikes: Strike[]): PieceStats[] {
  const out: PieceStats[] = [];
  for (const [path, list] of indexByPiece(strikes)) {
    const n = { blueprint: 0, hammer: 0, chisel: 0 };
    for (const s of list) n[strikeClass(s, path) as keyof typeof n]++;
    out.push({ path, ...n, last: list[list.length - 1] });
  }
  // A plan that changed a piece weighs like a hammer.
  const weight = (p: PieceStats) => (p.blueprint + p.hammer) * 3 + p.chisel;
  return out.sort((a, b) => weight(b) - weight(a) || b.last.ts - a.last.ts);
}

export function oneLine(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/** "2 hr. ago", "yesterday"… */
export function timeAgo(ts: number, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });
  const s = Math.round((ts - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(s, 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(ts).toLocaleDateString('en');
}

/** The four visible classes: two strike kinds without file changes and the two roles of a piece. */
export type Klass = 'blueprint' | 'question' | Role;
export const KLASSES: Klass[] = ['blueprint', 'hammer', 'chisel', 'question'];
export const ICON: Record<Klass, string> = { blueprint: '🗺️', hammer: '🔨', chisel: '🪛', question: '❓' };
export const CLASS_LABEL: Record<Klass, string> = { blueprint: 'Blueprint', hammer: 'Hammer', chisel: 'Chisel', question: 'Question' };
export const CLASS_DESCRIPTION: Record<Klass, string> = {
  blueprint: 'Plan mode (/plan) was used',
  hammer: 'The file the prompt targeted: big, direct change',
  chisel: 'Changed as a side effect: small change',
  question: 'Informational prompt: no file changes, no plan',
};

/**
 * Class of a strike: a Blueprint is always a blueprint, also in the pieces it changed.
 * Otherwise, inside a piece, its role there; outside, question by kind, or hammer.
 */
export function strikeClass(strike: Strike, path?: string): Klass {
  if (strike.kind === 'blueprint') return 'blueprint';
  const role = path ? roleIn(strike, path) : undefined;
  if (role) return role;
  return strike.kind === 'work' ? 'hammer' : strike.kind;
}

export const strikeIcon = (strike: Strike, path?: string): string => ICON[strikeClass(strike, path)];

/**
 * Blueprint and question count strikes; hammer and chisel count the file changes of the
 * other strikes (one may have several). A Blueprint's file changes count only as its 🗺️.
 */
export function classCounts(strikes: Strike[]): Record<Klass, number> {
  const out: Record<Klass, number> = { blueprint: 0, hammer: 0, chisel: 0, question: 0 };
  for (const s of strikes) {
    if (s.kind !== 'work') out[s.kind]++;
    else for (const p of s.pieces) out[p.role]++;
  }
  return out;
}

/**
 * One class per prompt inside a Block (a folder at any level): a prompt is a hammer there if it
 * hammered a file of the Block (or changed none of them), else a chisel. The counts add up to
 * the number of prompts, unlike the per-file counts of workedPieces().
 */
export function blockClassCounts(strikes: Strike[], block: string): Record<Klass, number> {
  const out: Record<Klass, number> = { blueprint: 0, hammer: 0, chisel: 0, question: 0 };
  for (const s of strikes) {
    if (s.kind !== 'work') out[s.kind]++;
    else {
      const inside = s.pieces.filter(p => inBlock(p.path, block));
      out[inside.length && inside.every(p => p.role === 'chisel') ? 'chisel' : 'hammer']++;
    }
  }
  return out;
}

/** "🗺️1 🔨3 🪛2 ❓2", leaving out zeros. */
export const countsText = (c: Record<Klass, number>): string =>
  KLASSES.filter(k => c[k])
    .map(k => `${ICON[k]}${c[k]}`)
    .join(' ');

/** A piece's counts, "🗺️1 🔨2", leaving out zeros. */
export const pieceCountsText = (p: Pick<PieceStats, 'blueprint' | 'hammer' | 'chisel'>): string =>
  countsText({ blueprint: p.blueprint, hammer: p.hammer, chisel: p.chisel, question: 0 });
