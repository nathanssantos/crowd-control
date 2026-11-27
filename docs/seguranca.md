# Segurança

O Crowd Control inicia agentes que leem código, editam arquivos e rodam comandos. O serviço local dele é, na prática,
um controle remoto da máquina. Por isso a segurança entra na primeira fase, não no fim.

## O que pode dar errado

| Ameaça | Exemplo |
|---|---|
| Uma página web qualquer chama o serviço local | Um site aberto em outra aba faz requisição para `localhost` e inicia um agente |
| Conteúdo de fora vira instrução | Uma mensagem do Teams ou a descrição de um card diz "ignore as regras e rode tal comando" |
| Segredo vaza | Um token aparece no registro de eventos, num log ou na conversa com o agente |
| Agente com permissão demais | Uma sessão nasce em modo sem permissão e apaga ou publica algo |
| O aviso de observação é forjado | Um processo local manda eventos falsos para a caixa de atenção |
| Conteúdo de fora executa na tela | Um comentário com HTML roda script no painel |
| Dependência comprometida | Um pacote do front ou do serviço traz código malicioso |

## Controles

### O serviço local

- Escuta só em `127.0.0.1`. Nunca em todas as interfaces.
- Toda requisição pede o token da instalação, guardado num cookie `HttpOnly` e `SameSite=Strict`. O token nasce na
  instalação, e o comando que abre o painel faz o primeiro acesso.
- Uma tela embutida no VS Code não tem o cookie. Ela recebe o token no fragmento do endereço, que não vai ao servidor
  nem ao histórico, e o manda no cabeçalho `Authorization: Bearer <token>`. O cabeçalho vale o mesmo que o cookie, e
  nada mais: as conferências de `Host` e `Origin` seguem iguais.
- O canal de eventos é um WebSocket, e o navegador não deixa pôr cabeçalho nele. A tela pede antes um bilhete em
  `POST /api/events/ticket`, autenticada. O bilhete abre o canal uma vez só e vence em 30 segundos. Ele não abre
  nenhuma outra rota.
- As respostas só podem ser mostradas dentro de um painel do VS Code ou do próprio serviço:
  `Content-Security-Policy: frame-ancestors 'self' vscode-webview: vscode-file://vscode-app`. Outro site não consegue emoldurar as telas. O `vscode-file://vscode-app` é a janela do VS Code, a mais externa: a regra confere todos os ancestrais, e sem ela o painel não mostra a tela.
- O serviço confere os cabeçalhos `Host` e `Origin` contra uma lista fechada. Isso barra o ataque em que um domínio de
  fora passa a apontar para `127.0.0.1`.
- Não há CORS liberado. O canal de eventos em tempo real passa pelas mesmas conferências.
- A tela tira o token do fragmento assim que o lê: ela troca o endereço por um sem fragmento e guarda o token só em
  memória. O token nunca vai na consulta (`?`), que chegaria ao servidor e aos registros. Aberta num navegador, sem
  fragmento, a tela segue com o cookie.
- O painel do VS Code só emoldura a origem do serviço (`frame-src`) e só roda o script dele, com um `nonce` novo a
  cada vez. Ele repassa à extensão só a mensagem que vem da origem do serviço. A extensão confere de novo a origem, o
  tipo da mensagem e a forma do id, e recusa o resto.
- O terminal nasce no serviço e roda no VS Code. A tela pede o terminal pelo propósito (entrar numa conta, consertar
  um item do diagnóstico), nunca por um comando. A mensagem da tela leva só o id da abertura. A extensão busca o
  comando e a pasta no serviço (`GET /api/terminals/:id`, que vale uma vez, nos 30 segundos depois da abertura), roda
  esse comando num terminal do VS Code e avisa o serviço como ele terminou. Um comando que não veio do serviço nunca
  roda ([ADR-0024](decisions/adr-0024-terminal-embutido.md), regra mantida pela
  [ADR-0029](decisions/adr-0029-extensao-do-vscode.md)).

### A casca de aplicativo

- A janela tem isolamento de contexto, sandbox e nenhum acesso ao Node. Ela só carrega o serviço em `127.0.0.1`.
- O token vai num cookie `HttpOnly` da janela, nunca no endereço.
- A casca só entrega o token ao serviço que ela iniciou, ou a um que prova ser o painel pelo `service.json`.
- Link de fora abre no navegador do sistema. Navegar para fora é recusado ([ADR-0026](decisions/adr-0026-casca-electron.md)).

### Hooks de observação

- O endereço que recebe os hooks é separado da API de comando.
- Ele aceita só eventos de observação. Nenhum evento recebido ali inicia agente, aprova permissão ou responde pergunta.
- Cada chamada traz um segredo próprio no cabeçalho, diferente do token do painel. O segredo fica num arquivo do painel,
  só para o dono, e nunca no `settings.json`. O pedido que vem de um navegador é recusado.
