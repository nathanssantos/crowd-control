import * as vscode from 'vscode';
import type { TreeView as TreeContent } from '../views/status.ts';
import { contextValueOf, type ViewNode } from '../views/view-node.ts';

export const OPEN_PENDING_COMMAND = 'crowdControl.openPending';
export const GO_TO_TERMINAL_COMMAND = 'crowdControl.goToTerminal';
export const OPEN_SCREEN_COMMAND = 'crowdControl.openScreen';

function collapsibleStateOf(node: ViewNode): vscode.TreeItemCollapsibleState {
  if (node.children.length === 0) return vscode.TreeItemCollapsibleState.None;
  return node.collapsed
    ? vscode.TreeItemCollapsibleState.Collapsed
    : vscode.TreeItemCollapsibleState.Expanded;
}

export class NodeTree implements vscode.TreeDataProvider<ViewNode>, vscode.Disposable {
  private nodes: ViewNode[] = [];
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<ViewNode>;
  private recordingSessionId: string | null = null;
  private shown = '';

  constructor(viewId: string) {
    this.view = vscode.window.createTreeView(viewId, { treeDataProvider: this });
  }

  show(content: TreeContent): void {
    const signature = JSON.stringify(content);
    if (signature === this.shown) return;
    this.shown = signature;
    this.nodes = content.nodes;
    this.view.message = content.message;
    this.changed.fire(undefined);
  }

  markRecording(sessionId: string | null): void {
    if (sessionId === this.recordingSessionId) return;
    this.recordingSessionId = sessionId;
    this.changed.fire(undefined);
  }

  getChildren(node?: ViewNode): ViewNode[] {
    return node ? node.children : this.nodes;
  }

  getTreeItem(node: ViewNode): vscode.TreeItem {
    const item = new vscode.TreeItem(node.label, collapsibleStateOf(node));
    item.id = node.id;
    item.description = node.description;
    item.tooltip = node.tooltip;
    item.iconPath = new vscode.ThemeIcon(node.icon);
    item.accessibilityInformation = { label: node.accessibleLabel };
    item.contextValue = contextValueOf(node, {
      recordingSessionId: this.recordingSessionId,
      windowFolders: (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
    });
    if (node.action?.kind === 'open_url') {
      item.command = {
        command: OPEN_PENDING_COMMAND,
        title: 'Abrir',
        arguments: [node.action.url],
      };
    }
    if (node.action?.kind === 'go_to_terminal') {
      item.command = {
        command: GO_TO_TERMINAL_COMMAND,
        title: 'Ir para o terminal',
        arguments: [node.action.terminalId],
      };
    }
    if (node.action?.kind === 'open_screen') {
      item.command = {
        command: OPEN_SCREEN_COMMAND,
        title: 'Abrir a tela',
        arguments: [node.action.screen],
      };
    }
    return item;
  }

  dispose(): void {
    this.view.dispose();
    this.changed.dispose();
  }
}
