import { describe, expect, it } from 'vitest';
import { contextValueOf, type ViewNode } from './view-node.ts';

const NODE: ViewNode = {
  id: 'session:t1',
  label: 'Corrige o total',
  description: '',
  tooltip: '',
  accessibleLabel: '',
  icon: 'check',
  children: [],
};

describe('what the menus read from a node', () => {
  it('joins the role, the microphone and the recording mark, in that order', () => {
    expect(contextValueOf(NODE, { recordingSessionId: null })).toBeUndefined();
    expect(contextValueOf({ ...NODE, role: 'pending' }, { recordingSessionId: null })).toBe(
      'pending',
    );
    expect(contextValueOf({ ...NODE, speakTo: 't1' }, { recordingSessionId: null })).toBe(
      'speakable',
    );
    expect(
      contextValueOf(
        { ...NODE, role: 'waiting_session', speakTo: 't1' },
        { recordingSessionId: 't2' },
      ),
    ).toBe('waiting_session speakable');
    expect(
      contextValueOf(
        { ...NODE, role: 'waiting_session', speakTo: 't1' },
        { recordingSessionId: 't1' },
      ),
    ).toBe('waiting_session speakable recording');
  });
});

describe('the session the assistant can talk to', () => {
  const session: ViewNode = {
    ...NODE,
    speakTo: 's1',
    assistantTarget: { sessionId: 's1', directory: '/projects/shop/api' },
  };

  it('is marked only for a session inside one of the window folders, first so the other marks keep their place', () => {
    expect(
      contextValueOf(session, { recordingSessionId: null, windowFolders: ['/projects/shop'] }),
    ).toBe('assistant_target speakable');
    expect(
      contextValueOf(session, { recordingSessionId: 's1', windowFolders: ['/projects/shop'] }),
    ).toBe('assistant_target speakable recording');
    expect(
      contextValueOf(session, { recordingSessionId: null, windowFolders: ['/projects/blog'] }),
    ).toBe('speakable');
    expect(
      contextValueOf(session, { recordingSessionId: null, windowFolders: ['/projects/sho'] }),
    ).toBe('speakable');
  });
});
