# Medições da voz — fase T0

Medido em 28/11/2026, num Apple M3 Pro com 18 GB de memória, macOS 27.2. Cada número tem a sua data e a sua máquina:
estes. Quem mede de novo roda `voice/scripts/measure.sh <nome> <frase> [frase…]` e lê os resultados em
`.local/assistant-work/results/`.

## Antes de ler: as vozes são sintéticas

Todo o áudio de teste saiu de arquivo, nunca do microfone nem dos alto-falantes:

- as vozes do macOS em português do Brasil, gravadas em arquivo com `say -o … --data-format=LEI16@16000` (Eddy, Flo,
  Luciana, Reed, Rocko, Sandy, Shelley, Grandma e Grandpa);
- o próprio Kokoro (`pm_alex`, `pm_santa` e `pf_dora`), reamostrado para 16 kHz.

**Voz sintética dá número otimista em algumas coisas e pessimista em outras.** Ela é limpa, sem ruído e sem eco, o que
favorece o reconhecimento. Mas as vozes em português leem mal as palavras em inglês ("Slack" sai "os like", "Teams" sai
"tems"), e muitos erros abaixo são da voz, não do whisper. **A medição de verdade pede gravações do dono:** cada frase
de chamada, os comandos do dia a dia e áudio real sem a frase, para contar o disparo à toa (plano, seção 12).

## Downloads

Tudo em `.local/assistant-models/`, no worktree. Fontes, tamanhos e somas conferidos pelo `pnpm voice:setup`, que grava
`manifest.json` com a URL, o tamanho, o SHA-256 e o tempo de cada arquivo.

| Arquivo | Fonte | Bytes | SHA-256 | Soma publicada conferida | Tempo |
|---|---|---|---|---|---|
| `ggml-large-v3-turbo.bin` | huggingface.co/ggerganov/whisper.cpp, revisão `5359861c` | 1.624.555.275 | `1fc70f77…e8e2bc69` | SHA-256 do Hugging Face e SHA-1 `4af2b29d…` do README do whisper.cpp | 212,3 s |
| `ggml-small.bin` | o mesmo | 487.601.967 | `1be3a9b2…ffea987b` | SHA-256 do Hugging Face e SHA-1 `55356645…` do README | 45,9 s |
| `kokoro-v1_0.pth` | huggingface.co/hexgrad/Kokoro-82M, revisão `f3ff3571` | 327.212.226 | `496dba11…f18ad1e4` | SHA-256 do Hugging Face | 32,6 s |
| `config.json` (Kokoro) | o mesmo | 2.351 | `5abb01e2…9b43c17f` | SHA-1 do blob no git | 0,2 s |
| `voices/pm_alex.pt` | o mesmo | 523.425 | `cf0ba8c5…b188a526` | SHA-256 do Hugging Face | 1,7 s |
| `voices/pm_santa.pt` | o mesmo | 523.430 | `d4210316…d7198c29` | SHA-256 do Hugging Face | 1,5 s |
| `voices/pf_dora.pt` | o mesmo | 523.425 | `07e4ff98…f51f5eb7` | SHA-256 do Hugging Face | 1,4 s |
| `melspectrogram.onnx` | github.com/dscripka/openWakeWord, release v0.5.1 | 1.087.958 | `ba2b0e0f…65eb176f` | nenhuma publicada | 0,4 s |
| `embedding_model.onnx` | o mesmo | 1.326.578 | `70d16429…d3075c1f` | nenhuma publicada | 0,4 s |
| `hey_jarvis_v0.1.onnx` | o mesmo | 1.271.370 | `94a13cfe…2ee0d2cb` | nenhuma publicada | 0,4 s |
| `silero_vad.onnx` | github.com/snakers4/silero-vad, tag v6.3 | 2.204.103 | `f6f4407b…48e09b31` | SHA-1 do blob no git | 0,5 s |
| whisper.cpp | github.com/ggml-org/whisper.cpp, tag v1.9.6, commit `96ec4d98` conferido | 115 MB com o build | — | commit da tag | clone 2,7 s, build 32,4 s |
| Pacotes Python | PyPI, travados em `voice/uv.lock` | cerca de 287 MB de wheels (cmake: 52 MB) | — | hashes do `uv.lock` | 28,6 s |

- As somas completas estão em `voice/src/assistant_voice/models.py`: o setup recusa um arquivo que não bate.
- O openWakeWord não publica soma dos seus modelos. O SHA-256 gravado é o do primeiro download.
- O whisper.cpp compilou com Metal (`MTL : EMBED_LIBRARY = 1`), sem Xcode: a biblioteca do Metal vai embutida e compila
  na primeira execução (menos de 0,1 s por biblioteca, medido no log).
- O cmake veio do PyPI, pelo `uv`. Nada do Homebrew.

**Tamanho em disco:** modelos 2,4 GB (whisper 2,0 GB, Kokoro 326 MB, o resto 6 MB); whisper.cpp com o build 115 MB;
ambiente Python 1,3 GB (o PyTorch sozinho tem 569 MB); cache do `uv` 1,2 GB, que pode ser apagado. As wheels baixadas
somam cerca de 0,3 GB, como previsto. Instaladas, ocupam 1,3 GB.

## Transcrição (whisper.cpp com Metal, pelo `whisper-server`)

| | large-v3-turbo | small |
|---|---|---|
| Carga, primeira vez depois do download (disco frio) | 6,6 s (uma medição) | não medido |
| Carga, arquivo já no cache do sistema | 0,67 a 0,82 s | 0,30 a 0,35 s |
| Primeira transcrição depois da carga | 0,78 s | 0,22 s |
| Fala de 2,9 s (mediana de 3) | 0,78 s | 0,22 s |
| Fala de 7,5 s | 0,86 a 0,93 s | 0,33 s |
| Fala de 22,0 s | 1,08 s | 0,60 s |
| Pico de memória do processo (`peak memory footprint`) | 2,0 GB | 0,87 GB |

- O large tem um custo fixo de uns 0,7 s por pedido: o whisper sempre processa uma janela de 30 s. Uma fala curta
  custa quase o mesmo que uma de 8 s.

### Erros em 24 comandos do dia a dia, 4 vozes (96 falas)

Taxa de erro por palavra, com acento, caixa e pontuação ignorados.

| | Sem glossário | Com glossário |
|---|---|---|
| large-v3-turbo | 14,1% (50 de 96 frases com algum erro) | **7,1%** (30 de 96) |
| small | 24,2% (62 de 96) | 15,1% (46 de 96) |

Por voz, com glossário: large Eddy 8,4%, Flo 11,7%, `pm_alex` 2,2%, `pm_santa` 6,2%; small Eddy 16,2%, Flo 32,4%,
`pm_alex` 5,6%, `pm_santa` 6,2%.

O glossário usado: "Conversa de um desenvolvedor com o assistente. Termos usados: web-port, crowd control, loja, revisão
do pull request da loja, testes do web-port, merge, deploy, loop, pull request, branch, build, commit, pipeline, card,
Slack, Teams, VS Code, TARS."

- O glossário corta o erro pela metade nos dois modelos. "Loop" deixa de virar "lobby" e "Lope", "web-port" deixa de
  virar "UbiPort", "crowd control" deixa de virar "Cloud Control".
