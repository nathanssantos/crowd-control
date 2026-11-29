import type { WorkspaceState } from '@crowd-control/core';
import { recordingOf, recordingStatus, type RecordingStatus } from '../dictation/recording.ts';
import { assistantStatusOf } from './assistant.ts';

export function dictationBar(workspace: WorkspaceState | null, now: Date): RecordingStatus | null {
  if (workspace === null) return null;
  const sessionId = assistantStatusOf(workspace).dictatingFor;
  if (sessionId === null) return null;
  const session = workspace.terminals[sessionId] ?? null;
  return recordingStatus(recordingOf({ terminal: null, session, workspace, now }));
}

export function dictatingFor(workspace: WorkspaceState | null): string | null {
  return workspace === null ? null : assistantStatusOf(workspace).dictatingFor;
}
