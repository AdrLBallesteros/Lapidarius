import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { autoWork, visibleDescription } from '../core/description.ts';
import { indexByPiece } from '../core/model.ts';
import { blockOf, loadProject, pieceId, relToBlock, splitPieceId, type Block } from '../core/project.ts';
import type { Strike } from '../core/types.ts';

/**
 * Project state (the "workshop"): the strikes of every Block, read from the
 * Project memory folder and reloaded live when the hook writes.
 */
export class Workshop implements vscode.Disposable {
  strikes: Strike[] = [];
  byPiece = new Map<string, Strike[]>();
  /** The Blocks (workspace folders) that record into this memory. */
  blocks: Block[] = [];
  /** The Project description without Lapidarius' markers. */
  description: string | undefined;
  /** When project.md last changed (a manual edit counts too). */
  describedAt: number | undefined;
  /** Whether project.md already has the section Lapidarius generates. */
  hasAutoDescription = false;
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private readonly disposables: vscode.Disposable[] = [this.emitter];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The Project memory folder; undefined for several folders in an unsaved workspace. */
  readonly mem: string | undefined;

  constructor(mem: string | undefined) {
    this.mem = mem;
    if (mem) {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(mem), '{strikes.jsonl,project.md,blocks.json}'));
      const schedule = () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.reload(), 150);
      };
      watcher.onDidChange(schedule);
      watcher.onDidCreate(schedule);
      watcher.onDidDelete(schedule);
      this.disposables.push(watcher);
    }
    this.reload();
  }

  get enabled(): boolean {
    return !!this.mem && fs.existsSync(this.mem);
  }

  reload(): void {
    const project = this.enabled && this.mem ? loadProject(this.mem) : undefined;
    this.blocks = project?.blocks ?? [];
    this.strikes = project?.strikes ?? [];
    this.byPiece = indexByPiece(this.strikes);
    let raw: string | undefined;
    this.describedAt = undefined;
    try {
      const file = this.mem && path.join(this.mem, 'project.md');
      raw = file ? fs.readFileSync(file, 'utf8') : undefined;
      if (file) this.describedAt = fs.statSync(file).mtimeMs;
    } catch {
      raw = undefined;
    }
    this.description = visibleDescription(raw);
    this.hasAutoDescription = autoWork(raw) !== undefined;
    void vscode.commands.executeCommand('setContext', 'lapidarius.enabled', this.enabled);
    this.emitter.fire();
  }

  /** Piece id ("<block>/<path>") of a file URI, or undefined if it is in no Block. */
  piece(uri: vscode.Uri): string | undefined {
    if (uri.scheme !== 'file') return undefined;
    const block = blockOf(uri.fsPath, this.blocks);
    return block && pieceId(block.name, relToBlock(uri.fsPath, block));
  }

  /** File or folder of a piece or Block id ("<workspace folder>[/<path>]"). */
  uri(piece: string): vscode.Uri {
    const top = this.blocks.find(b => b.name === piece);
    if (top) return vscode.Uri.file(top.root);
    const { block, path: rel } = splitPieceId(piece);
    const root = this.blocks.find(b => b.name === block)?.root ?? this.blocks[0]?.root ?? '';
    return vscode.Uri.file(path.join(root, rel));
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }
}
