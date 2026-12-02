import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AnswerSummaryRequest } from '@crowd-control/assistant-brain';
import {
  type Brain,
  CONTINUE_WINDOW_MS,
  createAssistantRuntime,
  type VoiceCommand,
  type VoiceEvent,
} from '@crowd-control/assistant-runtime';
import { manualClock, sequentialIds } from '@crowd-control/assistant-runtime/testing';
import {
  type AssistantCaption,
  type AssistantStatus,
  DEFAULT_ASSISTANT_SETTINGS,
  type TerminalSession,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { readClaudePresence } from '../observation/claude-presence.ts';
import { createProjectConversations } from './project-conversation.ts';
import { createTerminalBrain } from './terminal-brain.ts';

const FOLDER = '/dev/other-frontend';
const SESSION_ID = 'deffc101-2c16-4ed3-b481-305040762699';
const LOOP_TICK = '/workflow-loop resume SOSU-2179';
const LONG_ANSWER = [
  'O revisor de testes pediu mudanças. O código está certo; o que falta é teste:',
  '',
  '1. **Fuso horário:** o teste do vencimento roda só em UTC.',
  '2. **Seis tipos:** falta um caso para cada tipo de cobrança.',
  '3. **Acessibilidade:** o rótulo do botão novo não tem nome.',
  '',
  'Vou corrigir os três agora e chamar o revisor de novo.',
  '',
  'O primeiro ajuste é o mais simples: o teste do vencimento passa a rodar também no fuso de São Paulo, porque é nele que a tela mostra a hora, e assim a diferença entre o dado da API e o que aparece na tela fica coberta pelos dois lados.',
  '',
  'O segundo pede um caso por tipo de cobrança, e cada caso confere o rótulo e o valor que a tela escreve. O terceiro dá nome ao botão novo, para o leitor de tela anunciar o que ele faz.',
  '',
  'Depois disso eu rodo os testes da Agenda inteiros, faço as provas de controle e chamo os revisores de novo, e só então te conto o resultado.',
].join('\n');
const LONG_ANSWER_SPOKEN = 'O revisor pediu três testes a mais. Vou corrigir e chamar de novo.';

function line(entry: object): string {
  return `${JSON.stringify(entry)}\n`;
}

function humanPrompt(text: string): string {
  return line({
    type: 'user',
    isSidechain: false,
    message: { role: 'user', content: text },
    uuid: `prompt-${text.length}`,
    origin: { kind: 'human' },
    promptSource: 'typed',
    turnOrigin: 'human',
  });
}

function queuedCommand(prompt: string): string {
  return line({
    type: 'attachment',
    isSidechain: false,
    attachment: {
      type: 'queued_command',
      prompt,
      commandMode: 'prompt',
      origin: { kind: 'human' },
      humanTurn: true,
    },
    uuid: `queued-${prompt.length}`,
  });
}

function toolWork(uuid: string): string {
  return line({
    type: 'assistant',
    isSidechain: false,
    uuid,
    message: {
      model: 'claude-opus-5-5',
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: `${uuid}-call`, name: 'Bash', input: {} }],
    },
  });
}

function finalAnswer(uuid: string, text: string): string {
  return [
    line({
      type: 'assistant',
      isSidechain: false,
      uuid,
      message: {
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        content: [{ type: 'text', text }],
      },
    }),
    line({ type: 'system', subtype: 'stop_hook_summary', isSidechain: false }),
  ].join('');
}

const LONG_REQUEST = [
  'Eu notei agora. A gente tem ali provavelmente um Haiku fazendo o resumo do que você fala para mim.',
  'Mas você agora falou um texto diferente do que está na tela, porém do mesmo tamanho.',
  'Ou seja, passar para o Haiku resumir não ajudou. Dá uma olhada nisso.',
].join(' ');

function pasted(text: string): string {
  return `\n\n<pasted_content id="a1db">\n${text}\n</pasted_content id="a1db">\n`;
}

