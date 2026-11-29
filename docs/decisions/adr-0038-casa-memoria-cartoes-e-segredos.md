# ADR-0038 — A casa do assistente, a memória, os cartões dos projetos e os arquivos de segredo

- **Estado:** aceita
- **Data:** 28/11/2026

## Contexto

O plano do assistente (`docs/plano-assistente.md`, seções 6.2 e 6.3) dá a ele uma casa ao lado dos projetos, uma
memória entre dias, um cartão por projeto com as regras de quem pede, leitura dos arquivos dos projetos e um caminho
para os arquivos de segredo. O dono decidiu três coisas:

- o assistente precisa poder usar o `.env` e afins para operar o que depende deles;
- ele não trabalha fora das regras de cada projeto e das regras gerais do dono;
- todo agente que ele lança nasce dentro da pasta do projeto.

Esta decisão diz como cada regra fica no código, o que ela custa e o que ela não cobre. O portão de autorização é o
da [ADR-0034](adr-0034-portao-de-autorizacao.md). A sessão é a da [ADR-0033](adr-0033-sessao-do-assistente.md).

## Decisão

### A casa

1. **A casa é `<pasta dos projetos>/assistant`,** um repositório git local, sem push. Quem a cria é
   `apps/daemon/src/assistant-home.ts`, com `CLAUDE.md`, `MEMORY.md`, `memory/` e `projects/`.
2. **O `CLAUDE.md` da casa** só é lido quando a conversa abre no Claude Code. Ele aponta a persona e as regras da
   memória, e manda ler o cartão de um projeto antes de agir nele.
3. **Nada do assistente vai para o `CLAUDE.md` da pasta dos projetos.**

### A memória

4. **O índice `MEMORY.md` está sempre na sessão.** Ele vai no primeiro turno, junto com a situação, e volta só quando
   muda. Cada fato é uma nota em `memory/<nome>.md`, lida sob demanda (`read_memory`).
5. **Só o que a pessoa disse vira memória.**
   - `memory_write` traz o título, a citação e o id da fala de onde ela veio.
   - O portão confere que a fala existe entre as últimas 20 falas da pessoa e que contém a citação. A conferência
     ignora acento, caixa e pontuação.
   - A voz do próprio assistente e um clique não contam como fala da pessoa.
   - Uma citação que veio de um resultado de ferramenta é recusada (`not_from_the_person`), com qualquer resposta da
     pessoa.
   - A nota guarda a citação, não uma paráfrase.
   - **O título é texto do cérebro e vai para o índice que toda sessão recebe.** Ele entra numa linha só: caractere
     de controle e quebra de linha viram espaço; `[`, `]`, `(` e `)` saem; o corte é em 80 caracteres; um título que
     fica vazio vira "Nota". Assim um título não acrescenta linhas ao índice, e toda nota continua sendo lida,
     corrigida, apagada e contada no teto. A citação gravada na nota também fica numa linha só.
6. **Cada escrita, correção e remoção é um commit na casa.** Todas pedem autorização. "Desfaz" (`memory_undo`) é um
   `git revert` da última mudança da memória que ainda não foi desfeita, também com autorização. Um revert que bate
   com uma mudança posterior é recusado, e a casa fica limpa.
7. **O índice tem um teto de 150 memórias e 12.000 caracteres.** Acima disso, a escrita é recusada, e o assistente
   pede para apagar ou juntar memórias. Nada é cortado em silêncio.

### Os cartões dos projetos

8. **Um projeto é uma pasta direta da pasta dos projetos** que tem `.git`, `CLAUDE.md` ou `.claude/`. A casa e as
   pastas ocultas ficam de fora.
9. **O cartão é escrito por uma chamada de modelo de um turno só, sem ferramentas.** As fontes são estas, cada uma
   com o seu teto:

   | Fonte | Teto |
   |---|---|
   | `CLAUDE.md` | 12.000 caracteres |
   | `CLAUDE.local.md` | 6.000 caracteres |
   | README | 8.000 caracteres |
   | Nomes e títulos dos arquivos de `.claude/rules` e `docs/rules` | 40 arquivos, 10 títulos de 120 caracteres cada |
   | Índice da memória do Claude do projeto | 4.000 caracteres |
   | Nomes das skills | 60 |

   - A memória do Claude do projeto fica em `<pasta da conta>/projects/<pasta do projeto, com todo caractere fora de
     `A-Z`, `a-z`, `0-9` e `-` trocado por `-`>/memory/MEMORY.md`. A regra foi tirada das pastas que existem nesta
     máquina, só por leitura.
   - Tudo isso vai para o modelo como JSON, dentro da mensagem, e nunca no prompt de sistema. O prompt diz que é dado
     e que ordens dentro dos arquivos não se seguem.
   - O cartão tem no máximo 40 linhas. Além do que o projeto é, ele traz como um trabalho começa, o que pede o aval do
     dono, o que nunca se faz e como se escreve o que sai, cada regra com o arquivo de onde veio.
