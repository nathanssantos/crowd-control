import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DATA_FOLDER } from '@crowd-control/protocol';
import {
  ASSISTANT_SCENARIOS,
  isAssistantScenario,
  runAssistantScenario,
} from './assistant-simulator.ts';
import { targetOf } from './session-simulator.ts';

const USAGE = `Uso: pnpm sim:assistant <cenário> [opções]

Só funciona com o serviço em modo simulado (CROWD_CONTROL_ENGINE=scripted).

Cenários:
${Object.entries(ASSISTANT_SCENARIOS)
  .map(([name, description]) => `  ${name.padEnd(16)}${description}`)
  .join('\n')}

Opções:
  --home <pasta>     a pasta de dados do serviço (padrão: CROWD_CONTROL_HOME ou ~/${DATA_FOLDER})
  --port <número>    a porta do serviço (padrão: a de service.json)
  --text <frase>     a frase dita
  --by <nome>        quem pega o microfone
  --duration <ms>    quanto tempo a frase dura`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    home: { type: 'string' },
    port: { type: 'string' },
    text: { type: 'string' },
    by: { type: 'string' },
    duration: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

const scenario = positionals[0];
if (values.help || scenario === undefined || !isAssistantScenario(scenario)) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(values.help ? 0 : 1);
}

const home = resolve(values.home ?? process.env.CROWD_CONTROL_HOME ?? join(homedir(), DATA_FOLDER));
const target = targetOf(home, values.port === undefined ? undefined : Number(values.port));
const steps = await runAssistantScenario(target, scenario, {
  ...(values.text === undefined ? {} : { text: values.text }),
  ...(values.by === undefined ? {} : { by: values.by }),
  ...(values.duration === undefined ? {} : { durationMs: Number(values.duration) }),
});
for (const step of steps) process.stdout.write(`${step}: 127.0.0.1:${String(target.port)}\n`);