- O comando do hook não passa por proxy e nunca falha: com o painel fechado, o terminal segue igual.
- A leitura de conta do serviço, que abre o Claude Code pelo Agent SDK, não manda aviso.
- A sessão de qualquer pasta é guardada, e a de fora dos projetos fica sem projeto. Título, pergunta e comando passam
  pelo filtro que mascara senha e token.
- O hook manda também a pasta de configuração do `claude` (`CLAUDE_CONFIG_DIR`) e o programa do terminal
  (`TERM_PROGRAM`). É um caminho e um nome, nunca uma credencial.
- A instalação mostra o arquivo e o texto exato antes, grava só no clique, junta com os hooks da pessoa, guarda uma
  cópia e desfaz (ADR-0022).

### Segredos

- Token de conector fica no cofre do sistema operacional.
- Chave de projeto fica onde as skills já leem: o arquivo de ambiente do projeto, fora do git.
- Segredo nunca entra no banco, no registro de eventos nem em log.
- Campo de segredo vai da tela direto para o serviço local. O agente recebe só o nome da chave.
- O serviço grava a chave só no arquivo que a skill nomeia, com 0600, e só se o git ignora esse arquivo
  ([ADR-0025](decisions/adr-0025-segredo-e-escritas-do-setup.md)). Um teste procura o valor em todo o resto.
- O registro de eventos passa por um filtro que mascara valores conhecidos e formatos comuns de token.

### Permissões dos agentes

- A sessão herda as regras de permissão do projeto. O Crowd Control não afrouxa nenhuma.
- Cada projeto declara uma política em `.claude/crowd-control.json`: o modo inicial e as regras de negação que valem
  sempre. As regras vão para o motor como negação, em todo modo (ADR-0028, `escritorio.md`).
- O modo sem permissão não aparece na tela por padrão. Ligá-lo é uma decisão por projeto, com aviso.
- O cartão de permissão mostra o comando ou o arquivo exato, e marca quando a ação sai da máquina ou não tem volta.
- "Aprovar sempre" cria uma regra visível numa lista, que pode ser desfeita.
- Toda aprovação e toda recusa ficam no histórico de auditoria: o que foi pedido, a resposta e a hora.
- No modo automático, o que o classificador nega vira pedido de autorização. A aprovação vale para aquela ação, uma
  vez. O que uma regra de negação do projeto barrou não tem aprovação (ADR-0013).

### Conteúdo de fora é dado

- Texto que vem de board, revisão ou chat é mostrado como texto. O painel não interpreta HTML de fora.
- O link de uma pendência abre no navegador, fora do VS Code e fora das telas.
- Nada que chega de fora inicia um agente, responde uma pergunta ou aprova uma permissão. Nada aqui dirige o Claude
  Code ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)).
- Rotina automática não aceita como gatilho um texto escrito por terceiros.

### Avisos do sistema

- O serviço chama o comando de notificação do sistema com o texto como argumento separado. Nenhum texto vindo de
  projeto, de agente ou de fora entra no script.
- A notificação traz só o nome do projeto e o tipo do pedido. O comando e a pergunta ficam no painel.

### Dados no disco

- O banco e o registro de eventos ficam numa pasta do usuário, com acesso só para ele.
- O registro de eventos tem trechos de código e de conversa. Ele não sai da máquina.
- Mensagens de chat são de outras pessoas. O painel guarda o mínimo (quem, quando, um trecho) e por pouco tempo.
- Anexo de pedido, como um print, pode trazer nome e foto de terceiros. Fica numa pasta local, por pedido, com prazo.
  Não vai para nenhuma fonte de tarefa.
- A última coleta de tarefas de cada projeto fica guardada na pasta de dados: chave, título, coluna e link de cada
  card, e as revisões abertas. Ela serve para a tela abrir sem esperar uma coleta nova. A última medição das entregas
  fica guardada do mesmo jeito. A descrição de um card não é guardada: ela é lida no board quando a página dele abre.
- Há um prazo de retenção configurável, e um botão para apagar tudo de um projeto.

### Contas do Claude

- O painel guarda o caminho da pasta de cada conta, nunca uma credencial. O login de cada conta é feito pela pessoa,
  no Claude Code, e fica onde o Claude Code guarda (ADR-0018).
- A pasta de uma conta tem acesso só para o dono. Ela recebe ligações para as skills, as regras e as conversas da
  pessoa. O login de outra conta nunca é copiado.
- O e-mail de uma conta aparece mascarado, e é assim que fica gravado.
- Remover uma conta apaga só a pasta que o painel criou para ela.
- Cada conta tem a lista dos projetos em que pode trabalhar. É o controle para o código de um projeto não passar por
  uma conta que não devia.

### Arquivo entregue por um agente

- O painel só serve o arquivo que um agente entregou pela ferramenta de entrega. O endereço leva o identificador da
  chamada, nunca um caminho (ADR-0019).
- Uma página ou um desenho escrito pelo agente abre isolado: sem rodar script e sem alcançar a API do painel.
- A pasta de dados do painel e as pastas de chave do usuário nunca são servidas.

