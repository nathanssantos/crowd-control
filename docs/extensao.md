# A extensão do VS Code

A extensão é cliente do serviço local ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). Ela mostra o que o
serviço sabe. Não conversa com o Claude Code: a conversa fica no terminal. O código está em `apps/extension`.

## Como ela acha o serviço

1. **A pasta de dados.** Vale `CROWD_CONTROL_HOME`. Sem a variável, vale o ajuste `crowdControl.home`. Sem os dois,
   vale `~/.crowd-control`.
2. **O anúncio.** O serviço grava `service.json` na pasta, com o processo e a porta. O token fica em `token`.
3. **A prova.** A extensão só confia num serviço se o processo existe e se `GET /api/info` responde com o token
   daquela pasta, na versão de protocolo que ela lê.
4. **A subida.** Sem anúncio, ou com o processo morto, a extensão sobe o serviço
   ([ADR-0031](decisions/adr-0031-pacote-aponta-para-a-checkout.md)). O comando vem do ajuste
   `crowdControl.serviceCommand`. Vazio, vale o `bin/crowd-control` do repositório: o do ajuste
   `crowdControl.repository`, senão o gravado no pacote, senão o de onde a extensão roda. O comando roda solto do VS
   Code, na pasta de dados, com `CROWD_CONTROL_HOME` apontando para ela. A saída vai para `service.log`, na mesma
   pasta. A extensão espera até 1 minuto pela primeira resposta.
   - **O Node.** Antes de subir, a extensão procura o Node de `.nvmrc` como o `bin/crowd-control` procura: na pasta do
     nvm, ou o `node` do PATH na mesma versão. Sem ele, a barra de status diz qual Node falta e o comando para
     instalar. Nada sobe.
   - **Uma subida por vez.** A janela que vai subir cria `service.lock` na pasta de dados, de forma exclusiva. Outra
     janela que acha o arquivo espera o serviço responder. Um arquivo de processo morto, ou de mais de um minuto, vale
     como abandonado.
5. **Quem responde e não prova.** Um serviço que recusa o token, que fala outro protocolo, ou um endereço que não é o
   serviço: a extensão não sobe outro por cima. Ela diz o motivo e tenta de novo.

Fechar o VS Code não para o serviço, nem quando a última janela fecha. Duas janelas usam o mesmo serviço.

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
| Barra de status, à esquerda | O estado da conexão, quantas coisas esperam por você e se os avisos estão desligados. Clicar mostra o serviço |
| Barra de status, consumo | A conta em uso para o projeto da janela, com o nível da sessão de 5 h e da semana. A dica traz cada janela de consumo e a hora em que volta. Clicar lista todas as contas, na ordem de uso. Sem leitura, diz "Sem leitura ainda" |
| "Precisa de você" | As sessões do terminal que esperam, com a pergunta ou o comando exato. As pendências das fontes e dos loops, inclusive o loop que terminou. Agrupado por projeto. Clicar numa pendência abre o endereço dela no navegador. Clicar numa sessão vai para o terminal dela. Cada pendência tem "Dispensar". O grupo "Dispensadas" guarda as dispensadas, com "Restaurar" |
| "Sessões" | Toda sessão do terminal observada, por projeto, com o estado, o título e a última atividade. A sessão de uma pasta que não é projeto fica sob o nome da pasta |
| "Crowd Control: Atualizar" | Lê o estado inteiro de novo |
| "Crowd Control: Mostrar o serviço" | Escreve no canal de saída "Crowd Control" onde está o serviço, o processo, o protocolo e o estado. Nunca o token |
| "Crowd Control: Mostrar as contas" | A mesma lista do clique no consumo |
| "Crowd Control: Ligar ou desligar os avisos" | Troca `alertsEnabled` no serviço (`POST /api/settings`). Também é o sino no título de "Precisa de você". Vale para todas as janelas e para o aviso do sistema |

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

Dispensar e restaurar usam `POST /api/waiting/dismiss` e `POST /api/waiting/restore`, com a chave `<projeto>:<id>`.
Uma sessão do terminal não se dispensa: ela sai da lista quando a pessoa responde.

Os loops e as telas embutidas estão em "As telas embutidas", abaixo.

## O aviso na janela

