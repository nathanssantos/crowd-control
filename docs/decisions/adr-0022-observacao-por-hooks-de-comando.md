# ADR-0022 — Sessões do terminal observadas por hooks de comando, com segredo fora do arquivo

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

Quem abre o Claude Code no terminal quer ver essas sessões no painel, ao lado das que o painel conduz. O Claude Code
avisa o que acontece por hooks, configurados em `~/.claude/settings.json`. O plano previa hooks do tipo `http`.

Três fatos pesaram contra o `http`, conferidos na documentação de hooks em 25/11/2026
(https://code.claude.com/docs/en/hooks.md):

- O evento de início de sessão (`SessionStart`) só aceita hooks de comando. Sem ele, a sessão só aparece no primeiro
  pedido.
- Uma falha de conexão de um hook `http` é um erro que o terminal mostra. Com o painel fechado, toda sessão do terminal
  mostraria esse erro.
- O cabeçalho do `http` leva o segredo escrito no próprio `settings.json`, um arquivo que muita gente guarda num
  repositório de configuração.

Medido em 25/11/2026, com o Claude Code 2.1.332 numa pasta pessoal temporária e uma API local simulada, sem login e sem
gastar token:

- Os hooks de comando disparam no terminal, e o processo pai do hook (`$PPID`) é o próprio `claude`.
- A pergunta com opções (`AskUserQuestion`) chega pelo evento de pedido de permissão (`PermissionRequest`), com o texto
  e as opções.
- O fim de um lote de ferramentas (`PostToolBatch`) chega depois da resposta da pessoa.
- A sessão aparece no painel, espera a resposta com o comando exato, volta a trabalhar depois da resposta e some
  quando a pessoa sai.

## Decisão

1. **Hooks de comando, assíncronos.** Cada hook chama `curl` com um arquivo de configuração e manda a entrada do hook
   como corpo. O terminal não espera o painel. O hook de fim de sessão é o único síncrono, com 2 s de prazo, para o
   aviso sair antes de o processo fechar.
2. **O segredo mora fora do `settings.json`.** Ele fica num arquivo do painel (`<dados>/hooks/observation.curl`),
   com permissão só para o dono. O comando gravado no `settings.json` cita só o caminho.
3. **O hook nunca falha.** O comando termina com `true` e descarta a saída. Com o painel fechado, nada aparece no
   terminal.
4. **Proxy nenhum.** O `curl` roda com `-q` (sem o `.curlrc` da pessoa) e `noproxy = "*"`, para o segredo não sair por
   um proxy da máquina.
5. **As sessões do próprio painel ficam quietas.** O painel põe `CROWD_CONTROL_MANAGED=1` no ambiente das sessões que
   conduz, e o hook não envia nada quando vê essa variável. Medido em 25/11/2026: com os hooks instalados, uma sessão
   do painel não mandou nenhum aviso.
6. **Dez eventos:** início, pedido da pessoa, pedido de permissão, fim de lote de ferramentas, notificação, fim de
   turno, falha de turno, início e fim de subagente, fim de sessão.
7. **O endereço só recebe.** `POST /hooks/observation` fica fora da API, pede o segredo dos hooks, recusa pedido de
   navegador (com `Origin`) e responde sempre vazio. Nada que chega ali inicia agente, aprova permissão ou responde
   pergunta.
8. **Qualquer pasta.** Desde a [ADR-0029](adr-0029-extensao-do-vscode.md), a sessão de uma pasta que não é de um
   projeto registrado, nem de uma worktree dele, também é gravada, sem projeto e com a pasta. Ela ganha o projeto
   quando a pasta é registrada. O título, a pergunta e o comando passam por um filtro que mascara senha e token.
9. **A instalação mostra antes e grava só no clique.** A tela mostra o arquivo, o texto exato que entra, quantos hooks
   da pessoa ficam, onde fica o segredo e onde fica a cópia. Gravar pede a impressão do arquivo mostrado: se o arquivo
   mudou desde então, nada é gravado.
10. **Juntar, nunca sobrescrever.** Os hooks da pessoa ficam, inclusive no mesmo evento. Antes de gravar, o painel
    guarda o arquivo como estava. Desfazer devolve o arquivo byte a byte quando ninguém mexeu nele depois; senão, tira
    só os hooks do painel e deixa o resto.
11. **Versão mínima.** O painel recusa instalar num Claude Code mais velho que o 2.1.332, a versão em que os eventos
    foram provados. Uma versão que não conhece um evento pode descartar o arquivo de configuração inteiro.
12. **A pasta da conta e o terminal vão junto.** Além do processo (`x-crowd-control-pid`), o comando manda dois
    cabeçalhos, lidos na hora em que o hook roda: `x-crowd-control-config-dir` com `${CLAUDE_CONFIG_DIR:-}` e
    `x-crowd-control-term-program` com `${TERM_PROGRAM:-}`. Vazio, o `curl` não manda o cabeçalho, e a sessão fica na
    conta desta máquina. O serviço traduz a pasta na conta que tem aquela pasta. É assim que a extensão sabe em que
    conta cada `claude` roda e em que terminal ele está.
13. **Uma instalação antiga é reconhecida e trocada.** Um hook que cita o arquivo de segredo do painel é do painel,
    qualquer que seja o resto do texto. Se o texto é de uma versão anterior, a tela diz "instalado, versão antiga"
    (`outdated`). Instalar de novo troca os hooks antigos pelos novos, sem duplicar nenhum. A cópia guardada continua
    sendo a do arquivo antes da primeira instalação, e desfazer ainda devolve esse arquivo byte a byte quando ninguém
    mexeu nele depois.

## Como o estado de uma sessão do terminal é lido

| Aviso | Estado |
|---|---|
| Início | Pronta |
| Pedido da pessoa | Trabalhando, e o título, se ainda não há |
| Pedido de permissão | Espera você, com a pergunta ou o comando exato |
| Fim de lote de ferramentas | A espera daquele agente acaba |
| Notificação de espera, sem pedido conhecido | Espera você, com o texto da notificação |
| Notificação de terminal parado | Pronta |
| Fim de turno | Pronta. Falha de turno: Falhou |
| Fim de sessão, ou o processo sumiu | Sai da árvore |

- O processo é conferido pelo número que o hook manda, só depois de dois avisos com o mesmo número.
- A última atividade segue a data do arquivo da conversa enquanto um passo longo roda.
- Depois de 30 minutos sem notícia e sem processo conferido, a sessão aparece como "sem notícia". Depois de um dia,
  sai.
- Quando o serviço volta, as sessões que ele conhecia aparecem como "sem notícia" até o próximo aviso.
- O título vem do nome que a pessoa deu, depois do primeiro pedido. O resumo do Claude Code não é lido: ele viria
  pelo Agent SDK, que ficou só para a leitura das contas (ADR-0029).
- A pergunta entra em "Precisa de você" na hora, como "responda no terminal", sem nenhum botão que responda. O aviso
  do sistema só toca se a espera durar 10 s: quem está no terminal responde antes, e o painel não toca à toa.

## Consequências

- As sessões do terminal aparecem na árvore, no início e na caixa de atenção, só para leitura. A conversa se lê pela
  API do SDK, como no histórico.
- O painel precisa do `curl`, que o macOS e o Windows 10 trazem. No Windows, o comando roda no shell que o Claude Code
  usa para hooks; a prova em Windows fica para a fase de setup.
- Uma conversa aberta ao mesmo tempo no painel e no terminal não aparece como sessão do terminal.
- Sessões do terminal não entram na fila de trabalho pesado (ADR-0023).

## Alternativas descartadas

- **Hooks `http`.** Os três fatos do contexto.
- **Um script do painel chamado pelo hook.** Esconderia o que roda. O comando inteiro fica à vista no `settings.json`.
- **Ler o arquivo `.jsonl` da conversa para saber o estado.** O formato não é documentado. O arquivo serve só para a
  data da última atividade.
- **`claude agents --json`.** É prévia de pesquisa e lista só sessões em segundo plano.
