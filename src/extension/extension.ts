import { spawn } from 'node:child_process';
import * as vscode from 'vscode';
import { strikeBrief } from '../core/context.ts';
import { CLASS_DESCRIPTION, CLASS_LABEL, ICON, KLASSES, type Klass } from '../core/model.ts';
import type { Strike } from '../core/types.ts';
import { Panel, type Route } from './panel.ts';
import { enableFolder, folderEnabled, foldersAsBlocks, hookPath, prepareMachine, prepareMemory, resolveMemory } from './setup.ts';
import { Decorations, Lenses, SessionsTree, WorkshopTree, filter } from './views.ts';
import { Workshop } from './workshop.ts';

export function activate(context: vscode.ExtensionContext): void {
  if (!vscode.workspace.workspaceFolders?.length) {
    context.subscriptions.push(
      vscode.commands.registerCommand('lapidarius.enable', () => vscode.window.showWarningMessage('Open a folder to use Lapidarius.')),
    );
    return;
  }

  try {
    prepareMachine(context);
  } catch (err) {
    void vscode.window.showErrorMessage(`Lapidarius could not install its hook: ${String(err)}`);
  }

  // Project = this workspace, Block = each of its folders. All Blocks share one memory folder.
  const allBlocks = () => foldersAsBlocks(vscode.workspace.workspaceFolders ?? []);
  const mem = resolveMemory(allBlocks(), vscode.workspace.workspaceFile);
  const enabledBlocks = () => (mem ? allBlocks().filter(b => folderEnabled(b.root, mem)) : []);
  const workshop = new Workshop(mem);
  // On every start the hook and skill paths are refreshed (in case something changed after an update).
  if (workshop.enabled && mem) {
    try {
      const enabled = enabledBlocks();
      for (const b of enabled) enableFolder(b.root, mem);
      if (enabled.length) prepareMemory(mem, enabled);
      workshop.reload();
      describeProjectIfMissing(workshop);
    } catch (err) {
      void vscode.window.showWarningMessage(String(err instanceof Error ? err.message : err));
    }
  }

  const panel = new Panel(workshop, context.extensionUri);
  const workshopTree = new WorkshopTree(workshop, context.extensionUri);
  const sessionsTree = new SessionsTree(workshop, context.extensionUri);
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = 'lapidarius.openTimeline';
  const updateStatus = () => {
    const today = new Date().toDateString();
    const n = workshop.strikes.filter(s => new Date(s.ts).toDateString() === today).length;
    status.text = `$(history) ${n}`;
    status.tooltip = `Lapidarius: ${n} prompts today. Click to open the timeline.`;
    if (workshop.enabled) status.show();
    else status.hide();
  };
  workshop.onDidChange(updateStatus);
  updateStatus();

  // The /lapidarius skill writes <memory>/open (through cli.cjs) to ask for the bar to open.
  const openBar = () => void vscode.commands.executeCommand('workbench.view.extension.lapidarius');
  if (mem) {
    const signal = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(mem), 'open'));
    signal.onDidCreate(openBar);
    signal.onDidChange(openBar);
    context.subscriptions.push(signal);
  }

  /** Enables every folder of the workspace, all recording into the same memory. */
  const enable = async () => {
    if (!mem) {
      const save = 'Save Workspace As…';
      const choice = await vscode.window.showWarningMessage('Lapidarius needs a saved workspace (.code-workspace) to keep one memory for all its folders.', save);
      if (choice === save) void vscode.commands.executeCommand('workbench.action.saveWorkspaceAs');
      return;
    }
    try {
      const blocks = allBlocks();
      prepareMemory(mem, blocks);
      for (const b of blocks) enableFolder(b.root, mem);
      workshop.reload();
      describeProjectIfMissing(workshop);
      void vscode.window.showInformationMessage(
        `Lapidarius is enabled in ${blocks.length === 1 ? blocks[0].name : `${blocks.length} folders`}. Start a new Claude Code session so it loads the hooks, then use /lapidarius to summarize the session or /lapidarius <file> to explain a file.`,
      );
    } catch (err) {
      void vscode.window.showErrorMessage(String(err instanceof Error ? err.message : err));
    }
  };

  /** Folders added to an enabled workspace: ask once per folder whether to enable them too. */
  const offerNewFolders = () => {
    if (!mem || !workshop.enabled) return;
    for (const b of allBlocks()) {
      const key = `lapidarius.offered:${b.root}`;
      if (folderEnabled(b.root, mem) || context.workspaceState.get(key)) continue;
      void context.workspaceState.update(key, true);
      void vscode.window.showInformationMessage(`Enable Lapidarius in ${b.name} too?`, 'Enable', 'Not now').then(choice => {
        if (choice !== 'Enable') return;
        try {
          enableFolder(b.root, mem);
          prepareMemory(mem, enabledBlocks());
          workshop.reload();
        } catch (err) {
          void vscode.window.showErrorMessage(String(err instanceof Error ? err.message : err));
        }
      });
    }
  };

  context.subscriptions.push(
    workshop,
    status,
    vscode.workspace.onDidChangeWorkspaceFolders(offerNewFolders),
    vscode.window.createTreeView('lapidarius.workshop', { treeDataProvider: workshopTree, showCollapseAll: true }),
    vscode.window.createTreeView('lapidarius.sessions', { treeDataProvider: sessionsTree, showCollapseAll: true }),
    vscode.window.registerFileDecorationProvider(new Decorations(workshop)),
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, new Lenses(workshop)),
    vscode.commands.registerCommand('lapidarius.enable', enable),
    vscode.commands.registerCommand('lapidarius.openTimeline', (route?: Route) => panel.show(route)),
    vscode.commands.registerCommand('lapidarius.openPiece', (uri?: vscode.Uri) => {
      const piece = workshop.piece(uri ?? vscode.window.activeTextEditor?.document.uri ?? vscode.Uri.file(''));
      if (piece) panel.show({ view: 'piece', path: piece });
    }),
    vscode.commands.registerCommand('lapidarius.filter', async () => {
      const items = KLASSES.map(klass => ({
        klass,
        label: `${ICON[klass]} ${CLASS_LABEL[klass]}`,
        description: CLASS_DESCRIPTION[klass],
        picked: filter.has(klass),
      }));
      const picked = await vscode.window.showQuickPick(items, { canPickMany: true, title: 'Show these types' });
      if (!picked) return;
      filter.clear();
      for (const p of picked) filter.add(p.klass as Klass);
      workshopTree.refresh();
      sessionsTree.refresh();
    }),
    vscode.commands.registerCommand('lapidarius.retrySummaries', () => retrySummaries(workshop)),
    // Context menu of a prompt in Sessions or Workshop: VS Code passes the tree node.
    vscode.commands.registerCommand('lapidarius.copyStrike', async (node?: { strike?: Strike }) => {
      if (!node?.strike) return;
      await vscode.env.clipboard.writeText(strikeBrief(node.strike));
      vscode.window.setStatusBarMessage('Lapidarius: prompt copied for AI', 3000);
    }),
  );

  // Offer to enable it once per workspace; once enabled, offer the folders added later.
  if (!workshop.enabled && !context.workspaceState.get('lapidarius.offered')) {
    void context.workspaceState.update('lapidarius.offered', true);
    void vscode.window.showInformationMessage('Record your Claude Code prompts in this workspace with Lapidarius?', 'Enable', 'Not now').then(choice => {
      if (choice === 'Enable') void enable();
    });
  } else offerNewFolders();
}