- O que sobra é, na maior parte, a voz sintética lendo inglês: "Slack" → "os like", "Teams" → "TEMS", "para de
  falar" → "Flajifalak".

### Ditado de pedidos a um agente (8 pedidos de 2 a 3 frases, 4 vozes, falas de 6,2 a 8,9 s)

O ditado do VS Code não transcreveu português aqui, segundo a medição da trilha do ajudante. O ditado das sessões tende
a passar por este caminho. Pedidos como "Tem um memory leak no WebSocket do painel. Confere se o listener sai no cleanup
do useEffect. Me mostra o diff antes do commit."

| | Sem glossário | Glossário do projeto | Glossário do projeto + termos de código |
|---|---|---|---|
| large-v3-turbo | 20,4% | 18,4% | **13,0%** |
| small | 35,9% | 29,9% | 24,6% |
| Tempo por pedido (mediana) | large 0,85 a 0,90 s; small 0,33 a 0,44 s | | |

- Os termos de código no glossário (hook, reducer, typecheck, payload, useEffect, AbortController…) valem mais que o
  glossário do projeto.
- As vozes do macOS leem os termos em inglês como palavras em português ("memory leak" sai "memorilha"), e nenhum
  modelo conserta isso. Com o Kokoro, o large fica em 8,6% a 9,1%.
- A conta conta "5" contra "cinco" e "package. Json" como erro. A taxa real de quem lê o texto é um pouco menor.

## Fala (Kokoro na CPU)

| | `pm_alex` | `pm_santa` |
|---|---|---|
| Carga do modelo (as duas vozes juntas) | 3,8 s | |
| Primeira fala depois da carga | 0,39 s | 0,35 s |
| Uma frase (3,1 s de áudio): primeiro áudio = áudio inteiro | 0,34 s | 0,36 s |
| Duas frases (6,9 s de áudio): primeiro áudio | 0,45 s | 0,45 s |
| Duas frases: áudio inteiro | 0,77 s | 0,77 s |
| Pico de memória do processo | 1,74 GB | |

- O Kokoro gera fala uns 9 vezes mais rápido que o tempo real, só na CPU. O Metal (MPS) não foi medido: a CPU já basta.
- O pico de 1,74 GB é do processo Python inteiro (PyTorch, o modelo e o fonemizador).

**As amostras, para escolher a voz** (24 kHz, a saída do Kokoro):

- `.local/assistant-samples/pm_alex-one-sentence.wav`
- `.local/assistant-samples/pm_alex-two-sentences.wav`
- `.local/assistant-samples/pm_alex-persona.wav`
- `.local/assistant-samples/pm_santa-one-sentence.wav`
- `.local/assistant-samples/pm_santa-two-sentences.wav`
- `.local/assistant-samples/pm_santa-persona.wav`

As frases: "O loop da loja está parado esperando por você."; "O build do web-port passou e o pull request está pronto
para o merge. Quer que eu avise o time no canal do deploy?"; "Honestidade em noventa por cento. Os testes falharam, e
não fui eu." As mesmas, reamostradas para 16 kHz, estão em `.local/assistant-samples/16khz/`.

### Tocar a 16 kHz custa pouco

O ajudante toca PCM de 16 kHz. O Kokoro gera a 24 kHz. Reamostrar para 16 kHz:

- leva de 0,6 a 1,1 ms para 3 a 7 s de fala;
- corta a faixa de 8 a 12 kHz, que tem **de 0,6% a 0,9% da energia** da voz. É onde mora o chiado do "s" e do "x". A
  diferença se ouve como uma voz um pouco mais abafada, não como erro;
- o ajudante já toca a 48 kHz por dentro. Aceitar 24 kHz no `playback.sock` guardaria essa faixa sem custo. A
  sugestão: o ajudante aceita a taxa da fala (16 ou 24 kHz). Até lá, 16 kHz funciona.

## A chamada

O fluxo da seção 4.1, sem o modelo treinado. Um arquivo de 589 s (9,8 min) junta 185 falas com pausas de 0,6 a 1,6 s e
um ruído baixo: 96 comandos, 32 frases sem a chamada, 24 chamadas sozinhas ("Ei, Tars.", "Ô, Tars."), 24 chamadas
seguidas de um pedido ("Ô, Tars, manda o agente do web-port rodar os testes.") e 9 "Hey Jarvis" em inglês.

### Detector de base (openWakeWord, modelo pronto `hey_jarvis`)

Ele valida o caminho e mede o custo. Ele não ouve "Ei, Tars".

| | |
|---|---|
| Carga | 0,55 s |
| Processador, rodando direto sobre os 589 s | 16,95 s de CPU: **2,9% de um núcleo** |
| Memória do processo | 182 MB |
| "Hey Jarvis" pegos | 8 de 9 |
| Disparos à toa em 9,8 min | 0 |
| Atraso do fim da frase até a detecção | mediana 27 ms, máximo 59 ms |

### Escuta por transcrição (Silero VAD recorta, whisper small transcreve, a frase é procurada no texto)

| | Com o nome no glossário | Sem glossário |
|---|---|---|
| Chamadas pegas | **36 de 48** | 32 de 48 |
| Chamada seguida de pedido | **23 de 24** | 23 de 24 |
| Chamada sozinha | 13 de 24 | 9 de 24 |
| Aceites indevidos nas 137 falas sem a chamada | **0** | 0 |
| Atraso do fim da frase até a decisão | mediana 0,61 s, máximo 0,63 s | mediana 0,61 s |
| Processador (VAD + whisper, só CPU) | 5,9 s em 589 s: 1,0% de um núcleo | 0,9% |
| Tempo de transcrição somado | 39 s em 589 s: o whisper fica ocupado 6,6% do tempo | 38 s |
| Memória | VAD 139 MB + whisper small 0,87 GB | igual |

- O atraso é a pausa que o VAD espera para fechar a fala (400 ms) mais a transcrição (0,2 s).
- O processador não conta o trabalho do Metal, que roda na GPU. O tempo de transcrição somado diz quanto a GPU trabalha.
- Por voz, com o nome no glossário: as três do Kokoro, Luciana e Reed pegaram 4 de 4; Eddy e Shelley, 3 de 4; Flo,
  Grandma, Grandpa, Rocko e Sandy, 2 de 4. Os erros caem quase todos na chamada sozinha, uma fala de 0,85 s que o
  whisper ouve como "Eita!", "O start", "Pull request" ou nada.

### Conferência por transcrição (depois de uma detecção, transcreve a janela de 2 s antes e 0,3 s depois)

Sem modelo treinado da frase, a detecção é simulada 0,1 s depois do fim de cada chamada sozinha. As janelas negativas
terminam no fim de cada comando e de cada frase sem a chamada.

| | large-v3-turbo | small |
|---|---|---|
| Chamadas aceitas | 14 de 24 | 16 de 24 |
| Aceites indevidos em 128 janelas sem a chamada | 0 | 0 |
| Tempo da conferência (mediana, máximo) | 0,76 s, 1,83 s | 0,21 s, 2,32 s |

- O small aceita tanto quanto o large e custa um quarto do tempo. A conferência pode usar o small.
- As chamadas perdidas são as mesmas da escuta: a fala curta e isolada.

### Como o whisper escreve o nome padrão

O texto dado às vozes foi "Tars". Grafias que apareceram, nos dois modelos:

