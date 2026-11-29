# ADR-0034 — O portão de autorização do assistente

- **Estado:** aceita
- **Data:** 28/11/2026

## Contexto

O plano do assistente (`docs/plano-assistente.md`, seção 9) diz o que ele faz sozinho, o que pede e o que nunca faz.
Essas regras valem para qualquer nome e qualquer personalidade, e a personalidade é texto livre. Por isso elas não podem
morar no prompt: moram no código, entre o cérebro ([ADR-0033](adr-0033-sessao-do-assistente.md)) e toda ferramenta.

## Decisão

1. **Um pacote puro.** `packages/assistant-gate` depende só do contrato e do Zod. Não lê arquivo, não abre rede, não
   conhece o SDK. O dependency-cruiser confere. O formato do fio está em `packages/protocol/src/assistant-gate.ts`.
2. **Quatro classes**, cada ferramenta com a sua declaração:

   | Classe | Ferramentas |
   |---|---|
   | Livre | Ler situação, sessão, loop, pendências, setup, memória, Slack e Teams. Abrir app, listar e trazer janela, trazer terminal, aviso, "preciso de você". Pausar e retomar loop. Abrir e ler página. Mudo, parar de falar, entrar e sair do modo silencioso, desligar a chamada por voz |
   | Com autorização | Mandar no Slack e no Teams, publicar, mesclar, lançar horas, gravar memória, mudar e desfazer ajuste, trocar o modo de um loop, clicar, digitar e enviar no navegador, apagar com volta |
   | Só na tela | Publicar em ambiente, apagar sem volta, pedido de permissão de agente |
   | Nunca | Digitar em campo de senha, de código ou de pagamento, ou um número de cartão em qualquer campo. Com o envio do Teams desligado: digitar, clicar ou enviar num endereço do Teams |

   - Ferramenta sem declaração é recusada.
   - A classe sai do nome e dos parâmetros, e dos fatos que a camada de ferramenta dá (o endereço da página, o tipo do
     campo). Nunca do que o cérebro diz.
   - Pedido a um agente, ou resposta a uma pergunta dele, é livre só quando a conferência de repasse diz "sim" e a fala
     é do turno atual. A voz do próprio assistente e um clique não contam como fala.
   - Com o envio do Teams desligado, a ferramenta de enviar não existe: ela some da lista e é recusada.
   - Sair do modo silencioso é livre: voltar a falar não expõe nada. O que pede autorização é ouvir mais (ligar a
     chamada por voz) e o que sai da máquina.
   - **O Claude in Chrome é uma tabela de dados** (`CLAUDE_IN_CHROME_TOOLS`): ler e navegar são livres; clicar,
     digitar, enviar arquivo, rodar script na página e qualquer coisa que envie pedem autorização; senha, código ou
     cartão digitado é "nunca", pelos fatos da camada do navegador. A ferramenta `computer` decide pelo campo `action`,
     e uma ação fora da lista pede autorização. Ferramenta do servidor que não está na tabela é recusada. A tabela tem
     as 20 ferramentas que o servidor listou em 28/11/2026, e um teste avisa quando um nome muda.
   - **As ferramentas de conector saem das marcas que o próprio servidor declara**, lidas pelo cérebro ao abrir a
     sessão (`setConnectorTools`):
     - só um conector permitido tem ferramentas; os outros não têm nenhuma;
     - `readOnly` é livre; todo o resto pede autorização;
     - `destructive` pede autorização e a leitura começa por "Ação destrutiva.";
     - ferramenta sem nome ou sem marcas é recusada;
     - uma tabela por conector (`CONNECTOR_OVERRIDES`) vence as marcas e pode mudar a classe de uma ferramenta, por
       exemplo para "só na tela". Hoje ela está vazia;
     - uma marca que vem dentro da chamada nunca é lida;
     - a lista nova substitui a velha, como na troca de conta.
   - **Os servidores MCP da própria pessoa seguem a mesma regra das marcas,** com uma tabela por servidor que vence as
     marcas.
     - **Playwright:**
       - livres: navegar e voltar, snapshot, screenshot, console, rede, procurar, esperar, abas, redimensionar,
         passar o mouse, emular mídia e fechar;
       - pedem autorização: clicar, escolher opção, enviar arquivo, apertar tecla, responder diálogo, arrastar e
         soltar, avaliar script, rodar código e instalar navegador;
       - digitar (`browser_type`) e preencher (`browser_fill_form`) pedem autorização. Uma senha, um código ou um
         cartão digitado é "nunca", pela mesma regra do Chrome: o tipo do campo, que vem nos fatos, e a conferência
         de cartão no texto.
     - **figma:** ler o arquivo é livre; baixar imagens, que grava arquivos, pede autorização.
     - Uma ferramenta que a tabela não nomeia e que veio sem marcas é recusada.
