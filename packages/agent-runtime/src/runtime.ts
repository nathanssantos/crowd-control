import type {
  AttentionOrigin,
  AttentionResolution,
  Conversation,
  DomainEvent,
  EffortLevel,
  LiveFrame,
  MessagePriority,
  PermissionMode,
  Question,
} from '@crowd-control/protocol';

export interface ImageInput {
  mediaType: string;
  dataBase64: string;
}

export interface OutgoingMessage {
  messageId: string;
  text: string;
  images: ImageInput[];
  priority: MessagePriority;
}

export interface PermissionRequest {
  requestId: string;
  origin: AttentionOrigin;
  toolName: string;
  toolUseId: string;
  agentId: string | null;
  title: string;
  description: string;
  reason: string | null;
  input: Record<string, unknown>;
  questions: Question[];
  canRemember: boolean;
  startsOnDecline: boolean;
}

export interface ToolAboutToRun {
  toolUseId: string;
  toolName: string;
  agentId: string | null;
  input: Record<string, unknown>;
}

export interface SessionHandlers {
  onEvent(event: DomainEvent): void;
  onLive(frame: LiveFrame): void;
  onPermissionRequest(request: PermissionRequest): Promise<AttentionResolution>;
  onPermissionAborted(requestId: string): void;
  onToolAboutToRun?(call: ToolAboutToRun, signal: AbortSignal): Promise<string | null>;
  onClosed(): void;
}

export interface ReadOnlyToolset {
  kind: 'read_only';
  roots: string[];
}

export interface StartSessionOptions {
  sessionId: string;
  cwd: string;
  permissionMode: PermissionMode;
  deniedRules?: readonly string[];
  resumeClaudeSessionId: string | null;
  forkConversation: boolean;
  model: string | null;
  effort: EffortLevel | null;
  instructions: string | null;
  configDirectory: string | null;
  costSoFarUsd: number;
  handlers: SessionHandlers;
  toolset?: ReadOnlyToolset;
}

export interface RuntimeSession {
  send(message: OutgoingMessage): void;
  interrupt(): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<PermissionMode>;
  setEngine(model: string | null, effort: EffortLevel | null): Promise<void>;
  close(): void;
}

export type ConversationInfo = Omit<Conversation, 'adoptedSessionId' | 'recentlyActive'>;

export interface HistoryRequest {
  sessionId: string;
  directory: string;
  claudeSessionId: string;
  limit: number;
}

export interface RuntimeAccount {
  organization: string | null;
  plan: string | null;
  email: string | null;
  authentication: string | null;
}

export interface RuntimeUsageWindow {
  limitType: string;
  label: string | null;
  utilization: number;
  resetsAt: string | null;
}

export interface RuntimeUsage {
  windows: RuntimeUsageWindow[];
}

export interface AccountInspection {
  account: RuntimeAccount | null;
  usage: RuntimeUsage | null;
}

export interface AgentRuntime {
  startSession(options: StartSessionOptions): RuntimeSession;
  inspectAccount(configDirectory: string | null): Promise<AccountInspection>;
  listConversations(directory: string): Promise<ConversationInfo[]>;
  conversationTitle(directory: string, claudeSessionId: string): Promise<string | null>;
  readHistory(request: HistoryRequest): Promise<DomainEvent[]>;
}
