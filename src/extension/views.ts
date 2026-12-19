import * as path from 'node:path';
import * as vscode from 'vscode';
import { CLASS_LABEL, ICON, KLASSES, blockName, classCounts, countsText, directPieces, fixedStrike, inBlock, roleIn, strikeClass, subBlocks, timeAgo, workedPieces, type Klass } from '../core/model.ts';
import type { Strike } from '../core/types.ts';
import type { Workshop } from './workshop.ts';

/** Classes shown in the trees (the "Filter by type" command). */
export const filter = new Set<Klass>(KLASSES);

const visible = (s: Strike, piece?: string): boolean =>
  piece ? filter.has(strikeClass(s, piece)) : filter.has(strikeClass(s)) || s.pieces.some(p => filter.has(p.role));

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const hhmm = (ts: number): string => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const year = d.getFullYear() === today.getFullYear() ? undefined : 'numeric';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year });
}

const prompts = (n: number): string => `${n} prompt${n === 1 ? '' : 's'}`;

function iconPath(extUri: vscode.Uri, klass: Klass): vscode.Uri {
  return vscode.Uri.joinPath(extUri, 'media', 'icons', `${klass}.svg`);
}

/** Tooltip with what the user asked (the main point) and what the AI did (secondary). */
export function strikeTooltip(s: Strike, strikes: Strike[]): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  const klass = strikeClass(s);
  md.appendMarkdown(`**${ICON[klass]} ${CLASS_LABEL[klass]}${s.intent ? ` · ${capitalize(s.intent)}` : ''}** · ${new Date(s.ts).toLocaleString('en-US')}\n\n`);
  md.appendMarkdown('**You asked:** ').appendText(s.asked).appendMarkdown('\n\n');
  if (s.did) md.appendMarkdown('*AI did:* ').appendText(s.did).appendMarkdown('\n\n');
  for (const p of s.pieces) md.appendMarkdown(`${ICON[p.role]} `).appendText(`${p.path} (+${p.added}/-${p.removed})`).appendMarkdown('  \n');
  const fixed = fixedStrike(s, strikes);
  if (fixed) md.appendMarkdown('\n↩ Fixes: ').appendText(fixed.asked);
  if (s.summaryState === 'pending') md.appendMarkdown('\n\n_Summary pending_');
  return md;
}

interface SessionGroup {
  id: string;
  strikes: Strike[]; // chronological
}

type Node =
  | { k: 'day'; key: string; sessions: SessionGroup[]; newest: boolean }
  | { k: 'session'; session: SessionGroup }
  | { k: 'block'; id: string } // a folder at any level: "<workspace folder>/<path>"
  | { k: 'piece'; path: string }
  | { k: 'strike'; strike: Strike; piece?: string; withTime?: boolean };

abstract class Tree implements vscode.TreeDataProvider<Node> {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  protected readonly workshop: Workshop;
  protected readonly extUri: vscode.Uri;
  constructor(workshop: Workshop, extUri: vscode.Uri) {
    this.workshop = workshop;
    this.extUri = extUri;
    workshop.onDidChange(() => this.emitter.fire());
  }
  refresh(): void {
    this.emitter.fire();
  }
  abstract getChildren(n?: Node): Node[];
  abstract getTreeItem(n: Node): vscode.TreeItem;

  protected strikeItem(s: Strike, piece?: string, withTime = false): vscode.TreeItem {
    const item = new vscode.TreeItem(withTime ? `${hhmm(s.ts)}  ${s.asked}` : s.asked, vscode.TreeItemCollapsibleState.None);
    if (piece) {
      const p = s.pieces.find(x => x.path === piece);
      item.description = [timeAgo(s.ts), s.intent && capitalize(s.intent), p && `+${p.added}/-${p.removed}`].filter(Boolean).join(' · ');
    } else {
      const main = s.pieces.find(p => p.role === 'hammer') ?? s.pieces[0];
      const more = s.pieces.length > 1 ? ` +${s.pieces.length - 1} more` : '';
      item.description = main ? `${path.posix.basename(main.path)} +${main.added}/-${main.removed}${more}` : '';
    }
    item.iconPath = iconPath(this.extUri, strikeClass(s, piece));
    item.contextValue = 'strike'; // enables "Copy prompt for AI"
    item.tooltip = strikeTooltip(s, this.workshop.strikes);
    item.command = { command: 'lapidarius.openTimeline', title: '', arguments: [{ view: 'strike', id: s.id }] };
    return item;
  }
}

