export interface SessionGuidance {
  atStart: (folder: string | null) => string;
  languageOf: (folder: string | null) => string | null;
  languageChanged: (language: string) => string;
}

export interface GuidedSession {
  sessionId: string;
  folder: string | null;
}

export interface GuidanceNotes {
  atStart: (session: GuidedSession) => string;
  changeSinceTold: (session: GuidedSession) => string | null;
}

export function sessionStartOutput(context: string): object {
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } };
}

export function promptOutput(context: string): object {
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } };
}

export function createGuidanceNotes(guidance: SessionGuidance): GuidanceNotes {
  const languagesTold = new Map<string, string | null>();
  return {
    atStart: ({ sessionId, folder }) => {
      languagesTold.set(sessionId, guidance.languageOf(folder));
      return guidance.atStart(folder);
    },
    changeSinceTold: ({ sessionId, folder }) => {
      const now = guidance.languageOf(folder);
      const told = languagesTold.has(sessionId) ? languagesTold.get(sessionId) : now;
      languagesTold.set(sessionId, now);
      return now === null || now === told ? null : guidance.languageChanged(now);
    },
  };
}