Quando uma sessão começa a esperar, uma janela do VS Code mostra uma notificação: o projeto, o título da sessão e o
que ela espera ("pergunta no terminal", "pede permissão no terminal"). O comando nunca entra no aviso. O botão "Ir
para o terminal" leva ao terminal da sessão. Com os avisos desligados, nada aparece. O som e a notificação do sistema
continuam no serviço. A extensão nunca toca som.

### Qual janela avisa

Avisa uma janela só: a que tem aberta a pasta da sessão, senão a que tem o foco, senão a que teve o foco por último.
Cada janela se anuncia na pasta de dados, e uma reivindicação exclusiva garante que o aviso sai uma vez. A regra
inteira, e o que ela não cobre, está na [ADR-0030](decisions/adr-0030-qual-janela-avisa-e-age.md).

### Ir para o terminal

A extensão procura, nesta ordem:

1. O terminal cujo shell está na cadeia de processos do `claude` da sessão (`pid` da sessão, e os pais dele).
2. Se a sessão diz que roda em outro programa (`termProgram` diferente de `vscode`), ela está fora do VS Code.
3. O primeiro terminal cuja pasta é a pasta da sessão: a pasta atual pela integração do shell, ou a pasta em que o
   terminal abriu.

Sem nenhum, a extensão diz que a sessão está fora do VS Code e mostra a pasta.

## As contas no terminal

As regras de qual conta vale e de quando trocar são as do `packages/core` (`accountForProject`, `accountMoveFor`,
`everyAccountAtLimit`), pela [ADR-0018](decisions/adr-0018-varias-contas-e-troca-automatica.md) e pelos itens 7 e 8
da [ADR-0029](decisions/adr-0029-extensao-do-vscode.md). A extensão só aplica.

### As pastas da janela viram projetos

Ao ligar e a cada troca de pasta, a extensão registra cada pasta aberta (`POST /api/projects`). Uma pasta que já é
projeto continua o mesmo projeto. Fechar uma janela nunca tira um projeto.

### O terminal novo nasce na conta em uso

A extensão põe `CLAUDE_CONFIG_DIR` no ambiente dos terminais novos do VS Code, com a pasta da conta que vale para o
projeto da janela. Para a conta desta máquina, ela tira a variável: o `claude` usa a pasta de sempre. Quando a conta em
uso muda, só os terminais novos mudam. Um terminal já aberto fica como estava, e o VS Code marca na aba que o ambiente
dele ficou velho. Sem nenhuma conta com folga, os terminais ficam como estão.

### A troca reabre a conversa

Quando a regra manda uma sessão trocar de conta, a janela dona do terminal dela age:

1. Espera a hora. Com a sessão trabalhando, ou com um agente rodando em segundo plano, espera o fim. A lista "Sessões"
   mostra "troca para <conta> no fim do turno".
2. Manda `SIGINT` ao `claude` da sessão. Se ele não sair em 3 s, manda `SIGTERM`. O shell nunca recebe sinal.
3. Escreve no mesmo terminal `CLAUDE_CONFIG_DIR='<pasta>' claude --resume <sessão>`. Para a conta desta máquina,
   escreve `env -u CLAUDE_CONFIG_DIR claude --resume <sessão>`, para não herdar a variável que o terminal já tenha.
4. Quando a sessão volta com o processo novo, avisa o serviço (`POST /api/terminal-sessions/:id/account-changed`).
5. Se o turno tinha parado no limite, escreve "A conta anterior chegou ao limite. Continue de onde parou.". Se havia
   agente em segundo plano, a mesma frase diz que ele parou junto.

A janela dona é a que tem o shell do terminal na cadeia de processos do `claude`. A pasta nunca basta para fechar um
processo.

### Fora do VS Code

Uma sessão de outro programa de terminal, ou sem terminal casado, nunca é fechada. Uma janela mostra, uma vez por
troca, o aviso com o comando para reabrir e o botão "Copiar comando".

### Todas as contas no limite

Quando todas as contas que servem às sessões chegam ao limite, uma janela avisa uma vez, com a hora em que a primeira
volta. A barra de consumo diz "Todas as contas no limite".

### A lista de contas