/**
 * Workshop: folders (Blocks, nested like the explorer) → files (Pieces) → the prompts that
 * changed each file. Only folders and files with history appear. Inside a folder, subfolders
 * come first, then files, each from the most recently changed.
 */
export class WorkshopTree extends Tree {
  /** Pieces with strikes that pass the filter, with their stats. */
  private stats() {
    return workedPieces(this.workshop.strikes).filter(r => (this.workshop.byPiece.get(r.path) ?? []).some(s => visible(s, r.path)));
  }

  /** Totals of every piece inside a Block (subfolders included). */
  private blockStats(id: string) {
    const pieces = this.stats().filter(p => inBlock(p.path, id));
    return {
      hammer: pieces.reduce((t, p) => t + p.hammer, 0),
      chisel: pieces.reduce((t, p) => t + p.chisel, 0),
      last: Math.max(0, ...pieces.map(p => p.last.ts)),
      files: pieces.length,
    };
  }

  getChildren(n?: Node): Node[] {
    if (!n) return this.workshop.blocks.filter(b => this.blockStats(b.name).files > 0).map((b): Node => ({ k: 'block', id: b.name }));
    if (n.k === 'block') {
      const stats = this.stats();
      const ids = stats.map(p => p.path);
      const last = new Map(stats.map(p => [p.path, p.last.ts]));
      const folders = subBlocks(n.id, ids)
        .map(id => ({ id, ts: this.blockStats(id).last }))
        .sort((a, b) => b.ts - a.ts)
        .map((b): Node => ({ k: 'block', id: b.id }));
      const files = directPieces(n.id, ids)
        .sort((a, b) => (last.get(b) ?? 0) - (last.get(a) ?? 0))
        .map((id): Node => ({ k: 'piece', path: id }));
      return [...folders, ...files];
    }
    if (n.k === 'piece') {
      return (this.workshop.byPiece.get(n.path) ?? []).filter(s => visible(s, n.path)).reverse().map(strike => ({ k: 'strike', strike, piece: n.path }));
    }
    return [];
  }