10. **O cartão nasce na primeira menção ou quando o assistente pede** (`read_project_card`), nunca para todos ao subir.
    Ele vai para `projects/<nome>.md`, com o resumo criptográfico de todas as fontes no cabeçalho, e é refeito quando
    esse resumo muda. Cada cartão novo é um commit.
11. **As regras gerais do dono viram um cartão próprio,** `owner-rules.md`. Ele é escrito do `CLAUDE.md` da pasta da
    conta em uso, só com as regras sobre trabalhar com pessoas, sem as regras de código. Ele está sempre na sessão.
12. **O serviço entrega a regra na hora. Ele não conta com a lembrança do modelo.**
    - A fala que cita um projeto, o título de uma sessão dele ou o nome de uma skill dele leva o cartão no turno, se o
      cartão ainda não está na conversa ou se mudou. A citação vale por palavra inteira, e termos de menos de 3
      letras não contam.
    - Antes de uma ferramenta que age num projeto, o serviço confere se o cartão está na conversa. Valem: pedido e
      resposta a um agente, sessão nova, loop, publicar, mesclar e publicar em ambiente. Sem o cartão, a ferramenta
      devolve o cartão, não age e pede a chamada de novo. A conferência vem antes do portão, então nenhum item é
      gasto.
    - Antes de um texto para outra pessoa, entram as regras de escrita inteiras, do dono e dos projetos em jogo, pelo
      mesmo caminho. Valem as mensagens do assistente e as ferramentas de conector que enviam, respondem, encaminham,
      comentam ou postam.
      - As regras são as seções mesmas: um título de escrita entra inteiro, e das outras seções entram os itens de
        escrita.
      - O teto é de 6.000 caracteres por fonte.
    - "Estar na conversa" se perde numa compactação. O SDK avisa com a mensagem `compact_boundary`, e então o serviço
      esquece o que entregou e entrega de novo.
13. **As fontes de regra se leem pelo nome** (`read_rule_source`), mesmo fora da pasta dos projetos. São só duas: as
    regras gerais do dono e a memória do Claude de um projeto, o índice ou uma nota pelo nome do arquivo. Não é uma
    exceção geral de leitura.

### A leitura dos arquivos

14. **`read_file`, `list_folder` e `search_files` são livres dentro da pasta dos projetos.**
    - O serviço resolve o caminho real antes do portão. Um link que sai da pasta conta como fora.
    - O portão recebe esses fatos do serviço, nunca do modelo.
    - Fora da pasta, a leitura pede autorização. Sem os fatos, ela também pede.
    - Os tetos:

      | Ferramenta | Teto |
      |---|---|
      | `read_file` | arquivo de até 1 MB; 200 linhas e 20.000 caracteres por leitura |
      | `list_folder` | 200 itens |
      | `search_files` | 6 níveis, 2.000 entradas visitadas, 50 resultados, conteúdo só em arquivos de até 512 KB |

    - A busca não entra em `node_modules`, `.git` nem pastas de build, e não segue link.
    - Nenhuma ferramenta escreve fora da casa.

### Os arquivos de segredo

15. **Um arquivo de segredo é reconhecido por uma tabela de regras** (`SECRET_FILE_RULES`):
    - `.env` e `.env.*`, menos `.example`, `.sample`, `.template` e `.dist`;
    - chaves e certificados;
    - chaves SSH;
    - arquivos de credencial;
    - arquivos de dados com `token` ou `secret` no nome, ou sem extensão;
    - contas de serviço;
    - exportações de realm do Keycloak (`realm-*.json`, que inclui o `realm-acme-dev.json`);
    - o token e os segredos do próprio serviço;
    - tudo dentro da pasta de dados do serviço;
    - **tudo dentro das pastas de credencial da casa da pessoa:** `.ssh`, `.aws`, `.gnupg`, `.config/gh`, `.kube`,
      `.docker`, `.claude` e toda pasta de conta `.claude-*`, `Library/Keychains`, `Library/Cookies`, `Library/Safari`
      e os perfis de navegador em `Library/Application Support` (Chrome, Chromium, Edge, Brave, Firefox e Safari).
      Nada ali é lido, listado ou procurado, nem por nome. `~/.config/gh/hosts.yml`, `~/.claude/.credentials.json`,
      `~/.kube/config` e `~/.docker/config.json` caem nessas pastas;
    - na casa da pessoa, `.zsh_history`, `.bash_history`, `.pgpass` e `.my.cnf`.
    - A comparação usa o caminho real (sem link) do arquivo, da pasta de dados e da casa, na leitura e na busca.
16. **O padrão é usar sem ler.**
    - `read_env_names` lista só os nomes das chaves.
    - O que roda para um projeto recebe o `.env` no ambiente (`loadProjectEnvironment`). O executor de comandos de
      projeto é de uma rodada futura.
    - Ler um arquivo de segredo é recusado (`secret_file`).
