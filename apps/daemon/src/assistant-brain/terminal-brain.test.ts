import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
import type { AssistantCommand, ProposalItem, UserUtterance } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { CommandResult } from './command-channel.ts';
import type { AnswerSummaryRequest } from '@crowd-control/assistant-brain';
import { answeredInTheTerminal } from './service-speech.ts';
import { summaryWordLimit } from './spoken-answer.ts';
import {
  createTerminalBrain,
  mainThreadModel,
  mainThreadTexts,
  NO_ANSWER_TEXT,
  NOT_SEEN,
  NOT_TAKEN,
  PROMPT_SEEN_WAIT_MS,
  QUEUED_TAKE_WAIT_MS,
  NOT_TYPED,
  IDLE_WITHOUT_STOP_WAIT_MS,
  STOP_TEXT_WAIT_MS,
  SERVICE_MARK,
  TERMINAL_CLOSED,
  type TerminalBrainOptions,
  terminalTarget,
} from './terminal-brain.ts';

const TURN: Omit<BrainTurn, 'turnId' | 'text'> = {
  name: 'Vega',
  model: 'sonnet',
  persona: { prompt: '', honesty: 90, humor: 75 },
};

const SAID: UserUtterance = {
  id: 'u1',
  text: 'qual o status do build?',
  capturedAt: '2026-11-28T12:00:00.000Z',
  source: 'microphone',
  overlapsAssistantSpeech: false,
};

function line(entry: object): string {
  return `${JSON.stringify(entry)}\n`;
}

function assistantText(uuid: string, text: string, sidechain = false): string {
  return line({
    type: 'assistant',
    uuid,
    isSidechain: sidechain,
    message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] },
  });
}

function entry(uuid: string, stopReason: string, content: object[]): string {
  return line({
    type: 'assistant',
    uuid,
    isSidechain: false,
    message: {
      id: 'msg_turn',
      role: 'assistant',
      model: 'claude-test',
      stop_reason: stopReason,
      content,
    },
  });
}

function toolWork(uuid: string): string {
  return [
    entry(`${uuid}-thinking`, 'tool_use', [
      { type: 'thinking', thinking: 'pensando', signature: 's' },
    ]),
    entry(`${uuid}-tool`, 'tool_use', [
      { type: 'tool_use', id: `${uuid}-call`, name: 'Bash', input: {} },
    ]),
    line({
      type: 'user',
      uuid: `${uuid}-result`,
      isSidechain: false,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: `${uuid}-call`, content: 'ok' }],
      },
    }),
  ].join('');
}

const TWO_AGENTS_ANSWER = [
  'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo:',
  '',
  '- Um revisa o PR 482 e me devolve os achados.',
  '- Outro roda os testes do serviço em `apps/daemon`.',
  '',
  'Quando os dois voltarem, te conto o resultado.',
].join('\n');
const TWO_AGENTS_SUMMARY =
  'Combinado, seguimos por voz. Pus dois agentes em paralelo: um revisa o PR, o outro roda os testes do serviço. Quando voltarem, eu te conto.';
const LONG_ANSWER = [
  'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo:',
  '',
  '- Um revisa o PR 482 inteiro, arquivo por arquivo, e me devolve os achados separados entre defeito de verdade e gosto pessoal.',
  '- Outro roda os testes do serviço em `apps/daemon` e a prova das telas no navegador, uma vez, no estado final.',
  '',
  'Enquanto eles trabalham, eu sigo com a documentação da decisão e com o registro da medição que fizemos hoje de manhã nas legendas da voz.',
  '',
  'Quando os dois voltarem, eu junto os achados, corrijo o que for defeito e te conto o resultado em poucas frases, sem ler a lista inteira de novo.',
  '',
  'Se algum dos dois travar por mais de dez minutos, eu paro esse agente, olho o registro dele e decido se vale começar de novo ou seguir sem ele.',
  '',
  'Também deixei o card atualizado com o que está em andamento, para você acompanhar de qualquer janela, e marquei a hora em que cada um começou.',
].join('\n');
const LONG_SUMMARY =
  'Combinado, seguimos por voz. Pus dois agentes em paralelo: um revisa o PR, o outro roda os testes. Quando voltarem, eu junto os achados e te conto.';
const LONG_ANSWER_WITH_A_TABLE = [
  LONG_ANSWER,
  '',
  '| arquivo | linhas |',
  '| - | - |',
  '| terminal-brain.ts | 12 |',
].join('\n');

const STOP_SUMMARY = line({ type: 'system', subtype: 'stop_hook_summary', isSidechain: false });

function rig(overrides: Partial<TerminalBrainOptions> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'terminal-brain-'));
  const transcript = join(folder, 'session.jsonl');
  writeFileSync(transcript, assistantText('before', 'Uma resposta de antes.'));
  const commands: AssistantCommand[] = [];
  const started: [UserUtterance | null, string | null][] = [];
  const items: ProposalItem[] = [];
  const events: BrainEvent[] = [];
  let terminal: string | null = 'terminal-1';
  let outcome: CommandResult = { outcome: 'done', message: null };
  let poll: () => void = () => undefined;
  const brain = createTerminalBrain({
    target: () => terminalTarget(terminal),
    commands: {
      run: (command) => {
        commands.push(command);
        return Promise.resolve(outcome);
      },
    },
    gate: {
      startTurn: (utterance, typed) => started.push([utterance, typed ?? null]),
      items: () => items,
    },
    utteranceFor: (text) => (text === SAID.text ? SAID : null),
    noticeFor: () => Promise.resolve(null),
    context: () => Promise.resolve('Memória: nada.'),
    waitsForYou: () => false,
    every: (_delay, task) => {
      poll = task;
      return () => {
        poll = () => undefined;
      };
    },
    ...overrides,
  });
  brain.listen((event) => events.push(event));
  const settle = () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  return {
    brain,
    transcript,
    commands,
    started,
    items,
    events,
    settle,
    poll: () => {
      poll();
    },
    write: (text: string) => {
      appendFileSync(transcript, text);
    },
    closeTerminal: () => {
      terminal = null;
    },
    failCommands: (message: string) => {
      outcome = { outcome: 'failed', message };
    },
  };
}

describe('the transcript of the terminal session', () => {
  it('gives the text blocks of the main thread only', () => {
    expect(mainThreadTexts(assistantText('a', 'Oi.'))).toEqual([{ key: 'a:0', text: 'Oi.' }]);
    expect(mainThreadTexts(assistantText('b', 'Do subagente.', true))).toEqual([]);
    expect(
      mainThreadTexts(
        line({
          type: 'assistant',
          uuid: 'c',
          message: {
            content: [
              { type: 'thinking', thinking: 'pensando' },
              { type: 'tool_use', name: 'Bash', input: {} },
              { type: 'text', text: '  ' },
            ],
          },
        }),
      ),
    ).toEqual([]);
    expect(mainThreadTexts(line({ type: 'user', message: { content: 'oi' } }))).toEqual([]);
    expect(mainThreadTexts('not json')).toEqual([]);
    expect(mainThreadTexts(line({ type: 'assistant', message: { content: 'texto' } }))).toEqual([]);
  });
});

describe('the conversation open in the terminal, written in the face', () => {
  it('a written request is typed in the terminal and reaches the gate as written words', async () => {
    const { brain, commands, started, settle } = rig();
    brain.send({ ...TURN, turnId: 'turn-1', text: 'abre o relatório' });
    await settle();
    expect(commands).toEqual([
      { kind: 'type_into_terminal', terminalId: 'terminal-1', text: 'abre o relatório' },
    ]);
    expect(started).toEqual([[null, 'abre o relatório']]);
  });
});

