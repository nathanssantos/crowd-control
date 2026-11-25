import type { WorkspaceState } from '@crowd-control/core';
import type {
  Pending,
  Account,
  AccountResponse,
  UpdateAccountBody,
  AdoptConversationBody,
  AdoptConversationResponse,
  ConnectionsResponse,
  Conversation,
  CreateRequestBody,
  CreateRequestResponse,
  DecideSetupNoteBody,
  DirectoryListing,
  EventEnvelope,
  LiveFrame,
  LoopClosing,
  LoopItemState,
  LoopLedger,
  LoopsResponse,
  MachineCheck,
  OpenedTerminal,
  PermissionMode,
  Project,
  RegisterProjectBody,
  ResolveAttentionBody,
  SaveSetupIdentityBody,
  SaveSetupKeyBody,
  ServerInfo,
  SettingsBody,
  SetupDetailsResponse,
  SetupResponse,
  SkillEntry,
  TerminalOpening,
  TerminalPurpose,
  TerminalServerMessage,
  TerminalSize,
  WorkResponse,
  WorkspaceSettings,
} from '@crowd-control/protocol';

export interface EventStreamHandlers {
  onOpen: () => void;
  onEvent: (event: EventEnvelope) => void;
  onLive: (frame: LiveFrame) => void;
  onClose: () => void;
}

export interface EventStream {
  close: () => void;
}

export interface TerminalHandlers {
  onMessage: (message: TerminalServerMessage) => void;
  onClose: () => void;
}

export interface TerminalConnection {
  input: (data: string) => void;
  resize: (size: TerminalSize) => void;
  close: () => void;
}

export interface ApiClient {
  info: () => Promise<ServerInfo>;
  workspace: () => Promise<WorkspaceState>;
  sessionEvents: (sessionId: string) => Promise<EventEnvelope[]>;
  directories: (path: string | null) => Promise<DirectoryListing>;
  registerProject: (body: RegisterProjectBody) => Promise<Project>;
  removeProject: (projectId: string) => Promise<void>;
  conversations: (projectId: string) => Promise<Conversation[]>;
  adoptConversation: (
    projectId: string,
    body: AdoptConversationBody,
  ) => Promise<AdoptConversationResponse>;
  addAccount: (label: string) => Promise<AccountResponse>;
  updateAccount: (accountId: string, body: UpdateAccountBody) => Promise<Account>;
  orderAccounts: (accountIds: string[]) => Promise<string[]>;
  checkAccount: (accountId: string) => Promise<AccountResponse>;
  removeAccount: (accountId: string) => Promise<void>;
  loops: (projectId: string) => Promise<LoopsResponse>;
  loop: (projectId: string, scope: string) => Promise<LoopLedger>;
  markLoopItem: (
    projectId: string,
    scope: string,
    itemNumber: string,
    state: LoopItemState,
  ) => Promise<LoopLedger>;
  setLoopStatus: (projectId: string, scope: string, status: LoopClosing) => Promise<LoopLedger>;
  skills: (projectId: string) => Promise<SkillEntry[]>;
  work: (projectId: string) => Promise<WorkResponse>;
  refreshWork: (projectId: string) => Promise<WorkResponse>;
  checkSetup: (projectId: string) => Promise<SetupResponse>;
  setupDetails: (projectId: string) => Promise<SetupDetailsResponse>;
  saveSetupKey: (projectId: string, name: string, body: SaveSetupKeyBody) => Promise<void>;
  saveSetupIdentity: (projectId: string, body: SaveSetupIdentityBody) => Promise<void>;
  decideSetupNote: (projectId: string, body: DecideSetupNoteBody) => Promise<void>;
  connections: (projectId: string) => Promise<ConnectionsResponse>;
  checkConnections: (projectId: string) => Promise<ConnectionsResponse>;
  checkMachine: () => Promise<MachineCheck>;
  choosePython: (path: string) => Promise<WorkspaceSettings>;
  chooseProjectsFolder: (path: string) => Promise<WorkspaceSettings>;
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  terminalOpenings: () => Promise<TerminalOpening[]>;
  connectTerminal: (
    terminalId: string,
    size: TerminalSize,
    handlers: TerminalHandlers,
  ) => TerminalConnection;
  checkPendings: (projectId: string) => Promise<Pending[]>;
  updateSettings: (body: SettingsBody) => Promise<WorkspaceSettings>;
  testAlert: () => Promise<void>;
  createRequest: (body: CreateRequestBody) => Promise<CreateRequestResponse>;
  interruptSession: (sessionId: string) => Promise<void>;
  setPermissionMode: (sessionId: string, mode: PermissionMode) => Promise<void>;
  resolveAttention: (attentionId: string, body: ResolveAttentionBody) => Promise<void>;
  attachmentUrl: (attachmentId: string) => string;
  openEvents: (after: number, handlers: EventStreamHandlers) => EventStream;
}
