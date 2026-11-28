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
    expect(contextValueOf(NODE, null)).toBeUndefined();
    expect(contextValueOf({ ...NODE, role: 'pending' }, null)).toBe('pending');
    expect(contextValueOf({ ...NODE, speakTo: 't1' }, null)).toBe('speakable');
    expect(contextValueOf({ ...NODE, role: 'waiting_session', speakTo: 't1' }, 't2')).toBe(
      'waiting_session speakable',
    );
    expect(contextValueOf({ ...NODE, role: 'waiting_session', speakTo: 't1' }, 't1')).toBe(
      'waiting_session speakable recording',
    );
  });
});
