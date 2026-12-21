// Compact texts for Claude (hooks), for the /lapidarius skill (CLI) and for "Copy".
import { CLASS_LABEL, ICON, fixedStrike, indexByPiece, oneLine, pieceCountsText, roleIn, strikeClass, strikeIcon, workedPieces } from './model.ts';
import { TX } from './texts.ts';
import type { Block } from './project.ts';
import type { Strike, Trace } from './types.ts';

// Claude Code trims each additionalContext to 10,000 characters.
const MAX_CONTEXT = 9_000;

/** Local date and time, "YYYY-MM-DD HH:MM". */
const stamp = (ts: number): string => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function line(s: Strike, path?: string): string {
  const intent = s.intent ? ` [${s.intent}]` : '';
  const pieces = path ? '' : s.pieces.length ? ` → ${s.pieces.map(p => `${ICON[p.role]}${p.path}`).join(' ')}` : '';
  return `- ${stamp(s.ts)} ${strikeIcon(s, path)}${intent} ${s.asked}${pieces}`;
}

/**
 * Where a strike's plan Markdown file is: inside the memory folder, with "/".
 * Undefined without the memory folder or a saved plan.
 */
const planPath = (s: Strike, mem?: string): string | undefined =>
  s.planFile && mem ? `${mem.split('\\').join('/').replace(/\/$/, '')}/${s.planFile}` : undefined;

/** The plan file and its bullets, one item per line. */
const planLines = (s: Strike, mem?: string): string[] => {
  const file = planPath(s, mem);
  return [...(file ? [`${TX.planFile}: ${file}`] : []), ...(s.planSteps?.length ? [`${TX.planSteps}:`, ...s.planSteps.map(x => `- ${x}`)] : [])];
};

function cap(text: string): string {
  return text.length > MAX_CONTEXT ? text.slice(0, MAX_CONTEXT) + '\n…' : text;
}

const piecesList = (strikes: Strike[]): string[] =>
  workedPieces(strikes)
    .slice(0, 8)
    .map(p => `- ${p.path} (${pieceCountsText(p)})`);

/**
 * Index for SessionStart: the Project description (first 40 lines), its Blocks
 * (workspace folders), the latest strikes and the most worked pieces.
 */
export function projectIndex(strikes: Strike[], description?: string, latest = 10, blocks: Block[] = []): string {
  if (strikes.length === 0 && !description) return '';
  const parts: string[] = [];
  if (description) parts.push(description.split('\n').slice(0, 40).join('\n'));
  if (blocks.length) parts.push(TX.blocksTitle(blocks.map(b => `${b.name} → ${b.root.split('\\').join('/')}`).join('; ')));
  if (strikes.length) {
    parts.push(TX.indexTitle, ...strikes.slice(-latest).map(s => line(s)));
    const top = piecesList(strikes);
    if (top.length) parts.push(TX.indexPieces, ...top);
    parts.push(TX.indexHint);
  }
  return cap(parts.join('\n'));
}

/** Short context when a piece is read: its last 5 strikes. */
export function pieceContext(path: string, strikes: Strike[]): string {
  const list = indexByPiece(strikes).get(path);
  if (!list?.length) return '';
  return cap([TX.pieceTitle(path), ...list.slice(-5).map(s => detailedLine(s, path, strikes))].join('\n'));
}

function detailedLine(s: Strike, path: string, strikes: Strike[], mem?: string): string {
  const piece = s.pieces.find(p => p.path === path);
  const fixed = fixedStrike(s, strikes);
  const out = [`${line(s, path)} (${roleIn(s, path) ?? ''}, +${piece?.added ?? 0}/-${piece?.removed ?? 0}) #${s.id}`];
  if (piece?.summary) out.push(`    ${piece.summary}`);
  else if (s.did) out.push(`    ${TX.did}: ${oneLine(s.did, 160)}`);
  if (fixed) out.push(`    ${TX.fixes} #${fixed.id} (${fixed.asked})`);
  const plan = planPath(s, mem);
  if (plan) out.push(`    ${TX.planFile}: ${plan}`);
  return out.join('\n');
}

