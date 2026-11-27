# A extensão do VS Code

A extensão é cliente do serviço local ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). Ela mostra o que o
serviço sabe. Não conversa com o Claude Code: a conversa fica no terminal. O código está em `apps/extension`.

## Como ela acha o serviço

1. **A pasta de dados.** Vale `CROWD_CONTROL_HOME`. Sem a variável, vale o ajuste `crowdControl.home`. Sem os dois,
   vale `~/.crowd-control`.
2. **O anúncio.** O serviço grava `service.json` na pasta, com o processo e a porta. O token fica em `token`.
3. **A prova.** A extensão só confia num serviço se o processo existe e se `GET /api/info` responde com o token
   daquela pasta, na versão de protocolo que ela lê.
4. **A subida.** Sem anúncio, ou com o processo morto, a extensão sobe o serviço. O comando vem do ajuste
   `crowdControl.serviceCommand`. Vazio, vale o `bin/crowd-control` do repositório de onde a extensão roda. O
   comando roda solto do VS Code, na pasta de dados, com `CROWD_CONTROL_HOME` apontando para ela. A saída vai para
   `service.log`, na mesma pasta. A extensão espera até 1 minuto pela primeira resposta.
5. **Quem responde e não prova.** Um serviço que recusa o token, que fala outro protocolo, ou um endereço que não é o
   serviço: a extensão não sobe outro por cima. Ela diz o motivo e tenta de novo.

Fechar o VS Code não para o serviço. Duas janelas usam o mesmo serviço.

## Como ela fica em dia

- Lê `GET /api/workspace` uma vez e abre `GET /api/events?after=<id>`, um WebSocket.
- Cada evento entra no estado por `applyToWorkspace`, de `packages/core`.
- Um evento que ela não conhece é descartado, com um aviso no canal de saída.
- Se o WebSocket cai, ela tenta de novo depois de 1 s, 2 s, 4 s, até 30 s entre tentativas. Com o mesmo serviço,
  ela retoma do último evento lido. Com um serviço novo, ela lê o estado inteiro de novo.
- Nenhuma falha sobe para o VS Code. A extensão mostra o estado e segue tentando.

A extensão manda o token como o cookie que `/auth?token=` gravaria, e manda a origem do próprio serviço
(`http://127.0.0.1:<porta>`). O serviço exige a origem no WebSocket.

## O que cada parte mostra

| Parte | Mostra |
|---|---|
| Barra de status | O estado da conexão e quantas coisas esperam por você. Clicar mostra o serviço |
| "Precisa de você" | As sessões do terminal que esperam, com a pergunta ou o comando exato. E as pendências de cada projeto. Agrupado por projeto |
| "Sessões" | Toda sessão do terminal observada, por projeto, com o estado, o título e a última atividade. A sessão de uma pasta que não é projeto fica sob o nome da pasta |
| "Crowd Control: Atualizar" | Lê o estado inteiro de novo |
| "Crowd Control: Mostrar o serviço" | Escreve no canal de saída "Crowd Control" onde está o serviço, o processo, o protocolo e o estado. Nunca o token |

A barra de status tem cinco estados:

| Estado | Texto |
|---|---|
| Procurando | "Procurando o serviço…" |
| Subindo | "Subindo o serviço…" |
| Conectada | "Nada espera por você." ou "2 coisas esperam por você." |
| Conexão perdida | "Sem conexão com o serviço. Nova tentativa às 15:00." |
| Fora do ar | "Serviço fora do ar. Nova tentativa às 15:00.", com o motivo na dica |

Cada item das listas tem um nome acessível completo, que inclui o que a linha corta. A dica de cada item traz o texto
inteiro.

Notificações, contas, loops, telas embutidas e terminais ficam para as próximas fases (`docs/plano.md`).

## Como rodar em desenvolvimento

O serviço que a extensão usa é o da pasta de dados. Para não usar o seu, aponte `CROWD_CONTROL_HOME` para outra pasta
antes de abrir o VS Code.

Pelo F5:

1. Abra a pasta `apps/extension` no VS Code.
2. Aperte F5. A configuração "Crowd Control" compila e abre uma janela com a extensão.

Pela linha de comando:

```
pnpm --filter crowd-control build
code --extensionDevelopmentPath="$PWD/apps/extension" <pasta de um projeto>
```

Nenhum dos dois instala a extensão no seu VS Code. O pacote `.vsix` vem na fase 5.

As regras com decisão (o que a barra diz, que itens a lista tem) são TypeScript puro, em `src/service` e `src/views`,
testadas com `pnpm --filter crowd-control test:coverage`. Só `src/vscode` importa o `vscode`, e o lint recusa o
import em outro lugar.

## A prova num VS Code de verdade

```
pnpm e2e:vscode
```

- Compila a extensão e sobe o serviço simulado (`CROWD_CONTROL_ENGINE=scripted`) na porta 4341, com a pasta de
  dados em `.local/e2e-vscode/home`.
- Abre o VS Code instalado pelo Playwright, com pasta de usuário e de extensões próprias em `.local/e2e-vscode/`. Outro
  executável: `CROWD_CONTROL_VSCODE`.
- O ambiente do VS Code aberto vem limpo de `VSCODE_*`, `ELECTRON_*`, `TERM_PROGRAM*` e `CROWD_CONTROL_*`. Sem isso,
  um teste rodado de um terminal do VS Code se liga à janela de quem roda.
- Simula uma sessão por hooks e confere a lista "Sessões", a lista "Precisa de você" e a barra de status.
- Uma segunda prova deixa a extensão subir o próprio serviço, na porta 4342, e subir de novo quando ele morre.
- As capturas ficam em `.local/shots/vscode/`.
- Fecha só o VS Code que abriu e confere que nenhum processo com aquela pasta de usuário ficou.

Uma janela do VS Code aparece na tela durante a prova. Leva cerca de 11 s nesta máquina.

## O simulador de sessões

```
pnpm sim:session <cenário> [--home <pasta>] [--port <n>] [--session <id>] [--cwd <pasta>] [--pid <n>] [--pause <ms>]
```

Ele manda os avisos que os hooks do Claude Code mandariam para `POST /hooks/observation`, com o segredo dos hooks
daquela pasta de dados (`hook-secret`). Serve para ver a extensão reagir sem um `claude` de verdade e sem gastar
token.

| Cenário | O que a sessão faz |
|---|---|
| `start` | Começa |
| `work` | Recebe um pedido e trabalha |
| `ask` | Pergunta, com duas opções |
| `permission` | Pede permissão para um comando |
| `answer` | Recebe a resposta |
| `finish` | Termina o turno |
| `end` | Sai |
| `full` | Todos, na ordem, com uma pausa entre eles |

A porta vem do `service.json` da pasta, se `--port` não for dado. A pasta da sessão (`--cwd`) precisa estar dentro de
um projeto do serviço: hoje o serviço descarta o aviso de outra pasta (ADR-0022, item 8). Sem `--pid`, a sessão não
some quando o simulador termina.
