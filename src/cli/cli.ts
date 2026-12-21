// Query CLI for the /lapidarius skill. Usage (--memory is the Project's memory folder;
// without it, the nearest .lapidarius folder above the current one is used):
//   node cli.cjs [--memory <dir>] skill <session> [file]  what the skill runs: the session summary or
//                                                        the file's history, and asks VS Code to open the bar
//   node cli.cjs [--memory <dir>] piece <file>   history of the prompts that changed a file
//   node cli.cjs [--memory <dir>] strike <id>    detail of one strike with its diff
//   node cli.cjs [--memory <dir>] latest [n]     the Project's last n strikes
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pieceHistory, projectIndex, sessionSummary, strikeDetail } from '../core/context.ts';
import { indexByPiece } from '../core/model.ts';
import { blockOf, loadProject, pieceId, relToBlock, type Project } from '../core/project.ts';
import { lapDir, readTrace } from '../core/store.ts';
import { TX } from '../core/texts.ts';

function findMemory(start: string): string | undefined {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(lapDir(dir))) return lapDir(dir);
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Resolves the argument to known pieces: the file itself, or a unique path suffix or name. */
export function resolvePiece(arg: string, cwd: string, project: Project): string | string[] {
  const known = [...indexByPiece(project.strikes).keys()];
  const clean = arg.replace(/^@/, '');
  const abs = path.resolve(cwd, clean);
  const block = blockOf(abs, project.blocks);
  const exact = block && pieceId(block.name, relToBlock(abs, block));
  if (exact && known.includes(exact)) return exact;
  const needle = clean.replace(/\\/g, '/').toLowerCase();
  const matches = known.filter(k => k.toLowerCase() === needle || k.toLowerCase().endsWith('/' + needle));
  return matches.length === 1 ? matches[0] : matches.length ? matches : (exact ?? clean);
}

export function run(argv: string[], cwd: string): string {
  const args = [...argv];
  const m = args.indexOf('--memory');
  const memory = m >= 0 ? args.splice(m, 2)[1] : undefined;
  const mem = memory || findMemory(cwd);
  if (!mem || !fs.existsSync(mem)) return TX.noProject;
  const project = loadProject(mem);
  const strikes = project.strikes;
  const [cmd, ...rest] = args;
  const arg = rest.join(' ').trim();
  const history = (file: string) => {
    const piece = resolvePiece(file, cwd, project);
    return Array.isArray(piece) ? piece.map(p => pieceHistory(p, strikes, mem)).join('\n\n') : pieceHistory(piece, strikes, mem);
  };
  switch (cmd) {
    case 'skill': {
      // Signal for the extension: when this file changes it opens the Lapidarius bar.
      // It holds the time so it changes on every call.
      fs.writeFileSync(path.join(mem, 'open'), String(Date.now()));
      const [sessionId = '', ...file] = rest;
      const target = file.join(' ').trim();
      return target ? history(target) : sessionSummary(sessionId.trim(), strikes, mem);
    }
    case 'piece':
      return arg ? history(arg) : TX.usage;
    case 'strike': {
      const s = strikes.find(x => x.id === arg.replace(/^#/, ''));
      return s ? strikeDetail(s, readTrace(mem, s.id), mem) : TX.noStrike(arg);
    }
    case 'latest':
      return projectIndex(strikes, undefined, Number(arg) || 10, project.blocks) || TX.noPiece('*');
  }
  return TX.usage;
}

if (typeof require !== 'undefined' && require.main === module) {
  process.stdout.write(run(process.argv.slice(2), process.cwd()) + '\n');
}