- **o nome:** Tars, TARS, Tarz, Tarst, Taras, Tarras, Tares, Taurus, Thals, Torres, "stars" (em "O stars"), SARS;
- **colado na interjeição:** OTARS, Otares, Eitares, Eitaras, EITARAS;
- **a interjeição de "ei":** Ei, E, E aí, Em, OK, Hey, ou nenhuma;
- **a interjeição de "ô":** O, Oh, Ou, Ao, Opa, ou nenhuma;
- **perdidas:** "Eita!", "O start", "All starts", "Pull request", "Four stars", "TORTS", "HOTERS", ou texto vazio.
- O Kokoro lê "Ô" como "o circunflexo" e "Ei" como "A". Para gravar as chamadas, o texto foi escrito "Oh, Tars" e
  "Êi, Tars". Ele também diz "Tars" como "Taras".

A tolerância saiu dessas grafias (`voice/src/assistant_voice/phrases.py`). Cada regra pega casos que as outras não
pegam. Contagem sobre as 48 transcrições de chamada:

| Regra | large, com glossário | small, com glossário |
|---|---|---|
| Só igualdade, depois de tirar acento e caixa | 13 | 17 |
| Todas as regras | **41** | **43** |
| Sem as grafias da interjeição | 24 | 40 |
| Sem o nome sozinho no começo | 32 | 29 |
| Sem a interjeição colada no nome | 41 | 41 |
| Sem a vogal inserida no nome | 40 | 42 |

As regras: acento, caixa e pontuação ignorados; `th` vira `t`, `z` vira `s`, letra repetida vira uma; até 1 letra de
diferença num nome de 4 a 7 letras (0 até 3, 2 a partir de 8); vogal inserida depois da primeira vogal ("Taras",
"Taurus"); a interjeição colada no nome ("Eitares"); o nome sozinho no começo da fala; as grafias das interjeições.
Nenhuma frase das 137 sem a chamada foi aceita, entre elas "e tá tudo certo com o deploy", "o tal do loop parou de
novo" e "ei, tá pronto o café?".

**Pôr o nome no glossário ajuda.** Sem ele, o whisper troca o nome por uma palavra conhecida: nos testes automáticos,
com outro nome, "Juno" virou "joão" e "julho". O custo: em fala curta e confusa, o glossário às vezes vira texto
inventado ("Pull request" no lugar de "Ô, Tars").

## Tudo carregado ao mesmo tempo

Kokoro, detector e VAD num processo Python; whisper large e whisper small cada um no seu servidor. Depois de transcrever
5 falas nos dois, gerar uma fala de duas frases e rodar o detector e o VAD sobre 60 s:

| Processo | Pico de memória | Residente depois do exercício |
|---|---|---|
| Python (Kokoro + detector + VAD) | 1,60 GB | 1,28 GB |
| whisper large | 1,96 GB | 1,88 GB |
| whisper small | 0,80 GB | 0,76 GB |
| **Total com o large** | **3,56 GB** | 3,16 GB |
| **Total com o large e o small** | **4,36 GB** | 3,92 GB |

Carga de tudo, com os arquivos no cache do sistema: 10,9 s. A sessão do cérebro (Claude Code) não está na conta.

## O processo de voz, de ponta a ponta

Medido em 28/11/2026, na mesma máquina, com o ajudante de verdade em modo de teste: um WAV no lugar do microfone, a
saída gravada em arquivo, nada no alto-falante. O cliente faz o papel do serviço. O protocolo está em `voice/PROTOCOL.md`;
a medição roda com `voice/scripts/uv.sh run python -m assistant_voice.measurement.bench_voice_process --name <nome>`.
Os tempos usam o relógio do ajudante (`uptimeNs`): o fim da fala é o início da captura mais a posição da fala no WAV.
Três repetições de cada, voz Eddy, nome de teste "Vega".

| Do quê | Até quê | Mediana (mín. a máx.) |
|---|---|---|
| Fim da fala "Ei, Vega, abre o loop da loja." | evento `wake` | 0,66 s (0,64 a 0,73) |
| Fim da mesma fala, **large carregado** | evento `utterance` | **1,44 s** (1,40 a 1,46) |
| Fim da mesma fala, **large descarregado** | evento `utterance` | **2,75 s** (2,02 a 3,70) |
| `ptt.close`, large carregado | evento `utterance` | 0,77 s (0,76 a 0,78) |
| `ptt.close`, large descarregado no `ptt.open` | evento `utterance` | 0,78 s (0,77 a 0,84) |
| Comando `speak` (duas frases) | primeiro áudio no `playback.sock` | **0,31 s** (0,29 a 1,71) |
| Comando `speak` | `play.started` do ajudante | 0,31 s (0,29 a 1,71) |
| Início da fala da pessoa sobre a voz do assistente | evento `speech.overAssistant` | **46 ms** (46 a 47) |

- O `wake` sai depois da pausa que fecha a fala (400 ms) e da transcrição do small. O `utterance` espera mais a
  transcrição do large.
- Com o large descarregado, a fala espera ele voltar: de 0,7 a 2 s com o arquivo no cache do sistema.
- O push-to-talk quase não sente o large descarregado: o `ptt.open` já começa a carregar, e ele fica pronto enquanto a
  pessoa fala.
- O máximo de 1,71 s do `speak` é a primeira fala depois de carregar o Kokoro. As outras ficaram entre 0,29 e 0,32 s.
- Os 46 ms do sinal de fala sobre o assistente incluem um quadro do VAD (32 ms) e a entrega do áudio pelo ajudante.

**Parado, com o large descarregado** (escuta da chamada ligada, 30 s de silêncio com ruído baixo):

| Processo | Processador | Memória (`footprint`) | Residente |
|---|---|---|---|
| Processo de voz (Python: VAD, Kokoro, servidor de controle) | 2,9% de um núcleo | 986 MB | 1.163 MB |
| whisper small (`whisper-server`) | 0,5% de um núcleo | 712 MB | 754 MB |
| **Total** | **3,3% de um núcleo** | **1,7 GB** | 1,9 GB |

- O processador parado é o VAD, que roda em cada quadro de 32 ms. O whisper small só trabalha quando alguém fala.
- O processo fica pronto (small e Kokoro carregados) em 4,7 s.

### O ciclo inteiro, da fala da pessoa ao primeiro som da resposta

A trilha do pipeline mediu, em 28/11/2026, o ciclo com este processo de voz, o ajudante em modo de teste e o runtime do
assistente com um cérebro que responde na hora, sem modelo (`docs/assistente/medicoes-ajudante.md`, "Rodada 3"). Voz
Eddy, nome de teste "Vega", 10 vezes cada caminho. Lado a lado com o que este documento mede sozinho:

| Trecho | Pelo nome ("Ei, Vega, abre o loop da loja.") | Pelo botão de falar |
|---|---|---|
| Até o pedido transcrito (este processo, acima) | 1,44 s com o large carregado | 0,77 s depois de soltar a tecla |
| Até o pedido transcrito (pipeline) | mediana 1,53 s (1,41 a 2,94) | mediana 0,78 s (0,76 a 1,50) |
| Do pedido transcrito ao primeiro som da resposta (pipeline) | mediana 0,28 s (0,24 a 0,36) | mediana 0,25 s (0,19 a 0,34) |
| Do `speak` ao primeiro áudio (este processo, acima) | 0,31 s | 0,31 s |
| **Ciclo inteiro, do fim da fala ao primeiro som (pipeline)** | **mediana 1,83 s** (1,68 a 3,27) | **mediana 1,04 s** (0,95 a 1,74) |

