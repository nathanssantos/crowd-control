# ADR-0033 — A sessão do assistente: a exceção à ADR-0029, item 1

- **Estado:** aceita
- **Data:** 28/11/2026

## Contexto

O assistente de voz (`docs/plano-assistente.md`) é uma sessão do Claude Code dirigida pelo serviço. Ele ouve, fala e
age. A [ADR-0029](adr-0029-extensao-do-vscode.md), item 1, diz que nada aqui dirige o Claude Code e que o Agent SDK fica
só para ler a conta e o consumo. O assistente precisa de uma exceção a essa regra.

O motor do painel antigo (`crowd-control-classic/packages/agent-runtime`) já dirigia sessões pelo SDK, na versão
0.3.332. Ele serve de base. Só entra aqui o que o assistente usa.

## Decisão

1. **A exceção vale só para o assistente.** As sessões dos projetos continuam no terminal, como hoje. O pacote
   `packages/assistant-brain` passa a importar o Agent SDK, ao lado do `packages/account-probe`. Nenhum outro pacote
   importa. O lint e o dependency-cruiser conferem.
2. **Uma sessão longa, em entrada contínua.** O serviço abre uma `query` com uma fila de mensagens e manda cada turno
   por ela. A sessão:
   - repassa o texto conforme chega (`includePartialMessages`), e a mensagem inteira quando ela termina;
   - corta o texto em frases conforme elas fecham e entrega cada frase fechada à fala, enquanto o resto ainda chega
     (`kind: 'sentence'`). O corte conhece a pontuação do português, abreviações, números como "1.5" e listas
     lidas em voz alta. O "cancela" descarta o que ainda não foi entregue e o resto daquele turno;
   - para quando a pessoa diz "cancela" (`interrupt`);
   - troca de modelo sem reiniciar (`setModel`);
   - aplica uma persona nova no turno seguinte: fecha e reabre a mesma conversa (`resume`), com o prompt novo.
3. **A conta em uso.** A sessão roda com a pasta de configuração da conta em uso (`CLAUDE_CONFIG_DIR`, pela
   [ADR-0018](adr-0018-varias-contas-e-troca-automatica.md)), sem as variáveis da sessão que subiu o serviço. A pasta
   de trabalho é a casa do assistente: `<pasta dos projetos>/assistant`, um repositório git local criado no primeiro
   uso, com `CLAUDE.md`, `MEMORY.md`, `memory/` e `projects/` (plano, seção 6.2). O módulo que cria a casa é
   `apps/daemon/src/assistant-home.ts`, fora das pastas de cada parte, para que todas o usem sem ciclo. Nada do
   assistente vai para o `CLAUDE.md` da pasta dos projetos.
4. **Uma lista fechada de ferramentas.**
   - Nenhuma ferramenta embutida: `tools: []`, e todas as embutidas do SDK em `disallowedTools`. Sem shell, sem
     leitura nem escrita de arquivo, sem subagente, sem busca na web.
   - Nada do disco: `settingSources: []`, `skills: []` e `strictMcpConfig: true`. Só entram os servidores MCP que o
     serviço passa.
   - A memória e os ajustes são ferramentas próprias, que escrevem só na pasta de dados.
   - Trabalho de projeto vai para o agente do projeto.
   - Toda chamada passa pelo portão da [ADR-0034](adr-0034-portao-de-autorizacao.md).
5. **O prompt de sistema** é, nesta ordem: as regras fixas, escritas no código; a marca de fronteira do SDK
   (`SYSTEM_PROMPT_DYNAMIC_BOUNDARY`); o texto da persona, com o nome; os ajustes numéricos da persona. Nenhuma regra de
   segurança mora no prompt.
