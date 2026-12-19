import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { Workshop } from './workshop.ts';

export type Route = { view: 'project' } | { view: 'block'; name: string } | { view: 'piece'; path: string } | { view: 'strike'; id: string };

/** Messages the webview sends. */
type FromWebview =
  | { type: 'ready' }
  | { type: 'openFile'; path: string };

/** Timeline panel (Project → Block → Piece → Strike). There is only one and it is reused. */
export class Panel {
  private panel: vscode.WebviewPanel | undefined;
  private pending: Route | undefined;
  private readonly workshop: Workshop;
  private readonly extUri: vscode.Uri;

  constructor(workshop: Workshop, extUri: vscode.Uri) {
    this.workshop = workshop;
    this.extUri = extUri;
    workshop.onDidChange(() => this.sendData());
  }

  show(route: Route = { view: 'project' }): void {
    if (this.panel) {
      this.panel.reveal();
      void this.panel.webview.postMessage({ type: 'route', route });
      return;
    }
    this.pending = route;
    const panel = (this.panel = vscode.window.createWebviewPanel('lapidarius.panel', 'Lapidarius · Timeline', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extUri, 'dist'), vscode.Uri.joinPath(this.extUri, 'media')],
    }));
    panel.iconPath = vscode.Uri.joinPath(this.extUri, 'media', 'icons', 'hammer.svg');
    panel.webview.html = this.html(panel.webview);
    panel.onDidDispose(() => (this.panel = undefined));
    panel.webview.onDidReceiveMessage((msg: FromWebview) => this.receive(msg));
  }

  private receive(msg: FromWebview): void {
    switch (msg.type) {
      case 'ready':
        this.sendData();
        void this.panel?.webview.postMessage({ type: 'route', route: this.pending ?? { view: 'project' } });
        break;
      case 'openFile':
        void vscode.window.showTextDocument(this.workshop.uri(msg.path), { viewColumn: vscode.ViewColumn.Beside });
        break;
    }
  }

  private sendData(): void {
    if (!this.panel) return;
    const icon = (n: string) => this.panel!.webview.asWebviewUri(vscode.Uri.joinPath(this.extUri, 'media', 'icons', `${n}.svg`)).toString();
    void this.panel.webview.postMessage({
      type: 'data',
      strikes: this.workshop.strikes,
      description: this.workshop.description ?? null,
      blocks: this.workshop.blocks.map(b => ({ name: b.name, root: b.root })),
      icons: { blueprint: icon('blueprint'), hammer: icon('hammer'), chisel: icon('chisel'), question: icon('question') },
    });
  }

  private html(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64');
    const js = webview.asWebviewUri(vscode.Uri.joinPath(this.extUri, 'dist', 'webview.js'));
    const css = webview.asWebviewUri(vscode.Uri.joinPath(this.extUri, 'dist', 'webview.css'));
    // Strict CSP: only the extension's local resources and the nonce'd script. Prompts are always rendered as text.
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
  }
}