describe('the conversation open in the terminal, by voice', () => {
  it('a spoken request is typed in the terminal, and each new block after the prompt is spoken once', async () => {
    const { brain, transcript, commands, started, events, settle, poll, write } = rig();
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    await settle();
    expect(commands).toEqual([
      { kind: 'type_into_terminal', terminalId: 'terminal-1', text: SAID.text },
    ]);
    expect(started).toEqual([[SAID, null]]);
    expect(brain.busy()).toBe(true);
    const context = await brain.prompted({ prompt: SAID.text, transcriptPath: transcript });
    expect(context).toBe('Memória: nada.');
    write(line({ type: 'user', message: { content: SAID.text } }));
    write(assistantText('a1', 'Vou olhar.'));
    write(assistantText('side', 'Texto do subagente.', true));
    poll();
    poll();
    write(assistantText('a2', 'O build passou.'));
    brain.stopped({ transcriptPath: transcript });
    expect(events).toEqual([
      { kind: 'started', turnId: 'turn-1', text: SAID.text, source: 'voice' },
      { kind: 'piece', turnId: 'turn-1', text: 'Vou olhar.' },
      { kind: 'piece', turnId: 'turn-1', text: ' O build passou.' },
      { kind: 'done', turnId: 'turn-1', waitsForYou: false },
    ]);
    expect(brain.busy()).toBe(false);
  });

  it('the context goes only when it changed since the last prompt', async () => {
    const { brain, transcript } = rig();
    expect(await brain.prompted({ prompt: 'um', transcriptPath: transcript })).toBe(
      'Memória: nada.',
    );
    brain.stopped({ transcriptPath: transcript });
    expect(await brain.prompted({ prompt: 'dois', transcriptPath: transcript })).toBeNull();
  });

  it('what the gate decided and the project cards go with the prompt, and a new item waits for the person', async () => {
    const { brain, transcript, events, items, write } = rig({
      context: undefined,
      noticeFor: () => Promise.resolve('A pessoa aprovou: mesclar.'),
      attach: (words) => Promise.resolve(`Cartão para: ${words}`),
    });
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    expect(await brain.prompted({ prompt: SAID.text, transcriptPath: transcript })).toBe(
      `A pessoa aprovou: mesclar.\n\nCartão para: ${SAID.text}`,
    );
    items.push({
      id: 'i1',
      state: 'proposed',
      summary: 'Publicar: {"projectId":"shop-4821"}',
      spoken: 'Publicar',
    } as ProposalItem);
    write(assistantText('a1', 'Preciso da sua autorização.'));
    brain.stopped({ transcriptPath: transcript });
    expect(events.map((event) => (event.kind === 'piece' ? event.text : event.kind))).toEqual([
      'started',
      'Preciso da sua autorização.',
      ' Espera sua autorização: Publicar.',
      'done',
    ]);
  });

  it('in English the held item and the rest on the screen are said in English', async () => {
    const { brain, transcript, events, items, write } = rig({ language: () => 'en' });
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    await brain.prompted({ prompt: SAID.text, transcriptPath: transcript });
    items.push({
      id: 'i1',
      state: 'proposed',
      summary: 'x',
      spoken: 'Publish the report',
    } as ProposalItem);
    write(assistantText('a1', 'The build passed.\n\n```\npnpm gate\n```'));
    brain.stopped({ transcriptPath: transcript });
    expect(events.map((event) => (event.kind === 'piece' ? event.text : event.kind))).toEqual([
      'started',
      'The build passed.',
      ' Waiting for your approval: Publish the report.',
      'done',
    ]);
  });

  it('a long answer is spoken short, and ends there without saying the rest is on the screen', async () => {
    const { brain, transcript, events, write } = rig();
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    await brain.prompted({ prompt: SAID.text, transcriptPath: transcript });
    write(assistantText('a1', 'O build passou.\n\n```\npnpm gate\n```\n\nDetalhes abaixo.'));
    brain.stopped({ transcriptPath: transcript });
    expect(events).toEqual([
      { kind: 'started', turnId: 'turn-1', text: SAID.text, source: 'voice' },
      { kind: 'piece', turnId: 'turn-1', text: 'O build passou.' },
      { kind: 'done', turnId: 'turn-1', waitsForYou: false },
    ]);
  });

  it('"para" interrupts the turn in the terminal, and only that turn', async () => {
    const { brain, transcript, commands } = rig();
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    await brain.prompted({ prompt: SAID.text, transcriptPath: transcript });
    brain.interrupt('other');
    brain.interrupt('turn-1');
    expect(commands.at(-1)).toEqual({ kind: 'interrupt_terminal', terminalId: 'terminal-1' });
    expect(commands).toHaveLength(2);
  });

  it('the terminal closing in the middle fails the turn, and the request waiting to be typed too', async () => {
    const { brain, transcript, events } = rig();
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    await brain.prompted({ prompt: SAID.text, transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'turn-2', text: 'e o deploy?' });
    brain.closed();
    expect(events).toEqual([
      { kind: 'started', turnId: 'turn-1', text: SAID.text, source: 'voice' },
      { kind: 'failed', turnId: 'turn-2', reason: TERMINAL_CLOSED },
      { kind: 'failed', turnId: 'turn-1', reason: TERMINAL_CLOSED },
    ]);
    expect(brain.busy()).toBe(false);
  });

  it('a request that does not reach the terminal fails with the reason', async () => {
    const { brain, events, settle, failCommands } = rig();
    failCommands('Nenhuma janela dona do terminal respondeu a tempo.');
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    await settle();
    expect(events).toEqual([
      {
        kind: 'failed',
        turnId: 'turn-1',
        reason: 'Nenhuma janela dona do terminal respondeu a tempo.',
      },
    ]);
  });

  it('with no terminal, a request fails at once', async () => {
    const { brain, events, settle, closeTerminal } = rig();
    closeTerminal();
    brain.send({ ...TURN, turnId: 'turn-1', text: SAID.text });
    brain.interrupt('turn-1');
    await settle();
    expect(events).toEqual([{ kind: 'failed', turnId: 'turn-1', reason: NOT_TYPED }]);
    expect(brain.serviceTurn('o deploy terminou')).toBe(false);
  });
});

describe('the conversation open in the terminal, by keyboard', () => {
  it('a prompt typed in the terminal starts a turn with the typed words, and the answer is spoken', async () => {
    const { brain, transcript, started, events, write } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    write(assistantText('a1', 'Está no ar.'));
    brain.stopped({ transcriptPath: transcript });
    expect(events).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'e o deploy?', source: 'typed' },
      { kind: 'piece', turnId: 'terminal-typed-1', text: 'Está no ar.' },
      { kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false },
    ]);
    expect(started).toEqual([[null, 'e o deploy?']]);
  });

  it('a block already in the transcript before the prompt is never spoken', async () => {
    const { brain, transcript, events } = rig();
    await brain.prompted({ prompt: 'oi', transcriptPath: transcript });
    brain.stopped({ transcriptPath: transcript });
    expect(events.filter((event) => event.kind === 'piece')).toEqual([]);
  });

  it('a new prompt before the stop ends the previous turn first', async () => {
    const { brain, transcript, events, write } = rig();
    await brain.prompted({ prompt: 'um', transcriptPath: transcript });
    write(assistantText('a1', 'Um.'));
    await brain.prompted({ prompt: 'dois', transcriptPath: null });
    brain.stopped({ transcriptPath: null, lastMessage: 'Dois.' });
    expect(events.map((event) => `${event.kind}:${event.turnId}`)).toEqual([
      'started:terminal-typed-1',
      'piece:terminal-typed-1',
      'done:terminal-typed-1',
      'started:terminal-typed-2',
      'piece:terminal-typed-2',
      'done:terminal-typed-2',
    ]);
  });
});

describe('a turn the person interrupts in the terminal', () => {
  const interruptedLine = (text: string) =>
    line({
      type: 'user',
      uuid: 'interrupt',
      isSidechain: false,
      userType: 'external',
      message: { role: 'user', content: [{ type: 'text', text }] },
    });

  it('ends without a word when the transcript records the interrupt, though no stop hook comes', async () => {
    const { brain, transcript, events, write, poll } = rig();
    await brain.prompted({ prompt: 'claude', transcriptPath: transcript });
    write(interruptedLine('[Request interrupted by user]'));
    poll();
    expect(events).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'claude', source: 'typed' },
      { kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false, cut: true },
    ]);
    expect(brain.busy()).toBe(false);
  });

  it('ends without a word when the interrupt comes in the middle of tool work, and a late stop changes nothing', async () => {
    const { brain, transcript, events, write, poll } = rig();
    brain.send({ ...TURN, turnId: 'voice-1', text: 'roda os testes' });
    await brain.prompted({ prompt: 'roda os testes', transcriptPath: transcript });
    write(toolWork('t1'));
    write(interruptedLine('[Request interrupted by user for tool use]'));
    poll();
    brain.stopped({ transcriptPath: transcript, lastMessage: 'Rodando.' });
    expect(turnsOf(events)).toEqual(['started:voice-1', 'done:voice-1']);
  });

  it('an interrupt found only when a stop arrives still ends the turn without a word', async () => {
    const { brain, transcript, events, write } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    write(interruptedLine('[Request interrupted by user]'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'Começando o deploy.' });
    expect(events.map((event) => event.kind)).toEqual(['started', 'done']);
  });

  it('an interrupt found only when the next prompt arrives ends the turn once, without a word', async () => {
    const { brain, transcript, events, write } = rig();
    await brain.prompted({ prompt: 'claude', transcriptPath: transcript });
    write(interruptedLine('[Request interrupted by user]'));
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    expect(events.map((event) => `${event.kind}:${event.turnId}`)).toEqual([
      'started:terminal-typed-1',
      'done:terminal-typed-1',
      'started:terminal-typed-2',
    ]);
  });

  it('stopping it from the face ends it without a word once the interrupt reached the terminal', async () => {
    const { brain, transcript, commands, events, settle } = rig();
    await brain.prompted({ prompt: 'roda tudo', transcriptPath: transcript });
    brain.interrupt('terminal-typed-1');
    await settle();
    expect(commands.at(-1)).toEqual({ kind: 'interrupt_terminal', terminalId: 'terminal-1' });
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false });
    expect(brain.busy()).toBe(false);
  });

  it('stopping it from the face keeps it open when the interrupt did not reach the terminal', async () => {
    const { brain, transcript, events, settle, failCommands } = rig();
    await brain.prompted({ prompt: 'roda tudo', transcriptPath: transcript });
    failCommands('a janela não respondeu');
    brain.interrupt('terminal-typed-1');
    await settle();
    expect(events.map((event) => event.kind)).toEqual(['started']);
    expect(brain.busy()).toBe(true);
  });

  it('a subagent interrupted inside the turn does not end it', async () => {
    const { brain, transcript, events, write, poll } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    write(
      line({
        type: 'user',
        isSidechain: true,
        message: {
          role: 'user',
          content: [{ type: 'text', text: '[Request interrupted by user]' }],
        },
      }),
    );
    poll();
    expect(brain.busy()).toBe(true);
    expect(events.map((event) => event.kind)).toEqual(['started']);
  });
});