Clicar no consumo lista as contas. Escolher uma oferece "Usar primeiro" (`POST /api/accounts/order`), "Ligar" ou
"Desligar" (`POST /api/accounts/:id`) e "Abrir a tela de contas", que abre `/accounts` do serviço no navegador. O token
nunca vai no endereço: se o navegador nunca abriu o link do serviço, a tela pede esse link. O comando "Crowd Control:
Ligar ou desligar a troca automática de conta" troca `accountSwitching.automatic` (`POST /api/settings`).

### A prova com duas contas de verdade

A prova automática usa um `claude` de mentira. A prova com o Claude Code de verdade pede duas contas:

1. Na lista de contas da tela do serviço, adicione a segunda conta e rode no terminal o comando de login que a tela
   mostra (`CLAUDE_CONFIG_DIR='<pasta>' claude`, depois `/login`).
2. Confira as duas contas na lista ("Conferir").
3. Abra um terminal do VS Code numa pasta de projeto, rode `claude` e mande um pedido.
4. Nos ajustes, baixe a marca da sessão de 5 h para menos que o uso atual da primeira conta. No fim do turno, o
   `claude` fecha e reabre com `--resume` na outra conta, e a conversa segue com o histórico. Pôr a outra conta
   primeiro não move a sessão: a conta dela ainda tem folga.

Uma conta sem ninguém conectado nunca é a conta em uso, nunca recebe a troca e não conta como conta com folga.

## As telas embutidas

Os loops, a configuração do projeto, o adaptador, a configuração da máquina, as contas, os ajustes e a observação são
telas do serviço (`apps/web`). A extensão abre cada uma num painel do VS Code, um painel por tela. Abrir de novo
mostra o painel que já existe.

| Tela | Endereço | Como abrir |
|---|---|---|
| Loops de um projeto | `/projects/:id/loops` | "Crowd Control: Abrir loops" |
| Um loop | `/projects/:id/loops/:scope` | Clicar no loop na lista "Loops", ou na pendência do loop em "Precisa de você" |
| Configuração do projeto | `/projects/:id/setup` | "Crowd Control: Configurar o projeto", ou o item "Configurar o projeto" em "Precisa de você" |
| Adaptador | `/projects/:id/adapter` | "Crowd Control: Adaptador" |
| Configuração da máquina | `/setup` | "Crowd Control: Configurar a máquina" |
| Contas | `/accounts` | "Crowd Control: Contas", ou "Abrir a tela de contas" na lista de contas |
| Ajustes | `/settings` | "Crowd Control: Ajustes" |
| Observação | `/observation` | "Crowd Control: Observação" |

Uma tela de projeto usa o projeto da janela. Com mais de um, a extensão pergunta qual.

### O painel

- O painel tem um `iframe` com a tela do serviço. O tema vai na consulta (`?theme=dark` ou `?theme=light`), pelo tema
  do VS Code. Quando o tema muda, o painel recarrega a tela no tema novo.
- O token vai no fragmento (`#token=…`), nunca na consulta. A tela lê o token, tira o fragmento do endereço, guarda o
  token só em memória e o manda em `Authorization: Bearer` em toda chamada. O canal de eventos abre com um bilhete de
  `POST /api/events/ticket`. Aberta num navegador, a tela segue com o cookie, como antes.
- A política do painel só deixa emoldurar a origem do serviço e só roda o script dele, com um `nonce`.
- O serviço só se deixa emoldurar pelo VS Code: `frame-ancestors 'self' vscode-webview: vscode-file://vscode-app`.

### O terminal pedido pela tela

Entrar numa conta e consertar um item do setup rodam num terminal do VS Code:

1. A tela abre a abertura no serviço (`POST /api/terminals`) e manda ao painel `{ type: 'crowd-control:open-terminal',
   terminalId }`.
2. O painel só repassa a mensagem que vem da origem do serviço. A extensão confere de novo a origem e a forma do id.
3. A extensão busca a abertura (`GET /api/terminals/:terminalId`): o comando e a pasta. Ela abre um terminal do VS Code
   nessa pasta, rodando esse comando por `/bin/sh -c`.
4. Quando o terminal fecha, a extensão avisa o serviço (`POST /api/terminals/:terminalId/closed`): `exited`, com o
   código, quando o comando terminou; `panel_closed` quando a pessoa fechou o terminal.