  getTreeItem(n: Node): vscode.TreeItem {
    switch (n.k) {
      case 'block': {
        const root = this.workshop.blocks.find(b => b.name === n.id);
        const single = !!root && this.getChildren().length === 1;
        const item = new vscode.TreeItem(this.workshop.uri(n.id), single ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `block:${n.id}`;
        item.label = blockName(n.id);
        const st = this.blockStats(n.id);
        item.description = [[st.hammer && `${ICON.hammer}${st.hammer}`, st.chisel && `${ICON.chisel}${st.chisel}`].filter(Boolean).join(' '), st.last && timeAgo(st.last)]
          .filter(Boolean)
          .join(' · ');
        // The theme's folder icon (resourceUri lets file icon themes pick it).
        item.iconPath = root ? new vscode.ThemeIcon('root-folder') : vscode.ThemeIcon.Folder;
        item.tooltip = `${root?.root ?? n.id} · ${st.files} file${st.files === 1 ? '' : 's'} with history`;
        item.command = { command: 'lapidarius.openTimeline', title: '', arguments: [{ view: 'block', name: n.id }] };
        return item;
      }
      case 'piece': {
        const stats = workedPieces(this.workshop.byPiece.get(n.path) ?? []).find(r => r.path === n.path);
        const item = new vscode.TreeItem(this.workshop.uri(n.path), vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `piece:${n.path}`;
        item.label = blockName(n.path);
        const counts = stats ? [stats.hammer && `${ICON.hammer}${stats.hammer}`, stats.chisel && `${ICON.chisel}${stats.chisel}`].filter(Boolean).join(' ') : '';
        item.description = [counts, stats && timeAgo(stats.last.ts)].filter(Boolean).join(' · ');
        item.iconPath = vscode.ThemeIcon.File;
        item.tooltip = n.path;
        item.contextValue = 'piece';
        item.command = { command: 'lapidarius.openTimeline', title: '', arguments: [{ view: 'piece', path: n.path }] };
        return item;
      }
      case 'strike':
        return this.strikeItem(n.strike, n.piece, n.withTime);
      default:
        return new vscode.TreeItem('');
    }
  }
}

/** Sessions: Day → Session → Strikes. Days and sessions newest first, strikes in chronological order. */
export class SessionsTree extends Tree {
  getChildren(n?: Node): Node[] {
    if (!n) {
      const bySession = new Map<string, SessionGroup>();
      for (const s of this.workshop.strikes) {
        if (!visible(s)) continue;
        const group = bySession.get(s.sessionId) ?? { id: s.sessionId, strikes: [] };
        group.strikes.push(s);
        bySession.set(s.sessionId, group);
      }
      // A session belongs to the day of its first prompt.
      const byDay = new Map<string, SessionGroup[]>();
      for (const group of [...bySession.values()].sort((a, b) => b.strikes[0].ts - a.strikes[0].ts)) {
        const key = new Date(group.strikes[0].ts).toDateString();
        byDay.set(key, [...(byDay.get(key) ?? []), group]);
      }
      return [...byDay].map(([key, sessions], i): Node => ({ k: 'day', key, sessions, newest: i === 0 }));
    }
    if (n.k === 'day') return n.sessions.map(session => ({ k: 'session', session }));
    if (n.k === 'session') return n.session.strikes.map(strike => ({ k: 'strike', strike, withTime: true }));
    return [];
  }

  getTreeItem(n: Node): vscode.TreeItem {
    switch (n.k) {
      case 'day': {
        const strikes = n.sessions.flatMap(s => s.strikes);
        const item = new vscode.TreeItem(dayLabel(strikes[0].ts), n.newest ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `day:${n.key}`;
        item.description = `${prompts(strikes.length)} · ${countsText(classCounts(strikes))}`;
        item.iconPath = new vscode.ThemeIcon('calendar');
        return item;
      }
      case 'session': {
        const list = n.session.strikes;
        const first = list[0];
        const last = list[list.length - 1];
        const span = first.ts === last.ts ? hhmm(first.ts) : `${hhmm(first.ts)}–${hhmm(last.ts)}`;
        const item = new vscode.TreeItem(span, vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `session:${n.session.id}`;
        const model = first.model?.replace(/^claude-/, '');
        // With several Blocks, the session says which folder it started in.
        const block = this.workshop.blocks.length > 1 ? first.block : undefined;
        item.description = [prompts(list.length), countsText(classCounts(list)), block, model].filter(Boolean).join(' · ');
        item.iconPath = new vscode.ThemeIcon('comment-discussion');
        return item;
      }
      case 'strike':
        return this.strikeItem(n.strike, n.piece, n.withTime);
      default:
        return new vscode.TreeItem('');
    }
  }
}

/** Explorer badge: number of strikes and the role color of the last one. */
export class Decorations implements vscode.FileDecorationProvider {
  private readonly emitter = new vscode.EventEmitter<undefined>();
  readonly onDidChangeFileDecorations = this.emitter.event;
  private readonly workshop: Workshop;
  constructor(workshop: Workshop) {
    this.workshop = workshop;
    workshop.onDidChange(() => this.emitter.fire(undefined));
  }
  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const piece = this.workshop.piece(uri);
    if (!piece) return undefined;
    const list = this.workshop.byPiece.get(piece);
    if (!list?.length) return undefined;
    const role = roleIn(list[list.length - 1], piece) ?? 'chisel';
    const hammers = list.filter(s => roleIn(s, piece) === 'hammer').length;
    return {
      badge: list.length > 99 ? '99' : String(list.length),
      color: new vscode.ThemeColor(`lapidarius.${role}`),
      tooltip: `Lapidarius: ${ICON.hammer} ${hammers} · ${ICON.chisel} ${list.length - hammers}`,
    };
  }
}

/** CodeLens on the first line: strike counts and the last prompt. Click → the piece's history. */
export class Lenses implements vscode.CodeLensProvider {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;
  private readonly workshop: Workshop;
  constructor(workshop: Workshop) {
    this.workshop = workshop;
    workshop.onDidChange(() => this.emitter.fire());
  }
  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const piece = this.workshop.piece(doc.uri);
    if (!piece) return [];
    const list = this.workshop.byPiece.get(piece);
    if (!list?.length) return [];
    const hammers = list.filter(s => roleIn(s, piece) === 'hammer').length;
    const last = list[list.length - 1];
    const asked = last.asked.length > 60 ? last.asked.slice(0, 59) + '…' : last.asked;
    const title = `${ICON.hammer} ${hammers} · ${ICON.chisel} ${list.length - hammers} · last: "${asked}" (${timeAgo(last.ts)})`;
    return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title, command: 'lapidarius.openTimeline', arguments: [{ view: 'piece', path: piece }] })];
  }
}
