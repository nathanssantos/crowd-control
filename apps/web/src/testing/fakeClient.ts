import type { ApiClient } from '../api/client.ts';

function unexpected(method: string) {
  return () => Promise.reject(new Error(`the test did not expect a call to ${method}`));
}

export function fakeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    info: unexpected('info'),
    workspace: unexpected('workspace'),
    directories: unexpected('directories'),
    registerProject: unexpected('registerProject'),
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
    adapter: unexpected('adapter'),
    previewAdapter: unexpected('previewAdapter'),
    writeAdapter: unexpected('writeAdapter'),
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
    updateSettings: unexpected('updateSettings'),
    testAlert: unexpected('testAlert'),
    observation: unexpected('observation'),
    installObservation: unexpected('installObservation'),
    uninstallObservation: unexpected('uninstallObservation'),
    openEvents: () => ({ close: () => undefined }),
    assistant: unexpected('assistant'),
    assistantTalk: unexpected('assistantTalk'),
    assistantMute: unexpected('assistantMute'),
    assistantStop: unexpected('assistantStop'),
    openAssistantLevels: () => ({ close: () => undefined }),
    ...overrides,
  };
}