6. **A situação dos projetos é puxada, nunca empurrada.** Ela não entra no turno. O cérebro chama `read_situation`
   quando a pessoa pergunta pelos projetos, pelas sessões ou pelo que espera por ela. No turno entra só o contexto do
   serviço (o cartão das regras gerais, o índice da memória e o índice dos cartões), no primeiro turno e de novo só
   quando muda. Nada disso vai no prompt de sistema. O turno sempre começa por um título, nunca por `/`: uma fala
   transcrita como "/clear" não vira comando.
   - Na primeira conversa real (28/11/2026, Sonnet), o assistente repetiu o estado do web-port a cada fala. Quem
     manteve esse estado vivo foi a situação de cada turno, e não o cartão: a fala nunca citou o web-port, então o
     cartão não entrou, e a frase dele ("nada mudou… cinco itens travados nos três loops") ecoa o texto do resumo e o
     contador de itens travados dos loops. O registro não guarda o prompt; isso foi deduzido do código e das falas.
   - **As regras fixas dizem o que ele é:** um assistente geral, que responde o que foi dito, sobre qualquer coisa,
     curto, na voz da persona. Ele não conta o estado de projetos, sessões ou loops sem que peçam, não repete o que já
     disse na conversa e, quando não consegue algo, diz isso uma vez e oferece o que pode fazer.
   - **Ele toma a iniciativa só para o que é novo e precisa da pessoa, uma vez:** uma sessão que começou a esperar,
     um loop que pausou com uma pergunta, todas as contas no limite. O serviço decide isso pelo canal de eventos, numa
     função pura (`notice-policy.ts`), e manda como `notice` num turno do serviço. O que já estava lá quando a
     conversa começou não é anunciado. A mesma coisa não é anunciada duas vezes; uma sessão que volta a esperar mais
     tarde é coisa nova. O aviso não sai enquanto a pessoa fala, nem no meio de um turno: espera o estado "parado" ou
     "esperando".
   - **Tamanho antes da primeira palavra.** A primeira conversa real gravou 53.489 tokens no cache, US$ 0,21. As
     partes que contei, em caracteres do JSON: as 48 ferramentas do assistente, 16.660 caracteres (perto de 5 mil
     tokens); as regras fixas, 929; a persona padrão, 1.114. O resto, perto de 46 mil tokens, é suposto: as 49
     ferramentas dos três conectores, mais o que o Claude Code acrescenta por conta própria. O prompt de sistema já era
     nosso, e não o do Claude Code.
   - **O corte:**
     - a busca de ferramentas fica ligada (`tools: ['ToolSearch']` e `ENABLE_TOOL_SEARCH=true`, que é suposto);
     - só 14 ferramentas do dia a dia ficam sempre carregadas, marcadas com `alwaysLoad` (medido no `tool()` do SDK);
     - as outras 34 e as dos conectores ficam atrás da busca, e o portão declara `ToolSearch` como livre;
     - as descrições ficaram curtas.
     - Resultado: as ferramentas sempre carregadas somam 4.352 caracteres (perto de 1.200 tokens), e a lista dos nomes
       atrás da busca, 953.
     - Medido em 28/11/2026, com a sessão real: 6.840 tokens antes da primeira palavra (eram 53.489), e US$ 0,028 no
       primeiro turno.
     - Meta: menos de 15 mil tokens. A medição real sai do `pnpm proof:assistant-brain`, que agora imprime o contexto
       por parte e por servidor, com a busca ligada ou não. O que não dá para cortar daqui é o que o Claude Code põe
       sozinho e as instruções dos servidores MCP.
   - **A sessão nasce aquecida.** O serviço abre a sessão ao subir, com a persona e o modelo dos ajustes, sem mandar
     turno. Na conversa real, o primeiro turno levou 16,2 s até a primeira frase, mas a chamada à API levou 1 s: os
     cerca de 15 s eram o processo subindo e os servidores MCP conectando. Aquecer não gasta token. Custa um processo
     do Claude Code parado na memória (não medido). O primeiro turno ainda grava o cache do prefixo: com perto de 5 mil
     tokens, uns 2 centavos de dólar.