describe('a spoken request typed while Claude Code is still working', () => {
  it('waits in the terminal, and its start is reported only when Claude Code takes it', async () => {
    const { brain, transcript, events } = rig();
    await brain.prompted({ prompt: 'roda os testes', transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'turn-2', text: 'e olha o lint' });
    expect(events.map((event) => `${event.kind}:${event.turnId}`)).toEqual([
      'started:terminal-typed-1',
    ]);
    brain.stopped({ transcriptPath: null, lastMessage: 'Os testes passaram.' });
    await brain.prompted({ prompt: 'e olha o lint', transcriptPath: null });
    expect(events.map((event) => `${event.kind}:${event.turnId}`)).toEqual([
      'started:terminal-typed-1',
      'piece:terminal-typed-1',
      'done:terminal-typed-1',
      'started:turn-2',
    ]);
    expect(events.at(-1)).toMatchObject({ source: 'voice', text: 'e olha o lint' });
  });
});

describe('what the terminal reports about itself', () => {
  it('the effort and the mode come from the hooks, and the model from the messages of the main thread', async () => {
    const seen: object[] = [];
    const { brain, transcript, write } = rig({ seen: (report) => seen.push(report) });
    await brain.prompted({
      prompt: 'oi',
      transcriptPath: transcript,
      permissionMode: 'plan',
      effort: 'high',
    });
    write(
      line({
        type: 'assistant',
        uuid: 'm1',
        isSidechain: true,
        message: { model: 'claude-haiku-5', content: [{ type: 'text', text: 'Do subagente.' }] },
      }),
    );
    write(
      line({
        type: 'assistant',
        uuid: 'm2',
        message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Oi.' }] },
      }),
    );
    write(
      line({
        type: 'assistant',
        uuid: 'm3',
        message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', name: 'Bash' }] },
      }),
    );
    brain.stopped({ transcriptPath: transcript, permissionMode: null, effort: null });
    expect(seen).toEqual([
      { effort: 'high', permissionMode: 'plan' },
      { model: 'claude-opus-5-5' },
    ]);
    expect(mainThreadModel('not json')).toBeNull();
    expect(mainThreadModel(line({ type: 'assistant', message: { model: '' } }))).toBeNull();
  });
});

describe('a notice of the service while the conversation is in the terminal', () => {
  it('is typed in the terminal marked as from the service, and its answer is spoken without words of the person', async () => {
    const { brain, transcript, commands, events, started, write, settle } = rig();
    expect(brain.serviceTurn('o deploy terminou')).toBe(true);
    await settle();
    const text = `${SERVICE_MARK} o deploy terminou`;
    expect(commands).toEqual([{ kind: 'type_into_terminal', terminalId: 'terminal-1', text }]);
    expect(await brain.prompted({ prompt: text, transcriptPath: transcript })).toBe(
      'Memória: nada.',
    );
    write(assistantText('a1', 'O deploy terminou.'));
    brain.stopped({ transcriptPath: transcript });
    expect(events[0]).toEqual({
      kind: 'started',
      turnId: 'terminal-service-1',
      text,
      source: 'service',
    });
    expect(started).toEqual([[null, null]]);
  });
});

describe('a conversation the service did not open', () => {
  it('a spoken request is typed into the running session, and stop interrupts that session', async () => {
    const { brain, commands, settle, transcript } = rig({
      target: () => ({ kind: 'session', sessionId: 'session-7' }),
    });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'abre o relatório' });
    await settle();
    expect(commands).toEqual([
      { kind: 'type_into_session', sessionId: 'session-7', text: 'abre o relatório' },
    ]);
    await brain.prompted({ prompt: 'abre o relatório', transcriptPath: transcript });
    brain.interrupt('voice-1');
    expect(commands.at(-1)).toEqual({ kind: 'interrupt_session', sessionId: 'session-7' });
  });

  it('a session it cannot reach fails the turn with the reason, and types nothing', async () => {
    const { brain, commands, events, settle } = rig({
      target: () => ({ kind: 'unreachable', message: 'Fora do VS Code.' }),
    });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'abre o relatório' });
    await settle();
    expect(commands).toEqual([]);
    expect(events.at(-1)).toEqual({
      kind: 'failed',
      turnId: 'voice-1',
      reason: 'Fora do VS Code.',
    });
    expect(brain.serviceTurn('aviso')).toBe(false);
  });
});

describe('a long turn of a busy session', () => {
  const pieces = (events: BrainEvent[]) =>
    events.flatMap((event) => (event.kind === 'piece' ? [event.text.trim()] : []));

  it('tool work is silent, text between tools is spoken by its opening, and the last text is found after the stop', async () => {
    const { brain, transcript, events, poll, write } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(toolWork('first'));
    poll();
    expect(pieces(events)).toEqual([]);
    expect(
      await brain.prompted({
        prompt: '<teammate-message>o revisor terminou</teammate-message>',
        transcriptPath: transcript,
        source: 'system',
      }),
    ).toBeNull();
    write(
      entry('between', 'tool_use', [
        {
          type: 'text',
          text: 'Rodei os testes. Três falharam. Vou abrir o primeiro e ver o log inteiro.',
        },
      ]),
    );
    write(toolWork('second'));
    poll();
    expect(pieces(events)).toEqual(['Rodei os testes. Três falharam.']);
    brain.stopped({ transcriptPath: transcript, backgroundWork: false });
    expect(events.some((event) => event.kind === 'done')).toBe(false);
    write(
      entry('final', 'end_turn', [{ type: 'text', text: 'O deploy está verde.\n\n| tabela |' }]),
    );
    write(STOP_SUMMARY);
    poll();
    expect(pieces(events)).toEqual(['Rodei os testes. Três falharam.', 'O deploy está verde.']);
    expect(events.map((event) => event.kind)).toEqual(['started', 'piece', 'piece', 'done']);
  });

  it('the stop hook carries the last message: it is spoken at once, and once even when the transcript has it too', async () => {
    const { brain, transcript, events, poll, write } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(toolWork('first'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'O deploy está verde.' });
    write(entry('final', 'end_turn', [{ type: 'text', text: 'O deploy está verde.' }]));
    poll();
    expect(pieces(events)).toEqual(['O deploy está verde.']);
    expect(events.at(-1)).toMatchObject({ kind: 'done' });
  });

  it('a turn whose text never arrives ends as not found after the bound, never as an empty answer', async () => {
    const warnings: string[] = [];
    const { brain, transcript, events, poll, write } = rig({
      warn: (message) => warnings.push(message),
    });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(toolWork('first'));
    brain.stopped({ transcriptPath: transcript });
    for (let waited = 0; waited < STOP_TEXT_WAIT_MS - 100; waited += 100) poll();
    expect(events.map((event) => event.kind)).toEqual(['started']);
    poll();
    expect(events.at(-1)).toEqual({
      kind: 'failed',
      turnId: 'terminal-typed-1',
      reason: NO_ANSWER_TEXT,
    });
    expect(events.some((event) => event.kind === 'done')).toBe(false);
    expect(warnings).toEqual([expect.stringContaining('no answer text')]);
  });

  it('a stop that pauses for background work with nothing said yet keeps the answer open for the next stop', async () => {
    const { brain, transcript, events, poll, write } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(toolWork('first'));
    brain.stopped({ transcriptPath: transcript, backgroundWork: true });
    for (let waited = 0; waited <= STOP_TEXT_WAIT_MS; waited += 100) poll();
    expect(events.map((event) => event.kind)).toEqual(['started']);
    await brain.prompted({
      prompt: '<task-notification>pronto</task-notification>',
      transcriptPath: transcript,
    });
    write(entry('final', 'end_turn', [{ type: 'text', text: 'O deploy está verde.' }]));
    brain.stopped({ transcriptPath: transcript, backgroundWork: false });
    expect(pieces(events)).toEqual(['O deploy está verde.']);
    expect(events.map((event) => event.kind)).toEqual(['started', 'piece', 'done']);
  });

  it('a prompt the engine injects never closes the person turn nor opens one of its own', async () => {
    const { brain, transcript, events } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    await brain.prompted({
      prompt: 'o agente terminou',
      transcriptPath: transcript,
      source: 'system',
    });
    await brain.prompted({
      prompt: '<task-notification>x</task-notification>',
      transcriptPath: transcript,
    });
    expect(events).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'e o deploy?', source: 'typed' },
    ]);
  });
});

