import type { WorkspaceState } from '@crowd-control/core';
import type {
  PendingRequestAction,
  AssistantVoice,
  WindowBody,
  AssistantConversations,
  Account,
  AccountResponse,
  AdapterPreview,
  AdapterResponse,
  AdapterValues,
  AdapterWritten,
  AssistantSnapshot,
  AssistantStatus,
  ItemDecision,
  ConnectionsResponse,
  DecideSetupNoteBody,
  DirectoryListing,
  EventEnvelope,
  OpenInClaudeCodeResult,
  LoopClosing,
  LoopItemState,
  LoopLedger,
  LevelsFrame,
  LoopsResponse,
  MachineCheck,
  ObservationStatus,
  OpenedTerminal,
  Project,
  RegisterProjectBody,
  SaveSetupIdentityBody,
  SaveSetupKeyBody,
  ServerInfo,
  SettingsBody,
  SetupDetailsResponse,
  SetupResponse,
  TalkAction,
  TerminalPurpose,
  UpdateAccountBody,
  WorkspaceSettings,
  WriteAdapterBody,
  IdentityPatch,
  AssistantModel,
} from '@crowd-control/protocol';

export interface EventStreamHandlers {
  onOpen: () => void;
  onEvent: (event: EventEnvelope) => void;
  onClose: () => void;
}

export interface LevelsStreamHandlers {
  onLevels: (frame: LevelsFrame) => void;
  onClose: () => void;
}

export interface EventStream {
  close: () => void;
}

export interface LoopReference {
  projectId: string;
  scope: string;
}

export interface LoopItemChange extends LoopReference {
  itemNumber: string;
  state: LoopItemState;
}

export interface LoopStatusChange extends LoopReference {
  status: LoopClosing;
}

export interface LoopPause extends LoopReference {
  question: string;
}

export interface LoopModeChange extends LoopReference {
  mode: string;
}

export interface SetupKeySave {
  projectId: string;
  name: string;
  body: SaveSetupKeyBody;
}

export interface ApiClient {
  info: () => Promise<ServerInfo>;
  workspace: () => Promise<WorkspaceState>;
  directories: (path: string | null) => Promise<DirectoryListing>;
  registerProject: (body: RegisterProjectBody) => Promise<Project>;
  addAccount: (label: string) => Promise<AccountResponse>;
  updateAccount: (accountId: string, body: UpdateAccountBody) => Promise<Account>;
  orderAccounts: (accountIds: string[]) => Promise<string[]>;
  checkAccount: (accountId: string) => Promise<AccountResponse>;
  removeAccount: (accountId: string) => Promise<void>;
  loops: (projectId: string) => Promise<LoopsResponse>;
  loop: (projectId: string, scope: string) => Promise<LoopLedger>;
  markLoopItem: (change: LoopItemChange) => Promise<LoopLedger>;
  setLoopStatus: (change: LoopStatusChange) => Promise<LoopLedger>;
  pauseLoop: (change: LoopPause) => Promise<LoopLedger>;
  resumeLoop: (projectId: string, scope: string) => Promise<LoopLedger>;
  setLoopMode: (change: LoopModeChange) => Promise<LoopLedger>;
  adapter: (projectId: string) => Promise<AdapterResponse>;
  previewAdapter: (projectId: string, values: AdapterValues) => Promise<AdapterPreview>;
  writeAdapter: (projectId: string, body: WriteAdapterBody) => Promise<AdapterWritten>;
  checkSetup: (projectId: string) => Promise<SetupResponse>;
  setupDetails: (projectId: string) => Promise<SetupDetailsResponse>;
  saveSetupKey: (save: SetupKeySave) => Promise<void>;
  saveSetupIdentity: (projectId: string, body: SaveSetupIdentityBody) => Promise<void>;
  decideSetupNote: (projectId: string, body: DecideSetupNoteBody) => Promise<void>;
  connections: (projectId: string) => Promise<ConnectionsResponse>;
  checkConnections: (projectId: string) => Promise<ConnectionsResponse>;
  checkMachine: () => Promise<MachineCheck>;
  choosePython: (path: string) => Promise<WorkspaceSettings>;
  chooseProjectsFolder: (path: string) => Promise<WorkspaceSettings>;
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  updateSettings: (body: SettingsBody) => Promise<WorkspaceSettings>;
  testAlert: () => Promise<void>;
  observation: () => Promise<ObservationStatus>;
  installObservation: (fingerprint: string) => Promise<ObservationStatus>;
  uninstallObservation: (fingerprint: string) => Promise<ObservationStatus>;
  openEvents: (after: number, handlers: EventStreamHandlers) => EventStream;
  assistant: () => Promise<AssistantSnapshot>;
  assistantTalk: (action: TalkAction) => Promise<void>;
  assistantShowWindow: (body: WindowBody) => Promise<void>;
  assistantWrite: (text: string) => Promise<void>;
  assistantMute: (muted: boolean) => Promise<AssistantStatus>;
  assistantStop: () => Promise<void>;
  assistantOpenInClaudeCode: () => Promise<OpenInClaudeCodeResult>;
  terminalOpening: (terminalId: string) => Promise<OpenedTerminal>;
  assistantItemShown: (itemId: string) => Promise<void>;
  assistantAnswerItem: (itemId: string, decision: ItemDecision) => Promise<void>;
  changeAssistantIdentity: (patch: IdentityPatch) => Promise<void>;
  assistantModels: () => Promise<AssistantModel[]>;
  assistantVoices: () => Promise<AssistantVoice[]>;
  assistantInstallVoice: (voiceId: string) => Promise<AssistantVoice>;
  assistantPreviewVoice: (voiceId: string, text: string) => Promise<void>;
  assistantConversations: () => Promise<AssistantConversations>;
  assistantChooseConversation: (sessionId: string | null) => Promise<AssistantConversations>;
  assistantChooseProjectConversation: (sessionId: string | null) => Promise<AssistantConversations>;
  assistantReopenProjectConversation: (sessionId: string) => Promise<AssistantConversations>;
  assistantPendingRequest: (action: PendingRequestAction) => Promise<void>;
  openAssistantLevels: (handlers: LevelsStreamHandlers) => EventStream;
}