3. **O ponto de controle no SDK 0.3.332 é o hook `PreToolUse`**, registrado pelo serviço, com `onFailure: 'block'`.
   - Ele dispara em toda chamada de ferramenta, embutida ou MCP, inclusive dos conectores, na conversa e em subagentes,
     antes das regras de permissão. Uma negação dele vence qualquer regra que libere.
   - O `canUseTool` não serve como ponto único: ele só é chamado quando a decisão é "perguntar". Uma regra de liberar, o
     modo ou o `allowedTools` decidem antes e o pulam. Ele fica como segunda linha, e nega tudo.
   - O hook `PreSkillShellCommand` nega comando de shell de skill.
4. **O que escapa ao hook:**
   - o texto que o modelo escreve e fala, que não é chamada de ferramenta;
   - o comando de shell que uma skill roda ao carregar, que não passa pelo `PreToolUse`. Cobrem: `skills: []` e o hook
     `PreSkillShellCommand`;
   - os hooks de comando das configurações da pessoa e os servidores MCP que sobem com a sessão. Cobrem:
     `settingSources: []` e `strictMcpConfig`;
   - o que uma ferramenta liberada faz por dentro: o portão vê os parâmetros, não o efeito. Por isso clicar no navegador
     pede autorização;
   - o pedido de dados de um servidor MCP (elicitação), que não é chamada de ferramenta;
   - um hook que passa do prazo (120 s) não libera: a chamada é recusada.
5. **A proposta.** Cada chamada que pede autorização vira um item, com o conteúdo exato congelado e um resumo em
   português para a leitura.
   - O item leva o SHA-256 do nome mais o JSON canônico do conteúdo. Só roda a chamada com o mesmo SHA-256.
   - Uso único.
   - Estados: proposto, mostrado, lido, decidido (aprovado, negado, alterado), executado, expirado.
   - **Dois momentos de apresentação:** mostrado na tela (`markShown`) e lido em voz alta (`markReadOut`).
   - **A vida conta do fim da apresentação:** dois minutos depois do momento de que a resposta depende. O clique
     depende do "mostrado"; a voz, do fim da leitura. Um teto de dez minutos, contado da proposta, vale sempre. Assim
     uma leitura longa de vários itens não come os dois minutos. Item que ninguém apresentou expira no teto. As duas
     durações são constantes do código.
   - Só o portão marca um item como aprovado. Nenhuma ferramenta e nenhuma chamada do cérebro faz isso.
6. **A resposta da pessoa** é uma `UserUtterance`: id, texto, hora da captura, origem (`microphone` ou `click`) e a
   marca de fala sobreposta à voz do assistente. A voz só conta depois do fim da leitura, sem a marca, dentro da vida
   do item. O clique nomeia o item pelo id e conta assim que o item foi mostrado, sem esperar a leitura. Item "só na tela" aceita só clique. Para o pedido de permissão de um agente,
   o portão não guarda item: oferece uma ação, trazer o terminal para a frente.