O botão "Conferir" da tela segue como estava. A extensão nunca roda um comando que não veio do serviço.

### A lista "Loops"

A terceira lista mostra os loops de cada projeto, pelo `GET /api/projects/:id/loops`: o nome, o estado (espera você,
rodando, pausado, concluído) e o modo. Um loop que espera você mostra as perguntas abertas, lidas do registro dele.
A lista se lê de novo quando o serviço avisa que o registro de um loop mudou (`loop.changed`), quando um projeto entra
ou sai, quando uma pendência de loop muda, quando um painel de tela fecha e pelo botão "Atualizar os loops". A leitura
de minuto em minuto fica como reserva.

### O setup em "Precisa de você"

A extensão roda o diagnóstico (`POST /api/projects/:id/setup-check`) dos projetos da janela: ao conectar, a cada
troca de pasta e em "Atualizar". Um projeto com item obrigatório ou chave faltando aparece em "Precisa de você", com
"Configurar o projeto" e quantos itens faltam. Clicar abre a configuração do projeto.

## Falar com um agente

O pedido pode sair falado. O motor é o ditado do próprio VS Code, que roda no computador
([ADR-0032](decisions/adr-0032-falar-com-um-agente.md)).

- **O microfone fica na sessão.** Em "Sessões" e em "Precisa de você", cada sessão de um terminal do VS Code tem a
  ação "Falar com esta sessão". Ela foca o terminal da sessão e começa o ditado ali. Enquanto grava, a mesma linha
  mostra "Parar de gravar".
- **Uma sessão fora do VS Code não tem microfone.** O ditado só chega a um terminal do VS Code.
- **A barra de status mostra a gravação**: "● Gravando · <projeto>". Clicar para.
- **⌥⌘V** liga e desliga o ditado no terminal com o foco (Ctrl+Alt+V no Linux e no Windows). É a mesma tecla do
  ditado no editor do VS Code.
- **Enviar é com você.** O texto entra na entrada do Claude Code, sem Enter. Confira e aperte Enter.
- **"Crowd Control: Preparar o ditado"** mostra se o ditado roda nesta máquina, `dictation.enabled`, a dica de idioma
  e a limpeza por modelo. Ela oferece desligar a limpeza, que manda o texto ditado a um modelo do Copilot. Com a
  dica de idioma em português, ela avisa e oferece voltar ao automático. Nenhum ajuste muda sem o seu clique.
- **Onde o ditado embutido não roda** (Mac com Intel), o microfone diz isso e aponta a extensão VS Code Speech.

O primeiro uso baixa o modelo, cerca de 830 MB, para a pasta de usuário do VS Code. Depois disso, o ditado não usa a
internet.

**O que foi medido em português, no VS Code 1.148, com um microfone simulado:** com a dica `pt` ou `pt-BR`, o ditado
não transcreve nada e para com um erro depois de um minuto. Com a dica automática, ele segue o idioma da interface do
VS Code (inglês), e a fala em português sai trocada: "corrige o total do carrinho" virou "Toda do curso". Em inglês, a
mesma prova transcreve certo. A prova com a sua voz está na lista abaixo.

## O assistente

A cara do assistente é a tela `/assistant` do serviço. A mesma página aparece em três lugares: a aba da extensão, a
janela flutuante e, depois, uma janela nativa do ajudante. O nome vem dos ajustes do serviço (`assistant.name`) e entra
no título da aba, no botão da barra de status, nos avisos e na própria cara. O manifesto só diz "Assistente".