7. **Os conectores chegam um a um, pela conta.** Com `settingSources: []` e `strictMcpConfig`, a sessão não vê
   conector nenhum (medido). O caminho é este:
   - o serviço abre, sem turno, uma sessão com as configurações da conta (`settingSources: ['user']`) e lê os
     servidores pelo `mcpServerStatus()`. Isso não chama o modelo (`listAccountMcpServers`);
   - **os hooks da pessoa não rodam nessa sessão.** Com `settingSources: ['user']`, os hooks das configurações dela e
     dos plugins ligados nelas (o `SessionStart`, por exemplo) rodariam ao abrir. O SDK 0.3.332 aceita
     `settings: { disableAllHooks: true }` na camada de flags, a de maior prioridade entre as do usuário: ela desliga
     os hooks dos arquivos de configuração e dos plugins, e a linha de status. Os hooks gerenciados pelo administrador
     da máquina continuam: o SDK mantém esses por desenho. A listagem passa essa opção, e um teste a confere;
   - de cada conector do claude.ai conectado (`scope: 'claudeai'`), o SDK devolve a configuração
     `{ type: 'claudeai-proxy', url, id }`;
   - o serviço passa à sessão do assistente só os conectores permitidos, um a um, em `mcpServers`
     (`allowedConnectors`). O resto da configuração da pessoa continua de fora;
   - o Claude in Chrome entra pelo argumento `--chrome` (`chrome: true`), que liga o servidor embutido (medido);
   - o tipo `claudeai-proxy` não está na lista de tipos aceitos em `mcpServers` no SDK 0.3.332, mas a documentação
     do próprio SDK diz que ele pode ser passado ali, e ele conecta (medido);
   - ao abrir a sessão, o cérebro lê as ferramentas de cada conector, com as marcas de cada uma (`readOnly`,
     `destructive`, `openWorld`), pelo `mcpServerStatus()`, e as entrega ao portão. Antes disso, nenhuma ferramenta de
     conector passa. A classe sai dessas marcas ([ADR-0034](adr-0034-portao-de-autorizacao.md)), nunca do que vem
     na chamada.
8. **Os servidores MCP da própria pessoa entram como os conectores:** um a um, por uma lista, com cada ferramenta
   pelo portão.
   - O serviço lê os servidores da conta, sem turno, e pega os do escopo do usuário que estão conectados e liberados.
     Cada um entra com a própria configuração.
   - **A configuração vem do arquivo da conta quando é o mesmo servidor.** O figma conectava na sessão da pessoa e
     aparecia como `figma:failed` na prova. A suspeita é que a configuração devolvida pelo `mcpServerStatus()` não
     traz tudo (o `env`, os cabeçalhos ou os argumentos que a pessoa gravou), e o servidor sobe sem a chave. O serviço
     agora lê o `mcpServers` do arquivo da conta (`.claude.json` na pasta da conta, ou na casa da pessoa sem ela). Quando
     o servidor de mesmo nome tem o mesmo tipo e o mesmo comando ou endereço, entra a definição do arquivo. Senão,
     entra a do status. Os valores de `env` e dos cabeçalhos entram na máscara de segredos. A prova imprime a forma das
     três configurações (status, arquivo e a passada), só com os nomes das chaves, nunca os valores. Falta rodar a
     prova para confirmar a causa.
   - O ajuste `allowedMcpServers` vale `null` por padrão, e então entram todos os conectados, porque a pessoa espera
     que o assistente alcance o que o Claude Code dela alcança. Desligar um servidor é livre; ligar pede autorização.
   - A classe sai das marcas do servidor e de uma tabela por servidor ([ADR-0034](adr-0034-portao-de-autorizacao.md)).
     O Playwright e o figma têm a sua.
   - **O Claude in Chrome entra com o ajuste `claudeInChrome`,** ligado por padrão (`--chrome`). As regras fixas dizem
     ao cérebro para usar o Chrome da pessoa para o que pede os logins dela, e o Playwright para o que deve rodar
     isolado. O `browser_navigate` do próprio assistente aponta para o navegador de verdade quando há um. Sem nenhum,
     ele usa o navegador padrão do Mac, pelo ajudante.
   - Tudo isso fica atrás da busca de ferramentas, com só as 14 do dia a dia sempre carregadas.
   - **O que continua fora da sessão do serviço:** os hooks, as skills e o `CLAUDE.md` da pessoa. Um hook roda fora do
     portão, e o trabalho de projeto vai para o agente do projeto. Aberta no Claude Code, a conversa carrega tudo da
     pessoa, como antes.