describe('a project conversation speaks only its final answer', () => {
  const pieces = (events: BrainEvent[]) =>
    events.flatMap((event) => (event.kind === 'piece' ? [event.text.trim()] : []));
  const thinking = (uuid: string, text: string) =>
    entry(uuid, 'tool_use', [{ type: 'thinking', thinking: text, signature: 's' }]);
  const redacted = (uuid: string) =>
    entry(uuid, 'tool_use', [{ type: 'redacted_thinking', data: 'x' }]);

  it('thoughts, text between tools and tool work are silent; a short final answer is spoken whole', async () => {
    const { brain, transcript, events, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(thinking('t1', 'Let me check the deploy logs first.'));
    write(redacted('t2'));
    write(entry('between', 'tool_use', [{ type: 'text', text: 'Now I will run the tests.' }]));
    write(toolWork('first'));
    poll();
    expect(pieces(events)).toEqual([]);
    write(
      entry('final', 'end_turn', [
        { type: 'text', text: 'O deploy está verde. Os testes passaram. Detalhes no terminal.' },
      ]),
    );
    brain.stopped({ transcriptPath: transcript });
    expect(pieces(events)).toEqual([
      'O deploy está verde. Os testes passaram. Detalhes no terminal.',
    ]);
    expect(events.at(-1)).toMatchObject({ kind: 'done' });
  });

  it('a final answer written in another language is not read with this voice: a fixed line says it is in the terminal', async () => {
    const { brain, transcript, events } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: 'The deploy is green and the tests passed. I will watch it for you.',
    });
    expect(pieces(events)).toEqual([answeredInTheTerminal('pt-BR')]);
  });

  it('the stop message is the final answer, and a text that never ended the turn is never spoken', async () => {
    const { brain, transcript, events, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(entry('between', 'tool_use', [{ type: 'text', text: 'Vou olhar os logs agora.' }]));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'Está tudo no ar.' });
    expect(pieces(events)).toEqual(['Está tudo no ar.']);
  });

  it('when the turn ends without its final text, the last text between tools is still not spoken', async () => {
    const { brain, transcript, events, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(entry('between', 'tool_use', [{ type: 'text', text: 'Vou olhar os logs agora.' }]));
    write(toolWork('first'));
    brain.stopped({ transcriptPath: transcript });
    for (let waited = 0; waited <= STOP_TEXT_WAIT_MS; waited += 100) poll();
    expect(pieces(events)).toEqual([]);
    expect(events.at(-1)).toMatchObject({ kind: 'failed', reason: NO_ANSWER_TEXT });
  });

  it('a short final answer of a few paragraphs is spoken whole at once, and the model is never called', () => {
    const asked: AnswerSummaryRequest[] = [];
    const { brain, transcript, events } = rig({
      speech: 'final_answer',
      summarize: (request) => {
        asked.push(request);
        return Promise.resolve({ spoken: TWO_AGENTS_SUMMARY, leftOut: false });
      },
    });
    void brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: TWO_AGENTS_ANSWER });
    expect(asked).toEqual([]);
    expect(pieces(events)).toEqual([
      'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo: Um revisa o PR 482 e me devolve os achados. Outro roda os testes do serviço em apps/daemon. Quando os dois voltarem, te conto o resultado.',
    ]);
    expect(events.at(-1)).toMatchObject({ kind: 'done' });
  });

  it('a long final answer is spoken as its summary, made from the masked answer in the voice language', async () => {
    const asked: AnswerSummaryRequest[] = [];
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      mask: (text) => text.replaceAll('sk-live-1', '[segredo]'),
      summarize: (request) => {
        asked.push(request);
        return Promise.resolve({ spoken: LONG_SUMMARY, leftOut: false });
      },
    });
    await brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: `${LONG_ANSWER} sk-live-1` });
    expect(brain.busy()).toBe(true);
    expect(pieces(events)).toEqual([]);
    await settle();
    const masked = `${LONG_ANSWER} [segredo]`;
    expect(asked).toEqual([
      { answer: masked, language: 'pt-BR', maxWords: summaryWordLimit(masked, 'long') },
    ]);
    expect(pieces(events)).toEqual([LONG_SUMMARY]);
    expect(events.at(-1)).toMatchObject({ kind: 'done' });
    expect(brain.busy()).toBe(false);
  });

  it('a summary that leaves content out ends with the summary, never saying the rest is on the screen', async () => {
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      summarize: () => Promise.resolve({ spoken: LONG_SUMMARY, leftOut: true }),
    });
    await brain.prompted({ prompt: 'e a fala?', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: LONG_ANSWER_WITH_A_TABLE });
    await settle();
    expect(pieces(events)).toEqual([LONG_SUMMARY]);
  });

  it('a final answer written in another language is summarized in the voice language', async () => {
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      summarize: () =>
        Promise.resolve({ spoken: 'O deploy está verde e eu vou acompanhar.', leftOut: false }),
    });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: 'The deploy is green and the tests passed. I will watch it for you.',
    });
    await settle();
    expect(pieces(events)).toEqual(['O deploy está verde e eu vou acompanhar.']);
  });

  it('when the summary fails, the answer is spoken by whole thoughts, never stopping at a colon', async () => {
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      summarize: () => Promise.resolve(null),
    });
    await brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: LONG_ANSWER });
    await settle();
    const said = pieces(events);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('ao mesmo tempo: Um revisa o PR 482');
    expect(said[0]).toContain('Outro roda os testes do serviço');
    expect(said.join(' ')).not.toContain('O resto está na tela');
  });

  it('a summary that is not used leaves its reason in the brain warnings, and the fallback is spoken', async () => {
    const warnings: string[] = [];
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      summarize: () => Promise.resolve(null),
      warn: (message) => warnings.push(message),
    });
    await brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: LONG_ANSWER });
    await settle();
    expect(pieces(events)).toHaveLength(1);
    expect(warnings).toEqual([
      expect.stringMatching(/^spoken summary not used: unreadable after \d+ ms$/u),
    ]);
  });

  it('"para" while the summary is being made drops it, and nothing is spoken late', async () => {
    let answer: (summary: { spoken: string; leftOut: boolean }) => void = (_summary) => undefined;
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      summarize: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'toca por voz' });
    await settle();
    await brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: LONG_ANSWER });
    brain.interrupt('voice-1');
    answer({ spoken: LONG_SUMMARY, leftOut: false });
    await settle();
    expect(pieces(events)).toEqual([]);
    expect(events.some((event) => event.kind === 'done')).toBe(false);
    expect(brain.busy()).toBe(false);
  });

  it('a prompt typed before the summary arrives never leaves the old answer open: it ends before the new turn starts', async () => {
    let answer: (summary: { spoken: string; leftOut: boolean }) => void = (_summary) => undefined;
    const { brain, transcript, events, settle } = rig({
      speech: 'final_answer',
      summarize: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    await brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript, source: 'user' });
    brain.stopped({ transcriptPath: transcript, lastMessage: LONG_ANSWER });
    await brain.prompted({ prompt: 'e agora?', transcriptPath: transcript, source: 'user' });
    expect(turnsOf(events)).toEqual(['started:terminal-typed-1']);
    answer({ spoken: LONG_SUMMARY, leftOut: false });
    await settle();
    expect(turnsOf(events)).toEqual([
      'started:terminal-typed-1',
      'piece:terminal-typed-1',
      'done:terminal-typed-1',
      'started:terminal-typed-2',
    ]);
  });

  it('a thought is never spoken nor captioned, in either mode', async () => {
    const { brain, transcript, events, poll, write } = rig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript, source: 'user' });
    write(thinking('t1', 'Let me think about the deploy.'));
    poll();
    expect(pieces(events)).toEqual([]);
  });
});