/** Full history of a piece for /lapidarius <file>. With the memory folder, plans point to their file. */
export function pieceHistory(path: string, strikes: Strike[], mem?: string): string {
  const list = indexByPiece(strikes).get(path);
  if (!list?.length) return TX.noPiece(path);
  return [TX.pieceTitle(path), ...list.map(s => detailedLine(s, path, strikes, mem))].join('\n');
}

/**
 * Strikes of one Claude Code session, for /lapidarius without arguments. If the
 * session has none (just started, or an empty id), the project's last 10.
 */
export function sessionSummary(sessionId: string, strikes: Strike[], mem?: string): string {
  const list = sessionId ? strikes.filter(s => s.sessionId === sessionId) : [];
  if (!list.length) return [TX.sessionEmpty, projectIndex(strikes, undefined, 10)].filter(Boolean).join('\n');
  const out = [TX.sessionTitle];
  for (const s of list) {
    out.push(`${line(s)} #${s.id}`);
    if (s.did) out.push(`    ${TX.did}: ${oneLine(s.did, 160)}`);
    const fixed = fixedStrike(s, strikes);
    if (fixed) out.push(`    ${TX.fixes} #${fixed.id} (${fixed.asked})`);
    const plan = planPath(s, mem);
    if (plan) out.push(`    ${TX.planFile}: ${plan}`);
  }
  const top = piecesList(list);
  if (top.length) out.push(TX.indexPieces, ...top);
  return cap(out.join('\n'));
}

/** Detail of one strike with its trace, to dig deeper from /lapidarius. */
export function strikeDetail(s: Strike, trace: Trace | undefined, mem?: string, maxDiffLines = 200): string {
  const out = [`#${s.id} · ${stamp(s.ts)} · ${strikeIcon(s)} ${TX.kinds[s.kind]}${s.intent ? ` · ${s.intent}` : ''}`, `${TX.asked}: ${s.prompt}`];
  if (s.did) out.push(`${TX.did}: ${s.did}`);
  out.push(...planLines(s, mem));
  if (s.plan) out.push(`${TX.plan}:\n${oneLine(s.plan, 1500)}`);
  for (const p of s.pieces) out.push(`- ${ICON[p.role]} ${p.path} (${p.role}, +${p.added}/-${p.removed})${p.summary ? ': ' + p.summary : ''}`);
  if (trace) {
    out.push(`${TX.trace}:`);
    let budget = maxDiffLines;
    for (const [path, hunks] of Object.entries(trace.pieces)) {
      if (budget <= 0) break;
      out.push(`--- ${path}`);
      for (const h of hunks) {
        out.push(`@@ -${h.oldStart} +${h.newStart} @@`);
        const lines = h.lines.slice(0, budget);
        out.push(...lines);
        budget -= lines.length;
        if (budget <= 0) {
          out.push('…');
          break;
        }
      }
    }
  }
  return out.join('\n');
}

/**
 * One prompt as the panel shows it: the text that "Copy" puts on the clipboard. The user's and the AI's words keep their language.
 */
export function strikeBrief(s: Strike, mem?: string): string {
  const when = new Date(s.ts).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const head = [CLASS_LABEL[strikeClass(s)], s.intent && s.intent.charAt(0).toUpperCase() + s.intent.slice(1), when, s.mode && s.mode !== 'default' && `Mode: ${s.mode}`];
  const out = [`Lapidarius · prompt #${s.id}`, head.filter(Boolean).join(' · '), '', 'You asked:', s.prompt];
  if (s.did) out.push('', 'AI did:', s.did);
  const plan = planLines(s, mem);
  if (plan.length) out.push('', ...plan);
  return out.join('\n');
}