7. **O juiz** é uma porta: decide item por item, a partir da fala. O portão confere a resposta no código:
   - o conteúdo alterado é classificado de novo. Vale a classe mais estrita entre a do item e a nova. Se a nova é
     "nunca", a resposta conta como "não entendi". Assim um "apaga com volta" não vira "apaga sem volta" pela voz;
   - reduzir passa na hora, pelas listas que cada ferramenta declara (destinatários, entradas da memória), só quando a
     classe não mudou;
   - qualquer outra mudança vira um item novo, que é lido de novo;
   - "não entendi" não executa nada e pede de novo, e um item sem resposta conta como "não entendi";
   - resposta para um item que o juiz não recebeu é ignorada;
   - um item aprovado só roda para uma chamada que tem, agora, a mesma classe dele.
8. **Os ajustes próprios** são uma lista fixa de chaves, no contrato. A mudança é uma proposta com o valor de antes e o
   de depois. Ouvir menos é livre. Desfazer gera uma proposta nova, com o valor anterior, também com autorização. As
   regras do portão não são ajustes: chave fora da lista é recusada, e a tabela e a vida do item são constantes.
9. **O registro.** Proposta, leitura, decisão, execução, recusa, repasse para a tela e expiração viram eventos
   `assistant.gate.*`.
10. **No serviço, o caminho é este:**
    - o item segurado vira o evento `assistant.gate.proposed`;
    - no fim do turno, o cérebro acrescenta à fala a frase falada do próprio portão ("Espera sua autorização: …"), e
      não a paráfrase do modelo. A leitura termina quando o estado do assistente sai de "falando";
    - a cara marca o item como mostrado (`POST /api/assistant/items/:id/shown`) e manda o clique
      (`POST /api/assistant/items/:id/answer`);
    - a próxima fala do microfone, com um item lido, vai ao juiz. O turno leva ao cérebro a decisão, e ele chama de
      novo com o conteúdo exato. Com o clique, o serviço abre um turno só para isso;
    - uma chamada que chega por HTTP, de um terminal, passa pelo portão no próprio servidor de ferramentas.

11. **A voz nunca lê dado cru.** Cada declaração tem duas frases: o resumo, para a tela, e a frase falada
    (`spoken`, no item). A frase falada não tem JSON, coordenada, id nem número de aba. Uma sequência de quatro ou mais
    algarismos vira "um número". O texto digitado é falado, cortado perto de 80 caracteres. A tela guarda o resumo e o
    conteúdo inteiros. Um teste confere todas as declarações com um conteúdo cheio de chaves, colchetes e números.