9. **A troca de conta reinicia a sessão.** Os conectores seguem a conta, e a conta pode trocar pela
   [ADR-0018](adr-0018-varias-contas-e-troca-automatica.md). Na troca, o serviço lê os conectores da conta nova e
   chama `changeAccount`. No turno seguinte, a sessão reabre a mesma conversa (`resume`) na pasta da conta nova, com a
   lista nova de servidores.
10. **A situação dos projetos, quando pedida,** sai de duas funções puras: o quadro inteiro, curto (cinco projetos e dez sessões
   cabem em menos de 40 linhas), e só o que mudou desde o turno anterior. Título de sessão, pergunta de agente,
   título de loop e nome de conta entram entre aspas, escapados numa linha só, como dado. O texto avisa que o que
   está entre aspas é dado de fora.
11. **O juiz e a conferência de repasse** do portão são chamadas de um turno só, sem ferramenta, sem servidor MCP e sem
   gravar a conversa. Cada uma vê só o que precisa: os itens e as palavras da pessoa, ou a fala e o pedido.
12. **As ferramentas do assistente moram no serviço**, num servidor que atende de dois jeitos:
    - dentro do processo, para a sessão do serviço. Ali o hook `PreToolUse` já passou a chamada pelo portão, e o
      servidor só executa;
    - por HTTP, em `/mcp/assistant`, para um Claude Code que roda num terminal. Ali o próprio servidor passa cada
      chamada pelo portão antes de executar. O segredo vai num cabeçalho, lido de um arquivo de configuração MCP com
      permissão 0600, nunca na linha de comando. O caminho fica fora de `/api`, recusa pedido de navegador (com
      `Origin`) e tem um segredo próprio, separado do token do painel.
    - Ferramenta sem executor ainda (apps e janelas, navegador, Slack, Teams, memória) responde "ainda não está
      disponível" pelo mesmo caminho. O executor novo entra num arquivo só.
13. **Pedido a um agente e resposta a uma pergunta vão por um canal de comandos.** O serviço publica
    `assistant.command_requested` no canal de eventos, com prazo de 15 s. A janela do VS Code dona do terminal da
    sessão reivindica o comando (a primeira vence, como na [ADR-0030](adr-0030-qual-janela-avisa-e-age.md)), digita e
    responde. Sem janela dona, o comando expira e o assistente diz por quê. O pedido só sai com a sessão parada,
    esperando um pedido; a resposta, só com a sessão mostrando uma pergunta.
14. **A conversa é uma conversa normal do Claude Code e abre num terminal** (plano, seção 6.1). Ela fica gravada
    (`persistSession`), com a casa como pasta de trabalho, e o id fica no evento `assistant.conversation_started`.
    "Abrir no Claude Code" solta a conversa (a sessão do serviço fecha) e abre um terminal, com o comando nascido no
    serviço: `claude --resume <id> --name <nome> --append-system-prompt <persona> --mcp-config <arquivo>`, na casa e
    na conta em uso. As opções foram lidas no `claude --help` da versão 2.1.332. Sem `--strict-mcp-config`: no terminal
    ele é o Claude Code normal, com os servidores da pessoa. Quando aquela sessão termina (os hooks de observação veem
    a sessão da casa fechar), quando o terminal fecha ou quando a pessoa pede, o serviço apaga o arquivo e retoma a
    mesma conversa.
