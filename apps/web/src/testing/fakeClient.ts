import type { ApiClient } from '../api/client.ts';
import { PLANNING_API_METHODS, type PlanningApi } from '../api/planningClient.ts';

function unexpected(method: string) {
  return () => Promise.reject(new Error(`the test did not expect a call to ${method}`));
}

function unexpectedPlanning(): PlanningApi {
  return Object.fromEntries(
    PLANNING_API_METHODS.map((method) => [method, unexpected(method)]),
  ) as unknown as PlanningApi;
}

export function fakeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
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
    workActions: unexpected('workActions'),
    workItem: unexpected('workItem'),
    workItemHours: unexpected('workItemHours'),
    checkCardMove: unexpected('checkCardMove'),
    moveCard: unexpected('moveCard'),
    deliveries: unexpected('deliveries'),
    measureDeliveries: unexpected('measureDeliveries'),
    checkSetup: unexpected('checkSetup'),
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