| Parte | O que faz |
|---|---|
| A aba "Assistente", no contêiner do Crowd Control | Mostra a cara, com o nome configurado no título. O tema segue o do VS Code. Ela começa recolhida, para não tirar espaço das listas. Aberta uma vez, o VS Code lembra |
| O botão na barra de status, à direita | O nome e o estado. No mudo ou esperando você, ganha o fundo de aviso. Com a aba visível, mostra a aba. Com a aba escondida, abre a cara numa janela flutuante, sempre na frente. Apertar de novo traz a janela para a frente |
| "Crowd Control: Falar com o assistente" (⌃⌥A) | Um toque no botão de falar: começa a ouvir, e um segundo toque para. O VS Code não avisa quando a tecla sobe, então o atalho não segura |
| "Crowd Control: Ligar ou desligar o mudo do assistente" (⌃⌥M) | Liga ou tira o mudo, com um aviso que usa o nome |
| "Crowd Control: Calar o assistente" (⌃⌥S) | Cala a voz. O resto vai para a legenda |
| "Crowd Control: Ligar ou desligar a chamada por voz" | Troca `assistant.wakeByVoice` |
| "Crowd Control: Editar a personalidade" | Abre o arquivo da persona no VS Code. A próxima fala já usa o texto novo |
| "Crowd Control: Restaurar a personalidade padrão" | Volta ao texto padrão e guarda uma cópia do anterior |
| "Crowd Control: Abrir a cara do assistente numa janela flutuante" | Abre a janela flutuante mesmo com a aba visível |

A janela flutuante é um painel do VS Code movido para uma janela nova (`workbench.action.moveEditorToNewWindow`), sempre
na frente (`workbench.action.enableWindowAlwaysOnTop`) e compacta (`workbench.action.enableCompactAuxiliaryWindow`).

**O que a prova mediu no VS Code 1.148, em 28/11/2026:**

- A janela flutuante diz que fica sempre na frente (`isAlwaysOnTop()` verdadeiro). A janela de onde saiu, não.
- Ela abre com 1024 × 768 e o tamanho mínimo é 400 × 270, o mesmo da janela principal. O modo compacto tira a barra do
  editor, mas não muda esse mínimo. A extensão não tem como escolher o tamanho da janela.
- Fechar a janela de onde ela saiu fecha a flutuante junto.

**O que só se confere à mão:** se ela fica na frente de outro aplicativo e de um aplicativo em tela cheia.

1. Abra a cara na janela flutuante (feche a barra lateral e clique no botão do assistente na barra de status).
2. Clique em outro aplicativo, como o navegador. A janela flutuante tem de continuar visível por cima dele.
3. Ponha esse aplicativo em tela cheia (⌃⌘F). Veja se a janela flutuante aparece no espaço da tela cheia. No macOS, uma
   janela "sempre na frente" comum não entra num espaço de tela cheia de outro aplicativo: se ela sumir, a reserva é a
   janela nativa do ajudante.

## O simulador do assistente

```
pnpm sim:assistant <cenário> [--home <pasta>] [--port <n>] [--text <frase>] [--by <nome>] [--duration <ms>]
```

Só funciona com o serviço em modo simulado. Ele dirige o microfone de mentira por `POST /api/assistant/simulate`.

| Cenário | O que acontece |
|---|---|
| `talk` | Um toque no botão de falar |
| `wake` | A frase de chamada. Só acorda com a chamada por voz ligada |
| `say` | Uma frase ao microfone. Com o microfone fechado, ninguém ouve |
| `speak-over` | Uma frase por cima da voz dele (`para`, se nada for dito) |
| `noise` | Um ruído curto, sem frase |
| `mic-taken`, `mic-released` | Outro processo pega e solta o microfone |
| `conversation` | Toque, frase e a espera pela resposta |
| `story-and-stop` | Pede uma história e manda parar no meio |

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

Nenhum dos dois instala a extensão no seu VS Code.

## O pacote

```
pnpm --filter crowd-control package
```

Gera `apps/extension/dist/crowd-control.vsix`, com o `@vscode/vsce`. O pacote leva só a extensão e grava a pasta do
repositório de onde saiu ([ADR-0031](decisions/adr-0031-pacote-aponta-para-a-checkout.md)). Para instalar no seu VS
Code:

```
code --install-extension apps/extension/dist/crowd-control.vsix
```

Mudou o repositório de lugar? Ajuste `crowdControl.repository`, ou gere o pacote de novo.

## As provas com o Claude Code de verdade

A prova automática nunca roda o `claude` de verdade. Estas ficam com você, depois de instalar o pacote.

**Os hooks e a lista "Sessões"**

1. Abra a tela de observação (comando "Crowd Control: Observação") e instale os hooks.
2. Abra um terminal do VS Code numa pasta de projeto e rode `claude`.
3. Mande um pedido. A sessão aparece em "Sessões", dentro do projeto, com o estado.
4. Peça algo que precise de permissão. A sessão aparece em "Precisa de você", e o aviso chama na janela.