describe('a turn Claude Code starts on its own schedule', () => {
  const LOOP_PROMPT = '/workflow-loop resume skills';
  const IDLE_TICK = '⏳ Itens 2, 9 e 12 em curso — sem novidade.';
  const pieces = (events: BrainEvent[]) =>
    events.flatMap((event) => (event.kind === 'piece' ? [event.text.trim()] : []));
  const scheduled = (prompts: string[]) => ({ transcriptPath: null, scheduledPrompts: prompts });

  it('a prompt a scheduled task fires is not captioned as the person, and its answer is not spoken', async () => {
    const { brain, transcript, events } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'agenda o loop', transcriptPath: transcript });
    brain.stopped({ ...scheduled([LOOP_PROMPT]), lastMessage: 'Agendei o loop.' });
    expect(await brain.prompted({ prompt: LOOP_PROMPT, transcriptPath: transcript })).toBeNull();
    brain.stopped({ ...scheduled([LOOP_PROMPT]), lastMessage: 'Os itens 2 e 9 seguem em curso.' });
    expect(events).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'agenda o loop', source: 'typed' },
      { kind: 'piece', turnId: 'terminal-typed-1', text: 'Agendei o loop.' },
      { kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false },
    ]);
    expect(brain.busy()).toBe(false);
  });

  it('a slash command with more words is the person, and the scheduled command is the person again once its task is gone', async () => {
    const { brain, transcript, events } = rig({ speech: 'final_answer' });
    brain.stopped(scheduled([LOOP_PROMPT]));
    await brain.prompted({
      prompt: `${LOOP_PROMPT} e me diz o status`,
      transcriptPath: transcript,
    });
    brain.stopped({ ...scheduled([LOOP_PROMPT]), lastMessage: 'Dois itens em curso.' });
    brain.stopped(scheduled([]));
    await brain.prompted({ prompt: LOOP_PROMPT, transcriptPath: transcript });
    brain.stopped({ ...scheduled([]), lastMessage: 'Retomei o loop.' });
    expect(events.filter((event) => event.kind === 'started')).toEqual([
      {
        kind: 'started',
        turnId: 'terminal-typed-1',
        text: `${LOOP_PROMPT} e me diz o status`,
        source: 'typed',
      },
      { kind: 'started', turnId: 'terminal-typed-2', text: LOOP_PROMPT, source: 'typed' },
    ]);
    expect(pieces(events)).toEqual(['Dois itens em curso.', 'Retomei o loop.']);
  });

  it('a stop that does not report the scheduled tasks keeps the ones it knew', async () => {
    const { brain, transcript, events } = rig({ speech: 'final_answer' });
    brain.stopped(scheduled([LOOP_PROMPT]));
    brain.stopped({ transcriptPath: null });
    await brain.prompted({ prompt: LOOP_PROMPT, transcriptPath: transcript });
    expect(events).toEqual([]);
  });

  it('a scheduled prompt closes a person turn left open as before, and the tick answer never becomes its answer', async () => {
    const { brain, transcript, events, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    write(toolWork('first'));
    brain.stopped({ transcriptPath: transcript, backgroundWork: true, scheduledPrompts: ['/prs'] });
    await brain.prompted({ prompt: '/prs', transcriptPath: transcript });
    brain.stopped({ ...scheduled(['/prs']), lastMessage: 'Os PRs seguem verdes.' });
    expect(pieces(events)).toEqual([]);
    expect(events.map((event) => event.kind)).toEqual(['started', 'failed']);
  });

  it('a final answer that starts with the hourglass is not spoken, even to a typed prompt', async () => {
    const { brain, transcript, events } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'e o loop?', transcriptPath: transcript });
    brain.stopped({ transcriptPath: transcript, lastMessage: IDLE_TICK });
    expect(events).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'e o loop?', source: 'typed' },
      { kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false },
    ]);
  });

  it('an answer whose first block starts with the hourglass is silent to its end, and a stop with background work still closes it', async () => {
    const { brain, transcript, events, poll, write } = rig();
    await brain.prompted({ prompt: 'e o loop?', transcriptPath: transcript });
    write(assistantText('tick', IDLE_TICK));
    poll();
    write(assistantText('more', 'O item 12 espera revisão.'));
    brain.stopped({ transcriptPath: transcript, backgroundWork: true });
    expect(pieces(events)).toEqual([]);
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false });
    expect(brain.busy()).toBe(false);
  });

  it('an hourglass later in a spoken answer is spoken like any text', async () => {
    const { brain, transcript, events, poll, write } = rig();
    await brain.prompted({ prompt: 'e o loop?', transcriptPath: transcript });
    write(assistantText('first', 'Retomei o loop.'));
    poll();
    write(assistantText('tick', IDLE_TICK));
    brain.stopped({ transcriptPath: transcript });
    expect(pieces(events)).toEqual(['Retomei o loop.', IDLE_TICK]);
  });

  it('a notice of the service still goes through while the scheduled task runs', async () => {
    const { brain, transcript, events, settle, write } = rig({ speech: 'final_answer' });
    brain.stopped(scheduled([LOOP_PROMPT]));
    await brain.prompted({ prompt: LOOP_PROMPT, transcriptPath: transcript });
    expect(brain.serviceTurn('a sessão pergunta qual item seguir')).toBe(true);
    await settle();
    const text = `${SERVICE_MARK} a sessão pergunta qual item seguir`;
    await brain.prompted({ prompt: text, transcriptPath: transcript });
    write(queuedCommand(text));
    brain.stopped({
      ...scheduled([LOOP_PROMPT]),
      lastMessage: 'A sessão pergunta qual item seguir.',
    });
    expect(events.map((event) => event.kind)).toEqual(['started', 'piece', 'done']);
    expect(events[0]).toMatchObject({ source: 'service' });
  });
});

const LOOP_TICK = '/workflow-loop resume SOSU-2179';
const LOOP_TICK_ENTRY = [
  '<command-message>workflow-loop</command-message>',
  '<command-name>/workflow-loop</command-name>',
  '<command-args>resume SOSU-2179</command-args>',
].join('\n');
const STILL_RUNNING_TICK =
  '⏳ revisor de cobranças, testes, acessibilidade: ainda rodando, sem relatório novo.';
const HAND_BACK =
  '<agent-message from="a9e10412bc4e46b02">\n[Subagent hand-back] The text below is the final report of a subagent this session delegated to.\n  ## Verdict\n  CHANGES REQUIRED.\n</agent-message>';
const TASK_NOTIFICATION =
  '<task-notification>\n<task-id>a9e10412bc4e46b02</task-id>\n<status>completed</status>\n<summary>Agent "Test review SOSU-2179" finished</summary>\n</task-notification>';

function enqueued(content: string): string {
  return line({
    type: 'queue-operation',
    operation: 'enqueue',
    timestamp: '2026-12-01T19:02:58.698Z',
    content,
  });
}

function absorbedMidTurn(content: string): string {
  return line({
    type: 'queue-operation',
    operation: 'remove',
    timestamp: '2026-12-01T19:03:04.882Z',
    content,
    reason: 'absorbed_mid_turn',
  });
}

function dequeued(): string {
  return line({
    type: 'queue-operation',
    operation: 'dequeue',
    timestamp: '2026-12-01T19:30:05.232Z',
  });
}

function queuedCommand(
  prompt: string,
  kind: 'human' | 'peer' | 'task-notification' = 'human',
): string {
  return line({
    parentUuid: '2bc5e9cf-2533-4f09-90a1-7bf5cce80f7f',
    isSidechain: false,
    attachment: {
      type: 'queued_command',
      prompt,
      source_uuid: 'efe425ec-49fb-4725-9528-5377c66e733e',
      delivery_id: 'a45e617a-0aeb-481d-9051-4527561289d4',
      commandMode: kind === 'task-notification' ? 'task-notification' : 'prompt',
      origin: { kind },
      timestamp: '2026-12-01T19:02:58.691Z',
      ...(kind === 'human' ? { humanTurn: true } : {}),
    },
    type: 'attachment',
    uuid: 'efe295c9-6c8e-47fa-b1bf-920043cd6a34',
    timestamp: '2026-12-01T19:02:58.691Z',
  });
}

function humanPrompt(uuid: string, text: string): string {
  return line({
    parentUuid: '5e591ef0-83b2-477a-89b1-7db6e35e67dc',
    isSidechain: false,
    promptId: `${uuid}-prompt`,
    type: 'user',
    message: { role: 'user', content: text },
    uuid,
    timestamp: '2026-12-01T19:19:49.793Z',
    permissionMode: 'auto',
    origin: { kind: 'human' },
    promptSource: 'typed',
    turnOrigin: 'human',
  });
}

