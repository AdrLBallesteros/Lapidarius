import * as path from 'node:path';
import * as vscode from 'vscode';
import { CLASS_LABEL, ICON, KLASSES, blockClassCounts, blockName, classCounts, countsText, directPieces, inBlock, pieceCountsText, strikeClass, subBlocks, timeAgo, workedPieces, type Klass } from '../core/model.ts';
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

/**
 * Tooltip with what the user asked (the main point) and what the AI did (secondary). Under a
 * file (Workshop), the class and "AI did" are that file's; elsewhere, the whole prompt's.
 */
export function strikeTooltip(s: Strike, piece?: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  const klass = strikeClass(s, piece);
  // Older or still pending strikes have no per-file line: fall back to the overall summary.
  const fileDid = piece && s.pieces.find(p => p.path === piece)?.summary;
  const did = fileDid || s.did;
  md.appendMarkdown(`**${ICON[klass]} ${CLASS_LABEL[klass]}${s.intent ? ` · ${capitalize(s.intent)}` : ''}** · ${new Date(s.ts).toLocaleString('en-US')}\n\n`);
  md.appendMarkdown('**You asked:** ').appendText(s.asked).appendMarkdown('\n\n');
  if (did) md.appendMarkdown(fileDid ? '*AI did to this file:* ' : '*AI did:* ').appendText(did).appendMarkdown('\n\n');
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
    item.contextValue = 'strike'; // enables "Copy"
    item.tooltip = strikeTooltip(s, piece);
    item.command = { command: 'lapidarius.openTimeline', title: '', arguments: [{ view: 'strike', id: s.id, piece }] };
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

  /** Totals of a Block (subfolders included): each prompt that changed its files counts once, like the panel's bar. */
  private blockStats(id: string) {
    const pieces = this.stats().filter(p => inBlock(p.path, id));
    const strikes = this.workshop.strikes.filter(s => s.pieces.some(p => inBlock(p.path, id) && visible(s, p.path)));
    return {
      ...blockClassCounts(strikes, id),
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
      // Oldest first, like the Piece view of the panel.
      return (this.workshop.byPiece.get(n.path) ?? []).filter(s => visible(s, n.path)).map(strike => ({ k: 'strike', strike, piece: n.path }));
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
        item.description = [pieceCountsText(st), st.last && timeAgo(st.last)].filter(Boolean).join(' · ');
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
        item.description = [stats && pieceCountsText(stats), stats && timeAgo(stats.last.ts)].filter(Boolean).join(' · ');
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
