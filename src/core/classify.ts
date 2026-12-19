import type { Intent, PieceChange, Role } from './types.ts';

export interface AggregatedEdit {
  block: string;
  path: string;
  added: number;
  removed: number;
  created: boolean;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Does the prompt mention this piece? The relative path (with or without "@")
 * or the file name as a whole word count, case-insensitively.
 */
export function isMentioned(prompt: string, path: string): boolean {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const candidates = [path, base].filter(Boolean);
  return candidates.some(c => new RegExp(`(^|[^\\w./-])@?${escapeRe(c)}(?![\\w-])`, 'i').test(prompt.replace(/\\/g, '/')));
}

/**
 * Hammer = the pieces the prompt mentions. If it mentions none of the edited
 * ones, the piece with the most changed lines. Chisel = the rest.
 */
export function classifyPieces(prompt: string, edits: AggregatedEdit[]): PieceChange[] {
  if (edits.length === 0) return [];
  const mentioned = new Set(edits.filter(e => isMentioned(prompt, e.path)).map(e => e.path));
  if (mentioned.size === 0) {
    const biggest = edits.reduce((max, e) => (e.added + e.removed > max.added + max.removed ? e : max));
    mentioned.add(biggest.path);
  }
  return edits.map(e => ({ ...e, role: (mentioned.has(e.path) ? 'hammer' : 'chisel') as Role }));
}

// Prompts can be in any language, so the Spanish words stay next to the English ones.
const FIX_RE = /\b(error|errores|bug|bugs|fix|fixes|arregl\w*|corrig\w*|correg\w*|falla\w*|fallo\w*|no funciona\w*|roto|rota|broken|crash\w*|issue)\b/i;

/** Intent without an LLM: fix if the prompt talks about errors, create if it created files, adjust otherwise. */
export function guessIntent(prompt: string, pieces: PieceChange[]): Intent {
  if (FIX_RE.test(prompt)) return 'fix';
  if (pieces.some(p => p.created)) return 'create';
  return 'adjust';
}