**A troca entre duas contas**

1. Na tela de contas, adicione a segunda conta e faça o login pelo comando que a tela mostra.
2. Confira as duas na lista ("Conferir"). As duas precisam mostrar quem entrou.
3. Abra um terminal do VS Code, rode `claude` e mande um pedido.
4. Nos ajustes, baixe a marca da sessão de 5 h para menos que o uso atual da primeira conta.
5. No fim do turno, o `claude` fecha e reabre com `--resume` na outra conta. A conversa segue com o histórico.

Pôr a outra conta primeiro não basta: uma sessão cuja conta ainda tem folga fica onde está.

**Falar com uma sessão**

1. Rode "Crowd Control: Preparar o ditado" e confira que o ditado roda nesta máquina.
2. Abra `claude` num terminal do VS Code. Em "Sessões", clique no microfone da sessão.
3. Na primeira vez, o macOS pede o microfone para o VS Code, e o VS Code baixa o modelo.
4. Fale o pedido em português e clique em "Parar de gravar". Confira o texto na entrada do `claude` antes do Enter.
5. Anote como o texto saiu. Com a dica automática, ele segue o idioma da interface do VS Code.

As regras com decisão (o que a barra diz, que itens a lista tem) são TypeScript puro, em `src/service` e `src/views`,
testadas com `pnpm --filter crowd-control test:coverage`. Só `src/vscode` importa o `vscode`, e o lint recusa o
import em outro lugar.

## A prova num VS Code de verdade

```
pnpm e2e:vscode
```

- Compila a extensão e sobe o serviço simulado (`CROWD_CONTROL_ENGINE=scripted`) na porta 4341, com a pasta de
  dados em `.local/e2e-vscode/home`.
- As quatro portas da prova (4341 a 4344) saem de uma base só. Duas rodadas ao mesmo tempo, em worktrees diferentes,
  pedem outra base: `CROWD_CONTROL_VSCODE_E2E_PORT_BASE=4361` usa de 4361 a 4364.
- Abre o VS Code instalado pelo Playwright, com pasta de usuário e de extensões próprias em `.local/e2e-vscode/`. Outro
  executável: `CROWD_CONTROL_VSCODE`.
- O ambiente do VS Code aberto vem limpo de `VSCODE_*`, `ELECTRON_*`, `TERM_PROGRAM*` e `CROWD_CONTROL_*`. Sem isso,
  um teste rodado de um terminal do VS Code se liga à janela de quem roda.
- Simula sessões por hooks e confere a lista "Sessões", a lista "Precisa de você" e a barra de status, com o
  consumo da conta simulada.
- Confere o aviso: a notificação aparece, e "Ir para o terminal" foca o terminal cujo processo foi mandado ao
  simulador. Com os avisos desligados, nada aparece. Com duas janelas, aparece uma vez.
- Lê pendências das fixtures do serviço (`apps/daemon/fixtures`), dispensa uma e a restaura.
- O terminal da prova é um zsh sem a configuração de quem roda (`ZDOTDIR` vazio).
- Uma segunda prova deixa a extensão subir o próprio serviço, na porta 4342, e subir de novo quando ele morre.
- Uma terceira usa outro serviço simulado, na porta 4343, com duas contas. O uso de uma conta se ajusta pelo arquivo
  `scripted-usage.json` na pasta dela, que só o modo simulado lê. Um `claude` de mentira (`e2e-vscode/fake-claude.ts`),
  primeiro no PATH do terminal da prova, grava os argumentos e a pasta da conta em `.local/e2e-vscode/fake-claude.jsonl`
  e manda os hooks com o próprio processo. A prova confere a conta do terminal novo, a troca no fim do turno, a espera
  pelo agente, a continuação depois do limite, a sessão de fora e o aviso de todas no limite. Antes de digitar
  `claude`, ela confere que o `claude` do terminal é o de mentira.