function scheduledPrompt(uuid: string): string {
  return [
    line({
      type: 'system',
      subtype: 'scheduled_task_fire',
      isSidechain: false,
      uuid: `${uuid}-fire`,
    }),
    line({
      parentUuid: `${uuid}-fire`,
      isSidechain: false,
      type: 'user',
      message: { role: 'user', content: LOOP_TICK_ENTRY },
      uuid,
      wakeupSource: 'schedule_wakeup',
      turnOrigin: 'scheduled',
    }),
    line({
      parentUuid: uuid,
      isSidechain: false,
      type: 'user',
      message: { role: 'user', content: [{ type: 'text', text: 'Base directory for this skill' }] },
      isMeta: true,
      uuid: `${uuid}-meta`,
    }),
  ].join('');
}

function finalAnswer(uuid: string, text: string): string {
  return [
    entry(uuid, 'end_turn', [{ type: 'text', text }]),
    STOP_SUMMARY,
    line({ type: 'system', subtype: 'turn_duration', isSidechain: false, durationMs: 334196 }),
  ].join('');
}

const turnsOf = (events: BrainEvent[]) => events.map((event) => `${event.kind}:${event.turnId}`);
const piecesOf = (events: BrainEvent[]) =>
  events.flatMap((event) =>
    event.kind === 'piece' ? [`${event.turnId}:${event.text.trim()}`] : [],
  );

describe('a spoken request Claude Code folds into the turn it is running', () => {
  const LOOP = 'roda o workflow-loop na SOSU-2179';
  const SUMMARY_ASKED = 'Me dá um resumo aí de como você vai executar o card.';
  const ASKED_AGAIN = 'Eu te pedi o resumo, cara. Você não vai falar o resumo?';
  const THE_PLAN = 'Vou corrigir o vencimento, os seis tipos e os testes, nessa ordem.';

  it('stays open while the turn runs, and the final answer of that turn is spoken as its reply', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: LOOP, transcriptPath: transcript });
    write(toolWork('loop'));
    brain.send({ ...TURN, turnId: 'voice-1', text: SUMMARY_ASKED });
    await settle();
    await brain.prompted({ prompt: SUMMARY_ASKED, transcriptPath: transcript });
    write(enqueued(SUMMARY_ASKED) + queuedCommand(SUMMARY_ASKED) + absorbedMidTurn(SUMMARY_ASKED));
    write(toolWork('more'));
    poll();
    expect(turnsOf(events)).toEqual([
      'started:terminal-typed-1',
      'done:terminal-typed-1',
      'started:voice-1',
    ]);
    write(finalAnswer('final', THE_PLAN));
    brain.stopped({ transcriptPath: transcript, lastMessage: THE_PLAN });
    expect(piecesOf(events)).toEqual([`voice-1:${THE_PLAN}`]);
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 'voice-1', waitsForYou: false });
    expect(events.some((event) => event.kind === 'failed')).toBe(false);
    expect(brain.busy()).toBe(false);
  });

  it('a second spoken request folded into the same turn takes the reply, and the first closes without words, never as failed', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: LOOP, transcriptPath: transcript });
    for (const [turnId, said] of [
      ['voice-1', SUMMARY_ASKED],
      ['voice-2', ASKED_AGAIN],
    ] as const) {
      brain.send({ ...TURN, turnId, text: said });
      await settle();
      await brain.prompted({ prompt: said, transcriptPath: transcript });
      write(enqueued(said) + queuedCommand(said) + toolWork(turnId));
      poll();
    }
    write(finalAnswer('final', THE_PLAN));
    brain.stopped({ transcriptPath: transcript, lastMessage: THE_PLAN });
    expect(turnsOf(events)).toEqual([
      'started:terminal-typed-1',
      'done:terminal-typed-1',
      'started:voice-1',
      'done:voice-1',
      'started:voice-2',
      'piece:voice-2',
      'done:voice-2',
    ]);
  });

  it('is found even when Claude Code wrote the folded request before its prompt hook arrived', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: LOOP, transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'voice-1', text: SUMMARY_ASKED });
    await settle();
    write(enqueued(SUMMARY_ASKED) + queuedCommand(SUMMARY_ASKED));
    poll();
    await brain.prompted({ prompt: SUMMARY_ASKED, transcriptPath: transcript });
    write(finalAnswer('final', THE_PLAN));
    brain.stopped({ transcriptPath: transcript, lastMessage: THE_PLAN });
    expect(piecesOf(events)).toEqual([`voice-1:${THE_PLAN}`]);
    expect(events.some((event) => event.kind === 'failed')).toBe(false);
  });

  it('one typed while the turn runs but taken as the next turn is answered by that next turn, never by the running one', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'roda os testes', transcriptPath: transcript });
    write(toolWork('tests'));
    brain.send({ ...TURN, turnId: 'voice-1', text: 'e olha o lint' });
    await settle();
    await brain.prompted({ prompt: 'e olha o lint', transcriptPath: transcript });
    write(enqueued('e olha o lint'));
    write(finalAnswer('tests-final', 'Os testes passaram.'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'Os testes passaram.' });
    write(dequeued() + humanPrompt('lint-prompt', 'e olha o lint'));
    poll();
    write(finalAnswer('lint-final', 'O lint passou.'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'O lint passou.' });
    expect(piecesOf(events)).toEqual([
      'terminal-typed-1:Os testes passaram.',
      'voice-1:O lint passou.',
    ]);
    expect(turnsOf(events)).toEqual([
      'started:terminal-typed-1',
      'piece:terminal-typed-1',
      'done:terminal-typed-1',
      'started:voice-1',
      'piece:voice-1',
      'done:voice-1',
    ]);
  });

  it('one Claude Code never takes fails with the reason once the session sat idle for the bound, and never stays open', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'roda os testes', transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'e olha o lint' });
    await settle();
    await brain.prompted({ prompt: 'e olha o lint', transcriptPath: transcript });
    write(enqueued('e olha o lint') + finalAnswer('tests-final', 'Os testes passaram.'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'Os testes passaram.' });
    for (let waited = 0; waited < QUEUED_TAKE_WAIT_MS - 100; waited += 100) poll();
    expect(events.some((event) => event.turnId === 'voice-1')).toBe(false);
    expect(brain.busy()).toBe(true);
    poll();
    expect(events.at(-1)).toEqual({ kind: 'failed', turnId: 'voice-1', reason: NOT_TAKEN });
    expect(brain.busy()).toBe(false);
  });

  it('hand-backs and task notifications queued into the same turn never close nor take the pending reply', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'A gente não pegou o aval do produto ainda.' });
    await settle();
    await brain.prompted({
      prompt: 'A gente não pegou o aval do produto ainda.',
      transcriptPath: transcript,
    });
    write(toolWork('work'));
    await brain.prompted({ prompt: HAND_BACK, transcriptPath: transcript });
    await brain.prompted({ prompt: TASK_NOTIFICATION, transcriptPath: transcript });
    write(enqueued(HAND_BACK) + queuedCommand(HAND_BACK, 'peer'));
    write(enqueued(TASK_NOTIFICATION) + queuedCommand(TASK_NOTIFICATION, 'task-notification'));
    brain.send({
      ...TURN,
      turnId: 'voice-2',
      text: 'Se o script não souber editar, apaga e lança de novo.',
    });
    await settle();
    await brain.prompted({
      prompt: 'Se o script não souber editar, apaga e lança de novo.',
      transcriptPath: transcript,
    });
    write(queuedCommand('Se o script não souber editar, apaga e lança de novo.'));
    poll();
    write(finalAnswer('final', 'O revisor de testes pediu mudanças.'));
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: 'O revisor de testes pediu mudanças.',
    });
    expect(turnsOf(events)).toEqual([
      'started:voice-1',
      'done:voice-1',
      'started:voice-2',
      'piece:voice-2',
      'done:voice-2',
    ]);
  });
});

