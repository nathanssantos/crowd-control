import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { configFromEnvironment, DEFAULT_PORT } from './config.ts';

describe('service configuration', () => {
  it('without any variable the service uses claude code on the default port', () => {
    expect(configFromEnvironment({})).toMatchObject({
      port: DEFAULT_PORT,
      engine: 'claude-code',
      systemAlerts: true,
      browseRoot: homedir(),
      developmentOrigins: [],
    });
  });

  it('the scripted engine is chosen by name', () => {
    expect(configFromEnvironment({ CROWD_CONTROL_ENGINE: 'scripted' }).engine).toBe('scripted');
  });

  it('the system alerts can be turned off for a run that must stay quiet', () => {
    expect(configFromEnvironment({ CROWD_CONTROL_SYSTEM_ALERTS: 'off' }).systemAlerts).toBe(false);
  });

  it('the assistant follows the engine: simulated with the scripted engine, native otherwise', () => {
    expect(configFromEnvironment({}).assistant).toBe('native');
    expect(configFromEnvironment({ CROWD_CONTROL_ENGINE: 'scripted' }).assistant).toBe('scripted');
    expect(configFromEnvironment({ CROWD_CONTROL_ASSISTANT: 'scripted' }).assistant).toBe(
      'scripted',
    );
  });

  it('an unknown mode of the assistant stops the service', () => {
    expect(() => configFromEnvironment({ CROWD_CONTROL_ASSISTANT: 'other' })).toThrow(
      /CROWD_CONTROL_ASSISTANT/,
    );
  });

  it('the assistant brain is the real one unless the live tool asks for the echo', () => {
    expect(configFromEnvironment({}).assistantBrain).toBe('real');
    expect(configFromEnvironment({ CROWD_CONTROL_ASSISTANT_BRAIN: 'echo' }).assistantBrain).toBe(
      'echo',
    );
    expect(() => configFromEnvironment({ CROWD_CONTROL_ASSISTANT_BRAIN: 'other' })).toThrow(
      /CROWD_CONTROL_ASSISTANT_BRAIN/,
    );
  });

  it('the assistant home, the helper binary and its window state are only set when named', () => {
    expect(configFromEnvironment({})).toMatchObject({
      assistantHome: null,
      helperBinary: null,
      helperWindowState: null,
    });
    expect(
      configFromEnvironment({
        CROWD_CONTROL_ASSISTANT_HOME: '/private/home',
        CROWD_CONTROL_HELPER_BINARY: '/build/helper',
        CROWD_CONTROL_HELPER_WINDOW_STATE: '/repo/.local/assistant-live/window.json',
      }),
    ).toMatchObject({
      assistantHome: '/private/home',
      helperBinary: '/build/helper',
      helperWindowState: '/repo/.local/assistant-live/window.json',
    });
    expect(configFromEnvironment({ CROWD_CONTROL_ASSISTANT_HOME: '' }).assistantHome).toBeNull();
  });

  it('the owner process is read only when named, and must be a process id', () => {
    expect(configFromEnvironment({}).ownerPid).toBeNull();
    expect(configFromEnvironment({ CROWD_CONTROL_OWNER_PID: '4321' }).ownerPid).toBe(4321);
    expect(() => configFromEnvironment({ CROWD_CONTROL_OWNER_PID: 'tool' })).toThrow(
      /CROWD_CONTROL_OWNER_PID/,
    );
  });

  it('an unknown engine stops the service instead of falling back', () => {
    expect(() => configFromEnvironment({ CROWD_CONTROL_ENGINE: 'other' })).toThrow(
      /CROWD_CONTROL_ENGINE/,
    );
  });

  it('a port that is not a port stops the service', () => {
    expect(() => configFromEnvironment({ CROWD_CONTROL_PORT: 'abc' })).toThrow(
      /CROWD_CONTROL_PORT/,
    );
  });

  it('the personal skills come from the folder of claude code, unless another one is named', () => {
    expect(configFromEnvironment({}).personalSkillsDirectory).toBe(`${homedir()}/.claude/skills`);
    expect(
      configFromEnvironment({ CROWD_CONTROL_PERSONAL_SKILLS: '/tmp/skills' })
        .personalSkillsDirectory,
    ).toBe('/tmp/skills');
  });

  it('the python of the loop bridge can be named', () => {
    expect(configFromEnvironment({}).python).toBe('python3');
    expect(configFromEnvironment({ CROWD_CONTROL_PYTHON: '/usr/bin/python3' }).python).toBe(
      '/usr/bin/python3',
    );
  });

  it('development origins are read as a list without blanks', () => {
    const config = configFromEnvironment({
      CROWD_CONTROL_DEV_ORIGINS: 'http://127.0.0.1:5180, ,http://localhost:5180',
    });
    expect(config.developmentOrigins).toEqual(['http://127.0.0.1:5180', 'http://localhost:5180']);
  });
});
