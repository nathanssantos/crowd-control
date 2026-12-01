import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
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

function liveSession() {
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
    sessions: () => [runningSession()],
    history: () => [],
    brainFor: ({ target, seen, turnIdPrefix }) =>
      createTerminalBrain({
        target,
        seen,
        turnIdPrefix,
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
    stopped: (lastMessage: string) => {
      hook({
        hook_event_name: 'Stop',
        last_assistant_message: lastMessage,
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
    expect(live.reply(LONG_ANSWER_SPOKEN)).toMatchObject({ outcome: 'done' });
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
});