15. **O modelo e o esforço.** A sessão começa com o ajuste `effort` (`null` é o padrão do modelo) quando a lista de
    modelos da conta diz que o modelo aceita aquele nível. A lista vem do `supportedModels()` da própria sessão, depois
    do início, e fica em memória no serviço; `GET /api/assistant/models` a devolve, vazia antes da primeira sessão.
    Sem a lista, o esforço espera por ela e entra em seguida. A troca de esforço vale na sessão aberta, sem reiniciar,
    pelo `applyFlagSettings({ effortLevel })` do SDK 0.3.332, como o `setModel` faz com o modelo. Um nível que o
    modelo não aceita não é enviado: vale o padrão do modelo, e sai um aviso no log (`assistant.warning`). O status
    publicado leva o modelo e o esforço.

## Consequências

- As skills pessoais e o `CLAUDE.md` da pessoa não entram na sessão. O plano previa as skills pessoais. Elas ficam de
  fora porque o assistente não tem a ferramenta de skill, e uma skill pode rodar shell ao carregar.
- A busca de ferramentas sob demanda (plano, seção 6) não está ligada. Ela entra quando a lista crescer, declarada no
  portão como as outras.
- Se os conectores do claude.ai e o Claude in Chrome aparecem com essa configuração é o que a medição diz.
- Uma sessão aberta o dia todo gasta limite da conta. A fase T2 mede quanto.
- **No terminal, ele pode mais do que na sessão do serviço:** as ferramentas embutidas do Claude Code (shell, leitura e
  escrita de arquivo, web) e os servidores da pessoa rodam sob os pedidos de permissão do próprio Claude Code, com a
  pessoa no teclado. Só as ferramentas do assistente seguem pelo portão. É a pessoa quem abre o terminal e quem
  responde a cada pedido.
- A voz com a conversa no terminal ainda não existe. Ela pede: um comando novo no canal (digitar a fala no terminal da
  casa), a fala ao fim do turno, lida pela transcrição da sessão ou pelo hook de fim de turno, e o "ouvindo" da cara
  apontando para esse terminal.
- Com `--system-prompt-snapshot` ligado por padrão, o Claude Code pode reaproveitar o prompt gravado na conversa ao
  retomar, e então a persona acrescentada não muda nada. Isso não foi medido.

## O que foi provado e o que falta

| Ponto | Situação |
|---|---|
| A configuração da sessão, o prompt, o turno, o texto, o cancelamento e a troca de persona | Testes contra um transporte falso |
| Toda chamada de ferramenta chega ao portão pelo hook, e é negada quando ele não libera | Testes, com o portão de verdade |
| Sem servidor MCP na sessão do assistente. Com as configurações da pessoa: `playwright` e `figma` (escopo do usuário) e os conectores do claude.ai da conta, sem Slack nesta conta. Com `--chrome`, o `claude-in-chrome` conecta | Medido em 28/11/2026, Opus, conta em uso |
| Um turno curto: primeiro texto em 2152 ms, num pedaço só, 937 tokens de escrita no cache, 9 de saída, US$ 0,0077 | Medido em 28/11/2026. Uma resposta de duas palavras não mostra se o texto chega aos poucos |
| Os conectores passados um a um (`claudeai-proxy`) conectam na sessão do assistente: `claude.ai Claude Docs` (9 ferramentas), `claude.ai Gmail` (31) e `claude.ai Google Calendar` (9). As marcas chegam: `readOnly` nas leituras, `openWorld` em enviar, responder e encaminhar do Gmail, `destructive` em apagar, lixeira, spam e tirar marcador, e nada em criar e atualizar | Medido em 28/11/2026 |
| O `claude-in-chrome` conecta com `--chrome` e lista 20 ferramentas, as mesmas da tabela do portão | Medido em 28/11/2026 |
| O texto chega aos poucos, numa resposta de três frases. Opus (`claude-opus-5-5`): primeiro texto em 2783 ms, 26 pedaços até 4028 ms, 248 tokens de saída, 974 de escrita no cache, US$ 0,0129. Sonnet (`claude-sonnet-5-5`): primeiro texto em 1124 ms, 20 pedaços até 1898 ms, 130 tokens de saída, US$ 0,0052 | Medido em 28/11/2026, SDK 0.3.332. A medição do painel antigo ("inteiro no fim", 25/11/2026) não vale mais |
| O servidor de ferramentas por HTTP, o canal de comandos, a abertura no terminal e a retomada | Testes com executores e terminal falsos. Nenhum `claude` de verdade |
| A primeira frase pode ir para a fala assim que fecha: com Sonnet, por volta de 1,1 s depois do pedido; com Opus, por volta de 2,8 s, mais o tempo de fechar a frase | Suposto a partir dos números acima. Falta medir com a fala de verdade |