- O máximo de cada série é a primeira vez, quando o large carrega sob demanda.
- Com o cérebro de verdade, soma-se o tempo até a primeira palavra dele: 1,1 s com Sonnet (plano, seção 13.1).

### Quando o processo morre

Cada `whisper-server` roda sob um vigia (`/bin/sh`) que lê um cano aberto pelo processo de voz. Se o processo morre,
mesmo por SIGKILL, o cano fecha e o vigia derruba o servidor. Medido em 28/11/2026, com o small e o large carregados:
depois do SIGKILL no processo de voz, os 4 processos filhos (2 vigias e 2 servidores) somem em 23 a 26 ms, em 3 de 3
vezes. Sem o vigia, os dois servidores ficaram órfãos, o large segurando cerca de 1,6 GB; o teste
`test_voice_process_children.py` reprovou assim e passa com ele. O `voice.hello` lista os pids dos filhos.

## Inglês no meio do português (seção 4.3 do plano)

Medido em 28/11/2026, na mesma máquina. **As vozes são sintéticas, e a voz do dono decide.** As vozes em português do
macOS e do Kokoro leem inglês pelas regras do português ("release" sai "reliase", "Heliase"), e cada uma de um jeito.
Isso mede o caminho, não o acerto real com a fala do dono.

**O conjunto.** 42 frases do tipo que o dono diz, com 81 termos em inglês ("roda o workflow-loop na ABC-123", "faz o
deploy da release", "abre o pull request e pede review", "manda o standup"), e 40 frases sem termo nenhum. Quatro vozes
(Eddy, Flo, `pm_alex`, `pm_santa`): 324 termos ditos. O vocabulário tem 68 termos: 17 skills, 2 projetos, 2 títulos de
sessão e os 47 termos fixos de `voice/src/assistant_voice/data/development_terms.txt`. Um termo conta como certo quando
sai na forma canônica (`workflow-loop`, `pull request`), sem contar maiúscula. O código: `measurement/bench_english.py`.

**Os termos fixos.** A lista pedida (merge, deploy, pull request, branch, commit, rebase, review, release, loop, staging,
hotfix, standup, rollback, build, pipeline, worktree) mais as palavras em inglês que aparecem nos documentos deste
repositório e no `CLAUDE.md` do web-port (skill, token, script, hook, card, board, prompt, gate, lint, cache, main,
develop, tag, webhook, issue, fix, timeout, smoke, schema, payload, mock, changelog, reviewer, frontend, backend,
feature, bug, ticket, pull, push, log). Ficaram de fora as que o dono fala em português ("teste", "agente").

### Ao ouvir: termos certos de 324

| Etapa | whisper large | whisper small |
|---|---|---|
| Sem glossário | 97 (30%) | 69 (21%) |
| Com o vocabulário no prompt | 167 (52%) | 154 (48%) |
| Vocabulário + correção | **211 (65%)** | **197 (61%)** |
| Correções erradas, nas frases com termo | 0 | 2 |
| Correções nas 40 frases sem termo (160 falas) | **0** | **0** |

Por voz, large com vocabulário e correção: Eddy 51 de 81, Flo 35, `pm_alex` 65, `pm_santa` 60.

**Cada regra da correção, sozinha, sobre o large com vocabulário** (167 sem correção):

| Regra | Termos certos | Correções erradas | Ficou? |
|---|---|---|---|
| Mesmo termo com outra separação ("work flow loop", "Workflow Loop", "web port", "front-end") | 184 (+17) | 0 | sim |
| Som parecido ("reliase", "standupi", "pool request"): até 1 letra de diferença a cada 4, depois de normalizar o som | 193 (+26) | 0 | sim |
| Confusão medida com contexto ("lobby" ou "lope" vira `loop` só depois de "roda", "pausa", "retoma", "abre"…) | 168 (+1) | 0 | sim, por um termo e nenhum erro |
| As três juntas | 211 (+44) | 0 | |

O som parecido nasceu errando, e cada trava saiu de uma medição (sempre junto com a regra da separação, sem o alias):

| Versão do som parecido | large | erradas | small | erradas |
|---|---|---|---|---|
| Só som igual | 190 | 4 ("comitê" virava `commit`) | 186 | 5 |
| Até 1 letra a cada 4, sem trava | 214 | 9 | 199 | 17 |
| + nunca troca um termo por outro ("review" virava `reviewer`) | 219 | 4 | 205 | 11 |
| + nunca corrige palavra com acento do português | 218 | 0 | 204 | 6 |
| + nunca junta uma palavra a mais ("Build a" virava `build`, "Web-port de" virava `web-port`) | **210** | **0** | **196** | **2** |
| A mesma, com 1 letra a cada 5 | 207 | 0 | 196 | 2 |
| A mesma, com 1 letra a cada 6 | 199 | 0 | 188 | 2 |

- A última trava custa 8 termos no large e tira 4 correções erradas do small. Ficou, porque a correção tem de ser
  conservadora.
- Os limites mais justos (1 letra a cada 5 ou 6) pegam menos termos e não erram menos: ficou 1 a cada 4.
- Joguei fora o alias "lupe" para `loop`: nenhuma transcrição o mostrou.
- As regras foram ajustadas sobre este mesmo conjunto, sem um conjunto separado para conferir. O número é otimista
  também por isso: a medição com a voz do dono é a que vale.

**O idioma.** Com `pt` fixo, o large acertou 167 termos; com o idioma automático, 170. Mas o automático trocou frases
inteiras para árabe, russo e japonês, e o erro nas frases sem termo subiu de 5,5% para 6,9%. **Fica `pt` fixo.**

### O tamanho do prompt

Large, 42 frases com termo e 20 sem, vozes Eddy e `pm_alex` (162 termos ditos). O prompt cresce com termos que não
estão nas frases:

| Termos no prompt | Caracteres | Termos certos | Com correção | Erro nas frases sem termo |
|---|---|---|---|---|
| 0 | 0 | 54 | 93 | 2,6% |
| 20 | 315 | 85 | 108 | 2,2% |
| 40 | 496 | 89 | 112 | 2,6% |
| 66 | 687 | **93** | **118** | 2,6% |
| 100 | 978 | 77 | 109 | 2,9% |
| 150 | 1.503 | 60 | 103 | 2,9% |

- Até uns 700 caracteres, cada termo a mais ajuda. Passando disso, piora: o whisper guarda só o fim de um prompt longo,
  e o começo, onde estão os termos do projeto em foco, cai fora.
- **O prompt para em 700 caracteres** (`VOCABULARY_PROMPT_BUDGET`), cerca de 66 termos. A ordem: as palavras do pedido
  (no push-to-talk), o nome do assistente, o glossário livre, o projeto em foco e os outros projetos, as skills na ordem
  que o serviço manda, os títulos de sessão e os termos fixos.

### Ao falar: o termo em inglês com som de inglês

O Kokoro lê a frase pelo fonemizador do português. Para cada termo do vocabulário, a fala usa os fonemas do inglês, do
dicionário americano que vem com o próprio Kokoro (`misaki`, `us_gold` e `us_silver`), dentro da frase em português. A
frase passa inteira pelo fonemizador com uma palavra no lugar de cada termo, para o português não perder o contexto (o
"o" antes de um termo virava "ó"). Palavra que falta no dicionário vira composta ("worktree" = "work" + "tree") ou
plural; se nem assim, o termo sai lido em português, como antes. Dos 66 termos falados do vocabulário, todos têm
fonemas em inglês.

A fala da `pm_alex` transcrita de volta pelo large (81 termos ditos):

| Como a voz diz o termo | Sem glossário | Com vocabulário | Com vocabulário + correção |
|---|---|---|---|
| Em português (antes) | 30 | 47 | 65 |
| Em inglês (depois) | **58** | **67** | **75** |

O texto falável vale nos dois casos: `workflow-loop` vira "workflow loop", `ABC-123` vira "á bê cê cento e vinte e três",
`PR #480` vira "pê erre quatrocentos e oitenta", `v1.0.0-rc.21` vira "versão um ponto zero ponto zero, erre cê vinte e
um", `14:30` vira "catorze e trinta". A legenda mantém o original. "Ô" e "Ei" agora saem certos ("Oh", "Êi").

**As amostras, para ouvir** (`pm_alex`, 24 kHz; "antes" lê o termo em português, "depois" em inglês; as frases estão em
`frases.txt` na mesma pasta):

- `.local/assistant-samples/english-terms/1-antes.wav` e `1-depois.wav`: "Roda o
  workflow-loop na ABC-123."
- `.local/assistant-samples/english-terms/2-antes.wav` e `2-depois.wav`: "Faz o
  deploy da release v1.0.0-rc.21 hoje às 14:30."
- `.local/assistant-samples/english-terms/3-antes.wav` e `3-depois.wav`: "Abre o
  pull request e pede review."
- `.local/assistant-samples/english-terms/4-antes.wav` e `4-depois.wav`: "Manda o
  standup e depois faz o rollback do hotfix."

## A chamada sozinha não vira pedido

Na primeira conversa de verdade (28/11/2026, `sessao-2026-11-28T22-53-02-001Z.jsonl`), o dono disse só a chamada para
pedir atenção, e três vezes em dois minutos o que chegou ao cérebro como pedido foi "E aí?" ou "E aí": o whisper escreveu
"E aí" para "Ei", e o nome se perdeu ou ficou de fora. O cérebro respondeu com a situação dos projetos.

**A regra.** O pedido é o que vem depois da chamada. A chamada sai do começo de toda transcrição, em qualquer caminho
(chamada, continuação da conversa, botão de falar), com as grafias toleradas e depois de interjeições soltas ("hum",
"ou"). Se não sobra nada, ou só interjeições, não há pedido: a chamada sozinha é um `wake` e nada mais. As grafias vêm do
registro ("E aí") e das medições da rodada 1 ("Ei", "E", "E aí", "Em", "OK", "Hey", "Ô", "O", "Oh", "Ou", "Ao", "Opa",
"Eita").

**A interjeição sem o nome.** Uma fala que é só interjeição ("E aí?", "Oi", "Hum", "Eita!") também cai, mesmo sem o nome.
Palavras que podem ser resposta ("tá", "ok", "sim", "não", "isso", "pode", "vai", "manda", "é") nunca caem. Os números:

| Conjunto | Falas | Caem | Mudam |
|---|---|---|---|
| Frases de referência dos pedidos (comandos, ditado, inglês no meio, frases comuns, respostas) | 128 | **0** | 0 |
| Transcrições de pedidos de verdade, com erro, das medições anteriores | 371 | **0** | 0 |
| Chamada seguida de pedido, transcrita pelos dois whispers | 48 | **0** | só a chamada sai |
| Falas da pessoa no registro da primeira conversa | 6 | **3** ("E aí?", "E aí", "E aí") | 0 |
| Chamada dita sozinha, transcrita (vozes sintéticas) | 144 | 96 | |

- Das 144 chamadas sozinhas, a regra antiga, dentro de uma conversa, deixava passar 59 como pedido; a nova deixa 48.
  As 48 que sobram são o whisper ouvindo outra coisa ("O que é isso?", "Ei, Torres.", "Pull request."): não há como
  saber que não são pedidos sem arriscar os de verdade.
- "E aí, tudo certo?" passa: tem palavras além da interjeição.
- "E" sozinho fica, porque "é" é uma resposta. O whisper escreveu "E..." para a chamada 3 vezes.

**A configuração recusada.** O serviço mandou as frases com o nome escrito dentro (`'ei TARS'`), o `configure` recusou e
nada avisou. Agora a recusa também sai como evento `error` (`configure.refused`, com o campo). O contrato: as frases são
modelos com `{nome}`, e o nome vai à parte, em `name`.

## Teclado e texto inventado

Na segunda conversa de verdade (29/11/2026, `sessao-2026-11-29T00-38-06-877Z.jsonl`), às 00:43:47, com a conversa
aberta, chegou ao cérebro como fala da pessoa `"Fortem, hvað er það?"` repetido 14 vezes (321 caracteres). A pessoa não
falava: digitava no teclado do MacBook, com o microfone embutido ao lado das teclas.

**O que foi.** O whisper inventou texto sobre o som das teclas. As provas:
- no registro, entre o fim da fala do assistente (00:43:16) e a entrega (00:43:47), o microfone ficou em média em
  0,0001 (pico de 0,002 a 0,009 em batidas soltas), contra 0,0026 de média e 0,05 de pico quando a pessoa fala;
- a frase repetida é a assinatura conhecida do whisper inventando sobre ruído, e ele a escreveu em islandês com o idioma
  fixo em português;
- a conversa aberta usa um `tap`, e até esta rodada o `tap` mandava ao whisper tudo desde a abertura: uns 30 s de
  digitação. Medido aqui com teclado sintético, o whisper large escreve alguma coisa em **141 de 141** trechos de 20 s de
  ruído: "E aí" (37), "ENDE"/"END" (51), "So," (12), "*music*" e parecidos (16), "Se inscreva no canal e ative o sininho
  para receber notificações" (1). O "E aí" da primeira conversa pode ter sido a mesma coisa.

**O detector de fala.** O Silero não abriu com cliques curtos de teclado em nenhum nível (até 0,05). Abriu com batidas
graves (150 a 250 ms, 80 a 1.200 Hz) em níveis baixos, como a mesa ou a tecla de espaço: 22 aberturas em 96 trechos de
20 s. Medido sobre 573 falas de pedido e 48 respostas curtas ("sim", "não", "pode", "isso", "manda", "vai", "tá", "ok",
em 6 vozes):

| Ajuste | Aberturas no ruído | Pedidos perdidos | Respostas curtas perdidas |
|---|---|---|---|
| Antes (limiar 0,5, fala mínima de 200 ms) | 22 | 0 | 0 |
| Limiar 0,7 | 16 | 0 | 0 |
| Fala mínima de 300 ms | 5 | 0 | 1 |
| Fala mínima de 400 ms | 0 | 0 | 7 |
| **Pelo menos 6 quadros com voz e 4 seguidos** | **0** | **0** | **0** |

No ruído, as aberturas tinham de 1 a 5 quadros com voz e no máximo 3 seguidos. Na fala, a resposta mais curta tinha 7 e
5. O corte fica um quadro abaixo da fala mais curta. O `tap` agora manda ao whisper só a fala, e um botão de falar sem
voz cai antes do whisper (`littleVoice`).

**A segunda rede, depois do whisper** (cada regra testada sozinha sobre o caso do registro):

| Regra | Caso do registro | Pedidos de verdade que caem (621 deste corpus, 371 de rodadas anteriores, 18 do registro) | Ruído que cai |
|---|---|---|---|
| Laço: o mesmo trecho 3 vezes seguidas, com 6 palavras ou mais, ou compressão acima de 2,4 | cai (14 repetições, compressão 9,6) | 0 (compressão máxima de 1,6) | |
| Idioma: 40% ou mais das palavras com letras fora do português e do inglês | cai (50%) | 0 (máximo de 29%, num pedido mal transcrito) | |
| Só anotação ou texto medido sobre ruído puro ("*music*", "ENDE", "So,") | | 0 | os 80 trechos que ainda viravam pedido |

**O que o whisper informa** (`verbose_json` do servidor): `avg_logprob` e `no_speech_prob` por trecho, e a detecção de
idioma. Nenhum serve:
- `no_speech_prob` volta sempre 0 neste servidor;
- `avg_logprob` se mistura: pedidos de -0,99 a -0,01; ruído de -0,87 a 0;
- o idioma detectado erra a fala curta ("Sim." como indonésio, "Isso." como chinês: 30 das 621 falas fora de português
  e inglês) e chama o ruído de inglês. Com probabilidade de 0,9 ou mais, não derruba nenhuma fala de verdade, mas também
  nenhum ruído. E pedir a detecção dobra o tempo do large (0,78 s para 1,54 s). Ficou de fora; a regra de idioma usa as
  letras do texto.

## Som de outro programa

Medido em 28/11/2026 com os alto-falantes e o microfone do próprio MacBook, a unidade de voz ligada e o volume de saída
em 100. Medição feita pela coordenação, com os dispositivos de verdade.

- A voz `say` do macOS (outro processo) disse "Ei, társ.", depois "Que horas são agora?", depois "Ei, társ, abre o
  navegador para mim, por favor.". Não saiu nenhum `wake` nem pedido, e o estado nunca saiu de dormindo.
- A entrada chegou a picos de 0,013 a 0,032 em dois segundos, com média de no máximo 0,003. Uma voz de verdade, nas mesmas
  sessões, tem média de 0,0026 e picos de 0,05; o silêncio tem média de 0,0002. Com o volume em 38, as mesmas frases não
  subiram acima do silêncio.
- Na segunda conversa de verdade, uma live do YouTube tocou alto pelos mesmos alto-falantes por cerca de um minuto e meio
  com a conversa aberta (00:44:50 a 00:46:21 em `sessao-2026-11-29T00-38-06-877Z.jsonl`), e nada dela chegou como fala
  da pessoa.

**O que isso responde.** A unidade de voz tira também o som de outro programa do próprio Mac, o bastante para ele não
acordar o assistente nem abrir o detector de fala. Ela não cobre o som de fora do Mac (uma televisão, um telefone, outra
pessoa): isso fica com o verificador da voz do dono.

## O nome dito como palavra

O dono ouviu "ei T.A.R.S", o nome soletrado. Conferido nos fonemas que o Kokoro produz, em 28/11/2026: o nome padrão já
saía como palavra ("tˈaɾəs", sozinho e na frase "Diga ei TARS e o seu pedido."). Quem soletrou foi a voz `say` do macOS,
lendo o nome em maiúsculas. Mas um nome curto em maiúsculas saía soletrado pelo próprio assistente: "EVA" virava "é vê
á", e "HAL" virava "agá á ele" no meio da frase.

**A regra agora:** o nome configurado é sempre dito como palavra, em qualquer frase e com qualquer caixa. Um nome só de
letras maiúsculas é lido como palavra ("EVA" vira "Eva", "ˈɛvæ"); um nome com hífen ou com número fica como está
("Ana-Lu", "R2D2" dito "érre dois dê dois"). A chamada lida em voz alta sai como a pessoa diz: "êi" e "oh", com o nome
como palavra. As amostras, `pm_alex`:

- `.local/assistant-samples/name/sozinho.wav`: o nome sozinho;
- `.local/assistant-samples/name/na-frase.wav`: "TARS está ouvindo. Diga ei
  TARS e o seu pedido."

## Quanto silêncio fecha uma fala

Na terceira conversa de verdade (29/11/2026, `sessao-2026-11-29T10-32-07-668Z.jsonl`), o dono disse: "tem que dar um
pouco mais de tempo sem eu falar antes de começar a pensar; senão eu paro um pouco para pensar no meio da frase e ele
já vai". O detector fechava a fala depois de 400 ms de silêncio.

**O que o registro mostra** (ele tem só eventos, sem áudio, então não dá para medir as pausas dele em milissegundos):
duas das 17 falas chegaram cortadas no meio. "Pô, eu quero que tu abra o YouTube pra mim e procura aí" (o assistente
respondeu que a frase parou no "procura aí"), e "Tá, mas dado o histórico do Bitcoin aí e que ele já teve a sua alta bem
além disso," seguida, 31 s depois, de "O resto da pergunta é…".

**As pausas dentro de um pedido, no corpus** (155 pedidos com voz sintética: comandos, ditados de 2 a 3 frases, falas de
3 a 22 s). A maior pausa dentro de um pedido: comandos 128 ms; chamada com pedido 192 ms; ditados 448 ms, entre as
frases. Com 400 ms, 5 dos 32 ditados se partiriam; com 600 ms ou mais, nenhum. A voz sintética não para para pensar:
esses números são o piso.

**O que a literatura diz** (conferido em 29/11/2026):
- Heldner e Edlund, "Pauses, gaps and overlaps in conversations", *Journal of Phonetics* 38 (2010), em três corpora de
  conversa: um limiar de silêncio de 500 ms, comum em detectores de fim de fala, pega 56% a 60% das pausas dentro da
  fala de uma pessoa (que não são fim de turno); com 1.000 ms, ainda pega 28% a 31%. A troca de turno mais comum tem
  uma folga de uns 200 ms. [PDF](https://staff.fnwi.uva.nl/r.fernandezrovira/teaching/cosp/cosp2016/docs/HeldnerEdlund2010.pdf)
- OpenAI Realtime: `silence_duration_ms` padrão de 500 ms no modo por silêncio, e um modo por conteúdo
  (`semantic_vad`). [Guia](https://developers.openai.com/api/docs/guides/realtime-vad)
- LiveKit Agents: espera mínima de 0,5 s e máxima de 3 s (6 s nas versões antigas), com um modelo que decide pelo
  conteúdo entre as duas. [Ajuste de turnos](https://docs.livekit.io/agents/logic/turns/tuning/)
- Pipecat: `stop_secs` de 0,2 s quando há um detector de turno por conteúdo, e 0,8 s nos exemplos sem ele.
  [Silero no Pipecat](https://docs.pipecat.ai/api-reference/server/utilities/audio/silero-vad-analyzer)

**A escolha: 1.000 ms na conversa, ajustável de 400 a 3.000 ms.** Os produtos ficam em 0,5 s porque contam com um
modelo que lê o conteúdo; sem ele, 0,8 s é o exemplo. A literatura diz que 500 ms corta mais da metade das pausas de
quem pensa no meio da frase, e 1.000 ms corta perto de 30%: metade do erro, pelo preço de 0,6 s a mais. Passar de 1 s
cobra mais latência em toda resposta e ganha pouco. O resto fica para a outra metade, que a trilha da cara está
construindo: quando ele volta a falar enquanto o assistente ainda pensa, as duas partes viram um pedido só.

**O custo, medido com o ajudante em modo de teste** (voz Eddy, "Abre o loop da loja e me diz se o build passou.", 3
vezes cada, whisper large carregado), do fim da fala até o `utterance`:

| Silêncio que fecha | Mediana | Faixa |
|---|---|---|
| 400 ms (antes) | 1,43 s | 1,28 a 1,98 s |
| **1.000 ms (agora)** | **1,91 s** | 1,89 a 1,92 s |
| 400 ms pedido pelo próprio toque (resposta a uma autorização) | 1,27 s | 1,25 a 1,27 s |

**O que continua rápido:**
- **a chamada** ("ei, nome"): a escuta da chamada fecha em 400 ms;
- **mandar parar e interromper:** a fala que começa por cima da voz do assistente fecha em 400 ms, e o sinal de fala
  sobre o assistente continua saindo em uns 46 ms, antes de qualquer fechamento;
- **a resposta a uma autorização** ("pode", "não"): o toque aceita o próprio `endOfSpeechMs`. A proposta para a trilha do
  pipeline: quando o runtime espera um sim ou um não, abrir o toque da continuação com `endOfSpeechMs: 400`.

**O ajuste.** `endOfSpeechMs` entrou nos ajustes do assistente (`packages/protocol`), livre no portão nos dois sentidos
(`packages/assistant-gate/src/settings.ts`), e chega ao processo de voz pelo `configure` (o pipeline o repassa). "Espera
mais antes de responder" muda esse número.

## O que isso diz ao plano

- **O large cabe nesta máquina,** com folga de processador: 0,8 a 1,1 s por fala. Com o Kokoro, o detector e o small,
  o assistente pede uns 4,4 GB. Num Mac de 18 GB com 4,1 GB de swap já em uso (seção 4.2), isso pesa quando um portão
  roda junto. A saída que o plano já previa: descarregar o large quando ninguém fala (ele volta em 0,7 s com o arquivo
  no cache) e usar o small na escuta e na conferência.
- **O primeiro áudio do Kokoro serve para conversa:** 0,35 a 0,45 s depois que o texto chega. O gargalo é o cérebro, não
  a voz.
- **A escuta por transcrição já funciona para a chamada seguida de pedido** (23 de 24), com 0 aceite indevido em 137
  falas e 1% de um núcleo. A chamada sozinha e curta é o ponto fraco (13 de 24).
- **O modelo treinado da frase vale o esforço** pelo atraso (27 ms contra 0,61 s) e pela chamada sozinha. O custo dele é
  pequeno: 2,9% de um núcleo e 182 MB.
- **O processo de voz parado pesa 1,7 GB e 3,3% de um núcleo,** com o large descarregado. Um pedido chega ao serviço
  1,4 s depois que a pessoa para de falar, com o large carregado, e 2,8 s com ele descarregado. O push-to-talk chega em
  0,8 s nos dois casos.
- **Inglês no meio do português:** com o vocabulário no prompt e a correção, o large acerta 65% dos termos ditos por
  vozes sintéticas que leem inglês em português, contra 30% sem nada, e não corrige nenhuma palavra comum. Falando, o
  termo com som de inglês sobrevive à transcrição em 58 de 81 casos, contra 30.
- **O ditado das sessões** pode usar o large com um glossário de termos de código: 13% de erro com voz sintética, 0,9 s
  por pedido.

## Pesquisa: treinar o modelo da frase e o verificador (não executado)

Fontes conferidas em 28/11/2026. Nada aqui foi baixado nem rodado.

### O que o treino oficial pede

O caminho oficial é o notebook `automatic_model_training.ipynb` do openWakeWord. Ele roda o `train.py` em três passos:
gera as falas (`--generate_clips`), aumenta as falas com ruído e eco (`--augment_clips`) e treina (`--train_model`).

| Peça | De onde vem | Tamanho |
|---|---|---|
| Falas sintéticas da frase | `piper-sample-generator`, com o modelo `en_US-libritts_r-medium.pt` (só inglês) | 204 MB o modelo |
| Negativos pré-calculados (2.000 h do ACAV100M) | `davidscripka/openwakeword_features`, arquivo `openwakeword_features_ACAV100M_2000_hrs_16bit.npy` | **17,3 GB** |
| Validação de disparo à toa (11 h) | o mesmo conjunto, `validation_set_features.npy` | 185 MB |
| Eco de salas (MIT) | `davidscripka/MIT_environmental_impulse_responses` | 32 MB |
| Ruído de fundo | um pedaço do AudioSet (`bal_train09.tar`) e 1 h do Free Music Archive | não confirmado (o AudioSet não respondeu à consulta de tamanho) |
| Modelos de base | `melspectrogram.onnx` e `embedding_model.onnx` da v0.5.1 | já baixados nesta fase |

- O notebook usa `n_samples = 1000`, `n_samples_val = 1000` e `steps = 10000`. O texto do próprio notebook fala em 5.000
  exemplos: há uma divergência entre o texto e o código.
- A geração das falas leva "~10 minutos" numa T4 do Colab, segundo o notebook. O README promete um modelo básico "em
  menos de uma hora" no Colab.
- O notebook diz que o treino automático "só é suportado no Linux", por causa do Piper. Ele não fala em CUDA no treino
  em si: o modelo da frase é uma rede pequena sobre os embeddings, e o grosso do trabalho é gerar e aumentar as falas.

### Roda neste Mac?

- **Não há medição publicada do treino oficial no Apple silicon.** O que existe é relato de terceiros:
  - o modelo `hey-claude` diz ter treinado um modelo do openWakeWord num MacBook Air M2, **só com CPU, em cerca de 8
    minutos**, com 2.000 positivos, 7.600 negativos e 50.000 passos, e "cerca de uma hora de ponta a ponta". O
    repositório ligado a ele mudou depois para outra técnica, e o passo a passo do Mac não está mais lá;
  - o `openwakeword-train` (25/09/2026) treina localmente "em numpy", com falas do edge-tts. O edge-tts é um serviço da
    Microsoft na rede, o que foge da regra de rodar tudo na máquina.
- A leitura: o treino em si cabe neste Mac (é pequeno). O que trava é a pilha do notebook, feita para Linux (Piper com
  `piper-phonemize`, TensorFlow para o `.tflite`). Sem o `.tflite`, o `.onnx` basta, porque aqui rodamos com
  `onnxruntime`.
- **(a provar)** O tempo real neste M3 Pro. A estimativa, pelos relatos: de 10 a 30 minutos para gerar 2.000 falas com
  Kokoro (medido aqui: o Kokoro gera fala 9 vezes mais rápido que o tempo real na CPU), menos de 15 minutos de treino,
  e algumas rodadas de ajuste por frase.

### Vozes em português para as falas sintéticas

- **Kokoro:** já está aqui, com três vozes em português (`pm_alex`, `pm_santa`, `pf_dora`). Para variar mais, o Kokoro
  aceita misturar vozes (a média de dois pacotes de voz) e mudar a velocidade. Achado desta fase: o fonemizador do
  Kokoro lê "Ô" como "o circunflexo" e "Ei" como "A". O texto da frase precisa ser escrito para a fala (`Oh`, `Êi`).
  Ele também diz "Tars" como "Taras" (insere uma vogal).
- **Piper:** tem vozes do português do Brasil (`pt_BR-faber-medium`, `pt_BR-cadu-medium`, `pt_BR-jeff-medium`,
  `pt_BR-edresson-low`), cerca de 63 MB cada, no repositório `rhasspy/piper-voices`. O `piper-sample-generator` aceita
  essas vozes `.onnx`. Só o gerador especial, que mistura falantes, é exclusivo do inglês.
- Poucas vozes dão pouca variedade. O modelo `hey-claude` usou cerca de 1.030 falantes. Com 3 vozes do Kokoro e 4 do
  Piper, a variedade vem de misturar vozes, mudar a velocidade e do aumento com ruído e eco.

### O verificador da sua voz

- É uma regressão logística sobre os mesmos embeddings do openWakeWord, treinada por
  `openwakeword.train_custom_verifier(positive_reference_clips, negative_reference_clips, output_path, model_name)`.
- **Gravações:** no mínimo 3 da pessoa dizendo a frase, no ambiente real, e no mínimo uns 10 segundos de fala da
  pessoa sem a frase. Opcional: uns 5 segundos de ruído do ambiente e disparos à toa já coletados, que a documentação
  chama de uma das formas mais eficazes de cortar disparo à toa.
- **Limites ditos pela própria documentação:** ele não é verificação de locutor de verdade; vale para o ambiente onde
  se gravou; e precisa de gravações de cada pessoa. O treino leva segundos: é uma regressão logística.
- O verificador só roda quando o modelo da frase passa de `custom_verifier_threshold`. Ou seja, ele depende de um modelo
  da frase treinado.

### Recomendação

1. **Começar pela escuta por transcrição**, que já existe e não pede treino (ver os números acima). Ela vale para
   qualquer frase, na hora.
2. **Treinar o modelo da frase aqui, no Mac, sem o notebook:** gerar as falas com o Kokoro (que já está aqui) e com as
   quatro vozes do Piper, aumentar com o eco do MIT e com ruído, e treinar com o código de treino do openWakeWord
   (`openwakeword.train`) em PyTorch na CPU, exportando `.onnx`. Sem TensorFlow.
3. **O verificador vem depois do modelo da frase,** com as gravações do dono: 3 a 10 frases e 10 a 30 segundos de fala
   sem a frase.
4. **A medição de verdade usa as gravações do dono,** como diz a seção 12 do plano.

### O que teria de ser baixado

| Item | Fonte | Tamanho |
|---|---|---|
| Negativos pré-calculados (ACAV100M, 2.000 h) | `huggingface.co/datasets/davidscripka/openwakeword_features` | 17,28 GB |
| Validação de disparo à toa | o mesmo conjunto, `validation_set_features.npy` | 184,8 MB |
| Eco de salas do MIT | `huggingface.co/datasets/davidscripka/MIT_environmental_impulse_responses` | 31,9 MB |
| Ruído de fundo (FMA, 1 h) | `huggingface.co/datasets/rudraml/fma`, configuração `small` | cerca de 0,5 GB para 1 h (estimado, não conferido) |
| Vozes do Piper em português (4) | `huggingface.co/rhasspy/piper-voices`, `pt/pt_BR/*` | 63 MB cada, 253 MB no total |
| `piper-sample-generator` | `github.com/rhasspy/piper-sample-generator` | pequeno |
| Pacotes de treino do openWakeWord (`openwakeword[full]` sem TensorFlow: `torchaudio`, `torchmetrics`, `audiomentations`, `speechbrain`...) | PyPI | algumas centenas de MB (estimado) |

O peso está nos negativos: 17,3 GB. Uma saída para economizar é usar só uma fatia dele (o `hey-claude` usou 27,8%),
mas o arquivo é um só `.npy` e precisa ser baixado inteiro antes de recortar.

**Quanto tempo (estimado, a provar):** meio dia para montar e rodar a primeira frase, contando o download de 17 GB
(uns 35 minutos na velocidade medida aqui, cerca de 8 MB/s), e de 1 a 2 horas por frase nas rodadas seguintes.

### Fontes

- [Notebook de treino automático do openWakeWord](https://github.com/dscripka/openWakeWord/blob/main/notebooks/automatic_model_training.ipynb)
- [Verificador por pessoa](https://github.com/dscripka/openWakeWord/blob/main/docs/custom_verifier_models.md)
- [piper-sample-generator](https://github.com/rhasspy/piper-sample-generator)
- [Vozes do Piper](https://huggingface.co/rhasspy/piper-voices)
- [Modelo hey-claude (treino no M2, só CPU)](https://huggingface.co/gdiamos/hey-claude)
- [openwakeword-train, fórum do Home Assistant](https://community.home-assistant.io/t/tool-openwakeword-train-train-your-own-wake-words-locally-tts-examples-real-mic-negatives-onnx-tflite-export/1026289)
- Tamanhos dos arquivos: API do Hugging Face (`paths-info`) e do GitHub, consultadas em 28/11/2026.

## English voices (round 9)

All voices come from Kokoro-82M (Apache-2.0), revision `f3ff3571`, the engine already in use. The catalog in
`voice/src/assistant_voice/models.py` lists every American, British and Brazilian voice with its size and sha256;
`voice/src/assistant_voice/voices.py` adds label, language, accent, gender and the model card grade. Setup still
downloads only the three Portuguese voices. Any other voice is installed on request, with
`python -m assistant_voice.setup --voice <id>` or the `voice.install` command, and is checked by size and sha256.

- **Language follows the voice.** The first letter of the id picks it: `a` American English, `b` British English,
  `p` Brazilian Portuguese. Hearing stays Portuguese.
- **English phonemes.** `english_g2p.py` reads the misaki gold and silver lexicons (American or British) and asks
  espeak only for words missing from them. It does not use the misaki English pipeline, because that one downloads a
  spaCy model on first use.
- **Speakable English.** The same rules as Portuguese, in English words: numbers, times (`fourteen thirty`,
  `nine oh five`), percent, versions, tickets, URLs (`dot`, `port`), paths (`slash`), spelled acronyms. Product and
  project names stay as written.
- **Portuguese inside English.** A word with a Portuguese accent mark, the capitalised words after it (`São Paulo`)
  and the session titles are spoken with Portuguese phonemes.
- **Prosody.** Kokoro exposes speed and voice blending (the average of two voice tensors). There is no pitch, energy
  or pause control. Calm delivery comes from the voice choice and a speed of 0.85 to 0.95.
- **Not measured yet.** The English voice files could not be downloaded on this machine: the TLS certificate check
  failed (a self-signed certificate in the chain, likely a VPN). Checks stayed on. Samples exist only for the
  Portuguese voices; `python -m assistant_voice.measurement.voice_samples --out <folder>` renders the rest once the
  voices are installed.