function backgroundAgent(uuid: string): string {
  return [
    line({
      type: 'assistant',
      isSidechain: false,
      uuid: `${uuid}-agent`,
      message: {
        model: 'claude-opus-5-5',
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: `${uuid}-call`, name: 'Agent', input: {} }],
      },
    }),
    line({
      type: 'user',
      isSidechain: false,
      uuid: `${uuid}-result`,
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: `${uuid}-call`, content: 'Async agent launched.' },
        ],
      },
    }),
  ].join('');
}

function runningSession(): TerminalSession {
  return {
    id: SESSION_ID,
    projectId: null,
    directory: FOLDER,
    title: 'Revisar fluxo de importação',
    state: 'working',
    waiting: null,
    agents: [],
    startedAt: '2026-12-01T18:00:00.000Z',
    lastActivityAt: '2026-12-01T19:00:00.000Z',
    termProgram: 'vscode',
  };
}

function rawVoice() {
  const listeners = new Set<(event: VoiceEvent) => void>();
  const sent: VoiceCommand[] = [];
  return {
    voice: {
      listen: (listener: (event: VoiceEvent) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      send: (command: VoiceCommand) => {
        sent.push(command);
      },
    },
    sent,
    emit: (event: VoiceEvent) => {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

const CLAUDE_PID = 31269;

interface ClaudeCodeSide {
  configDirectory: string;
  now: () => number;
}

function claudeCodeSide() {
  const configDirectory = mkdtempSync(join(tmpdir(), 'claude-config-'));
  mkdirSync(join(configDirectory, 'sessions'));
  let now = Date.parse('2026-12-02T18:58:59.000Z');
  const status = (value: string) => {
    writeFileSync(
      join(configDirectory, 'sessions', `${String(CLAUDE_PID)}.json`),
      JSON.stringify({
        pid: CLAUDE_PID,
        sessionId: SESSION_ID,
        cwd: FOLDER,
        startedAt: now - 3_600_000,
        version: '2.1.334',
        peerProtocol: 1,
        kind: 'interactive',
        entrypoint: 'cli',
        status: value,
        updatedAt: now,
        statusUpdatedAt: now,
      }),
    );
  };
  return {
    side: { configDirectory, now: () => now } satisfies ClaudeCodeSide,
    status,
    pass: (ms: number) => {
      now += ms;
    },
  };
}

function liveSession(claudeCode: ClaudeCodeSide | null = null) {
  const transcripts = mkdtempSync(join(tmpdir(), 'project-voice-turns-'));
  const transcript = join(transcripts, `${SESSION_ID}.jsonl`);
  writeFileSync(transcript, '');
  const polls: (() => void)[] = [];
  const summaries: ((spoken: string) => void)[] = [];
  const projects = createProjectConversations({
    dataDirectory: transcripts,
    hookUrl: 'http://127.0.0.1:4398/hooks/project-conversation',
    hookSecret: 'secret',
    configDirectoryOf: () => null,
    sessionOptions: () => ({ model: 'opus', effort: 'high' }),
    openTerminal: () => Promise.reject(new Error('the session already runs')),
    commands: { run: () => Promise.resolve({ outcome: 'done', message: null }) },
    record: () => undefined,
    sessions: () => [
      claudeCode === null
        ? runningSession()
        : { ...runningSession(), pid: CLAUDE_PID, configDirectory: claudeCode.configDirectory },
    ],
    history: () => [],
    ...(claudeCode === null
      ? {}
      : {
          presenceOf: (place: { configDirectory: string | null; pid: number; sessionId: string }) =>
            readClaudePresence({ ...place, configDirectory: place.configDirectory ?? '' }),
        }),
    brainFor: ({ target, seen, turnIdPrefix, presence }) =>
      createTerminalBrain({
        target,
        seen,
        turnIdPrefix,
        presence,
        ...(claudeCode === null ? {} : { now: claudeCode.now }),
        commands: { run: () => Promise.resolve({ outcome: 'done', message: null }) },
        gate: { startTurn: () => undefined, items: () => [] },
        utteranceFor: () => null,
        noticeFor: () => Promise.resolve(null),
        waitsForYou: () => false,
        speech: 'final_answer',
        summarize: (_request: AnswerSummaryRequest) =>
          new Promise((resolve) => {
            summaries.push((spoken) => {
              resolve({ spoken, leftOut: false });
            });
          }),
        every: (_delayMs, task) => {
          polls.push(task);
          return () => {
            polls.splice(polls.indexOf(task), 1);
          };
        },
      }),
  });
  projects.follow(FOLDER);
  const attached = () => {
    const current = projects.current(FOLDER);
    if (current === null) throw new Error('no conversation attached');
    return current;
  };
  const brain: Brain = {
    listen: (listener) =>
      projects.listen((event) => {
        listener(event);
      }),
    send: (turn) => {
      attached().brain.send(turn);
    },
    interrupt: (turnId) => {
      projects.interrupt(turnId);
    },
  };
  const voice = rawVoice();
  const clock = manualClock('2026-12-01T19:00:00');
  const captions = new Map<string, AssistantCaption>();
  const statuses: AssistantStatus[] = [];
  const runtime = createAssistantRuntime({
    voice: voice.voice,
    brain,
    settings: () => ({ ...DEFAULT_ASSISTANT_SETTINGS, name: 'Case', projectRequestDelayMs: 0 }),
    persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
    clock,
    newId: sequentialIds('turn'),
    onStatus: (status) => statuses.push(status),
    onCaption: (caption) => captions.set(caption.id, caption),
    onLevels: () => undefined,
    changeSettings: () => undefined,
    onDictation: () => undefined,
  });
  runtime.start();
  runtime.setProjectConversation(attached().conversation);
  runtime.talk('tap');
  let heard = 0;
  const settle = () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  const hook = (payload: object) => {
    projects.observed({ session_id: SESSION_ID, transcript_path: transcript, ...payload });
  };
  return {
    runtime,
    captions,
    clock,
    settle,
    write: (text: string) => {
      appendFileSync(transcript, text);
    },
    say: async (text: string) => {
      heard += 1;
      voice.emit({
        kind: 'utterance',
        utterance: {
          id: `heard-${String(heard)}`,
          text,
          capturedAt: '',
          source: 'microphone',
          overlapsAssistantSpeech: false,
        },
      });
      clock.advance(CONTINUE_WINDOW_MS + 1);
      await settle();
    },
    prompted: (prompt: string) => {
      hook({ hook_event_name: 'UserPromptSubmit', prompt });
    },
    stopped: (lastMessage: string, background = false) => {
      hook({
        hook_event_name: 'Stop',
        last_assistant_message: lastMessage,
        ...(background ? { background_tasks: [{ id: 'a9e10412bc4e46b02', type: 'agent' }] } : {}),
        session_crons: [{ id: '0c867ec7', cron: '*/3 * * * *', prompt: LOOP_TICK }],
      });
    },
    poll: () => {
      for (const task of [...polls]) task();
    },
    summarize: async (spoken: string) => {
      summaries.shift()?.(spoken);
      await settle();
    },
    hangUp: () => {
      runtime.talk('tap');
    },
    spokenTexts: () =>
      voice.sent.flatMap((command) => (command.kind === 'speak' ? [command.text] : [])),
    finishSpeaking: () => {
      for (const command of voice.sent.splice(0)) {
        if (command.kind === 'speak') {
          voice.emit({ kind: 'spoken', speechId: command.speechId, completed: true });
        }
      }
    },
    state: () => runtime.status().state,
    person: (text: string) =>
      [...captions.values()].find((caption) => caption.role === 'person' && caption.text === text),
    reply: (text: string) =>
      [...captions.values()].find(
        (caption) => caption.role === 'assistant' && caption.text === text,
      ),
    replies: () => [...captions.values()].filter((caption) => caption.role === 'assistant'),
  };
}

describe('voice requests to a running project conversation, from the face to the transcript', () => {
  it('a request folded into the running loop turn is answered aloud when that turn ends, and the loop reply never fails', async () => {
    const live = liveSession();
    live.prompted('roda o workflow-loop na SOSU-2179');
    live.write(toolWork('loop-1'));
    await live.say('Me dá um resumo de como você vai executar o card.');
    live.prompted('Me dá um resumo de como você vai executar o card.');
    live.write(queuedCommand('Me dá um resumo de como você vai executar o card.'));
    live.write(toolWork('loop-2'));
    live.poll();
    expect(live.person('Me dá um resumo de como você vai executar o card.')?.outcome).toBe('done');
    live.write(finalAnswer('final', 'Vou corrigir o vencimento e os testes, nessa ordem.'));
    live.stopped('Vou corrigir o vencimento e os testes, nessa ordem.');
    expect(live.reply('Vou corrigir o vencimento e os testes, nessa ordem.')).toMatchObject({
      outcome: 'done',
    });
    expect(live.replies().filter((caption) => caption.outcome === 'failed')).toEqual([]);
    expect(live.replies().filter((caption) => caption.text === '')).toEqual([]);
    live.finishSpeaking();
    expect(live.state()).not.toBe('thinking');
  });

  it('a request asked while the last answer is still being summarized is answered too, and nothing stays open or thinking', async () => {
    const live = liveSession();
    await live.say('Se o script não souber editar, apaga e lança de novo.');
    live.prompted('Se o script não souber editar, apaga e lança de novo.');
    live.write(humanPrompt('Se o script não souber editar, apaga e lança de novo.'));
    live.write(finalAnswer('reviewer', LONG_ANSWER));
    live.stopped(LONG_ANSWER);
    await live.say('Também lança duas horas na outra tarefa.');
    live.prompted('Também lança duas horas na outra tarefa.');
    live.write(humanPrompt('Também lança duas horas na outra tarefa.'));
    live.poll();
    await live.summarize(LONG_ANSWER_SPOKEN);
    expect(live.captions.get('turn-1')).toMatchObject({ role: 'assistant', outcome: 'done' });
    expect(live.captions.get('turn-1')?.text).not.toBe('');
    live.write(finalAnswer('hours', 'Lancei duas horas na SOSU-2174.'));
    live.stopped('Lancei duas horas na SOSU-2174.');
    live.finishSpeaking();
    expect(live.person('Também lança duas horas na outra tarefa.')?.outcome).toBe('done');
    expect(live.reply('Lancei duas horas na SOSU-2174.')).toMatchObject({
      outcome: 'done',
    });
    live.finishSpeaking();
    expect([...live.captions.values()].filter((caption) => caption.outcome === 'open')).toEqual([]);
    expect(live.state()).not.toBe('thinking');
  });

  it('a loop tick that starts in the same second as an answer never silences it, and the tick stays silent', async () => {
    const live = liveSession();
    live.stopped('');
    await live.say('Esse rodapé já existia?');
    live.prompted('Esse rodapé já existia?');
    live.write(humanPrompt('Esse rodapé já existia?'));
    live.write(finalAnswer('footer', 'Ele já existia; só pus três campos a mais.'));
    live.prompted(LOOP_TICK);
    live.stopped('Ele já existia; só pus três campos a mais.');
    live.write(finalAnswer('tick', '⏳ revisor de cobranças: ainda rodando, sem relatório novo.'));
    live.stopped('⏳ revisor de cobranças: ainda rodando, sem relatório novo.');
    live.finishSpeaking();
    expect(live.replies().map((caption) => caption.text)).toEqual([
      'Ele já existia; só pus três campos a mais.',
    ]);
    expect(live.state()).not.toBe('thinking');
  });

  it('with the voice on, an answer that arrives after the person hung up is still shown and spoken', async () => {
    const live = liveSession();
    await live.say('Uma coisa que falta no modo compacto é o botão de calar.');
    live.prompted('Uma coisa que falta no modo compacto é o botão de calar.');
    live.write(humanPrompt('Uma coisa que falta no modo compacto é o botão de calar.'));
    live.hangUp();
    expect(live.runtime.status().conversation).toBe('asleep');
    live.write(backgroundAgent('compact'));
    live.write(
      finalAnswer('compact-final', 'Abri uma frente para pôr o botão de calar no círculo.'),
    );
    live.stopped('Abri uma frente para pôr o botão de calar no círculo.', true);
    expect(live.reply('Abri uma frente para pôr o botão de calar no círculo.')).toMatchObject({
      outcome: 'done',
    });
    expect(live.spokenTexts()).toEqual(['Abri uma frente para pôr o botão de calar no círculo.']);
    live.finishSpeaking();
    expect(live.state()).not.toBe('thinking');
  });

  it('a long request typed as pasted content, answered after a background agent, is spoken, and the next one is too', async () => {
    const live = liveSession();
    await live.say(LONG_REQUEST);
    live.prompted(pasted(LONG_REQUEST));
    live.write(humanPrompt(pasted(LONG_REQUEST)));
    live.write(backgroundAgent('summary-front'));
    live.write(
      finalAnswer('summary-final', 'Boa observação. Abri uma frente para decidir quando resumir.'),
    );
    live.stopped('Boa observação. Abri uma frente para decidir quando resumir.', true);
    expect(live.spokenTexts()).toEqual([
      'Boa observação. Abri uma frente para decidir quando resumir.',
    ]);
    live.finishSpeaking();
    await live.say('E o botão de calar no modo compacto?');
    live.prompted('E o botão de calar no modo compacto?');
    live.write(humanPrompt('E o botão de calar no modo compacto?'));
    live.write(finalAnswer('compact-final', 'Abri outra frente para o botão.'));
    live.stopped('Abri outra frente para o botão.');
    expect(live.spokenTexts()).toEqual(['Abri outra frente para o botão.']);
    live.finishSpeaking();
    expect([...live.captions.values()].filter((caption) => caption.outcome === 'open')).toEqual([]);
    expect(live.state()).not.toBe('thinking');
  });
});

describe('a request the person cancels with Esc in Claude Code', () => {
  const ASKED = 'tem 3 merge requests abertos, aprova os que estiverem prontos';
  const NEXT = 'e o deploy de ontem, subiu?';

  it('Esc before any answer leaves thinking, shows no failure, and the next request is answered', async () => {
    const claudeCode = claudeCodeSide();
    claudeCode.status('idle');
    const live = liveSession(claudeCode.side);
    await live.say(ASKED);
    claudeCode.status('busy');
    live.prompted(ASKED);
    live.write(humanPrompt(ASKED));
    await live.settle();
    expect(live.state()).toBe('thinking');
    for (let waited = 0; waited < 30_000; waited += 100) {
      claudeCode.pass(100);
      live.poll();
    }
    expect(live.state()).toBe('thinking');
    claudeCode.status('shell');
    for (let waited = 0; waited < 2000; waited += 100) {
      claudeCode.pass(100);
      live.poll();
    }
    expect(live.state()).not.toBe('thinking');
    expect(live.person(ASKED)?.outcome).toBe('done');
    expect([...live.captions.values()].some((caption) => caption.outcome === 'failed')).toBe(false);
    expect(live.replies()).toEqual([]);
    await live.say(NEXT);
    claudeCode.status('busy');
    live.prompted(NEXT);
    live.write(humanPrompt(NEXT) + finalAnswer('deploy', 'Subiu, sim.'));
    live.stopped('Subiu, sim.');
    claudeCode.status('idle');
    live.poll();
    expect(live.reply('Subiu, sim.')?.outcome).toBe('done');
    expect(live.spokenTexts()).toContain('Subiu, sim.');
  });
});
