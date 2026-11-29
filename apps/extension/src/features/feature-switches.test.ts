import { readFileSync } from 'node:fs';
import { FEATURES } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { workspaceWith } from '../testing/workspaces.ts';
import {
  FEATURE_COMMANDS,
  FEATURE_VIEWS,
  featureContexts,
  featureNotice,
  featureOffContext,
  featureOn,
  pieceSwitch,
} from './feature-switches.ts';

interface Contributed {
  contributes: {
    commands: { command: string; title: string }[];
    views: { crowdControl: { id: string; when?: string }[] };
    menus: Record<string, { command: string; when?: string; group?: string }[]>;
    keybindings: { command: string; when?: string }[];
  };
}

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as Contributed;

function withFeatures(features: Record<string, boolean>) {
  const workspace = workspaceWith({});
  return { ...workspace, settings: { ...workspace.settings, features } };
}

describe('the feature switches of the extension', () => {
  it('count every feature as on until the service says otherwise', () => {
    expect(FEATURES.every((feature) => featureOn(null, feature))).toBe(true);
    expect(FEATURES.every((feature) => featureOn(workspaceWith({}), feature))).toBe(true);
  });

  it('mark only the features turned off in the context keys', () => {
    expect(featureContexts(withFeatures({ loops: false, assistant: true }))).toEqual([
      ['crowdControl.needsYouOff', false],
      ['crowdControl.sessionsOff', false],
      ['crowdControl.loopsOff', true],
      ['crowdControl.assistantOff', false],
    ]);
  });

  it('say which feature was turned on or off', () => {
    expect(featureNotice('sessions', false)).toBe('Sessões: desligado.');
    expect(featureNotice('assistant', true)).toBe('Assistente: ligado.');
  });
});

describe('a piece of the extension that follows a feature', () => {
  it('starts once when turned on, stops when turned off, and starts again when turned back on', () => {
    const log: string[] = [];
    const piece = pieceSwitch(() => {
      log.push('start');
      return {
        dispose: () => {
          log.push('stop');
        },
      };
    });
    piece.turn(true);
    piece.turn(true);
    piece.turn(false);
    piece.turn(false);
    piece.turn(true);
    piece.dispose();
    expect(log).toEqual(['start', 'stop', 'start', 'stop']);
  });
});

describe('the manifest of the extension', () => {
  const { commands, views, menus, keybindings } = manifest.contributes;

  it('hides the view of each feature that is turned off', () => {
    for (const feature of FEATURES) {
      const view = views.crowdControl.find((each) => each.id === FEATURE_VIEWS[feature]);
      expect(view?.when).toBe(`!${featureOffContext(feature)}`);
    }
  });

  it('contributes a command to turn each feature on and one to turn it off, with its title', () => {
    for (const command of FEATURE_COMMANDS) {
      expect(commands).toContainEqual(
        expect.objectContaining({ command: command.id, title: command.title }),
      );
    }
  });

  it('offers to turn a feature off in its own view, and to turn back on any feature that is off', () => {
    const titleMenu = menus['view/title'] ?? [];
    for (const command of FEATURE_COMMANDS) {
      const entry = titleMenu.find((each) => each.command === command.id);
      expect(entry?.when).toBe(
        command.on
          ? `view =~ /^crowdControl\\./ && ${featureOffContext(command.feature)}`
          : `view == ${FEATURE_VIEWS[command.feature]}`,
      );
    }
  });

  it('shows in the palette only the command that changes the current state', () => {
    const palette = menus.commandPalette ?? [];
    for (const command of FEATURE_COMMANDS) {
      const context = featureOffContext(command.feature);
      expect(palette).toContainEqual({
        command: command.id,
        when: command.on ? context : `!${context}`,
      });
    }
  });

  it('turns off the shortcuts and the item buttons that need the assistant while it is off', () => {
    const needsAssistant = [
      ...keybindings.filter((each) => each.command.startsWith('crowdControl.assistant.')),
      ...keybindings.filter((each) => each.command === 'crowdControl.speakInTerminal'),
      ...(menus['view/item/context'] ?? []).filter((each) =>
        ['crowdControl.speakToSession', 'crowdControl.talkThroughAssistant'].includes(each.command),
      ),
    ];
    expect(needsAssistant.length).toBeGreaterThan(0);
    for (const entry of needsAssistant) {
      expect(entry.when).toContain('!crowdControl.assistantOff');
    }
  });
});
