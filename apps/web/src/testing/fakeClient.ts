import type { ApiClient } from '../api/client.ts';

function unexpected(method: string) {
  return () => Promise.reject(new Error(`the test did not expect a call to ${method}`));
}

export function fakeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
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
    skills: unexpected('skills'),
    work: unexpected('work'),
    refreshWork: unexpected('refreshWork'),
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