12. **Dois modos, como no Claude Code (decidido em 28/11/2026).** O ajuste `autonomy` vale `manual` (padrão) ou `auto`.
    O portão lê o ajuste a cada chamada: a troca vale na chamada seguinte, sem reiniciar. Um valor que não é `auto`
    conta como `manual`. O botão da janela grava o ajuste direto, porque o clique é da pessoa. O `setting_change` do
    cérebro para `auto` pede a confirmação da pessoa; para `manual` é livre. O modo sai no status do assistente.
    - **Manual** é o comportamento de antes: todo clique no navegador e toda ação conferida pedem o sim.
    - **Automático** cria a quinta classe, **conferida**:

    | Ferramenta | Manual | Automático |
    |---|---|---|
    | Ler, navegar, abrir app, trazer janela, pausar loop, rolar, screenshot | Livre | Livre |
    | Chrome `computer`: clicar (esquerdo, direito, duplo, triplo), arrastar, passar o mouse | Autorização | Livre |
    | Clique por ref num botão (ou submit) conhecido com nome de enviar, comprar, pagar, apagar ou confirmar | Autorização | Conferida |
    | Chrome `computer` `key` e Playwright `browser_press_key` só com teclas de navegação ou controle, ou atalho com Ctrl, Cmd, Alt ou Option | Autorização | Livre |
    | Chrome `tabs_close_mcp`; Playwright clicar, escolher opção, arrastar, soltar; `browser_click` do assistente | Autorização | Livre |
    | Digitar: Chrome `type`, `form_input` e `key` com caractere; Playwright `browser_type`, `browser_fill_form`; `browser_type` e `browser_submit` do assistente | Autorização | Conferida |
    | Enviar arquivo; script na página (`javascript_tool`, `browser_evaluate`, `browser_run_code`, `browser_run_code_unsafe`); diálogo; gravar a tela; instalar navegador | Autorização | Conferida |
    | `slack_send`, `teams_send`, `publish`, `merge`, `log_hours`, `loop_set_mode` | Autorização | Conferida |
    | `memory_write`, `memory_correct` com a citação dita pela pessoa | Autorização | Conferida |
    | `agent_request`, `agent_answer`, `open_session` | Livre com o repasse fiel; senão autorização | Conferida |
    | Ler arquivo fora dos projetos | Autorização | Conferida |
    | Ferramenta de conector ou de servidor da pessoa marcada só como escrita, sem `destructive` | Autorização | Conferida |
    | Ajuste que faz ouvir ou alcançar mais, mudar o modelo ou o esforço, desfazer ajuste, `memory_remove`, `memory_undo`, apagar com volta, ferramenta marcada `destructive`, `download_figma_images` | Autorização | Autorização |
    | **Digitação sensível:** campo de senha, código ou pagamento, número de cartão em qualquer campo, valor de segredo conhecido, segredo de projeto por `{{secret:PROJETO:CHAVE}}` | Autorização | Autorização |
    | Publicar em ambiente, apagar sem volta, permissão de agente | Só na tela | Só na tela |
    | Digitar sem alvo conhecido; digitar com o envio do Teams desligado numa aba de endereço desconhecido | Recusa com instrução | Recusa com instrução |
    | Citação que a pessoa não disse; arquivo de segredo; no Teams com o envio desligado, digitar, enviar ou clicar num botão de enviar | Nunca | Nunca |

    - **O `browser_batch` do Chrome** (`{actions:[{name,input}]}`) classifica cada membro pela regra que ele teria
      sozinho. Vale o mais estrito: nunca, só na tela, autorização, conferida, livre. Um membro de nome desconhecido,
      um lote vazio ou um lote dentro de outro recusa o lote. O conferidor recebe o lote inteiro.
    - **O conferidor** é uma porta do portão, ao lado do juiz e do repasse (`Checker`). Ele recebe a chamada (a
      ferramenta, o conteúdo exato, o resumo do portão e os fatos da chamada) e o que a pessoa disse nesta conversa.
      Ele responde `allow` ou `ask`. `allow` roda a chamada; `ask` segura como hoje, num item com autorização. Falha,
      prazo estourado ou resposta ilegível é `ask`. Um item conferido e já aprovado roda sem perguntar de novo.
    - **O que a pessoa disse** é guardado pelo serviço: as falas do microfone que não se sobrepõem à voz do
      assistente, e o que ela digitou na janela. O conferidor recebe só as dos últimos 10 minutos, com a hora de cada
      uma e a hora de agora: um pedido antigo não libera uma ação nova. O portão não vê o estado da conversa do
      runtime, por isso a janela é de tempo. Aviso do serviço, resultado de ferramenta e texto do próprio cérebro
      nunca contam.
    - **O que já foi feito vai junto.** O conferidor recebe as ações já liberadas nos mesmos 10 minutos (a ferramenta,
      o resumo do portão sem o texto do cérebro e a hora), conferidas ou aprovadas pela pessoa. A regra dele diz: não
      liberar a repetição de uma ação já feita para o mesmo pedido, a não ser que a pessoa tenha pedido de novo.
    - **O `action_summary` é texto do cérebro.** Ele sai do conteúdo que o conferidor vê, em qualquer profundidade,
      e do resumo dado a ele. O digest do item continua sobre o conteúdo inteiro.
    - **Os fatos chegam pelo mesmo campo.** O conferidor recebe o host da página e o papel e o nome do alvo, quando
      conhecidos, sem o caminho do endereço.
    - **O repasse ficou separado.** No manual ele vale como antes. No automático, os pedidos a um agente vão ao
      conferidor, que vê a conversa toda e não só o turno. Juntar os dois mudaria a regra do repasse ("nada
      acrescentado") e o contrato dele.
    - **A decisão fica registrada** no evento `assistant.gate.checked` (decisão e item segurado). O evento de execução
      sai com a classe `checked`. A cara pode mostrar "feito porque você pediu".
13. **O que é sensível pede o sim da pessoa, nos dois modos (decidido em 28/11/2026).** Digitar num campo de senha,
    código ou pagamento, um número de cartão em qualquer campo, ou um valor de segredo que a máscara conhece
    (`carriesSecretValue`, conferido pelo serviço) é autorização, nunca do conferidor.
    - A frase falada diz o que vai e em que campo ("Digitar a senha no campo “Password”"), nunca o valor.
    - O item guarda o conteúdo real na memória, para o digest. O que vai para o registro, para a tela
      (`presentedItems`) e para o juiz leva o valor coberto (`••••••`). O valor entra na máscara do serviço antes do
      registro (`protect`, com pelo menos 4 caracteres), e some também da fala e das legendas.
    - O aviso de aprovação ao cérebro não repete o conteúdo: pede a mesma chamada de novo.
    - Uma alteração dita na resposta, para um item sensível, conta como "não entendi".
14. **Os fatos do navegador vêm do resultado das próprias ferramentas.** Um hook `PostToolUse` entrega cada resultado
    a um registro no serviço (`createBrowserFacts`), por servidor e por aba. O `factsOf` lê dali. Nada vem do que o
    cérebro diz. O SDK tipa `tool_response` como `unknown`; o registro lê o texto de uma string, de uma lista de blocos
    ou de um objeto com `content`, e ignora o resto.
    - **Claude in Chrome:** `navigate` dá o endereço ("Navigated to …"); `tabs_context_mcp` dá o endereço de cada
      aba; `read_page` dá cada ref com papel, nome e `type`; `find` dá papel e nome, sem `type`; o `browser_batch`
      chega com cada resultado depois de `[nome]`. `read_page` não dá o endereço.
    - **Playwright:** todo resultado traz "- Page URL: …"; `browser_snapshot` dá papel e nome de cada ref, nunca o
      tipo do campo; `browser_navigate` não traz as refs (o snapshot vai para um arquivo).
    - Uma navegação esquece as refs da aba. No Chrome, um clique que não é num campo editável, uma tecla Enter e uma
      ação desconhecida também esquecem a página, inclusive o endereço: ela pode ter mudado. No Playwright, a mudança
      de endereço no resultado faz isso.
    - O alvo de `form_input` e das digitações do Playwright é a ref. O de `type` e de uma tecla com caractere no Chrome
      (e de `browser_press_key` no Playwright) é o campo que o último clique por ref focou, sem clique por coordenada,
      tecla de controle ou navegação depois. Num lote, cada membro recebe os fatos que os membros antes dele deixam.
    - **Campo sensível:** `type="password"`, ou um nome com uma destas palavras inteiras, sem acento e sem caixa:
      password, senha, code, codigo, otp, token, verification, verificacao, cvv, cvc, card, cartao. Ficaram de fora
      "pin" (curto e ambíguo), "secret", CPF e conta bancária: a lista é fechada e cada palavra a mais trava campos
      comuns. "code" e "card" pegam também "Código postal" e "Card title": o custo é pedir o sim à toa.
    - **Botão de saída:** papel `button` ou `type="submit"`, com um nome que tenha send, enviar, mandar, submit, buy,
      comprar, purchase, pay, pagar, checkout, delete, excluir, apagar, remove, remover, confirm, confirmar, publish,
      publicar, transfer ou transferir.
    - **Digitar sem alvo conhecido é recusado** (`blind_typing`), nos dois modos, com a instrução: ler a página,
      clicar no campo pela ref, depois digitar. Sem isso, uma senha digitada após um clique por coordenada passaria
      como digitação comum. Uma busca custa cinco chamadas (navegar, ler, clicar por ref, digitar, Enter), no lugar
      de navegar, screenshot, clique por coordenada, digitar e Enter.
    - Com o envio do Teams desligado, digitar numa aba de endereço desconhecido é recusado (`unknown_page`) com a
      instrução de chamar `tabs_context_mcp`. Clicar segue livre no automático.
    - **Limite:** um clique por coordenada não tem fato nenhum e segue livre no automático, mesmo num botão de
      enviar. Uma página que muda sozinha, sem navegação, pode deixar refs antigas até a próxima leitura.
15. **Segredo de projeto sem leitura.** O cérebro escreve `{{secret:PROJETO:CHAVE}}` no texto a digitar. O item diz
    "Digitar o segredo CHAVE do projeto PROJETO no campo …" e pede o sim da pessoa. Depois do sim, no hook
    `PreToolUse` (`updatedInput`, que o SDK 0.3.332 aceita), o serviço troca o marcador pelo valor do `.env` do
    projeto. O valor vai à ferramenta, nunca ao cérebro nem ao registro: o resultado da ferramenta volta ao modelo
    com o valor coberto (`updatedToolOutput` no `PostToolUse`). Projeto ou chave desconhecidos recusam a chamada.
    Não foi medido se o SDK grava a entrada trocada na transcrição da sessão.

## Consequências

- Uma ferramenta de conector que chega sem o campo de marcas fica recusada até entrar na tabela por conector. As de
  criar e atualizar do Gmail vieram sem marca nenhuma: se o campo vier ausente, e não vazio, elas ficam recusadas.
- O cérebro chama a ferramenta de verdade. Quando o item é aprovado, o serviço avisa o cérebro, e ele chama de novo com
  o mesmo conteúdo. Só então ela roda.
- Desfazer um ajuste aprovado roda pela ferramenta de mudar o ajuste, com o valor que o portão mostra.
- Uma alteração de ajuste dita na resposta não muda o valor: conta como "não entendi", e o cérebro propõe de novo.
- O portão não reconhece um código ou uma senha pelo texto. Depende do tipo ou do nome do campo, que o registro de
  fatos lê dos resultados.
- No automático, um clique por coordenada pode enviar um formulário que já estava preenchido. O conferidor só vê a
  digitação, o envio declarado e o clique por ref num botão de saída.

## O que foi provado

- Um teste por regra, todos no `packages/assistant-gate`. Cada teste foi conferido revertendo a regra num estado
  commitado: sem a regra, ele falha.
- O hook do cérebro nega o que o portão não libera, com o portão de verdade (`packages/assistant-brain`).
- No serviço: a fala do microfone chega ao juiz, a voz do próprio assistente não chega, o clique aprova só um item
  mostrado, e nada que sai da máquina roda sem o portão, nem pela sessão nem por HTTP (`apps/daemon`).

## Alternativas descartadas

- **O `canUseTool` como ponto único.** As regras de liberar e o modo o pulam.
- **A classe dita pelo cérebro.** Um texto de fora pode mudar o que o cérebro diz.
- **O juiz decidindo sozinho.** O juiz é um modelo e pode errar. O portão confere cada resposta no código.
- **As regras no prompt.** A persona é texto livre, e qualquer texto pode desfazê-las.
- **O conferidor com a explicação do cérebro.** O `action_summary` é escrito pelo mesmo modelo que quer agir. Marcar
  como "não confiável" ainda deixa o texto chegar ao conferidor; tirar é mais simples e não perde nada que a pessoa
  disse.