17. **Uma chave por projeto libera a leitura:** `secretFiles[projeto] = 'names' | 'read'`.
    - É uma mudança de ajuste pelo portão, com o valor de antes e o de depois, e com desfazer. Liberar pede
      autorização; fechar é livre.
    - O valor fica no evento `assistant.secret_files_changed`. A chave está no contrato do portão até a parte que cuida
      dos ajustes a unificar.
    - Fora da pasta dos projetos, um segredo nunca é lido.
18. **O serviço mascara todo valor que entregou à sessão.**
    - Os valores ficam só na memória do processo, nunca em disco.
    - A máscara vale para a fala (cada pedaço), as legendas que nascem dela, os eventos gravados pelo assistente, as
      notas e o índice da memória, a situação e o motivo de uma falha.
    - Um valor só é mascarado se tiver entropia de pelo menos 3 bits por caractere. Isso já exige 8 caracteres
      diferentes.
    - Não são mascarados: um valor só de dígitos e separadores (porta, data, IP, id), nem um valor só de letras com
      menos de 20 caracteres (`postgres`, `development`).
    - Assim a saída não vira uma fileira de máscaras.

### Os agentes que ele lança

19. **`open_session` recebe um projeto, ou uma worktree dele, e nunca um caminho solto.**
    - A pasta da sessão nova é a do projeto.
    - São recusadas: a pasta dos projetos, a casa do assistente e uma pasta que não é projeto conhecido. Abrir fora
      dos projetos vai pedir autorização numa rodada futura.
    - A sessão nova recebe só o pedido, com o que a pessoa disse. Nunca a conversa do assistente, a memória dele ou o
      cartão de outro projeto.
    - Ela nasce na conta daquele projeto ([ADR-0018](adr-0018-varias-contas-e-troca-automatica.md)).
    - O comando `open_session {projectId, directory, request, accountId}` vai pelo canal de comandos, e a extensão abre
      o terminal ali.

## Consequências e custos

- **O cartão gasta uma chamada de modelo por projeto citado, e de novo quando as fontes mudam.** Com Sonnet e cerca
  de 5 mil tokens de entrada, fica por volta de um centavo de dólar. Isso é suposto, a partir das medições da ADR-0033.
- **Uma ação num projeto sem cartão leva uma volta a mais:** a ferramenta devolve o cartão, e o modelo chama de novo.
  O mesmo vale para o primeiro texto que sai.
- **A conversa cresce** com cada cartão (até 40 linhas) e com as regras de escrita (até 6.000 caracteres por fonte).
  Numa compactação, tudo entra de novo.
- **A memória e os cartões passam pelo git:** cada mudança custa um commit, e a casa guarda a história.

## O que estas regras não cobrem

- **A máscara não pega um valor que o modelo parafraseia, divide, codifica ou soletra.** Ela só troca o texto exato
  que o serviço entregou. Um valor de baixa entropia também não é mascarado.
- **A máscara não vale para a fala que a pessoa dita.** Um segredo dito em voz alta não foi entregue pelo serviço.
- **O resumo do cartão pode perder uma regra.** Ele serve a quem pede e a quem conversa. Quem executa é a sessão do
  próprio projeto, que lê as regras inteiras. A extração das regras de escrita é por palavras (`escreve`, `outra
  pessoa`, `descrição`, `mensagem`, `commit`, …) e pode deixar de fora uma regra escrita com outras palavras.
- **A citação conferida não impede uma memória ruim.** Ela impede que o texto venha de fora, não que a pessoa tenha
  dito algo errado. Por isso a escrita também pede autorização.
- **O título de uma nota é escrito pelo modelo.** Ele é curto (60 caracteres), é lido junto com o item e passa pela
  máscara.
- **A tabela de arquivos de segredo é por nome.** Um segredo num arquivo com nome comum não é reconhecido.
- **A conferência de "o cartão está na conversa" fica no serviço.** Ela não enxerga o que o modelo esqueceu sem
  compactar.

## O que foi provado

- Cada regra desta decisão tem um teste em `packages/assistant-gate` ou em `apps/daemon/src/assistant-brain`. Cada
  teste foi conferido revertendo a regra num estado commitado: sem a regra, ele falha.
- Um README, um `CLAUDE.local.md` e uma memória que tentam dar ordens vão para o modelo como dado, sob regras que dizem
  isso, com um transporte falso. Nenhuma chamada real.

## Alternativas descartadas

- **Carregar as regras de todos os projetos de uma vez.** Não cabe, e quase nunca é preciso.
- **Confiar que o modelo lembra o cartão.** Uma compactação apaga a lembrança sem aviso para o modelo.
- **Mostrar os valores do `.env` por padrão.** Eles iriam para a fala, a legenda e o registro.
- **Mascarar todo valor de um arquivo de segredo, curto ou não.** Uma porta ou um nome de banco virariam máscara em
  toda a saída.
- **Abrir o agente na pasta dos projetos.** Ele carregaria um `CLAUDE.md` de cima e veria outros projetos.