describe('the turns that follow an answer still being summarized', () => {
  it('a spoken request is always reported when Claude Code takes it, even with nothing else running', async () => {
    const { brain, transcript, events, settle } = rig({ speech: 'final_answer' });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'Aquele Z do horário não é para mostrar.' });
    await settle();
    await brain.prompted({
      prompt: 'Aquele Z do horário não é para mostrar.',
      transcriptPath: transcript,
    });
    expect(events).toEqual([
      {
        kind: 'started',
        turnId: 'voice-1',
        text: 'Aquele Z do horário não é para mostrar.',
        source: 'voice',
      },
    ]);
  });

  it('a new spoken request never drops the summary on the way: the old answer ends spoken, then the new turn starts', async () => {
    let answer: (summary: { spoken: string; leftOut: boolean }) => void = (_summary) => undefined;
    const { brain, transcript, events, settle, write } = rig({
      speech: 'final_answer',
      summarize: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'toca por voz' });
    await settle();
    await brain.prompted({ prompt: 'toca por voz', transcriptPath: transcript });
    write(finalAnswer('final', LONG_ANSWER));
    brain.stopped({ transcriptPath: transcript, lastMessage: LONG_ANSWER });
    brain.send({ ...TURN, turnId: 'voice-2', text: 'Também lança duas horas na outra tarefa.' });
    await settle();
    await brain.prompted({
      prompt: 'Também lança duas horas na outra tarefa.',
      transcriptPath: transcript,
    });
    expect(turnsOf(events)).toEqual(['started:voice-1']);
    answer({ spoken: LONG_SUMMARY, leftOut: false });
    await settle();
    expect(turnsOf(events)).toEqual([
      'started:voice-1',
      'piece:voice-1',
      'done:voice-1',
      'started:voice-2',
    ]);
    expect(brain.busy()).toBe(true);
  });
});

describe('a spoken request and the loop ticks of the same session', () => {
  it('folded into a tick, it is answered even when the answer starts with the hourglass', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    brain.stopped({ transcriptPath: transcript, scheduledPrompts: [LOOP_TICK] });
    write(scheduledPrompt('tick'));
    await brain.prompted({ prompt: LOOP_TICK, transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'como está o loop?' });
    await settle();
    await brain.prompted({ prompt: 'como está o loop?', transcriptPath: transcript });
    write(queuedCommand('como está o loop?'));
    poll();
    write(finalAnswer('tick-final', STILL_RUNNING_TICK));
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: STILL_RUNNING_TICK,
      scheduledPrompts: [LOOP_TICK],
    });
    expect(piecesOf(events)).toEqual([`voice-1:${STILL_RUNNING_TICK}`]);
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 'voice-1', waitsForYou: false });
  });

  it('typed during a tick and taken as the next turn, the tick answer is never its answer', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    brain.stopped({ transcriptPath: transcript, scheduledPrompts: [LOOP_TICK] });
    write(scheduledPrompt('tick'));
    await brain.prompted({ prompt: LOOP_TICK, transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'esse rodapé já existia?' });
    await settle();
    await brain.prompted({ prompt: 'esse rodapé já existia?', transcriptPath: transcript });
    write(enqueued('esse rodapé já existia?') + finalAnswer('tick-final', STILL_RUNNING_TICK));
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: STILL_RUNNING_TICK,
      scheduledPrompts: [LOOP_TICK],
    });
    write(dequeued() + humanPrompt('footer', 'esse rodapé já existia?'));
    poll();
    write(finalAnswer('footer-final', 'Ele já existia.'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'Ele já existia.' });
    expect(piecesOf(events)).toEqual(['voice-1:Ele já existia.']);
  });

  it('a tick that starts in the same second as the answer, before its stop arrives, never takes the answer', async () => {
    const { brain, transcript, events, settle, write } = rig({ speech: 'final_answer' });
    brain.stopped({ transcriptPath: transcript, scheduledPrompts: [LOOP_TICK] });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'esse rodapé já existia?' });
    await settle();
    await brain.prompted({ prompt: 'esse rodapé já existia?', transcriptPath: transcript });
    write(humanPrompt('footer', 'esse rodapé já existia?'));
    write(finalAnswer('footer-final', 'Ele já existia.') + enqueued(LOOP_TICK) + dequeued());
    write(scheduledPrompt('tick'));
    await brain.prompted({ prompt: LOOP_TICK, transcriptPath: transcript });
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: 'Ele já existia.',
      scheduledPrompts: [LOOP_TICK],
    });
    write(finalAnswer('tick-final', STILL_RUNNING_TICK));
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: STILL_RUNNING_TICK,
      scheduledPrompts: [LOOP_TICK],
    });
    expect(piecesOf(events)).toEqual(['voice-1:Ele já existia.']);
    expect(turnsOf(events)).toEqual(['started:voice-1', 'piece:voice-1', 'done:voice-1']);
    expect(brain.busy()).toBe(false);
  });
});

const LONG_SPOKEN_REQUEST = [
  'Eu notei agora. A gente tem ali provavelmente um Haiku fazendo o resumo do que você está falando para mim, né?',
  'Mas você agora falou um texto diferente do que está na tela, porém do mesmo tamanho do texto que está na tela.',
  'Ou seja, passar para o Haiku resumir não ajudou em nada nesse caso. Dá uma olhada nisso.',
].join(' ');

function pasted(text: string): string {
  return `\n\n<pasted_content id="a1db">\n${text}\n</pasted_content id="a1db">\n`;
}

function backgroundAgent(uuid: string): string {
  return [
    entry(`${uuid}-thinking`, 'tool_use', [
      { type: 'thinking', thinking: 'abrir uma frente', signature: 's' },
    ]),
    entry(`${uuid}-agent`, 'tool_use', [
      { type: 'tool_use', id: `${uuid}-call`, name: 'Agent', input: { run_in_background: true } },
    ]),
    line({
      type: 'user',
      uuid: `${uuid}-result`,
      isSidechain: false,
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: `${uuid}-call`, content: 'Async agent launched.' },
        ],
      },
    }),
  ].join('');
}

describe('a spoken request Claude Code receives in another shape', () => {
  it('a long one typed as pasted content is still the request of the person, and an answer after a background agent is spoken', async () => {
    const { brain, transcript, events, settle, write } = rig({ speech: 'final_answer' });
    brain.send({ ...TURN, turnId: 'voice-1', text: LONG_SPOKEN_REQUEST });
    await settle();
    await brain.prompted({ prompt: pasted(LONG_SPOKEN_REQUEST), transcriptPath: transcript });
    write(humanPrompt('pasted', pasted(LONG_SPOKEN_REQUEST)));
    write(backgroundAgent('front'));
    write(
      finalAnswer('final', 'Boa observação. Abri uma frente para decidir quando vale resumir.'),
    );
    brain.stopped({
      transcriptPath: transcript,
      lastMessage: 'Boa observação. Abri uma frente para decidir quando vale resumir.',
      backgroundWork: true,
    });
    expect(turnsOf(events)).toEqual(['started:voice-1', 'piece:voice-1', 'done:voice-1']);
    expect(events[0]).toMatchObject({ source: 'voice' });
    expect(events[0]?.kind === 'started' ? events[0].text.trim() : '').toBe(LONG_SPOKEN_REQUEST);
    expect(brain.busy()).toBe(false);
  });

  it('folded into a running turn as pasted content, it is still found', async () => {
    const { brain, transcript, events, settle, poll, write } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'roda o loop', transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'voice-1', text: LONG_SPOKEN_REQUEST });
    await settle();
    await brain.prompted({ prompt: pasted(LONG_SPOKEN_REQUEST), transcriptPath: transcript });
    write(queuedCommand(pasted(LONG_SPOKEN_REQUEST)));
    poll();
    expect(turnsOf(events)).toEqual([
      'started:terminal-typed-1',
      'done:terminal-typed-1',
      'started:voice-1',
    ]);
  });

  it('one typed but never received as a prompt fails with the reason after the bound, and never stays open', async () => {
    const { brain, events, settle, poll } = rig({ speech: 'final_answer' });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'qual o status do build?' });
    await settle();
    for (let waited = 0; waited < PROMPT_SEEN_WAIT_MS - 100; waited += 100) poll();
    expect(events).toEqual([]);
    expect(brain.busy()).toBe(true);
    poll();
    expect(events).toEqual([{ kind: 'failed', turnId: 'voice-1', reason: NOT_SEEN }]);
    expect(brain.busy()).toBe(false);
  });
});

