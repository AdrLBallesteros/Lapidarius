// The Project (a VS Code workspace) and its Blocks (the workspace folders). One
// memory folder (memDir) holds the strikes of every Block; blocks.json says where
// each Block lives on this machine.
import * as path from 'node:path';
import { pieceId } from './model.ts';
import { readJson, readStrikes, writeJsonAtomic } from './store.ts';

export { pieceId, splitPieceId } from './model.ts';
import type { Strike } from './types.ts';

export interface Block {
  name: string;
  root: string; // absolute path of the folder
}

const blocksFile = (mem: string) => path.join(mem, 'blocks.json');
/** The folder that holds the memory folder: the .code-workspace folder, or the only folder. */
const homeOf = (mem: string) => path.dirname(mem);

/** Blocks of the project. Without blocks.json (a single folder), the folder that holds the memory. */
export function readBlocks(mem: string): Block[] {
  const stored = readJson<Array<{ name: string; path: string }>>(blocksFile(mem));
  if (Array.isArray(stored) && stored.length) return stored.map(b => ({ name: b.name, root: path.resolve(homeOf(mem), b.path) }));
  return [{ name: path.basename(homeOf(mem)), root: homeOf(mem) }];
}

/** Stores the Blocks with paths relative to the memory's folder when possible. */
export function writeBlocks(mem: string, blocks: Block[]): void {
  const rel = (root: string) => {
    const r = path.relative(homeOf(mem), root);
    return (r && !path.isAbsolute(r) ? r : r === '' ? '.' : root).split(path.sep).join('/');
  };
  const next = blocks.map(b => ({ name: b.name, path: rel(b.root) }));
  if (JSON.stringify(readJson(blocksFile(mem))) !== JSON.stringify(next)) writeJsonAtomic(blocksFile(mem), next);
}

const norm = (p: string) => {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
};

/** The Block that contains a path (the deepest one, if folders are nested). */
export function blockOf(abs: string, blocks: Block[]): Block | undefined {
  const target = norm(abs);
  let best: Block | undefined;
  for (const b of blocks) {
    const root = norm(b.root);
    if ((target === root || target.startsWith(root + path.sep)) && (!best || root.length > norm(best.root).length)) best = b;
  }
  return best;
}

/** Path of a file relative to its Block, with "/". */
export const relToBlock = (abs: string, block: Block): string => path.relative(block.root, abs).split(path.sep).join('/');

/**
 * Strikes as the views and texts use them: each piece path becomes its id
 * ("<block>/<path>"). Data recorded before Blocks existed belongs to the first Block.
 */
export function normalizeStrikes(strikes: Strike[], blocks: Block[]): Strike[] {
  const home = blocks[0]?.name ?? '';
  return strikes.map(s => ({
    ...s,
    block: s.block ?? home,
    pieces: s.pieces.map(p => ({ ...p, block: p.block ?? home, path: pieceId(p.block ?? home, p.path) })),
  }));
}

export interface Project {
  mem: string;
  blocks: Block[];
  strikes: Strike[]; // normalized
}

export function loadProject(mem: string): Project {
  const blocks = readBlocks(mem);
  return { mem, blocks, strikes: normalizeStrikes(readStrikes(mem), blocks) };
}