## A conversa aberta no terminal, sincronizada com a voz (28/11/2026)

Com a conversa aberta no Claude Code, o terminal conduz e a voz se liga a ele:

- **Você fala:** a fala é digitada no terminal (comando `type_into_terminal`). Cada bloco de texto da conversa
  principal que entra na transcrição depois do pedido é falado uma vez, encurtado para a voz: o primeiro parágrafo,
  por volta de 400 caracteres, sem código, tabela nem endereço de link, e "O resto está na tela." quando algo ficou
  de fora. Ferramentas, raciocínio e subagentes nunca são falados. O `Stop` encerra o turno.
- **Você digita no terminal:** o turno começa sem o runtime pedir. A cara mostra o que foi digitado, pensa e fala.
  Um turno digitado não abre a janela de conversa do microfone.
- **O contexto do serviço** (cartões, memória, o que o portão decidiu) vai junto do pedido, pelo `additionalContext`
  do gancho `UserPromptSubmit`. O terminal abre com ganchos próprios (`--settings`), síncronos para o pedido, sem
  depender dos ganchos de observação da pessoa. Um aviso do serviço sem pedido da pessoa é digitado no terminal,
  marcado com `[Aviso do serviço]`.
- **"Para"** cala a voz e manda Escape ao terminal (comando `interrupt_terminal`).
- **As ferramentas do próprio Claude Code** no terminal seguem o modo de permissão do Claude Code, com a pessoa no
  teclado. As ferramentas do assistente continuam passando pelo portão.

### Modelo, esforço e modo: um valor só

- **O terminal abre com o que a cara tem:** `--model` e, quando há, `--effort`. Os dois valem só para essa sessão.
- **Terminal → cara:** o esforço e o modo vêm do gancho (`effort`, `permission_mode`), e o modelo vem de cada
  mensagem da conversa principal na transcrição. O serviço escreve o ajuste só numa mudança de verdade, e o modo do
  terminal aparece no status (`terminalPermissionMode`) enquanto a conversa está aberta lá.
- **Cara → terminal:** `/model <nome>` e `/effort <nível>` digitados no terminal gravam o valor como padrão da pessoa
  para todas as sessões, e a escolha só desta sessão existe só no seletor, por tecla. Por isso uma mudança na cara
  fecha o terminal quando ele está parado e o abre de novo, com `--resume` e os valores novos. A última mudança vence,
  de qualquer lado.
- **O modo do Claude Code não muda de fora com uma sessão aberta.** Só a tecla do próprio Claude Code muda, e nenhum
  gancho avisa a troca na hora: o status mostra o modo que o gancho seguinte informar.

## Alternativas descartadas

- **O prompt e as ferramentas do Claude Code (`preset: claude_code`).** Trazem shell, escrita de arquivo e um prompt
  longo de programação. Com um shell, qualquer regra do portão seria contornada por um comando.
- **Chamar a API de mensagens com uma chave.** Seria uma credencial fora do login oficial, contra a ADR-0007 e a
  ADR-0018.
- **Uma sessão nova a cada fala.** Perde o contexto e o cache, e cada fala pagaria o começo da conversa de novo.