const nodePath = (): string => vscode.workspace.getConfiguration('lapidarius').get<string>('nodePath')?.trim() || 'node';

/**
 * Writes the Project description (project.md in the memory folder) in the background
 * when it has no generated section yet. Later refreshes happen after the summaries.
 */
function describeProjectIfMissing(workshop: Workshop): void {
  if (workshop.hasAutoDescription || !workshop.mem) return;
  const child = spawn(nodePath(), [hookPath(), '__describe', workshop.mem], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, LAPIDARIUS_INTERNAL: '1' } });
  child.on('error', () => {}); // without node there is nothing to describe with; the hooks would fail the same way
  child.unref();
}

/** Asks Haiku again for the summaries left pending, one at a time. */
async function retrySummaries(workshop: Workshop): Promise<void> {
  const pending = workshop.strikes.filter(s => s.summaryState === 'pending');
  const mem = workshop.mem;
  if (!pending.length || !mem) {
    void vscode.window.showInformationMessage('No pending summaries.');
    return;
  }
  const node = nodePath();
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Summarizing prompts', cancellable: true },
    async (progress, token) => {
      for (const [i, s] of pending.entries()) {
        if (token.isCancellationRequested) break;
        progress.report({ message: `${i + 1}/${pending.length}`, increment: 100 / pending.length });
        await new Promise<void>(resolve => {
          const child = spawn(node, [hookPath(), '__summarize', mem, s.id], { windowsHide: true, env: { ...process.env, LAPIDARIUS_INTERNAL: '1' } });
          child.on('exit', () => resolve());
          child.on('error', () => resolve());
        });
      }
    },
  );
  workshop.reload();
  const left = workshop.strikes.filter(s => s.summaryState === 'pending').length;
  if (left) void vscode.window.showWarningMessage(`${left} summaries are still pending. Check that Claude Code is installed and signed in.`);
}

export function deactivate(): void {}
