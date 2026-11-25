import type { LiveFrame, LiveText } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createLiveBroadcast } from './live-broadcast.ts';

function piece(text: string, extra: Partial<LiveText> = {}): LiveText {
  return { live: 'text', sessionId: 's1', agentToolUseId: null, kind: 'text', text, ...extra };
}

function manualBroadcast() {
  const scheduled: (() => void)[] = [];
  const broadcast = createLiveBroadcast((flush) => scheduled.push(flush));
  const received: LiveFrame[] = [];
  const unsubscribe = broadcast.subscribe((live) => received.push(live));
  return { broadcast, received, scheduled, unsubscribe };
}

describe('live text broadcast', () => {
  it('pieces of the same text written close together go out as one', () => {
    const { broadcast, received, scheduled } = manualBroadcast();
    broadcast.publish(piece('Che'));
    broadcast.publish(piece('cking'));
    expect(received).toEqual([]);
    expect(scheduled).toHaveLength(1);
    broadcast.flush();
    expect(received).toEqual([piece('Checking')]);
  });

  it('the answer, the reasoning and another agent are kept apart', () => {
    const { broadcast, received } = manualBroadcast();
    broadcast.publish(piece('a'));
    broadcast.publish(piece('b', { kind: 'thinking' }));
    broadcast.publish(piece('c', { agentToolUseId: 'call-1' }));
    broadcast.flush();
    expect(received.map((frame) => frame.live === 'text' && frame.text)).toEqual(['a', 'b', 'c']);
  });

  it('of the same kind of activity only the latest goes out', () => {
    const { broadcast, received } = manualBroadcast();
    const thinking = (tokens: number): LiveFrame => ({
      live: 'activity',
      sessionId: 's1',
      agentToolUseId: null,
      activity: { kind: 'thinking', tokens },
    });
    broadcast.publish(thinking(100));
    broadcast.publish(thinking(900));
    broadcast.flush();
    expect(received).toEqual([thinking(900)]);
  });

  it('nothing is kept when nobody is listening', () => {
    const scheduled: (() => void)[] = [];
    const broadcast = createLiveBroadcast((flush) => scheduled.push(flush));
    broadcast.publish(piece('lost'));
    expect(scheduled).toEqual([]);
  });

  it('a listener that left receives nothing more', () => {
    const { broadcast, received, unsubscribe } = manualBroadcast();
    unsubscribe();
    broadcast.publish(piece('late'));
    broadcast.flush();
    expect(received).toEqual([]);
  });
});