describe('a turn Claude Code drops without a trace in the transcript', () => {
  const ASKED = 'O texto assim, se referindo à primeira pessoa, tinha algum precedente?';
  const NEXT = 'Obrigado.';
  const OPENED_AT = Date.parse('2026-11-30T16:53:06.801Z');

  function apiRequest(): string {
    return line({
      type: 'api-request',
      sessionId: 'deffc101-2c16-4ed3-b481-305040762699',
      timestamp: '2026-11-30T16:53:07.093Z',
      version: '2.1.332',
    });
  }

  function takenBack(text: string): string {
    return line({
      type: 'queue-operation',
      operation: 'popAll',
      timestamp: '2026-12-01T19:06:30.513Z',
      sessionId: 'deffc101-2c16-4ed3-b481-305040762699',
      content: text,
    });
  }

  function presenceRig(overrides: Partial<TerminalBrainOptions> = {}) {
    let now = OPENED_AT;
    let presence: { status: string; changedAt: number } | null = {
      status: 'idle',
      changedAt: OPENED_AT - 60_000,
    };
    const parts = rig({
      speech: 'final_answer',
      now: () => now,
      presence: () => presence,
      ...overrides,
    });
    const claudeCode = (status: string) => {
      presence = { status, changedAt: now };
    };
    const wait = (ms: number) => {
      for (let waited = 0; waited < ms; waited += 100) {
        now += 100;
        parts.poll();
      }
    };
    return { ...parts, claudeCode, wait };
  }

  it('Esc before any answer: the turn ends without a word once Claude Code went idle, and never as failed', async () => {
    const { brain, transcript, events, settle, write, claudeCode, wait } = presenceRig();
    brain.send({ ...TURN, turnId: 'voice-1', text: ASKED });
    await settle();
    claudeCode('busy');
    await brain.prompted({ prompt: ASKED, transcriptPath: transcript });
    write(humanPrompt('rewound', ASKED) + apiRequest());
    wait(3000);
    expect(turnsOf(events)).toEqual(['started:voice-1']);
    claudeCode('idle');
    wait(IDLE_WITHOUT_STOP_WAIT_MS - 100);
    expect(turnsOf(events)).toEqual(['started:voice-1']);
    wait(100);
    expect(events.at(-1)).toEqual({
      kind: 'done',
      turnId: 'voice-1',
      waitsForYou: false,
      cut: true,
    });
    expect(events.some((event) => event.kind === 'failed' || event.kind === 'piece')).toBe(false);
    expect(brain.busy()).toBe(false);
  });

  it('after it, the next request starts and is answered as usual', async () => {
    const { brain, transcript, events, settle, write, claudeCode, wait } = presenceRig();
    claudeCode('busy');
    await brain.prompted({ prompt: ASKED, transcriptPath: transcript });
    write(humanPrompt('rewound', ASKED) + apiRequest());
    claudeCode('shell');
    wait(IDLE_WITHOUT_STOP_WAIT_MS);
    brain.send({ ...TURN, turnId: 'voice-2', text: NEXT });
    await settle();
    claudeCode('busy');
    await brain.prompted({ prompt: NEXT, transcriptPath: transcript });
    write(humanPrompt('next', NEXT) + finalAnswer('thanks', 'De nada!'));
    brain.stopped({ transcriptPath: transcript, lastMessage: 'De nada!' });
    claudeCode('idle');
    wait(IDLE_WITHOUT_STOP_WAIT_MS);
    expect(turnsOf(events)).toEqual([
      'started:terminal-typed-1',
      'done:terminal-typed-1',
      'started:voice-2',
      'piece:voice-2',
      'done:voice-2',
    ]);
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 'voice-2', waitsForYou: false });
  });

  it('a long tool run, a permission prompt and a question never end the turn, however long they take', async () => {
    const { brain, transcript, events, write, claudeCode, wait } = presenceRig();
    claudeCode('busy');
    await brain.prompted({ prompt: 'roda a prova inteira', transcriptPath: transcript });
    write(toolWork('gate'));
    wait(10 * 60 * 1000);
    claudeCode('waiting');
    wait(5 * 60 * 1000);
    expect(turnsOf(events)).toEqual(['started:terminal-typed-1']);
    expect(brain.busy()).toBe(true);
  });

  it('an idle state older than the turn is not taken as its end', async () => {
    const { brain, transcript, events, wait } = presenceRig();
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    wait(60_000);
    expect(turnsOf(events)).toEqual(['started:terminal-typed-1']);
  });

  it('a stop that already came keeps its own ending, even when it waits for background work', async () => {
    const { brain, transcript, events, write, claudeCode, wait } = presenceRig();
    claudeCode('busy');
    await brain.prompted({ prompt: 'roda os testes em segundo plano', transcriptPath: transcript });
    write(toolWork('bg'));
    brain.stopped({ transcriptPath: transcript, lastMessage: '', backgroundWork: true });
    claudeCode('shell');
    wait(60_000);
    expect(turnsOf(events)).toEqual(['started:terminal-typed-1']);
    expect(brain.busy()).toBe(true);
  });

  it('a turn whose end is in the transcript but whose stop never came is spoken, not cut', async () => {
    const { brain, transcript, events, write, claudeCode, wait } = presenceRig();
    claudeCode('busy');
    await brain.prompted({ prompt: 'e o deploy?', transcriptPath: transcript });
    write(finalAnswer('end', 'O deploy terminou.'));
    claudeCode('idle');
    wait(IDLE_WITHOUT_STOP_WAIT_MS);
    expect(piecesOf(events)).toEqual(['terminal-typed-1:O deploy terminou.']);
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false });
  });

  it('with no presence to read, the turn waits for its stop as before', async () => {
    const { brain, transcript, events, poll } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: ASKED, transcriptPath: transcript });
    for (let waited = 0; waited < 60_000; waited += 100) poll();
    expect(turnsOf(events)).toEqual(['started:terminal-typed-1']);
  });

  it('a spoken request waiting in the queue that the person takes back into the input closes without a word, never as failed', async () => {
    const { brain, transcript, events, settle, write, poll } = rig({ speech: 'final_answer' });
    await brain.prompted({ prompt: 'roda o loop', transcriptPath: transcript });
    brain.send({ ...TURN, turnId: 'voice-1', text: 'De novo.' });
    await settle();
    await brain.prompted({ prompt: 'De novo.', transcriptPath: transcript });
    write(enqueued('De novo.') + takenBack('De novo.'));
    poll();
    expect(turnsOf(events)).toEqual(['started:terminal-typed-1', 'done:voice-1']);
    expect(events.at(-1)).toEqual({
      kind: 'done',
      turnId: 'voice-1',
      waitsForYou: false,
      cut: true,
    });
    for (let waited = 0; waited < QUEUED_TAKE_WAIT_MS * 2; waited += 100) poll();
    expect(events.some((event) => event.kind === 'failed')).toBe(false);
  });
});

describe('a spoken request left in the input box for the person to review', () => {
  it('is typed into the running session without Enter, opens no turn and keeps nothing waiting', async () => {
    const { brain, commands, started, events } = rig({
      target: () => ({ kind: 'session', sessionId: 'session-7' }),
    });
    expect(brain.canPlace()).toBe(true);
    expect(await brain.place({ draftId: 'draft-1', text: 'abre o relatório' })).toBe('placed');
    expect(commands).toEqual([
      {
        kind: 'type_into_session',
        sessionId: 'session-7',
        text: 'abre o relatório',
        submit: false,
      },
    ]);
    expect(started).toEqual([]);
    expect(events).toEqual([]);
    expect(brain.busy()).toBe(false);
  });

  it('into the terminal the service opened, it is typed without Enter too', async () => {
    const { brain, commands } = rig();
    await brain.place({ draftId: 'draft-1', text: 'abre o relatório' });
    expect(commands).toEqual([
      {
        kind: 'type_into_terminal',
        terminalId: 'terminal-1',
        text: 'abre o relatório',
        submit: false,
      },
    ]);
  });

  it('once the person sends it, edited or not, it is followed as a typed turn and spoken', async () => {
    const { brain, transcript, events, write } = rig();
    await brain.place({ draftId: 'draft-1', text: 'abre o relatório' });
    await brain.prompted({ prompt: 'abre o relatório de vendas', transcriptPath: transcript });
    write(assistantText('a1', 'Abri.'));
    brain.stopped({ transcriptPath: transcript });
    expect(events).toEqual([
      {
        kind: 'started',
        turnId: 'terminal-typed-1',
        text: 'abre o relatório de vendas',
        source: 'typed',
      },
      { kind: 'piece', turnId: 'terminal-typed-1', text: 'Abri.' },
      { kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false },
    ]);
  });

  it('a session it cannot reach cannot take it, and a draft that does not arrive fails', async () => {
    const unreachable = rig({
      target: () => ({ kind: 'unreachable', message: 'Fora do VS Code.' }),
    });
    expect(unreachable.brain.canPlace()).toBe(false);
    expect(await unreachable.brain.place({ draftId: 'draft-1', text: 'oi' })).toBe('failed');
    expect(unreachable.commands).toEqual([]);
    const failing = rig();
    failing.failCommands('O terminal não respondeu.');
    expect(await failing.brain.place({ draftId: 'draft-1', text: 'oi' })).toBe('failed');
    const closed = rig();
    closed.closeTerminal();
    expect(closed.brain.canPlace()).toBe(false);
  });
});
