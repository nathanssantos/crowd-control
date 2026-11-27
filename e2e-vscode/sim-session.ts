import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DATA_FOLDER } from '@crowd-control/protocol';
import { runScenario, SCENARIOS, targetOf } from './session-simulator.ts';

const USAGE = `Uso: pnpm sim:session <cenário> [opções]

Cenários: ${Object.keys(SCENARIOS).join(', ')}

Opções:
  --home <pasta>     a pasta de dados do serviço (padrão: CROWD_CONTROL_HOME ou ~/${DATA_FOLDER})
  --port <número>    a porta do serviço (padrão: a de service.json)
  --session <id>     o id da sessão simulada (padrão: sim-1)
  --cwd <pasta>      a pasta da sessão, dentro de um projeto do serviço (padrão: a pasta atual)
  --pid <número>     o processo que a sessão diz ser (padrão: nenhum)
  --config-dir <p>   a pasta de configuração do Claude Code da sessão (padrão: nenhuma)
  --term-program <n> o programa de terminal da sessão (padrão: vscode)
  --pause <ms>       a pausa entre os passos do cenário (padrão: 1500)`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    home: { type: 'string' },
    port: { type: 'string' },
    session: { type: 'string', default: 'sim-1' },
    cwd: { type: 'string' },
    pid: { type: 'string' },
    'config-dir': { type: 'string' },
    'term-program': { type: 'string', default: 'vscode' },
    pause: { type: 'string', default: '1500' },
    help: { type: 'boolean', default: false },
  },
});

const scenario = positionals[0];
if (values.help || scenario === undefined || !(scenario in SCENARIOS)) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(values.help ? 0 : 1);
}

const home = resolve(values.home ?? process.env.CROWD_CONTROL_HOME ?? join(homedir(), DATA_FOLDER));
const target = targetOf(home, values.port === undefined ? undefined : Number(values.port));
const session = {
  sessionId: values.session,
  cwd: resolve(values.cwd ?? process.cwd()),
  termProgram: values['term-program'],
  ...(values.pid === undefined ? {} : { pid: Number(values.pid) }),
  ...(values['config-dir'] === undefined ? {} : { configDirectory: resolve(values['config-dir']) }),
};
await runScenario(target, session, scenario, {
  pauseMs: Number(values.pause),
  onStep: (step) => {
    process.stdout.write(`${step}: entregue em 127.0.0.1:${String(target.port)}\n`);
  },
});
