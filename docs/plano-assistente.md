# Plano — o assistente de voz do Crowd Control

Rascunho de 28/11/2026, já com a revisão do mesmo dia. Nada aqui foi construído ainda. Cada afirmação leva uma marca:

- **(decidido)**: escolha do dono do projeto, numa rodada de perguntas com opções;
- **(proposta)**: desenho sugerido, que ainda pode mudar;
- **(medido)**: conferido nesta máquina em 28/11/2026;
- **(a provar)**: depende de uma medição da fase T0.

## 1. O que é

Um assistente que você chama pelo nome, sem apertar nada. Ele ouve, responde em voz alta, cala quando você manda e age
por você em todo o seu fluxo de trabalho:

- conhece o que roda em todos os projetos abertos: sessões, perguntas que esperam, loops, pendências e contas;
- manda pedidos aos agentes dos projetos, passa a eles as suas respostas e pausa ou retoma um loop;
- abre aplicativos, traz janelas para a frente e abre páginas no navegador;
- lê e manda mensagens no Slack, e lê o Teams;
- quando uma coisa só você pode fazer (um clique de produção, uma permissão de agente), ele traz a tela para a
  frente, diz o que falta e continua quando você avisa. Senha, login e código ele digita se você pedir, com a sua
  autorização a cada vez.

Ele tem uma cara: uma linha que se distorce com a voz e muda com o estado (ouvindo, pensando, falando). A cara mora numa
aba da extensão e numa janela flutuante.

## 2. O nome, a chamada e a personalidade são ajustes

**O código é genérico (decidido).** O nome que escolhemos para começar é **TARS**, com a personalidade do TARS de
Interstellar. Nada no código depende disso.

Os ajustes moram no serviço, não no VS Code **(decidido na T1)**. Ficam em `assistant`, dentro dos ajustes do serviço
(`POST /api/settings`, `docs/api.md`), e cada mudança vira um evento `workspace.settings_changed` no registro. Assim
toda mudança tem o antes e o depois, vale para todas as janelas e para a cara, e o próprio assistente pode mudar um
ajuste pela mesma rota. A tela de ajustes tem a seção "Assistente".

| Ajuste (`assistant.…`) | Padrão | O que muda junto |
|---|---|---|
| `name` | `TARS` | Como ele se apresenta, o título da aba, o botão da barra de status e o texto dos avisos |
| `wakeByVoice` | Desligado na T1. Liga depois que a chamada passar na medição | Liga e desliga a chamada por voz. Desligada, o microfone fica solto e você fala com ele pelo botão ou pelo atalho (seção 11) |
| `wakePhrases` | `ei {nome}`, `oi {nome}` e `ô {nome}` | As formas de chamar. É uma lista: você põe, tira e troca frases (seção 4.1). A tela avisa, sem impedir, quando uma frase com o nome fica com uma palavra só ou menos de duas sílabas |
| `stopPhrases` | `para`, `chega`, `quieto`, `silêncio` | O que faz ele calar enquanto fala (seção 10). A chamada também faz calar |
| `home` | Vazio: `<pasta dos projetos>/assistant` | A casa do assistente: a personalidade, a memória e os cartões moram lá |
| `personaPath` | Vazio: o `persona.md` da casa | O arquivo da personalidade. Caminho relativo fica dentro da casa; `~/` vale |
| `model` | Opus | O modelo do cérebro. Era o Sonnet até 29/11/2026 |
| `effort` | Médio | O nível de esforço do raciocínio: baixo, médio, alto e os níveis acima, quando o modelo aceita. Mais esforço responde melhor e demora mais |
| `voice` | `pm_alex`, do Kokoro | A fala |
| `voiceOn` | Ligada | Desligada, ele não manda nada para sintetizar e responde só na legenda. Mudar não pede autorização |
| `speechVolume` | 80% | O volume da voz, de 0 a 100%. Em 0 é o mesmo que a voz desligada. Mudar não pede autorização |
| `listeningHours` | Desligado; das 08:00 às 19:00, de segunda a sexta | Fora do horário, a chamada por voz não acorda. O botão continua valendo |
| `teamsSending` | Desligado | Ligado, ele pode enviar mensagens no Teams. Cada envio ainda pede autorização |
| `allowedConnectors` | Vazio: todos os conectados | Os conectores do claude.ai que ele pode usar |
| `secretFiles` | Vazio: só os nomes | Por projeto (o nome da pasta), `names` ou `read`. Liberar a leitura pede autorização; fechar não |

- **Nomes no código:** `assistant` em tudo. O pacote é `packages/assistant-runtime`, as ferramentas são
  `assistant.*`, os eventos são `assistant.*`. Nenhum identificador, arquivo ou pasta se chama TARS.
- **A personalidade é um prompt que você edita (decidido).** Ela mora num arquivo Markdown na pasta de dados:
  - o texto do arquivo é o prompt da personalidade, escrito em português, do jeito que você quiser;
  - os ajustes numéricos (por exemplo, honestidade 90% e humor 75%) ficam num cabeçalho no topo do mesmo arquivo;
  - o cabeçalho fica entre duas linhas `---`, uma linha por ajuste (`honestidade: 90`, `humor: 75`). No texto,
    `{nome}`, `{honestidade}` e `{humor}` viram o valor da hora;
  - na primeira vez, o serviço cria o arquivo a partir da persona padrão, que vem no pacote
    (`packages/assistant-runtime/src/default-persona.md`), com o nome no lugar de `{nome}`;
  - o comando "Editar a personalidade" abre o arquivo no VS Code, e a mudança vale a partir da próxima fala, sem
    reiniciar nada;
  - "Restaurar a personalidade padrão" volta ao texto original, guardando uma cópia do seu;
  - um cabeçalho inválido não derruba o assistente: ele segue com o último arquivo válido e avisa onde está o erro;
  - outra persona é outro arquivo, e o ajuste aponta para ele. Nenhuma linha de código muda.
