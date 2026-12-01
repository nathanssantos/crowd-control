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
  NOT_TYPED,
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
      { kind: 'done', turnId: 'terminal-typed-1', waitsForYou: false },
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
    expect(events).toEqual([{ kind: 'done', turnId: 'voice-1', waitsForYou: false }]);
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

  it('a new prompt before the summary arrives drops it: the old answer is never spoken over the new turn', async () => {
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
    answer({ spoken: LONG_SUMMARY, leftOut: false });
    await settle();
    expect(pieces(events)).toEqual([]);
    expect(events.filter((event) => event.kind === 'done')).toEqual([]);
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
    const { brain, transcript, events, settle } = rig({ speech: 'final_answer' });
    brain.stopped(scheduled([LOOP_PROMPT]));
    await brain.prompted({ prompt: LOOP_PROMPT, transcriptPath: transcript });
    expect(brain.serviceTurn('a sessão pergunta qual item seguir')).toBe(true);
    await settle();
    const text = `${SERVICE_MARK} a sessão pergunta qual item seguir`;
    await brain.prompted({ prompt: text, transcriptPath: transcript });
    brain.stopped({
      ...scheduled([LOOP_PROMPT]),
      lastMessage: 'A sessão pergunta qual item seguir.',
    });
    expect(events.map((event) => event.kind)).toEqual(['started', 'piece', 'done']);
    expect(events[0]).toMatchObject({ source: 'service' });
  });
});