- Uma quarta usa o mesmo serviço da terceira, num projeto com o loop das fixtures. Ela confere a lista "Loops" com a
  pergunta aberta, a tela do loop com o grafo dentro do painel, trocar o modo, retomar e pausar pela tela (o registro
  do loop muda), a tela seguindo a troca de tema e a entrada numa conta pela configuração da máquina, que abre um
  terminal do VS Code com o comando do serviço e registra como ele terminou.
- Todo terminal da prova tem o `claude` de mentira primeiro no PATH, por `terminal.integrated.env`, e o VS Code da
  prova roda com `--force-disable-user-env`, sem ler o ambiente do shell de quem roda. Sem isso, um terminal aberto
  por `/bin/sh -c` chegava ao `claude` de verdade.
- Uma quinta instala o pacote `.vsix` numa pasta de extensões só da prova (`code --install-extension` com
  `--extensions-dir`), sem o modo de desenvolvimento. Duas janelas abertas no mesmo instante, cada uma com a própria
  pasta de usuário, sobem um serviço só, na porta 4344: uma sobe e a outra espera. A pasta da janela vira projeto, a
  sessão simulada aparece em "Sessões", e fechar as duas janelas deixa o serviço no ar. A janela reaberta mostra a
  mesma sessão.
- Uma sexta abre um `claude` de mentira num terminal e fala com ele pelo microfone da sessão. O VS Code da prova usa
  um microfone simulado, que toca um áudio feito pelo `say` do macOS
  (`--use-fake-device-for-media-stream`, `--use-file-for-fake-audio-capture`). O áudio só chega com o serviço de
  áudio do Chromium dentro do processo principal (`--disable-features=AudioServiceOutOfProcess`): no processo à parte,
  isolado, ele não lê o arquivo e grava silêncio. A prova confere o terminal com o foco, a marca de gravação que o VS
  Code desenha no terminal, a barra de status, as palavras na entrada do `claude` de mentira e que nenhum Enter saiu.
  Depois confere a tecla e o clique na barra de status. O `claude` de mentira lê o terminal tecla a tecla e grava o
  que foi digitado sem Enter.
- O modelo do ditado fica em `.local/dictation-cache/`, que a prova não apaga, ligado à pasta de usuário do VS Code da
  prova. Ele baixa uma vez. Outra pasta: `CROWD_CONTROL_DICTATION_CACHE`.
- Toda janela da prova confere, antes de abrir, que o `claude` do PATH dela é o de mentira. Se o de verdade puder ser
  alcançado, a prova falha.
- Toda janela da prova tem a própria pasta compartilhada (`--shared-data-dir`). Sem ela, o VS Code abre
  `~/.vscode-shared` de quem roda. Se o registro da janela mostrar outra pasta compartilhada, a prova falha.
- O `pnpm e2e:vscode` constrói as telas e o pacote antes, porque o serviço da prova serve as telas.
- As capturas ficam em `.local/shots/vscode/`.
- Uma prova do assistente, no serviço da primeira, numa pasta própria: a aba mostra a cara com o nome configurado, o
  atalho de falar e uma frase simulada chegam à legenda, "para" corta a voz e o resto fica na legenda, o mudo aparece na
  barra de status e bloqueia o atalho, a chamada simulada não acorda com a chamada por voz desligada, a troca de nome
  muda a aba, o botão, a cara e os avisos, e a persona editada chega à próxima resposta, com o cabeçalho quebrado
  mantendo o último válido. No fim, abre a janela flutuante, mede o que está acima e grava em
  `.local/shots/vscode/floating-window.json`.
- Fecha só o VS Code que abriu e confere que nenhum processo com aquela pasta de usuário ficou.

Janelas do VS Code aparecem na tela durante a prova.

## O simulador de sessões

```
pnpm sim:session <cenário> [--home <pasta>] [--port <n>] [--session <id>] [--cwd <pasta>] [--pid <n>]
                           [--config-dir <pasta>] [--term-program <nome>] [--pause <ms>]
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

A porta vem do `service.json` da pasta, se `--port` não for dado. O processo (`--pid`), a pasta da conta
(`--config-dir`) e o programa de terminal (`--term-program`, `vscode` por padrão) vão nos mesmos cabeçalhos que os
hooks mandam. Sem `--pid`, a sessão não some quando o simulador termina. Com `--pid`, o serviço tira a sessão quando
aquele processo morre.
