import type { Timings, WorkspaceState } from '@crowd-control/core';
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
  BoardRulesResponse,
  DeliveriesResponse,
  DirectoryListing,
  EventEnvelope,
  LiveFrame,
  LoopClosing,
  LoopItemState,
  LoopLedger,
  LoopsResponse,
  MachineCheck,
  OpenedTerminal,
  MoveCardBody,
  MoveCheck,
  MoveOutcome,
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
  WorkActionsResponse,
  PermissionPolicy,
  AdapterPreview,
  AdapterResponse,
  AdapterValues,
  AdapterWritten,
  WriteAdapterBody,
  WorkItemDetail,
  WorkItemHours,
  WorkResponse,
  WorkspaceSettings,
} from '@crowd-control/protocol';
import type { FleetClient } from './fleetClient.ts';
import type { PlanningApi } from './planningClient.ts';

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

export interface ApiClient extends PlanningApi {
  fleet: FleetClient;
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
  pauseLoop: (projectId: string, scope: string, question: string) => Promise<LoopLedger>;
  resumeLoop: (projectId: string, scope: string) => Promise<LoopLedger>;
  setLoopMode: (projectId: string, scope: string, mode: string) => Promise<LoopLedger>;
  timings: (projectId: string) => Promise<Timings>;
  skills: (projectId: string) => Promise<SkillEntry[]>;
  work: (projectId: string) => Promise<WorkResponse>;
  refreshWork: (projectId: string) => Promise<WorkResponse>;
  boardRules: (projectId: string) => Promise<BoardRulesResponse>;
  workActions: (projectId: string) => Promise<WorkActionsResponse>;
  permissionPolicy: (projectId: string) => Promise<PermissionPolicy>;
  adapter: (projectId: string) => Promise<AdapterResponse>;
  previewAdapter: (projectId: string, values: AdapterValues) => Promise<AdapterPreview>;
  writeAdapter: (projectId: string, body: WriteAdapterBody) => Promise<AdapterWritten>;
  workItem: (projectId: string, key: string) => Promise<WorkItemDetail>;
  workItemHours: (projectId: string, key: string) => Promise<WorkItemHours>;
  checkCardMove: (projectId: string, key: string, move: MoveCardBody) => Promise<MoveCheck>;
  moveCard: (projectId: string, key: string, move: MoveCardBody) => Promise<MoveOutcome>;
  deliveries: (projectId: string) => Promise<DeliveriesResponse>;
  measureDeliveries: (projectId: string) => Promise<DeliveriesResponse>;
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
  dismissWaiting: (key: string) => Promise<void>;
  restoreWaiting: (key: string) => Promise<void>;
  updateSettings: (body: SettingsBody) => Promise<WorkspaceSettings>;
  testAlert: () => Promise<void>;
  createRequest: (body: CreateRequestBody) => Promise<CreateRequestResponse>;
  interruptSession: (sessionId: string) => Promise<void>;
  setPermissionMode: (sessionId: string, mode: PermissionMode) => Promise<void>;
  resolveAttention: (attentionId: string, body: ResolveAttentionBody) => Promise<void>;
  attachmentUrl: (attachmentId: string) => string;
  openEvents: (after: number, handlers: EventStreamHandlers) => EventStream;
}