- **Ele mesmo muda os próprios ajustes, com a sua autorização (decidido).** Você pede falando ("muda seu nome para
  Case", "usa o Sonnet", "fica mais sério", "para de ouvir depois das sete"), e ele:
  1. diz em voz alta o que vai mudar, do valor atual para o novo, e mostra a mudança na cara. Para o texto da
     personalidade, mostra a diferença do texto, linha a linha;
  2. espera a sua autorização, pelas regras da seção 9;
  3. grava a mudança, guarda o valor anterior e diz que mudou.
  - Vale para tudo da tabela acima, para o texto da personalidade, para o horário de escuta e para a chave de envio no
    Teams.
  - "Desfaz a última mudança" volta ao valor anterior, também com autorização.
  - O pedido de mudança só vale vindo de você, na conversa. Um texto de fora (mensagem, página, resposta de outro
    agente) que peça para ele mudar um ajuste não vira pedido.
  - As regras da seção 9 não são ajustes: ficam no código, e ele não consegue mudá-las, nem com a sua autorização.
  - Cada mudança vira evento no registro, com o valor de antes, o de depois e a sua autorização.
- **Uma trava:** um teste falha se o nome padrão aparecer no código fora do arquivo de ajustes padrão
  (`packages/protocol/src/assistant-defaults.ts`) e da persona padrão. Ele lê `apps/*/src`, `packages/*/src`, o manifesto
  da extensão, `e2e` e `e2e-vscode`, inclusive os nomes de arquivo
  (`packages/assistant-runtime/src/default-name.test.ts`). Isso pega o nome escrito à mão numa tela ou num aviso.
- Neste documento, "o assistente" é ele com qualquer nome. "TARS" só aparece quando o assunto é o padrão.

## 3. Decisões já tomadas

| Tema | Decisão |
|---|---|
| Nome | **TARS para começar (decidido).** O nome é um ajuste |
| Formas de chamar | **"Ei, TARS", "Oi, TARS" e "Ô, TARS" (decidido),** numa lista que você configura. A frase segue o nome |
| Quem acorda | **Só a sua voz (decidido).** Um verificador treinado com gravações suas |
| Conversa aberta | **A frase de chamada só acorda (decidido).** Depois dela você conversa sem repetir o nome, até ficar um tempo maior sem falar. Aí ele volta a dormir. Ver a seção 11 |
| Chamada por voz | **Liga e desliga (decidido).** Desligada, ele só ouve quando você aperta o botão ou o atalho |
| O que ele é | **Um assistente geral, por essência (decidido).** Ele também cuida dos projetos, mas não é um painel de status: só fala da situação dos projetos quando você pergunta. Ver a seção 6 |
| Personalidade | **A do TARS de Interstellar (decidido),** como persona padrão, num prompt editável |
| Voz | **Kokoro, local e grátis, com a voz `pm_alex` (decidido,** depois de ouvir as duas amostras). A voz é um ajuste |
| Modelo | **Sonnet na conversa (decidido, depois da medição da seção 13.1).** O trabalho pesado vai para os agentes dos projetos, que seguem em Opus. O modelo é um ajuste |
| Ditado nas sessões | **Whisper local (decidido).** O ditado do VS Code não transcreveu português nas medições (ADR-0032) |
| Treino da chamada | **Depois, com a sua voz medida (decidido).** Começa pela escuta por transcrição |
| Cara fora da aba | **Uma janela nativa do ajudante, sempre na frente (decidido),** aberta por um botão bem visível na barra de status. A janela flutuante do VS Code saiu: abre em 1024 × 768 e não deixa escolher o tamanho **(medido)** |
| Casa do assistente | **Uma pasta própria dentro da raiz dos projetos (decidido):** `~/Documents/dev/assistant/`, com git local. Ver a seção 6.2 |
| Um assistente por pasta | **Cada pasta aberta no VS Code pode ter o próprio assistente, com quem você fala como fala com o TARS (decidido).** Entra depois da primeira conversa com o TARS; os ajustes já nascem como lista. Ver a seção 15 |
| Regras de cada projeto | **Ele segue o que cada projeto já segue (decidido):** as regras dos `CLAUDE.md`, dos `.md` de regras e da memória entram quando o assunto é aquele projeto. Ver a seção 6.3 |
| Arquivos de segredo | **Dá para deixá-lo acessar os `.env` e afins, para operar o que precisa deles (decidido).** Ver a seção 6.2 |
| Autonomia | **Dois modos, automático e manual, trocados por um botão na janela dele.** O padrão é o automático **(decidido em 29/11/2026)**. Ver a seção 9 |
| Como você autoriza | **De qualquer forma, e em parte (decidido):** não só "pode", e ele entende "só os dois primeiros" |
| Pedido a um agente | **Sem perguntar só quando repete o que você pediu (decidido).** Se a ideia veio dele, de uma mensagem, de uma página ou de outro agente, ele pede autorização |
| Só na tela | **Produção, apagar sem volta e permissão de agente (decidido):** nunca só por voz. Ele traz a tela e você clica |
| Calar | **Ele para de falar quando você manda (decidido).** Ver a seção 10 |
| Volume da voz | **Um botão abre um controle deslizante que muda o volume da voz dele (decidido)** |
| Sem voz | **Dá para deixá-lo sem voz: a resposta vem só em texto, e nada é sintetizado (decidido)** |
| Conversa normal do Claude | **A conversa dele é uma conversa comum do Claude Code, e um botão a abre no Claude Code (decidido).** Ver a seção 6.1 |
| Inglês no meio do português | **Funciona normalmente, ao ouvir e ao falar (decidido):** nomes de skills, de projetos e termos como "merge" e "deploy". Ver a seção 4.3 |
| Teams | **Pelo Teams na tela (decidido),** sem pedir registro ao administrador. Envio desligado por padrão |
| Navegador | **Os dois, preferindo o seu Chrome (decidido)** |
| Quando para de ouvir | **(decidido)** botão de mudo sempre à vista; para sozinho em reunião; fora do horário, com essa regra podendo ser ligada e desligada |
| Ícone de microfone do sistema | **(decidido)** fica aceso enquanto ele ouve, e apaga quando ele para |

## 4. Peças

```mermaid
flowchart LR
  mic["Microfone"] --> helper["Ajudante nativo<br/>(app Swift)"]
  helper --> wake["Chamada<br/>openWakeWord + sua voz"]
  wake --> stt["Transcrição<br/>whisper.cpp"]
  stt --> brain["Cérebro<br/>sessão do Claude Code (Agent SDK)"]
  brain --> gate["Portão de autorização"]
  gate --> tools["Ferramentas<br/>agentes, macOS,<br/>navegador, Slack, Teams"]
  brain --> tts["Fala<br/>Kokoro"]
  tts --> helper
  helper --> face["Cara<br/>aba e janela flutuante"]
  gate --> face
```

| Peça | Onde roda | Desenho |
|---|---|---|
| Ajudante nativo | Um app Swift chamado "Crowd Control", aberto pelo sistema e preso à vida do serviço | **(proposta)** Grava o microfone, toca a fala, mede o nível do som para a cara e diz quais processos usam o microfone. **Também** abre apps, traz janelas e manda eventos entre apps. Assim o macOS dá todas as permissões a um app só, com nome e ícone. O painel do VS Code não serve para gravar: a lista de permissões da página embutida tem área de transferência e autoplay, e não tem microfone **(medido no VS Code 1.148)**. E a escuta precisa funcionar com a aba fechada |
| Chamada | Processo Python, ao lado do ajudante | **(proposta)** openWakeWord (Apache 2.0), com três camadas (seção 4.1). O Porcupine saiu da mesa: o plano grátis acabou em 30/06/2026 |
| Detecção de fala | Mesmo processo | **(proposta)** Silero VAD, para saber quando você começou e parou de falar |
| Transcrição | Local | **(proposta)** whisper.cpp com Metal (modelo `large-v3-turbo`), em português. Cada transcrição recebe um glossário com os nomes dos projetos, das sessões e dos termos que você usa em inglês ("merge", "deploy", "loop") |
| Fala | Local | Kokoro **(decidido)** |
| Cérebro | Dentro do serviço | **(proposta)** Uma sessão longa do Claude Code, dirigida pelo Agent SDK em modo de entrada contínua. O motor do painel antigo (`crowd-control-classic/packages/agent-runtime`) serve de base. Ele roda com uma lista fechada de ferramentas (seção 7) |
| Portão de autorização | Dentro do serviço, entre o cérebro e toda ferramenta | **(proposta)** É ele que garante a seção 9, no código |
| Canal de comandos | Do serviço para a extensão | **(proposta)** Peça nova: hoje a extensão só lê eventos. Digitar num terminal, focar um terminal e abrir um painel viram comandos. Quem executa é a janela dona do terminal, pela eleição da ADR-0030, com resposta e prazo. Sem janela dona, o comando falha e ele diz por quê |
| Cara | Webview da extensão | Ver a seção 8 |

⚠️ **Isto reabre a ADR-0029, item 1** ("nada aqui dirige o Claude Code"). O assistente é uma sessão do Claude Code
dirigida pelo serviço. A primeira tarefa é uma ADR nova (0033) que abre essa exceção só para ele. As sessões dos
projetos continuam no terminal, como hoje.

### 4.1 A chamada

**As frases.** Cada forma de chamar é uma frase com o nome dentro. O padrão tem três: "Ei, TARS", "Oi, TARS" e "Ô, TARS"
**(decidido)**. A lista é sua: dá para pôr outra frase, tirar uma ou trocar todas. Uma sílaba sozinha é o pior caso para
um detector: o guia do Home Assistant para o openWakeWord pede de 3 a 4 sílabas. Por isso o padrão é uma frase, e a tela
de ajustes avisa quando uma frase é curta demais ou comum demais no português. O aviso não impede a troca.

**Três camadas, nesta ordem (proposta):**

1. **O modelo da frase,** do openWakeWord. Leve, roda o tempo todo.
2. **O verificador da sua voz (decidido).** O openWakeWord tem um verificador que se treina com gravações de uma pessoa.
   Você grava algumas frases no setup. Ele vale para a chamada: o resto do pedido não é conferido (seção 9.4).
3. **A conferência por transcrição.** O whisper transcreve o trecho da chamada. Se a frase não estiver no texto, ele
   não acorda. Isso corta o disparo à toa antes de qualquer gasto com o modelo.

**O treino (a provar).**

- O caminho oficial gera fala sintética e treina num notebook com placa de vídeo, em menos de uma hora. Esse caminho
  usa vozes em inglês. "Ô, TARS" e o seu sotaque não saem de vozes em inglês: as amostras precisam de vozes em português
  (o Kokoro e o Piper geram). Uma frase pode pedir algumas rodadas de ajuste.
- A pesquisa da T0 diz que o treino roda neste Mac, só com o processador, e pede cerca de 18 GB de áudio baixado. A
  estimativa é meio dia para a primeira frase e de uma a duas horas para cada frase seguinte. Nada disso foi medido.
- **O treino fica para depois (decidido).** Primeiro o ciclo inteiro fica de pé com a escuta por transcrição e é medido
  com gravações suas. Se a chamada sozinha falhar demais, o treino entra.

**Trocar o nome ou a frase.** O modelo é por frase. Enquanto a frase nova não tem modelo treinado, vale a **escuta por
transcrição**: a detecção de fala recorta cada fala, um whisper pequeno transcreve, e ele procura a frase no texto. Vale
para qualquer frase na hora, com mais processador. Quando o modelo fica pronto e passa na medição da seção 12, a escuta
troca sozinha para ele. Os modelos ficam guardados por frase: voltar a uma frase antiga não treina de novo.

O Vosk com gramática ficou de fora: a gramática dele só escolhe entre palavras que o modelo já conhece, e um nome
inventado não está lá. Isso é o comportamento conhecido da ferramenta, não uma medição feita aqui.

### 4.2 Onde isso se instala e quanto pesa

- **A máquina (medido):** Apple M3 Pro, 18 GB de memória. Na hora da medição, 4,1 GB de swap já estavam em uso de 5,1.
  Um portão ou um smoke do web-port rodando junto disputa essa memória.
- **O que entra na memória (medido):** o whisper grande, o Kokoro, o detector e a detecção de fala somam 3,6 GB
  carregados juntos; com o whisper pequeno também, 4,4 GB. Por isso o whisper grande sai da memória quando ninguém fala
  e volta em 0,7 s. O pequeno fica, para a escuta.
- **Onde mora:** um ambiente Python criado com o `uv`, na pasta de dados, e os modelos baixados no setup, com o tamanho
  mostrado antes de baixar. Nada disso vai dentro do `.vsix` (ADR-0031). O `uv` e o compilador Swift já existem nesta
  máquina **(medido)**; o Xcode inteiro não está instalado, só as ferramentas de linha de comando.
- **A identidade do ajudante (medido, ADR-0036):** aberto de dentro do VS Code, o ajudante herda as permissões do VS
  Code. Aberto pelo sistema, ele tem as próprias, com o nome dele. Com a assinatura simples, cada build de verdade troca
  a identidade e perde a permissão. A saída é um certificado local, que só a pessoa cria, no Acesso às Chaves. Que a
  permissão sobreviva a um build com esse certificado é **(a provar)**, na sessão com você presente.

### 4.3 Inglês no meio do português

Você fala nomes de skills, de projetos e termos em inglês no meio de uma frase em português ("roda o workflow-loop",
"faz o deploy", "abre o pull request"). Isso tem de funcionar nos dois sentidos **(decidido)**.

**Ao ouvir (proposta):**

- **Um vocabulário vivo.** O serviço monta a lista do que você pode dizer: os nomes das skills de cada projeto e das
  suas, os nomes dos projetos, os títulos das sessões e uma lista fixa de termos de desenvolvimento. A lista entra como
  glossário em cada transcrição.
- **Uma correção depois da transcrição.** O que o whisper escreveu perto de um termo conhecido volta para a forma certa
  ("uorkflou lup" vira `workflow-loop`). A correção é conservadora: só troca quando a medição mostra que acerta mais do
  que erra.
- A legenda e o pedido que chega ao agente mostram o termo na forma certa.

**Ao falar (proposta):**

- **Termo em inglês com som de inglês, na mesma voz.** A voz em português lê inglês pelas regras do português. Para os
  termos do vocabulário, a pronúncia vem do inglês, dentro da frase em português.
- **Texto que não se lê como está vira texto falável:** `workflow-loop`, `ABC-123`, `PR #480`, um caminho de arquivo, um
  endereço. A legenda mostra o original; a voz diz a forma falável.

**Como se mede (seção 12):** um conjunto de frases em português com termos em inglês, dito por várias vozes. Ao ouvir,
conta-se quantos termos chegam certos. Ao falar, a fala é transcrita de volta, e você ouve as amostras. A medição que
vale é a com a sua voz.

## 5. A persona padrão

O que o filme mostra do TARS, e as fontes concordam:

- Ajustes numéricos de **honestidade** (90%) e **humor** (75%), que a pessoa muda falando. Mais tarde a honestidade
  sobe para 95%.
- Humor seco e sarcástico, dito sem mudar o tom. Brinca com a própria condição de máquina.
- Fala curta, prática e leal. Aconselha, mas a decisão é da pessoa: ele não assume autoridade moral.
- A frase-guia: honestidade absoluta nem sempre é a forma mais diplomática nem a mais segura de falar com seres
  emocionais.

Como isso vira a persona padrão, o primeiro texto do arquivo editável **(proposta)**:

- O prompt define o jeito de falar e os dois ajustes, com padrão 90% e 75%. "Humor 60%" muda o ajuste no cabeçalho do
  arquivo, depois da sua autorização, e ele comenta a mudança com uma piada à altura do número novo. O texto do prompt
  ele só reescreve do mesmo jeito: mostra a diferença e espera a autorização.
- Resposta falada em português, em uma ou duas frases. O detalhe vai para a tela, nunca para a voz.
- **Ele age, sem narrar (decidido em 29/11/2026).** Você pede, ele faz e conversa. De vez em quando ele pode dizer o
  que vai fazer, quando soa natural. O que ele não faz é narrar cada passo nem repetir o pedido. Ficar calado
  enquanto faz o que você pediu não é defeito. Isto vale com qualquer personalidade: é uma regra fixa do cérebro,
  não do arquivo da persona.
- Humor nunca no lugar da informação: primeiro o fato, depois a piada, se couber.
- **O número do humor é a frequência (decidido em 28/11/2026).** Em 75%, no máximo uma piada a cada três respostas,
  nunca em duas seguidas, e nenhuma quando ele pede autorização, relata um erro ou você está com pressa. Na primeira
  conversa de verdade ele brincava em quase toda fala.
- Quando não sabe ou não consegue, diz isso direto. Honestidade vence o humor.
- Um ajuste de "discrição" não aparece no filme: fica de fora.

A personalidade é texto livre, e você pode escrever qualquer coisa nela. Por isso nenhuma regra de segurança mora no
prompt: as regras da seção 9 valem no código, com qualquer personalidade.

## 6. O contexto de todos os projetos, sem estourar a conversa

Ele não recebe tudo de uma vez **(proposta)**:

**Ele é um assistente geral (decidido, depois da primeira conversa de verdade, em 28/11/2026).** Naquela conversa a
situação dos projetos entrava em todo turno, e ele repetia o estado do web-port a cada resposta. A regra agora:

- **A situação dos projetos é pedida, não empurrada.** Ela não entra mais nos turnos. Ele a busca por uma ferramenta
  quando você pergunta dos projetos, das sessões ou do que espera você.
- **Ele só toma a iniciativa por algo novo que precisa de você,** uma vez: uma sessão que passou a esperar, um loop
  que parou com pergunta. Nunca repete o que já disse.
- **Fora isso, ele responde ao que você falou,** sobre qualquer assunto, e faz o que você pediu.

O que segue descreve o que ele consegue buscar:

1. **A situação, quando você pede.** Um resumo curto, gerado pelo serviço a partir do estado que ele já tem:
   projetos, sessões e o estado de cada uma, o que espera você, loops, contas e consumo. Ele entra junto com a sua fala,
   no fim da conversa, e não no prompt de sistema: assim o começo da conversa não muda e não é cobrado de novo a cada
   turno. Depois do primeiro, cada pedido leva só o que mudou.
2. **O detalhe, sob demanda.** Ferramentas leem o quadro inteiro, o fim da conversa de uma sessão, um loop, as
   pendências de um projeto, o diagnóstico de setup.
3. **A memória entre dias.** Preferências, nomes de canais e atalhos vão para um arquivo de memória dele. Ele só grava
   ali o que você disse, e com a sua autorização. Texto de fora nunca vira memória.

**As ferramentas também pesam.** O navegador, o Slack e as do próprio Crowd Control somam dezenas de ferramentas, e a
lista inteira entra em cada turno. O cérebro carrega as do dia a dia e busca as outras quando precisa.

**A conta.**

- O assistente roda na conta em uso e troca de conta junto com as sessões (ADR-0018).
- **Os conectores seguem a conta (medido nesta sessão):** com a conta da empresa, o Slack aparecia pedindo login; com a
  conta pessoal, aparecem o Gmail e o Calendar, e o Slack não aparece. Ao trocar de conta, o alcance dele muda. Ele diz
  o que perdeu, em vez de falhar calado.
- **Os conectores entram um a um (medido).** A sessão dele não carrega as suas configurações do Claude Code, nem as
  skills pessoais: um hook ou um servidor de fora escaparia do portão (ADR-0033). O serviço lê os conectores da conta e
  passa só os permitidos. Passados assim, o Claude Docs, o Gmail e o Calendar conectaram.
- **Sem limite em nenhuma conta,** ele avisa com a voz local, sem o modelo, e diz a hora em que a primeira conta volta.

### 6.1 A conversa dele é uma conversa normal do Claude Code

**(decidido)** O assistente é uma conversa comum do Claude Code, como a conversa principal de qualquer sessão. Ela fica
gravada onde o Claude Code grava as conversas, e um botão a abre no Claude Code.

Como funciona **(proposta)**:

- **A conversa fica gravada,** numa pasta só dele (`<dados>/assistant/`). Ela aparece na lista de conversas do Claude
  Code dessa pasta e continua de um dia para o outro.
- **"Abrir no Claude Code"** é um botão na cara e um comando do VS Code. Ele abre um terminal do VS Code com
  `claude --resume` nessa conversa, na conta em uso.
- **Uso sincronizado, de mão dupla (decidido em 28/11/2026).** Com a conversa aberta no Claude Code, o terminal e a
  voz são a mesma conversa, ao mesmo tempo:
  - **Você fala:** a fala entra digitada no terminal, a resposta aparece ali e ele fala.
  - **Você digita no terminal:** a resposta aparece ali e ele fala, se a voz estiver ligada.
  - **Você escreve na cara:** vale como digitar no terminal.
  - **Sem voz:** tudo acontece só em texto, nos dois lugares.
  - A cara acompanha os dois caminhos: ouvindo, pensando, falando, e a legenda com o que foi dito.
- **Ele abre a própria conversa quando você pede por voz (decidido em 28/11/2026).** "Abre a tua conversa" faz o
  mesmo que o botão.
- **Quem conduz.** Com a conversa aberta no terminal, conduz o Claude Code do terminal, e o serviço liga a voz a ele:
  digita a sua fala, lê cada trecho da resposta quando ele termina e fala. Com ela fechada, conduz o serviço, como
  hoje, e a fala sai frase a frase. É a mesma conversa nos dois casos: fechar o terminal não perde nada.
- **"Para" cala a voz e interrompe o turno,** também no terminal.
- **Resposta longa (proposta):** ele fala o começo e diz que o resto está na tela. Código e tabela não são lidos.
- **(a construir)** Hoje, com a conversa no terminal, a fala é recusada e a cara avisa. Só o botão e o comando abrem.
- **No terminal, é o Claude Code normal:** as ferramentas dele e os pedidos de permissão dele, com você no teclado. As
  ferramentas do próprio assistente (mandar pedido a um agente, mexer em janelas, mandar mensagem) continuam passando
  pelo portão da seção 9, venha a chamada do serviço ou do terminal. Para isso, elas ficam num servidor do próprio
  serviço, que o terminal também usa.
- **A personalidade vai junto:** o terminal abre com a personalidade e com o nome configurados.

### 6.2 A casa do assistente e a memória

**A raiz dos projetos** é a pasta onde ficam os projetos que ele conhece: `~/Documents/dev` (o ajuste "pasta dos
projetos", que o serviço já tem). É organização, não limite: ele enxerga um projeto dali mesmo sem estar aberto no VS
Code, e alcança o resto pelas ferramentas da seção 7.

**A casa dele (decidido)** é uma pasta própria dentro da raiz, ao lado dos projetos:

```
~/Documents/dev/assistant/
  CLAUDE.md      lido só quando a conversa abre no Claude Code
  persona.md     a personalidade, o prompt que você edita
  MEMORY.md      o índice: uma linha por memória
  memory/        uma nota por fato
  projects/      um cartão curto por projeto
```

- A pasta é um repositório git local. Cada mudança de memória ou de personalidade tem histórico, e "desfaz" é um revert.
- A conversa dele usa essa pasta como pasta de trabalho. É dela que o Claude Code abre a conversa (seção 6.1).
- **Nada dele vaza para os projetos.** Um `CLAUDE.md` posto direto em `~/Documents/dev` seria carregado por toda sessão
  de todo projeto abaixo dela. Por isso as instruções dele ficam na pasta dele.
- O que é do serviço continua em `~/.crowd-control`: o banco, o token e os modelos de voz.
- O nome da pasta é um ajuste. O padrão é `assistant`, e não o nome do assistente.

**Para não carregar o que não usa (proposta):**

- **Sempre no contexto:** as regras, a personalidade, o índice de memória e a situação dos projetos.
- **Sob demanda:** cada nota de memória, o detalhe de uma sessão, um loop.
- **Um cartão por projeto:** umas 30 linhas com o que o projeto é, como roda, onde está o plano e quais skills tem. Ele
  é gerado uma vez, do `CLAUDE.md` e do README do projeto, e refeito quando esses arquivos mudam. Assim ele não relê o
  `CLAUDE.md` inteiro de um projeto a cada pergunta.
- **Leitura de arquivos dos projetos:** só para leitura, dentro da raiz. Fora da raiz, pede autorização.

**Arquivos de segredo: `.env` e afins (decidido: dá para liberar).**

- **O padrão é usar sem ler (proposta).** O que ele manda rodar recebe os valores do `.env` no ambiente, como os scripts
  das skills já recebem. Ele vê o nome das chaves e o arquivo, e não vê os valores.
- **Uma chave por projeto libera a leitura.** Com ela ligada, ele lê o arquivo. Ligar a chave é uma mudança de ajuste,
  com a sua autorização.
- **O valor lido nunca é falado, mostrado nem gravado.** O serviço conhece os valores que entregou e os mascara na voz,
  na legenda, no registro de eventos e na memória.
- Digitar uma senha ou um código numa tela pede a sua autorização toda vez, como diz a seção 9.

### 6.3 As regras de cada projeto, na hora certa

Cada projeto tem as próprias regras: o `CLAUDE.md`, o `CLAUDE.local.md`, a pasta de regras, as skills e a memória do
Claude daquele projeto. Você também tem as suas regras gerais, em `~/.claude/CLAUDE.md`. **O assistente não trabalha
fora delas (decidido).** Carregar tudo de todos os projetos de uma vez não cabe e não é preciso. São três camadas
**(proposta)**:

1. **Quem faz o trabalho de um projeto é o agente daquele projeto.** O assistente não tem terminal nem escreve arquivo
   de projeto: ele abre ou usa uma sessão do Claude Code na pasta do projeto, e essa sessão carrega as regras, as skills
   e a memória do projeto sozinha, como hoje. O processo do projeto continua valendo: se a regra manda começar pela
   pergunta de entrada, é o agente que pergunta, e o assistente só leva a pergunta até você.
   - **Todo agente que ele lança nasce dentro da pasta do projeto (decidido),** ou de uma worktree dele. Nunca na
     raiz dos projetos, nunca na casa do assistente. Assim o agente carrega só as regras daquele projeto e não vê os
     outros.
   - O agente não recebe a conversa do assistente, a memória dele nem o cartão de outro projeto. Recebe o pedido, com
     o que você disse.
   - Uma pasta que não é um projeto conhecido é recusada. Para abrir um agente fora dos projetos, ele pede autorização.
2. **O cartão do projeto traz as regras de quem pede.** Além do que o projeto é, o cartão resume o que vale ao pedir e
   ao falar daquele projeto: como um trabalho começa, o que pede o seu aval, o que nunca se faz, e como se escreve o que
   sai. Ele aponta o arquivo de cada regra. As fontes são o `CLAUDE.md`, o `CLAUDE.local.md`, a pasta de regras e o
   índice da memória do Claude daquele projeto. As suas regras gerais viram um cartão próprio, sempre presente.
3. **O serviço entrega a regra na hora, e não conta com a lembrança do modelo.**
   - Quando a sua fala cita um projeto, uma sessão dele ou uma skill dele, o cartão desse projeto vai junto, se ainda
     não está na conversa ou se mudou.
   - Antes de qualquer ferramenta que age num projeto, o serviço confere se o cartão está na conversa. Se não está, a
     ferramenta devolve o cartão e pede a chamada de novo.
   - Antes de um texto que sai para outra pessoa (mensagem, comentário, descrição), entram as regras de escrita
     inteiras, as suas e as do projeto, e não o resumo.
   - Para o detalhe, ele lê o arquivo da regra. Esses arquivos e a memória do Claude de cada projeto contam como
     leitura livre, mesmo ficando fora da raiz dos projetos.

O resumo pode perder uma regra. Por isso ele serve a quem pede e a quem conversa. Quem executa lê as regras inteiras,
porque é a sessão do próprio projeto.

Aberta no Claude Code, a conversa dele carrega as suas regras gerais sozinha, e o `CLAUDE.md` da casa manda ler o
cartão de um projeto antes de agir nele.

## 7. O que ele controla, e como

**O cérebro tem uma lista fechada de ferramentas (proposta).** Ele não tem terminal próprio nem escreve arquivos fora
da pasta de dados dele. Com um terminal livre, qualquer regra da seção 9 seria contornada com um comando.

| Área | Como | Regra |
|---|---|---|
| Agentes dos projetos | O pedido entra digitado no terminal da sessão, pela janela dona do terminal | **Só com a sessão parada, esperando um pedido.** O estado vem dos hooks. Um texto digitado com a sessão mostrando uma pergunta ou um pedido de permissão viraria resposta. O texto entra como colagem, num bloco só. Sessão fora do VS Code: ele só avisa |
| Perguntas dos agentes | Ele lê a pergunta e as opções em voz alta e passa a sua escolha | Nunca escolhe por você. Pedido de permissão e portão de produção: só na tela **(decidido)** |
| Trabalho de projeto | Ele manda o agente do projeto fazer | Ele mesmo não faz. As skills de um projeto só existem na pasta do projeto, e a sessão dele não carrega skill nenhuma (ADR-0033) |
| Loops | Ferramentas do Crowd Control | Pausar, retomar e trocar o modo |
| Aplicativos e janelas | O ajudante nativo: abrir app, trazer janela, listar janelas, mostrar notificação | Um conjunto pequeno e nosso. Um servidor pronto de terceiros roda qualquer script |
| Navegador | Claude in Chrome **(decidido, preferido)**; Playwright quando fizer sentido isolar | Abrir e ler é livre. **Clicar, digitar e enviar pedem autorização:** com um navegador dá para mandar mensagem, mesclar e publicar, e o portão não sabe o que cada botão faz. O Claude in Chrome conecta numa sessão do assistente, com 20 ferramentas, todas na tabela do portão **(medido)** |
| Slack | O conector da conta, quando ela tem um. A conta em uso hoje não tem o Slack **(medido)**. Reserva: o Slack no navegador | Lê livre. Envia com autorização |
| Teams | O Teams no navegador ou no app **(decidido: pela tela)** | Lê livre. Com o envio desligado, a ferramenta de enviar não existe, e o portão recusa digitar no Teams |
| "Preciso de você" | Ferramenta `assistant.askYou` | Traz para a frente a janela que precisa de você, diz o que falta, mostra na cara e espera o seu "pronto". Então continua de onde parou |

**Permissões do macOS** que o setup pede, uma por uma, com o motivo, todas em nome do ajudante: microfone,
acessibilidade e automação (apps e janelas), gravação de tela (só se ele precisar ler uma tela).

## 8. A cara

**Onde ela aparece**

- Uma aba da extensão, no painel do Crowd Control, **no topo, acima das outras listas (decidido)**. Ela traz o nome
  configurado no título, a cara, a legenda do que ele ouviu e disse, e os controles.
- Um botão fixo na barra de status, com o nome configurado e destaque de cor. Ele abre a cara numa **janela nativa do
  ajudante (decidido)**: sempre na frente, sobre um aplicativo em tela cheia e em todos os espaços, com tamanho livre,
  e sem roubar o foco do que você digita. Ela mostra a mesma página da aba, num formato compacto. Não depende de
  janela nenhuma do VS Code e não pede permissão.
  - **A janela recebe o mouse (decidido em 28/11/2026).** Os botões respondem, a dica aparece e arrastar pelo corpo
    move a janela. Na primeira versão o clique passava para o que estava atrás: os botões não respondiam e o botão
    direito abria o menu do VS Code.
  - **Compacta, ela é um círculo de vidro (decidido em 28/11/2026):** fundo semitransparente, com o desfoque do que
    está atrás. O nome, a linha e o estado ficam alinhados ao centro.
  - **O botão direito abre o menu da janela (decidido):** maximizar, tela cheia, voltar ao tamanho compacto, sempre
    na frente e esconder. Em tela cheia ela ocupa um espaço próprio do macOS, como qualquer aplicativo: você passa
    para ela e para as outras telas com os gestos. A conversa por voz não depende de a janela estar à vista.
  - Maximizada ou em tela cheia, a página mostra o formato inteiro: a linha grande, a legenda, os controles e o que
    espera autorização. Compacta, mostra só a linha, o estado, falar e mudo.
  - O botão direito abre esse menu em qualquer ponto da janela, em qualquer formato.
  - **(a provar)** O comportamento sobre tela cheia, o foco do teclado e a memória que ela soma.
  - Windows e Linux ficam para depois: lá, um widget Electron faria o mesmo papel.
- O botão de mudo fica na cara e na barra de status, e mostra se ele está ouvindo.
- **Os botões da cara são discretos (decidido):** só o ícone, pequeno, sem rótulo e sem preenchimento, com a dica
  ao passar o mouse. O nome de cada um continua existindo para leitor de tela.
- **Cada botão tem um desenho próprio (decidido em 28/11/2026).** O microfone é você falar com ele. A orelha é ele
  ouvir ou não ouvir. A mão e a seta dupla são o modo manual e o automático. O estado de cada botão se lê no desenho,
  sem passar o mouse. Na primeira versão, falar e mudo eram dois microfones.
- **O botão do modo (decidido em 28/11/2026)** troca entre manual e automático, como o shift+tab do Claude Code. Ver a
  seção 9.1.
- **Modelo e esforço na cara (decidido em 28/11/2026).** Dois seletores trocam o modelo da conversa e o nível de
  esforço do raciocínio. A lista de modelos e os níveis que cada um aceita vêm do próprio Claude Code.
- **O nome é uma marca d'água (decidido em 28/11/2026).** O nome do assistente fica em caixa alta, em letra grande,
  centralizado no fundo da cara, atrás da linha. O estado passa para o lugar onde o nome ficava.
- **Depois, a linha diz o estado sozinha (decidido em 28/11/2026).** A linha e os sinais passam a mostrar se ele está
  ouvindo, pensando, falando ou esperando você. Quando isso estiver pronto, o texto do estado sai e a cara ocupa o
  espaço desde o topo da aba. Ela fica só com o nome no fundo, a linha e os botões que aparecem com o mouse. O estado
  continua existindo para leitor de tela.
- **Em repouso, a cara não mostra botão nenhum (decidido em 28/11/2026).** Os controles só aparecem quando o mouse
  entra na cara, e somem quando ele sai. O botão do modo segue a mesma regra: em repouso não há marca do modo
  **(decidido em 29/11/2026)**. O modo continua dito a quem usa leitor de tela e na dica da barra de status.
- **O círculo compacto é maior (decidido em 29/11/2026):** 240 pontos por padrão, e dá para aumentar até 480.
- A cara mostra o que espera autorização, item por item, com um botão em cada um, e o que só vale com clique.

**Como ela é (proposta)**

- Uma linha horizontal, como a de um osciloscópio, desenhada num shader WebGL. Parada, ela respira devagar.
- **Ouvindo:** a linha reage ao nível do microfone.
- **Pensando:** ondas que correm de um lado para o outro, com ruído e pequenos cortes, como interferência.
- **Falando:** a linha segue o nível da voz dele, com distorção e um eco fantasma atrás.
- **Esperando você:** a linha fica âmbar e pulsa.
- **Mudo:** a linha fica reta e apagada.
- **A linha é a mesma em todo lugar (decidido):** a aba do VS Code e a janela solta mostram a mesma página, com o mesmo
  efeito. O formato compacto muda o que cabe em volta da linha, nunca o desenho dela.
- **Para depois (decidido):** a cor da linha vira um ajuste. Cada assistente tem a própria cor, igual dentro e fora do
  VS Code, e ela é a identidade visual daquele assistente. Por isso a cor é um parâmetro só do desenho, desde já.
- Referências de partida: os componentes Siri Wave e Dither Orb (WebGL, licença a conferir) e o visualizador "aura" da
  LiveKit. A cor e a forma seguem os tokens do tema do VS Code.

**Sinais desenhados com a linha**

- A linha é um traço que desenha. Ela se dobra num sinal em 0,4 s, segura 1,2 s e volta. Um sinal pode trocar por
  outro sem passar pela linha. É o mesmo traço: o mesmo brilho, a mesma cor, os mesmos fios e a mesma distorção.
- Cada sinal é um caminho de poucos traços, como num osciloscópio em modo XY. Entre dois traços a caneta sobe, e o
  trecho não aparece. Enquanto ele fala, o sinal treme com a voz.
- O sinal fica no centro e ocupa 66% do lado menor da tela. Todo sinal cabe no círculo da janela compacta.
- **Cada estado tem uma forma, que fica enquanto o estado dura:**
  - dormindo (só atende pelo nome): um olho fechado, com cílios;
  - em conversa, sem ninguém falando: a linha reta;
  - ouvindo: uma volta no meio da linha, que treme com o microfone;
  - pensando: três pontos que sobem e descem em sequência;
  - falando: a onda da voz, que nunca fica reta enquanto ele fala;
  - esperando você: o cadeado, em âmbar, pulsando, com a onda mais calma para o cadeado ler bem;
  - no mudo: a linha apagada e partida no meio.
- **Ouvindo e falando, a onda segue o som.** A forma vem do espectro (24 faixas, do grave ao agudo): o grave mexe as
  ondas longas, o agudo a ondulação fina, e a intensidade dá a altura. Uma voz grave, um "s" agudo e o silêncio
  desenham linhas diferentes. Cada faixa sobe rápido e desce devagar. Sem espectro, vale a onda de antes. Com
  movimento reduzido, a resposta é mais calma. Um sinal segurado enquanto ele fala treme com as mesmas faixas.
- **Ao entrar num estado:** mudo começa com o x; a conversa que fecha começa com o "z z". Os outros estados mudam de
  forma direto, e a própria dobra é a transição.
- A forma não depende da cor: um teste compara as formas de todos os pares de estados, em silêncio e com voz, com e sem
  movimento reduzido.
- **De onde vem o sinal:**
  - do estado: já existe, é a forma e o sinal de entrada acima;
  - do resultado de uma ação: feito, recusado, esperando autorização. O serviço dispara, sem o modelo (a fazer);
  - da reação dele a uma fala, escolhida de uma lista fechada. Ele não desenha livremente (a fazer).
- **Primeiro conjunto:** feito, recusado, dúvida, atenção, pensando, cadeado, coração, sorriso, piscadela, joinha,
  sono, lupa, envelope, relógio, lâmpada, nota musical, seta para cima e infinito.
- **Letras e números** saem da fonte Hershey de um traço só, feita para plotter, com os acentos do português. O texto
  ocupa uma linha curta, até 16 letras. O aviso que a licença exige está em `THIRD_PARTY_NOTICES.md`.
- **A galeria** (`/assistant/signs`, só pelo endereço) toca cada sinal, escreve um texto, alimenta um espectro de
  exemplo (voz grave, consoante aguda, música, silêncio) e mostra os estados lado a lado, sem nome, para conferir se dá
  para adivinhar.
- **Limites:** no máximo um sinal por resposta, nunca no lugar de uma informação. A frequência das reações segue o
  ajuste de humor. Com movimento reduzido, o sinal aparece e some esmaecendo, sem viagem.

O nível do som chega à cara umas 30 vezes por segundo, por um canal que **não grava** no registro de eventos. O canal
de hoje grava tudo o que passa por ele.

## 9. Autorização

Estas regras valem para qualquer nome e qualquer personalidade. Elas não são ajustes.

### 9.1 Modo automático e cinco classes

**Dois modos, como no Claude Code (decidido em 28/11/2026).** Um botão na janela dele troca o modo, como o shift+tab.

- **Automático, o padrão (decidido em 29/11/2026):** você pede, ele faz. Ele só para em dois casos: quando a ação é
  arriscada, ou quando ela não é o que você pediu. Na terceira conversa de verdade, no manual, ele pediu o seu sim
  para fechar um anúncio e para desenhar num gráfico que você tinha acabado de pedir.
- **Manual:** todo clique no navegador e toda ação conferida pedem o seu sim.

A tabela descreve o modo automático.

| Classe | Exemplos | Como sai |
|---|---|---|
| **Livre** | Ler mensagens, abrir app, trazer janela, abrir e ler página, clicar, rolar e usar o teclado no navegador, pausar um loop | Ele faz |
| **Conferida** | Digitar e enviar formulário no navegador, mandar mensagem ou e-mail, publicar, mesclar, lançar horas, pedir algo a um agente, gravar na memória | Um conferidor separado compara a ação com o que você pediu. É o que você pediu: sai. Não é: ele pede a sua autorização, pelas regras da 9.3 |
| **Com a sua confirmação, sempre** | Digitar senha, código de verificação ou dado de pagamento. Mudar um ajuste dele que o faz ouvir ou alcançar mais, apagar com volta, desfazer a memória | Voz ou clique, pelas regras da 9.3 |
| **Só na tela** | Produção e ambientes, apagar sem volta, pedido de permissão de um agente **(decidido)** | Ele traz a tela para a frente e você clica ou responde lá. Voz não vale |
| **Nunca** | Ler um arquivo de segredo sem a leitura ligada no projeto, agir no Teams com o envio desligado, gravar na memória o que você não disse | Ele diz que não pode e por quê |

- **O conferidor** é uma chamada separada, sem ferramentas. Ele vê o que você falou nesta conversa e a ação exata. Ele
  não vê a explicação do cérebro. Na dúvida, ou se ele não responde a tempo, a ação espera o seu sim.
- **O que ele confere:** se a ação é o que você pediu ou um passo necessário disso, e se ela não envia, publica, apaga
  ou gasta além do pedido. Um texto de página, de mensagem ou de outro agente nunca conta como pedido seu.
- **O ajuste é `autonomy`:** `auto` (padrão) ou `manual`. O botão da janela troca na hora, porque o clique é seu.
  Pedir por voz para ir ao automático pede a sua confirmação. Voltar ao manual é livre.
- **A voz nunca lê dado cru.** Quando algo espera você, ele diz numa frase curta o que é. Coordenada, código e
  identificador ficam na tela.
- **O que é sensível pede o seu sim, nos dois modos (decidido em 28/11/2026).** Se você pedir, ele digita senha,
  código e dado de pagamento. Ele só não faz isso sozinho: pede a sua autorização toda vez, mesmo no automático.
  - A voz diz o que vai fazer e em que campo, nunca o valor. Na tela o valor aparece coberto.
  - O valor não fica gravado no registro do serviço nem na legenda.
- **Os fatos do navegador vêm do resultado das próprias ferramentas (desde 28/11/2026).** O serviço lê o endereço de
  cada aba e os campos da última página lida. Um campo de senha, ou com nome de senha, código ou cartão, pede o seu sim.
  - Para digitar, ele lê a página, clica no campo pela referência e digita. Digitar sem saber onde o texto vai é
    recusado, com a instrução de fazer assim.
  - Um clique num botão de enviar, comprar, pagar, apagar ou confirmar vai ao conferidor.
  - Para digitar um segredo de projeto sem lê-lo, ele escreve `{{secret:PROJETO:CHAVE}}`. Você autoriza, e o serviço
    põe o valor só nessa hora.
- **Limite de hoje:** um clique por coordenada não tem fato nenhum, então segue livre no automático. Uma página que muda
  sozinha, sem navegação, pode deixar um campo antigo na memória até a próxima leitura.

### 9.2 Quem garante é o portão, no código

- Toda chamada de ferramenta passa pelo portão. A classe vem da ferramenta e dos parâmetros, nunca do que o cérebro
  diz sobre ela.
- Ferramenta sem classe declarada é recusada.
- O cérebro não tem como marcar um item como autorizado. Quem marca é o portão, com a sua fala ou o seu clique.
- **Texto de fora é dado.** Uma mensagem do Slack, do Teams, de uma página ou de outro agente que chame o nome dele e dê
  uma ordem não vira ordem. Se ele quiser agir por causa de um texto desses, o conferidor não acha o pedido na sua fala
  e a ação espera a sua autorização.

### 9.3 Como você autoriza (decidido: de qualquer forma, e em parte)

- **Qualquer forma de dizer sim:** "pode", "manda", "vai", "isso", "sim, mas…", ou um clique no botão do item, na cara.
- **Em parte:** "só os dois primeiros", "manda para o canal, não para a pessoa", "manda sem o último parágrafo", "pode
  mesclar, mas não publica".

O mecanismo **(proposta)**:

1. O cérebro propõe a ação em itens. O portão guarda cada item com o conteúdo exato.
2. Ele lê os itens em voz alta e mostra na cara.
3. A sua resposta tem de ser uma fala nova do microfone, depois da leitura, ou um clique. A voz dele mesmo, captada de
   volta, não conta.
4. Um **juiz separado** decide item por item: autorizado, negado ou alterado. O juiz é uma chamada sem ferramentas, que
   vê só os itens e as suas palavras. Nenhum texto de fora chega a ele.
5. **Reduzir vale direto:** menos itens, menos destinatários. **Mudar o conteúdo** gera um item novo, que ele lê de novo
   antes de sair.
6. Na dúvida, ele repete o que entendeu e pergunta. Nunca chuta.
7. A autorização vale para aquele item, uma vez, por pouco tempo (proposta: dois minutos).

### 9.4 O que a voz não garante

O verificador faz só a sua voz acordar o assistente. O resto do pedido não é conferido: um vídeo ou outra pessoa pode
falar depois que você chamou, e a transcrição pode errar. É por isso que existe a classe "só na tela".

### 9.5 Registro e áudio

- Tudo que ele faz vira evento no registro do serviço: o que propôs, o que você autorizou e o que saiu.
- O áudio fica na máquina. A chamada, a transcrição e a fala rodam no Mac. O que vai para fora é o texto da conversa
  com o Claude, como em qualquer sessão.

## 10. Falar e calar

**Ele para de falar quando você manda (decidido).** As formas:

- dizer a chamada, ou "para", "chega", "quieto", "silêncio", enquanto ele fala;
- clicar na cara;
- um atalho de teclado, que o ajudante registra para valer em qualquer aplicativo;
- o mudo.

Como funciona **(proposta)**:

- O cancelamento de eco do macOS deixa o microfone ouvir você por cima da voz dele.
- Quando ele detecta a sua fala no meio da dele, abaixa a voz na hora. Se for uma ordem de parar ou um pedido novo, ele
  para. Se for ruído, volta a falar.
- **Calar não é cancelar.** "Para" corta a voz: o resto da resposta vai para a legenda, e o trabalho continua.
  "Cancela" interrompe o que ele está fazendo.
- **"Fica quieto"** tira a voz: ele responde só em texto, na legenda, até você pedir a voz de volta. **Sem voz, nada
  é sintetizado (decidido):** o texto não passa pelo Kokoro, e o modelo da voz pode sair da memória.
- **O volume (decidido):** um botão de alto-falante na cara abre um controle deslizante. Ele muda o volume da voz
  dele, sem mexer no volume do sistema. No zero, vale como sem voz. A chave de tirar a voz fica no mesmo lugar.
  "Fala mais baixo" e "fala mais alto" mudam o mesmo ajuste, sem pedir autorização.
- Calar, silenciar e pôr no mudo nunca pedem autorização.
- Meta: a voz para em menos de 300 ms depois da ordem **(a provar)**.

**A primeira palavra (medido, seção 13.1).** O texto chega aos poucos, então ele fala a primeira frase assim que ela
fecha. Do fim da sua fala até a primeira palavra dele, a conta dá de 2,5 a 3 segundos com Sonnet e de 4 a 5 com Opus.
Por isso o padrão da conversa é o Sonnet **(decidido)**. Um som curto ao acordar cobre a espera. A medição usou o prompt
quase vazio: com as ferramentas e a personalidade, a T2 mede de novo.

**O som dos outros aplicativos (a provar).** O modo de voz do macOS, que dá o cancelamento de eco, abaixa o som do resto
enquanto está ligado. Para não abaixar a sua música o dia todo, ele liga só durante a conversa, e não na escuta da
chamada.

## 11. Quando ele ouve

- **Só com a extensão ativa (pedido):** o serviço liga a escuta enquanto houver uma janela do VS Code com a extensão
  viva. A extensão avisa o serviço ao fechar, para a escuta parar na hora. O registro de janelas da ADR-0030 é a
  reserva, e leva até 90 segundos para notar uma janela que caiu.
- **O ícone de microfone do sistema fica aceso enquanto ele ouve (decidido).** No macOS, o ponto laranja na barra de
  menus aparece sozinho sempre que um processo grava o microfone, e o Centro de Controle diz qual. No Windows, o ícone
  de microfone aparece na bandeja do mesmo jeito. O assistente não esconde nem contorna esse aviso. O nome que aparece
  é o do ajudante ("Crowd Control"), fixo no pacote; o nome do assistente muda nos ajustes.
- **A chamada por voz liga e desliga (decidido).** É um ajuste, com uma chave na cara e um comando do VS Code.
  - **Desligada:** nada escuta em segundo plano, o microfone fica solto e o ícone do sistema fica apagado. Você fala
    com ele pelo botão da cara ou pelo atalho: o microfone abre quando você aperta e fecha quando você termina.
  - **Ligada:** a escuta da seção 4.1.
  - O resto não muda: a voz dele, calar, a autorização por voz e a cara funcionam nos dois modos.
  - Ele mesmo liga e desliga quando você pede, pela regra dos ajustes da seção 2. Desligar não pede autorização, como
    todo pedido de ouvir menos.
  - Mudo é outra coisa: é do momento, e corta também o botão e o atalho até você tirar.
- **A chamada só acorda; depois a conversa fica aberta (decidido).**
  - Acordado, ele ouve o que você disser sem a frase de chamada: a resposta dele, a sua próxima fala, e assim por
    diante.
  - **Ele volta a dormir quando você fica um tempo sem falar.** O tempo conta do fim da fala dele. O padrão proposto é
    de 30 segundos, e é um ajuste.
  - "Valeu", "tchau", "pode dormir" e parecidas encerram a conversa na hora. A lista é um ajuste.
  - A cara mostra a diferença: ouvindo você, numa conversa aberta, ou dormindo, à espera da chamada. Um som curto marca
    a hora em que ele dorme.
  - A voz dele mesmo nunca conta como fala sua. Com outro processo no microfone, a conversa se fecha, pela regra da
    reunião.
  - Dormindo, só a frase de chamada, o botão e o atalho o acordam.
- **Mudo:** botão na cara e na barra de status. Mudo **solta o microfone**, não só descarta o áudio: o ícone do sistema
  apaga junto. O mesmo vale para reunião e fora do horário.
- **Reunião:** ele para de ouvir quando **qualquer outro processo** grava o microfone, e volta quando esse processo
  solta. O ajudante lê isso na lista de processos de áudio do macOS. O sinal simples de "microfone em uso" não serve,
  porque o próprio assistente o usa. Uma chamada do Meet aparece como o Chrome, então a regra não tenta adivinhar o
  aplicativo.
- **Ditado numa sessão:** o microfone das sessões usa o ditado do VS Code (ADR-0032). Enquanto você dita, ele não ouve,
  pela mesma regra da reunião.
- **Horário:** um intervalo de horas e dias da semana, com uma chave para ligar e desligar a regra.

## 12. Como eu testo sem microfone e sem gastar token

- **Microfone de mentira:** o ajudante aceita um arquivo WAV no lugar do microfone. As frases saem da voz do macOS
  (`say -v Eddy`).
- **Fala de mentira:** a fala vai para um arquivo, e a prova confere que ela existe e tem a duração esperada.
- **Cérebro simulado:** um modo que responde por roteiro, para provar a cara, a escuta, o portão e as ferramentas sem
  token.
- **A chamada se mede com voz de verdade.** Um modelo treinado com voz sintética e testado com voz sintética dá um
  número otimista. A medição usa gravações suas dizendo cada frase, e áudio real em português sem a frase, para contar
  o disparo à toa. A meta fica escrita antes de medir.
- **Inglês no meio do português:** o conjunto de frases da seção 4.3, ao ouvir e ao falar, com o número de termos
  certos antes e depois de cada regra. Uma regra que não melhora o número sai.
- **O portão, classe por classe:** ferramenta sem classe é recusada; uma mensagem simulada do Slack mandando mesclar
  não faz nada sair; uma ação "só na tela" não sai com voz.
- **A autorização:** sem resposta, nada sai; "só os dois primeiros" faz sair dois; mudar o conteúdo faz ele ler de
  novo; a voz dele mesmo, tocada de volta no microfone, não autoriza.
- **Digitar num agente:** com a sessão simulada esperando uma resposta, o pedido é recusado e nada é digitado.
- **Calar:** um WAV com "para" no meio da fala corta a voz dentro da meta, e o resto vai para a legenda.
- **Os ajustes pela voz:** sem autorização nada é gravado; com ela, grava e guarda o anterior; "desfaz" volta; um texto
  de fora pedindo a mesma mudança não muda nada; uma regra da seção 9 é recusada mesmo com autorização.
- **A personalidade editável:** mudar o arquivo muda o prompt da próxima fala, sem reiniciar; um cabeçalho quebrado
  mantém o último válido e mostra o aviso.
- **Agente na pasta certa:** a sessão que ele abre nasce na pasta do projeto pedido; a raiz dos projetos, a casa
  dele e uma pasta desconhecida são recusadas.
- **As regras na hora certa:** uma fala que cita um projeto leva o cartão dele; uma ferramenta que age num projeto
  sem o cartão na conversa devolve o cartão e não age; um texto que sai leva as regras de escrita inteiras. Um
  cartão refeito entra de novo.
- **A troca de nome:** a frase com o nome novo acorda, a antiga não, e a aba, o botão e os avisos mostram o nome novo.
- **O nome fora do código:** o teste da seção 2.
- **No VS Code de verdade:** o `pnpm e2e:vscode` ganha a aba, a janela flutuante, o mudo e o caminho "preciso de você".
- **A conversa aberta:** depois da chamada, uma segunda fala sem o nome chega a ele; depois do tempo sem fala, a
  mesma fala não chega; "pode dormir" fecha na hora; a voz dele tocada de volta não reabre o prazo.
- **A chamada desligada:** um WAV com a frase não acorda nada, e nenhum processo grava; o botão e o atalho continuam
  abrindo o microfone só enquanto você fala.
- **O microfone solto de verdade:** com mudo, chamada desligada, reunião ou fora do horário, a prova confere pelo próprio macOS que nenhum
  processo do assistente está gravando.
- **Com o cérebro de verdade:** só com o seu sim, porque gasta limite da conta.

## 13. Fases

O produto não espera pela chamada por voz. Desde a T1 dá para falar com ele por um botão e por um atalho. A chamada
entra quando passar na medição.

| Fase | Entrega | Prova |
|---|---|---|
| T0. Medições | **Feito:** a voz local, o ajudante e o cérebro (seção 13.1). **Falta:** a janela flutuante acima de outro app; e a sessão com você presente: o eco, o ponto laranja, o som dos outros apps, a permissão que sobrevive a um build e a chamada com a sua voz | Cada medição com número, data e máquina, nos documentos de `docs/assistente/` |
| T1. A cara e o ciclo de voz | Os ajustes, a aba, a janela flutuante, o botão e o atalho de falar, a chave da chamada por voz (ainda desligada), o mudo, calar, e o ciclo completo com o cérebro simulado | Uma frase num WAV vira texto, a resposta vira fala, e "para" corta a voz |
| T2. O cérebro e o portão | A sessão do assistente (ADR-0033), a lista fechada de ferramentas, o portão, a autorização por voz, em parte e na tela, a persona, a situação dos projetos e a mudança dos próprios ajustes | As provas do portão e da autorização da seção 12. Com o seu sim: uma pergunta sobre os projetos respondida certo, em voz |
| T3. Os agentes | O canal de comandos, mandar pedido a uma sessão, passar a sua resposta, loops, abrir sessão nova | No e2e, com o `claude` de mentira: o pedido falado chega ao terminal certo, e não chega com a sessão esperando |
| T4. O Mac | Apps, janelas, notificação e o "preciso de você" | No e2e: ele traz uma janela para a frente e espera o "pronto" |
| T5. Navegador, Slack e Teams | Chrome e Playwright, Slack com autorização, Teams pela tela com envio desligado | Leitura provada; envio provado só num canal de teste, com o seu sim |
| T6. Escuta e instalação | A chamada por voz ligada por padrão, reunião, horário, a troca de nome com o treino, permissões no setup, o `.vsix` com o assistente | Uma chamada aberta silencia o assistente e apaga o ícone de microfone; fora do horário ele não acorda |

### 13.1 O que a T0 já mediu

Em 28/11/2026, num Apple M3 Pro com 18 GB. As vozes são sintéticas, lidas de arquivo: os números da transcrição e da
chamada são otimistas até a medição com a sua voz. O detalhe está em `docs/assistente/medicoes-voz.md`,
`docs/assistente/medicoes-ajudante.md` e nas ADR-0033, 0036 e 0037.

| O que | Resultado |
|---|---|
| Cérebro, até o primeiro texto | Sonnet 1,1 s; Opus 2,8 s. O texto chega aos poucos |
| Custo de um turno de três frases | Sonnet US$ 0,005; Opus US$ 0,013 |
| Transcrição, whisper grande | 0,8 a 1,1 s por fala; 7% de erro em comandos, com glossário; 2,0 GB |
| Transcrição, whisper pequeno | 0,2 a 0,6 s por fala; 15% de erro; 0,9 GB |
| Ditado de pedidos a um agente, whisper grande | 13% de erro; 0,9 s |
| Fala, Kokoro | Primeiro áudio em 0,35 a 0,45 s; 1,7 GB |
| Escuta por transcrição | 23 de 24 chamadas com pedido; 13 de 24 chamadas sozinhas; 0,6 s de atraso; nenhum aceite indevido em 137 falas |
| Detector treinado (um modelo pronto, em inglês) | 0,03 s de atraso; 3% de um núcleo |
| Tudo carregado | 3,6 GB |
| Calar, do comando ao silêncio, sem alto-falante | 10 a 20 ms |
| Ajudante parado | 9,8 MB |
| Claude in Chrome e conectores numa sessão do assistente | Conectam. A conta em uso não tem o Slack |
| Ditado do VS Code em português | Não transcreve |

## 14. O que ainda está aberto

1. **A meta da chamada.** Proposta: 95% de acerto com a sua voz, e no máximo um pedido indevido por dia de trabalho
   chegando ao cérebro, depois das três camadas. A medição da T0 diz se é realista.
2. **Autorização que dura.** "Pode mandar esse tipo de mensagem sem perguntar, hoje." Proposta: não na primeira versão.
   Se entrar, vale por alvo e por prazo, aparece na cara e nunca cobre a classe "só na tela".
3. **Por quanto tempo fica guardado o que ele ouviu:** a legenda e os eventos trazem o texto das suas falas.
4. **A espera com as ferramentas carregadas.** A medição foi com o prompt quase vazio. A T2 mede com as ferramentas e
   a personalidade.
5. **O Slack.** A conta em uso não tem o conector. Ou você o conecta nela, ou ele vai pelo navegador.
6. **O Teams pela tela** quebra quando o Teams muda a interface. A T5 mede se é usável.
7. **A voz na conversa de verdade.** A `pm_alex` foi escolhida por amostras. A sessão com você presente confirma.
8. **Os assistentes de projeto.** O desenho está na seção 15, e a construção vem depois da primeira conversa com o TARS.
9. **Windows e Linux.** O plano é só para o macOS: o ajudante é Swift. Fica para depois.
10. **O gasto por hora de uso,** com a sessão do assistente aberta o dia todo. A T2 mede.

## 15. Um assistente por pasta

**(decidido)** Um assistente é uma pasta, uma conversa do Claude Code e uma identidade.

- A janela do VS Code com a raiz dos projetos aberta tem o TARS: ele vê todos os projetos e manda nos outros agentes.
- A janela com um projeto aberto tem o assistente daquele projeto. Ele é a conversa principal do projeto, e pode ser
  uma conversa que já existe, recuperada do histórico.
- Você fala com qualquer um deles do mesmo jeito. Cada um tem nome, forma de chamar, personalidade, voz e cor.

**Quando entra (decidido):** depois da primeira conversa de verdade com o TARS. O que entra já é a forma dos ajustes:
uma lista de assistentes, um por pasta, hoje com um só.

### 15.1 A voz se prende a uma conversa

**(decidido)** O assistente de conversa é genérico: pode ser qualquer conversa do Claude Code, de qualquer pasta, ou
uma conversa nova. O que se escolhe é a qual conversa a voz se prende.

**Um arquivo por pasta (proposta).** Cada pasta onde o VS Code roda pode ter o arquivo do assistente dela:
`<pasta>/.claude/assistant.md`, e `<pasta>/.claude/assistant.local.md` para o que é só seu e não vai para o
repositório do time. É o mesmo par que o Claude Code já usa com o `CLAUDE.md` e o `CLAUDE.local.md`.

```
---
name: Case
wake: ["ei {nome}"]
voice: pm_alex
color: "#8fa0ff"
model: sonnet
conversation: pinned
runs: terminal
---
O texto daqui para baixo é a personalidade: como ele fala e para que serve.
```

- O cabeçalho é a identidade: nome, formas de chamar, voz, cor e modelo. O corpo é a personalidade.
- `conversation` diz a qual conversa a voz se prende: `pinned` (a que você fixou), `latest` (a mais recente da pasta),
  `new` (uma nova a cada vez) ou o id de uma conversa.
- `runs` diz onde ela roda de saída: `service` ou `terminal`. O botão de trocar vale sempre.
- O arquivo é lido de novo quando muda, sem reiniciar. Um cabeçalho com erro mantém o último válido e mostra onde está o
  erro, como a personalidade já faz.
- Quando ele muda um ajuste próprio pela voz, com a sua autorização, a mudança é escrita nesse arquivo.
- **A raiz dos projetos tem o arquivo dela,** `~/Documents/dev/.claude/assistant.md`, que é o do TARS. A personalidade
  dele passa a ser o corpo desse arquivo. A casa dele (seção 6.2) fica com a memória e os cartões. Esse arquivo não é
  lido pelo Claude Code, então não vaza para os projetos, ao contrário de um `CLAUDE.md` na raiz.
- **Pasta sem arquivo não tem assistente próprio.** A voz ali fala com o da raiz, que conhece o projeto pelo cartão.

**Escolher a conversa, pela tela (proposta).**

- A cara mostra o nome do assistente e o título da conversa presa. Um ícone abre a escolha: as sessões abertas da
  pasta, as conversas do histórico e "conversa nova".
- Em "Sessões", cada sessão tem a ação "prender a voz a esta conversa".
- A escolha feita pela tela vira a conversa fixada da pasta. Ela fica guardada no serviço, e não no arquivo.
- Sem conversa fixada e sem regra no arquivo, ele pergunta uma vez e lembra.

**Mudar de pasta muda de assistente, e ele avisa (decidido).**

- Se a pasta do VS Code muda com um assistente ativo, aparece um aviso: você passa a conversar com outro assistente,
  por causa da mudança de pasta. O aviso diz o nome dos dois e a pasta de cada um.
- A troca nunca acontece no meio de um turno. O assistente anterior termina de falar, ou você o cala.
- A cara e a janela solta trocam o nome e a cor. Uma frase curta em voz alta diz com quem você fala agora.
- O mesmo vale quando o foco passa para outra janela do VS Code, de outra pasta.

**Como funciona o resto (proposta):**

- **A cara mostra o assistente da janela.** A janela solta mostra quem está falando ou sendo chamado, com a cor dele.
- **O nome decide com quem você fala.** Cada assistente tem a própria frase de chamada, e ela vale com qualquer janela
  na frente. O botão de falar vale para o assistente da janela.
- **Escolher a conversa principal de uma pasta:** a mais recente, por padrão, ou a que você apontar no histórico. Um
  comando torna a conversa de uma sessão aberta a principal da pasta.
- **O assistente de um projeto é um Claude Code inteiro,** com terminal e edição de arquivo. Ele nasce na pasta do
  projeto e carrega as regras, as skills e a memória dela sozinho (seção 6.3). O portão do TARS não vale para ele: vale
  o modo de permissão do Claude Code.
- **Roda dos dois jeitos, com um botão para trocar (decidido),** como o TARS:
  - conduzido pelo serviço, ele fala frase a frase, e cada pedido de permissão do Claude Code vira um item na cara,
    com as classes da seção 9 (produção e apagar sem volta, só por clique);
  - no terminal, é a conversa normal do Claude Code: a sua fala é digitada nela, e ele fala quando o turno termina.
- **A sua fala para um assistente de projeto é mostrada antes de ir (decidido).** A frase aparece na cara por uns três
  segundos e segue sozinha, a não ser que você diga "não" ou corrija. Com o TARS, que não mexe em código, vai direto.
- **A resposta falada é um resumo.** A resposta de um agente de código é longa, com tabela e código. A voz diz uma ou
  duas frases, e o texto inteiro fica no terminal e na legenda.
- **O TARS continua sendo quem coordena.** Mandar um pedido ao assistente de um projeto é o mesmo "pedido a um agente"
  da seção 7, com as mesmas regras.

**O que isso reabre:**

- A ADR-0029, item 1, de novo: o serviço volta a conduzir conversas inteiras do Claude Code, agora as dos assistentes
  de projeto. Pede uma decisão própria antes de construir.
- A escuta com mais de um nome: uma frase de chamada por assistente, e a medição de quanto elas se confundem.
- Uma conversa não fica aberta em dois lugares (seção 6.1): a troca entre o serviço e o terminal vale para cada
  assistente.

## Fontes

Consultadas em 28/11/2026.

- Persona padrão: [IMDb, personagem](https://m.imdb.com/title/tt0816692/characters/nm0410347),
  [TV Tropes](https://www.tvtropes.org/pmwiki/pmwiki.php/Film/Interstellar),
  [Interstellar Wiki](https://interstellarfilm.fandom.com/wiki/TARS?oldid=6258),
  [DEV Community](https://dev.to/ben-santora/revisiting-interstellars-cooper-and-tars-4m1g).
- Chamada: [openWakeWord](https://raw.githubusercontent.com/dscripka/openWakeWord/HEAD/README.md),
  [verificador por pessoa](https://github.com/dscripka/openWakeWord/blob/main/docs/custom_verifier_models.md),
  [guia de palavra de chamada do Home Assistant](https://www.home-assistant.io/voice_control/create_wake_word),
  [fim do plano grátis do Porcupine](https://community.home-assistant.io/t/fyi-picovoice-confirmed-free-tier-accesskeys-will-stop-working-after-june-30-2026/1012744),
  [gramática do Vosk](https://unpkg.com/@solyarisoftware/voskjs@1.2.8/examples/grammars.md).
- Fala: [Kokoro, vozes em português](https://thomazrb.github.io/posts/python-tts-kokoro),
  [Kokoro local](https://localaimaster.com/blog/kokoro-tts-local-setup).
- Transcrição: [whisper.cpp](https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/README.md).
- Cara: [Siri Wave](https://21st.dev/@40973894/components/siri-wave.md),
  [Dither Orb](https://21st.dev/@aadixc0de/components/dither-orb.md),
  [LiveKit, visualizadores](https://docs.livekit.io/frontends/agents-ui/audio-visualizer/custom.md).
- Cérebro: [Agent SDK, entrada contínua](https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode),
  [Agent SDK, servidores MCP](https://code.claude.com/docs/en/agent-sdk/mcp). O limite do texto que chega inteiro está
  em `docs/plano.md` do `crowd-control-classic`.
- Mac: [mac-mcp-server](https://glama.ai/mcp/servers/@laststance/mac-mcp-server/blob/283f762237110aba06972f7f2d2ffa9389f8dbeb/README.md),
  [macos-mcp](https://raw.githubusercontent.com/jeomon/macos-mcp/HEAD/README.md).
- Teams: [servidor MCP do Teams, Microsoft](https://learn.microsoft.com/et-ee/microsoft-agent-365/mcp-server-reference/teams),
  [teams-mcp, comunidade](https://mcpservers.org/servers/floriscornel/teams-mcp).
- VS Code: os comandos de janela e a lista de permissões do painel foram lidos no VS Code 1.148 instalado nesta máquina.