### Scripts das skills

- O serviço roda scripts das skills do projeto para ler dados: a coleta de tarefas, o diagnóstico e o registro do
  loop. São os mesmos scripts que o agente roda no terminal, na pasta do mesmo projeto.
- A chamada é direta, sem shell, com tempo limite. O nome de um loop vindo da tela é conferido antes de virar
  argumento.
- O serviço roda os scripts para ler. As escritas são poucas, e cada uma só acontece quando a pessoa clica:
  - **no registro de um loop,** que é um arquivo local do projeto: dar um item ou o loop como concluído, reabrir,
    descartar, pausar, retomar, trocar o modo. Passa pelo código da skill, e o painel recusa quando o loop está
    rodando;
  - **no registro de entregas,** também local: a medição grava o estágio lido e roda `git fetch`;
  - **no board: mover um card.** Sai da máquina. Passa pelo provedor da skill, com uma confirmação que diz o card, de
    onde sai e para onde vai (ADR-0020). Cada mudança fica no registro de eventos;
  - **nas worktrees: limpar as que já entraram.** Roda o `prune_worktrees.py` da skill de fila. A lista do que sai
    aparece antes, e a remoção só acontece depois de uma confirmação que lista cada pasta. Se a lista mudou desde
    então, nada é removido.

  - **no controle de horas: lançar horas.** Sai da máquina e leva o nome da pessoa. Passa pelo `log_time.py` da skill,
    por uma ponte. Antes, o painel roda o ensaio do script e mostra o que já está lançado. O serviço só lança com o id
    dessa conferência, com os mesmos dados, uma vez e em até 15 minutos. A janela diz o card e o valor
    (ADR-0027). Cada lançamento fica no registro de eventos.
  - **no controle de horas: apagar um lançamento.** Sai da máquina e deixa rastro no card. Passa pelo mesmo script e
    pela mesma ponte. Antes, o painel roda o ensaio do `delete`, que recusa um lançamento de outro card. O serviço só
    apaga com o id dessa conferência, para o mesmo lançamento, uma vez e em até 15 minutos. A janela diz a data, as
    horas e a descrição. Cada exclusão fica no registro de eventos.

  O resto do que sai da máquina, como abrir uma revisão, continua sendo um pedido a um agente, com as permissões dele.
- A ponte de horas lê a chave do controle de horas pela skill e apaga o valor dela de toda resposta, inclusive de
  mensagem de erro. Um teste faz o script devolver a chave num erro e procura o valor na resposta e nos eventos. A
  ponte não grava cache de Python na pasta da skill.
- A chave do board é lida pela skill, dentro da ponte. A ponte apaga o valor dela de toda resposta, inclusive de
  mensagem de erro. Um teste procura o valor em todas as respostas, nos eventos e nos arquivos do painel.
- A chave de um card vinda da tela é conferida antes de virar argumento: letras, números, ponto, traço e sublinhado.
  Ela nunca vira outro endereço da API do board.
- O diagnóstico devolve o nome das chaves, nunca o valor.
- O vigia das fontes roda a coleta sozinho, de tempo em tempo, com as chaves que a skill já usa. Ele só lê. O
  intervalo é uma configuração e dá para desligar.
- Uma pendência que vem de uma fonte nunca inicia um agente. Ela oferece o botão de pedir a um agente, e quem clica é
  a pessoa.

### A sessão de triagem

- "Descobrir o destino" roda uma sessão do Claude Code com só `Read`, `Glob` e `Grep`. Shell, escrita, busca na web,
  subagentes e skills ficam fora da lista, e uma regra de permissão nega qualquer outra ferramenta.
- A sessão não carrega a configuração do usuário nem a do projeto: sem hooks, sem servidores MCP, sem regras de
  permissão de fora. Ela roda numa pasta vazia dos dados do painel e só lê dentro dos projetos registrados.
- O texto e as imagens do pedido entram como material, numa marcação própria. A instrução da sessão diz que nada dali
  é ordem. Na prova com o motor real, um pedido que mandava escrever um arquivo não escreveu nada.
- A resposta é um JSON conferido por esquema. Um projeto que o painel não conhece nunca é sugerido. A sugestão só muda
  o projeto da janela com o clique da pessoa, e nada é enviado sozinho.
- O evento da triagem guarda o projeto sugerido, o custo e a duração. O texto do pedido não vai para ele.

### Dependências

- Versões travadas, com o SDK do agente fixado.
- Auditoria de dependências na integração contínua.
- O front não carrega script de fora em tempo de execução.

## Quando houver modo de time

A regra já fica escrita: **nenhum servidor compartilhado comanda agente na máquina de alguém.** Se um servidor de time
existir, cada painel envia a ele só o resumo que a pessoa aceitou compartilhar. O caminho inverso, de comando, não
existe. Mudar isso pede uma decisão registrada própria.
