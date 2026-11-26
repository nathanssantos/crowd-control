import type { ApiClient } from '../api/client.ts';
import type { FleetClient } from '../api/fleetClient.ts';
import { PLANNING_API_METHODS, type PlanningApi } from '../api/planningClient.ts';

function unexpected(method: string) {
  return () => Promise.reject(new Error(`the test did not expect a call to ${method}`));
}

export function fakeFleetClient(overrides: Partial<FleetClient> = {}): FleetClient {
  return {
    observation: unexpected('fleet.observation'),
    installObservation: unexpected('fleet.installObservation'),
    uninstallObservation: unexpected('fleet.uninstallObservation'),
    terminalEvents: unexpected('fleet.terminalEvents'),
    resumeSession: unexpected('fleet.resumeSession'),
    leaveLine: unexpected('fleet.leaveLine'),
    heavyWork: unexpected('fleet.heavyWork'),
    worktrees: unexpected('fleet.worktrees'),
    prunePlan: unexpected('fleet.prunePlan'),
    prune: unexpected('fleet.prune'),
    openSession: unexpected('fleet.openSession'),
    ...overrides,
  };
}

function unexpectedPlanning(): PlanningApi {
  return Object.fromEntries(
    PLANNING_API_METHODS.map((method) => [method, unexpected(method)]),
  ) as unknown as PlanningApi;
}

export function fakeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    fleet: fakeFleetClient(),
    ...unexpectedPlanning(),
    info: unexpected('info'),
    workspace: unexpected('workspace'),
    sessionEvents: unexpected('sessionEvents'),
    directories: unexpected('directories'),
    registerProject: unexpected('registerProject'),
    removeProject: unexpected('removeProject'),
    conversations: unexpected('conversations'),
    adoptConversation: unexpected('adoptConversation'),
    addAccount: unexpected('addAccount'),
    updateAccount: unexpected('updateAccount'),
    orderAccounts: unexpected('orderAccounts'),
    checkAccount: unexpected('checkAccount'),
    removeAccount: unexpected('removeAccount'),
    loops: unexpected('loops'),
    loop: unexpected('loop'),
    markLoopItem: unexpected('markLoopItem'),
    setLoopStatus: unexpected('setLoopStatus'),
    pauseLoop: unexpected('pauseLoop'),
    resumeLoop: unexpected('resumeLoop'),
    setLoopMode: unexpected('setLoopMode'),
    timings: unexpected('timings'),
    skills: unexpected('skills'),
    work: unexpected('work'),
    refreshWork: unexpected('refreshWork'),
    boardRules: unexpected('boardRules'),
    permissionPolicy: unexpected('permissionPolicy'),
    adapter: unexpected('adapter'),
    previewAdapter: unexpected('previewAdapter'),
    writeAdapter: unexpected('writeAdapter'),
    workActions: unexpected('workActions'),
    workItem: unexpected('workItem'),
    workItemHours: unexpected('workItemHours'),
    checkCardMove: unexpected('checkCardMove'),
    moveCard: unexpected('moveCard'),
    deliveries: unexpected('deliveries'),
    measureDeliveries: unexpected('measureDeliveries'),
    checkSetup: unexpected('checkSetup'),
    setupDetails: unexpected('setupDetails'),
    saveSetupKey: unexpected('saveSetupKey'),
    saveSetupIdentity: unexpected('saveSetupIdentity'),
    decideSetupNote: unexpected('decideSetupNote'),
    connections: unexpected('connections'),
    checkConnections: unexpected('checkConnections'),
    checkMachine: unexpected('checkMachine'),
    choosePython: unexpected('choosePython'),
    chooseProjectsFolder: unexpected('chooseProjectsFolder'),
    openTerminal: unexpected('openTerminal'),
    terminalOpenings: unexpected('terminalOpenings'),
    connectTerminal: () => {
      throw new Error('the test did not expect a call to connectTerminal');
    },
    checkPendings: unexpected('checkPendings'),
    dismissWaiting: unexpected('dismissWaiting'),
    restoreWaiting: unexpected('restoreWaiting'),
    updateSettings: unexpected('updateSettings'),
    testAlert: unexpected('testAlert'),
    createRequest: unexpected('createRequest'),
    interruptSession: unexpected('interruptSession'),
    setPermissionMode: unexpected('setPermissionMode'),
    resolveAttention: unexpected('resolveAttention'),
    attachmentUrl: (attachmentId) => `/api/attachments/${attachmentId}`,
    openEvents: () => ({ close: () => undefined }),
    ...overrides,
  };
}
