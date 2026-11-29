# Medições do ajudante nativo

Fase T0 do `docs/plano-assistente.md`, a parte do ajudante. O protocolo está em `native/helper/PROTOCOL.md`, e a
identidade na [ADR-0036](../decisions/adr-0036-ajudante-nativo.md).

- **Data:** 28/11/2026, em duas rodadas.
- **Máquina:** Apple M3 Pro, 18 GB de memória, macOS 27.2.1 (26B131), Swift 6.3.3 das ferramentas de linha de comando,
  sem o Xcode.
- **Código medido:** a primeira rodada em `bf37545`; a segunda depois de `d438f58`, que troca a reprodução por uma fonte
  própria do `AVAudioEngine`, aceita 24 kHz e marca a linha do tempo de cada fala.
- **Nenhuma medição usou o microfone nem os alto-falantes.** A entrada é um WAV, e a saída é renderizada fora do
  dispositivo (o modo offline do `AVAudioEngine`). O que pede o som de verdade está na última seção.

## Medido

| Medição | Número | Rodada | Como |
|---|---|---|---|
| Build limpo (release) | **67 s** de relógio (51 s de CPU) | 1 | `rm -rf .build build` e `time pnpm helper:build` |
| Build sem mudança | **1,2 s** | 1 | o mesmo comando de novo |
| Tamanho do app | **700 KB** (o binário tem 692 KB) | 1 | `du -sk "build/Crowd Control.app"` |
| Memória do ajudante parado | **9,8 MB** de footprint; RSS de 52 MB | 1 | aberto pelo `launch.sh`, em modo de uso, 30 s parado; `footprint -p` e `ps -o rss`. O RSS conta as páginas das bibliotecas do sistema, divididas com outros processos |
| Processador do ajudante parado | **0,11 s** de CPU em 35 s | 1 | `ps -o time` |
| `play.stop` até o silêncio, 20 vezes | mínimo **0,1 ms**, mediana **7,3 ms**, máximo **9,9 ms** | 2 | ver abaixo. Na rodada 1, com o `AVAudioPlayerNode`: 10,2 / 17,7 / 19,9 ms |
| Atraso da captura com o WAV, 10 vezes | mínimo **5,6 ms**, mediana **5,6 ms**, máximo **5,8 ms** | 2 | ver abaixo |
| O mesmo atraso, depois que o bloco encheu | mínimo **0,3 ms**, mediana **0,3 ms**, máximo **0,5 ms** | 2 | ver abaixo |
| Resposta em frequência, fala a 16 kHz | plana até **6 kHz**; −1,4 dB em 7 kHz; −24 dB em 7,5 kHz | 2 | ver abaixo |
| Resposta em frequência, fala a 24 kHz | plana até **10 kHz**; −12 dB em 11 kHz; −44 dB em 11,5 kHz | 2 | ver abaixo |
| Linha do tempo: duração de uma fala | erro de **0 ms** em 20 falas | 2 | ver abaixo |
| Linha do tempo: primeiro som depois do início marcado | **0,02 ms** (1 amostra), a 16 e a 24 kHz | 2 | ver abaixo |
| Linha do tempo: evento chega depois do início marcado | mínimo **10,4 ms**, mediana **10,9 ms**, máximo **11,8 ms** | 2 | ver abaixo |
| Quem gravava o microfone na hora | **ninguém**: `{"processes": []}` | 1 e 2 | `mic.users` |
| Testes do ajudante | **78 testes, 11 suítes**, cerca de 20 s com o build | 2 | `pnpm helper:test` |
| Testes do cliente TypeScript | **79** de unidade (no portão) e **8** contra o ajudante de verdade, 5 s | 2 | `vitest` e `pnpm helper:client:test` |

### `play.stop` até o silêncio

- O ajudante, em modo de teste, toca um tom de 3 s pelo socket. Depois de 300 ms vem o `play.stop`. O número é o tempo
  entre o comando chegar e o primeiro bloco de saída sem som. A saída se renderiza em blocos de 10 ms, puxados a cada
  5 ms.
- Os 20 valores da rodada 2, em ms: 7,3 · 9,5 · 0,1 · 9,8 · 6,2 · 9,6 · 9,9 · 3,7 · 1,5 · 6,1 · 7,3 · 0,2 · 2,2 · 0,6 ·
  9,7 · 9,0 · 7,6 · 4,2 · 9,7 · 9,8.
- O número caiu porque a fonte nova esvazia a fila e o próximo bloco já sai em silêncio. Ele fica entre 0 e um bloco,
  conforme o momento do comando.
- **A meta é 300 ms.** Nos alto-falantes soma-se a latência do dispositivo de saída. Em modo de uso, o `play.stop`
  responde com uma estimativa (o tempo da chamada, mais o buffer de E/S, mais a latência de apresentação), não com uma
  observação. A sessão assistida confere de ouvido.

### Atraso da captura

- O WAV tem 0,4 s de silêncio e um tom de 1 kHz, em 48 kHz estéreo. O ajudante o entrega em blocos de 1024 quadros
  (21,3 ms), como faz o microfone, e converte para 16 kHz mono. O cliente lê o socket e marca a hora de cada leitura.
- O primeiro número vai do instante em que o tom "soou" no WAV até os bytes chegarem ao cliente. O tom começa 5,3 ms
  antes do fim do bloco, e por isso o número fica perto de 5,5 ms. Num microfone, essa espera vai de 0 ao tamanho do
  bloco.
- O segundo número tira essa espera: é o caminho do ajudante (conversão, socket e leitura).

### Resposta em frequência

- Um tom de 0,5 de amplitude, 0,5 s, toca por uma fala com cabeçalho. O número é o ganho do tom na saída renderizada
  (48 kHz), medido com o filtro de Goertzel numa janela de 0,3 s no meio da fala.
- O ajudante reamostra cada fala para 48 kHz com o `AVAudioConverter` em qualidade máxima, algoritmo normal. O algoritmo
  "mastering" deixou a banda igual, mas somou cerca de 30 ms de atraso no fim da fala, e por isso ficou de fora.
- Medido, por frequência:

  | Fala | 1 kHz | 4 kHz | 6 kHz | 7 kHz | 7,5 kHz | 8 kHz | 10 kHz | 11 kHz | 11,5 kHz |
  |---|---|---|---|---|---|---|---|---|---|
  | 16 kHz | 0,0 dB | 0,0 dB | 0,0 dB | −1,4 dB | −24,5 dB | | | | |
  | 24 kHz | 0,0 dB | 0,0 dB | | | | 0,0 dB | 0,0 dB | −12,1 dB | −44,4 dB |

- A 24 kHz, a fala do Kokoro guarda a banda até 10 kHz, onde mora o "s".

### Linha do tempo da fala

- 20 falas de 0,4 s, metade a 16 kHz e metade a 24 kHz, no relógio offline do modo de teste.
- A diferença entre o fim e o início marcados é a duração da fala, sem erro.
- O primeiro som aparece no arquivo da saída 1 amostra depois do início marcado. É o atraso do reamostrador.
- O evento `play.started` chega cerca de 11 ms depois do instante que ele marca. Em modo de teste, um bloco de 10 ms só
  se renderiza depois que o seu tempo passou. O evento serve para mapear o tempo, não para avisar na hora: o instante
  certo está dentro dele.
- **No modo de uso, nada disso foi medido.** O instante vem do relógio do ciclo de áudio (`renderHostTime`), e a
  latência até o alto-falante é uma estimativa. A etapa 3b da sessão assistida mede o caminho real do alto-falante ao
  microfone e diz quanto a estimativa erra.

## Rodada 3: o caminho inteiro da voz

Medido em 28/11/2026 com `packages/assistant-voice-pipeline`: o ajudante em modo de teste, o processo de voz de
verdade (whisper e Kokoro, os modelos de `.local/assistant-models` da checkout principal, só lidos) e o runtime do
assistente com um cérebro que responde na hora, sem modelo. A fala da pessoa é um WAV feito com a voz Eddy do macOS
(`say`), com o nome de teste "Vega". 10 vezes cada caminho.

| Caminho | Até a transcrição | Da transcrição ao primeiro som da resposta | Total |
|---|---|---|---|
| Chamada: do fim da fala ("Ei, Vega, abre o loop da loja.") ao primeiro som da resposta | mediana **1.525 ms** (1.407 a 2.943) | mediana **279 ms** (240 a 362) | mínimo **1.677 ms**, mediana **1.826 ms**, máximo **3.266 ms** |
| Botão de falar: de soltar a tecla ao primeiro som da resposta | mediana **782 ms** (757 a 1.500) | mediana **247 ms** (191 a 336) | mínimo **948 ms**, mediana **1.039 ms**, máximo **1.743 ms** |

- Os 10 totais da chamada, em ms: 3.266 · 1.949 · 1.677 · 1.698 · 1.919 · 1.938 · 2.466 · 1.693 · 1.732 · 1.716.
- Os 10 totais do botão, em ms: 1.743 · 1.031 · 1.011 · 1.058 · 1.029 · 1.047 · 1.051 · 1.120 · 994 · 948.
- **O primeiro de cada série é o mais lento:** o whisper grande carrega sob demanda na primeira vez.
- **Até a transcrição**, na chamada, entra o fim da fala que o detector espera (400 ms de silêncio) e a transcrição
  pelo whisper grande. No botão não há essa espera, e a tecla é solta 0,3 s depois do fim da fala.
- **Da transcrição ao primeiro som** entram o runtime, a síntese da primeira frase pelo Kokoro, a escrita pelo socket e o
  primeiro bloco da saída. Com o modelo de verdade, soma-se o tempo até a primeira palavra dele.
- O instante final é o `outputStartUptimeNs` do `play.started` do ajudante, no relógio do ajudante. O instante inicial
  vem do WAV (`capture.started` mais a posição do fim da fala) ou da hora em que o teste soltou a tecla.
- **Os relógios.** O `process.hrtime` do Node e o relógio do ajudante (o mesmo do processo de voz,
  `CLOCK_UPTIME_RAW`) diferiam em 77 mil segundos nesta máquina: o do Node conta o tempo em que o Mac dormiu. Os testes
  convertem pelo atraso mínimo dos eventos do ajudante. O serviço nunca deve comparar um tempo do ajudante com
  `hrtime` ou `Date` sem essa conversão.

- **Uma segunda série de 10**, na rodada completa do `pnpm assistant:pipeline:test`, confirmou: chamada com mediana de
  1.668 ms (1.613 a 2.445), botão com mediana de 1.010 ms (965 a 1.439).

**Calar uma resposta (`stop_speaking`), 10 vezes**, com uma frase longa tocando havia 300 ms:

| Medição | Mínimo | Mediana | Máximo |
|---|---|---|---|
| Do comando ao `spoken(false)` na porta | 1,6 ms | 7,6 ms | 12,6 ms |
| Do `play.stop` ao primeiro bloco sem som, medido pelo ajudante | 0,8 ms | 5,1 ms | 9,8 ms |

A meta do plano é 300 ms. Nos alto-falantes soma-se a latência do dispositivo, que a sessão assistida mede.

**A memória da janela**, em modo de teste (janela invisível, alfa 0), com uma página simples, 4 s depois de abrir:

| Processo | Footprint |
|---|---|
| O ajudante, sem a janela | 9,5 MB |
| O ajudante, com a janela | 23 MB |
| `com.apple.WebKit.WebContent` (novo) | 10 MB |
| `com.apple.WebKit.GPU` (novo) | 9,4 MB |
| `com.apple.WebKit.Networking` (novo) | 5,0 MB |

A janela soma cerca de 38 MB. A cara de verdade, com animação, deve pesar mais: a etapa 6b da sessão assistida mede com
a janela à vista.

## Rodada 4: a sessão ao vivo, com som e janela

Rodado em 28/11/2026 com `pnpm assistant:live`, no modo de uso (app aberto pelo LaunchServices), sem o microfone.

- **Uma frase** (`--say "O deploy da branch main terminou sem erro."`): o Kokoro (voz `pm_alex`) falou pelos
  alto-falantes. O ajudante mediu 2.875 ms tocados e nível máximo de saída 0,114. A rodada inteira levou 10 s, contando
  a subida dos dois processos.
- **20 s com a janela** (`--no-microphone --window widget --seconds 20`):
  - soaram "TARS está pronto, sem microfone." (2.425 ms) e, 20 s depois, "TARS parou de ouvir." (1.750 ms);
  - a janela apareceu: a lista de janelas do sistema mostrou uma janela do ajudante no nível flutuante (camada 3),
    360 × 140, no canto de baixo à direita da tela em que a pessoa estava;
  - o app da frente era o Google Chrome antes e depois de a janela aparecer: ela não tirou o foco;
  - depois de ocultada, a lista do sistema não tinha mais nenhuma janela do ajudante, e nenhum processo ficou no ar;
  - memória no fim: ajudante 27 MB, processo de voz 1,4 GB, whisper pequeno 679 MB.
- **Dois defeitos que só a rodada de verdade mostrou**, corrigidos:
  - no modo de uso, o primeiro áudio de uma fala pedia o motor antes de a fala existir, e o motor não subia: nada
    tocava. Em modo de teste o motor offline não tinha essa condição;
  - o `launch.sh` abre o app escondido (`open -j`), e o macOS não mostra janela de app escondido. O ajudante agora
    se mostra sem se ativar antes de abrir a janela.

## Rodada 5: a falha do microfone e os dispositivos de verdade

**O que aconteceu.** Na sessão ao vivo com a pessoa, a captura falhou com o erro -10875 ao inicializar a saída, e a
sessão seguiu surda por 3 minutos sem dizer nada.

**A causa, reproduzida aqui com o ajudante como processo filho (que herda a permissão do VS Code):**

1. O ajudante ligava o modo de voz antes de montar o caminho da fala no motor. Com a saída já ligada ao modo de voz, a
   unidade de saída não inicializa (-10875). Montar a fala primeiro e ligar o modo de voz depois resolve. Não tinha a ver
   com a fala tocando, com taxas de amostragem nem com a ordem da permissão: a falha acontecia com a saída em silêncio.
2. Logo depois de a unidade de voz parar, os dispositivos levam cerca de 1,1 s para assentar. Um motor ligado antes
   disso falha ou liga sem entregar áudio.
3. Ligar a unidade de voz pausa por cerca de 0,4 s qualquer outra saída do mesmo dispositivo (medido num motor à parte,
   sem nada do ajudante). Por isso trocar o modo de voz no meio de uma fala abria um buraco de até 1,9 s.

**O conserto:** a captura usa sempre a unidade de voz, e o `voiceProcessing` liga ou desvia o processamento na hora,
sem mexer no motor. A fala troca de motor sem buraco: o motor novo liga com o velho ainda tocando, e a fala passa a ele
só depois. O ajudante espera os dispositivos assentarem, confere que o microfone entregou o primeiro trecho de áudio e
tenta de novo quando não entregou. O pipeline tenta de novo um `capture.start` que falhou, avisa quando o microfone não
entrega áudio (`listenHealth`), e a sessão ao vivo fala em voz alta e termina com código 3 quando ele não volta.

**`pnpm helper:devices:test`, 28/11/2026, nesta máquina** (alto-falantes e microfone do MacBook Pro, 48 kHz):

| Prova | Resultado |
|---|---|
| A captura liga durante uma fala, sem o modo de voz | liga em 1,9 s; áudio chegando; a fala toca inteira (1.500 ms), com uma pausa de 601 ms |
| A captura liga durante uma fala, com o modo de voz | liga em 2,5 s; áudio chegando; a fala toca inteira, com uma pausa de 674 ms |
| Uma fala começa durante a captura, com e sem o modo de voz | a fala toca inteira (1.000 ms), sem pausa; a captura continua entregando áudio |
| O modo de voz trocado três vezes durante captura e fala | cada troca em 17 a 39 ms; o áudio continua; a fala toca inteira, com 85 ms de pausa no total |
| Parar solta o microfone | o ajudante e um segundo processo (pela lista do sistema) concordam: preso durante, solto depois |
| 20 ciclos de ligar e desligar | 20 de 20; cada início em 2,9 s de mediana (1,6 s o primeiro) |

**A sessão ao vivo pelo pipeline**, com o ajudante como processo filho, sem janela, 12 s: o microfone passou de
"ligando" a "recebendo áudio" em 2,7 s, antes da saudação; a saudação tocou (3.850 ms); a linha "com o microfone
recebendo áudio" só apareceu depois disso.

**O que só a sessão com a pessoa prova:** o app aberto pelo LaunchServices com a permissão dele (cada build ad hoc pede o
clique de novo), o ponto laranja, o abaixamento do som dos outros apps com a unidade de voz desviada, e a conversa com a
voz dela.

## Rodada 6: o microfone mudo e a sessão no serviço de verdade

**O que aconteceu.** Depois da rodada 5, a sessão dizia "o microfone está recebendo áudio" e o microfone entregava só
zeros. O teste dos dispositivos contava bytes, e o "ligado" vinha do relógio da captura. Os dois andam com silêncio
digital, então os dois passaram.

**A causa.** A unidade de voz entrega 9 canais. O conversor para 16 kHz mono recebia os 9 sem um mapa de canais e
devolvia zeros. Medido num motor à parte, sem nada do ajudante: o canal 0 tem som (-53 dBFS com o modo de voz, -88
dBFS desviado), e todos os 9 canais são iguais. O caminho da rodada 4 tinha 1 canal e por isso funcionava. O sistema via
o ajudante segurando o microfone o tempo todo: o problema era só a conversão.

**O conserto.** O ajudante pega o canal 0 antes de converter. Sem o modo de voz, volta o motor simples de entrada da
rodada 4: desviada, a unidade de voz entrega o som 35 dB mais baixo. Um início só conta quando o primeiro trecho passa
de -90 dBFS. O pipeline só chama o microfone de ligado quando os níveis passam de -90 dBFS. Só zeros por 3 s viram
"o microfone só entrega silêncio", e silêncio por 5 s depois de ligado vira "o microfone ficou em silêncio". Nos dois
casos ele para, tenta de novo e avisa o runtime (`microphone_health`), que mostra `microphone_silent` na cara. O
pipeline deixa o modo de voz sempre ligado: trocar de motor no meio de uma fala abre pausas de 0,6 s.

**`pnpm helper:devices:test`, 28/11/2026, com o conserto** (tom de 1 kHz em amplitude 0,05 a 24 kHz):

| Prova | Resultado |
|---|---|
| A captura liga durante uma fala, sem o modo de voz | -29 dBFS capturados; a fala toca inteira, sem pausa |
| A captura liga durante uma fala, com o modo de voz | -65 dBFS capturados; a fala toca inteira, com 675 ms de pausa |
| Fala durante a captura, sem o modo de voz | piso de -26 dBFS; o tom sobe 34 dB no microfone (a própria voz voltando) |
| Fala durante a captura, com o modo de voz | piso de -55 dBFS; o tom ainda sobe 26 dB: o cancelamento de eco não tira tudo |
| O modo de voz trocado três vezes | -74, -84 e -66 dBFS depois de cada troca; cada troca leva de 1,6 a 2,5 s |
| Parar solta o microfone | piso de -62 dBFS durante; o ajudante e um segundo processo concordam |
| 20 ciclos | 20 de 20, de -71 a -23 dBFS |

**O mesmo teste no código da rodada 5** (o ajudante de `ea57250`): as 7 provas falham, com -120 dBFS (só zeros) em
todas, enquanto o sistema via o microfone preso.

**Uma frase tocada pelos alto-falantes do próprio Mac** (`say -v Eddy`, `afplay` em volume 0,35, 4 s) não serve de
prova pelo ar. Com a unidade de voz já tocando a fala dela, o microfone ficou abaixo de 0,0005 durante toda a frase. Num
motor novo, a mesma frase subiu 20 dB sobre o silêncio. O cancelamento de eco trata o som do Mac como eco, o que é o
certo para o produto. A prova pelo ar precisa de outra fonte: uma pessoa ou outro aparelho.

**Como o whisper pequeno escreve as frases de chamada**, com o prompt da chamada, a partir de vozes sintéticas: "Oi,
TARS" sai certo ou colado ("Oitares", "OITARES"), e o casamento já aceita os dois. As vozes da Apple erram o nome
("TIRS", "DIRS", "TTIS"), e isso fica de fora: afrouxar a distância do nome traria chamadas falsas. O caso novo aceito é
o nome soletrado ("Oi, T-A-R-S.").

**A sessão no serviço de verdade.** `pnpm assistant:live` sobe o serviço no modo `native`, numa porta e numa pasta
próprias, com o cérebro de eco. A janela mostra a mesma página da aba e do widget. Fotos de 28/11/2026, com uma frase
tocando: a linha da janela compacta (360 × 140) e a da maximizada (1800 × 1130, a tela do MacBook) é a mesma do
navegador no mesmo tamanho: mesma espessura, mesmo brilho, mesma cor. A única diferença é um tique claro de 1 px na
ponta direita da linha, que o WebKit desenha e o Chromium não.

## Rodada 7: a conversa aberta, a enxurrada e o Ctrl+C

Três falhas da primeira conversa com o cérebro real, e as causas:

1. **A conversa não ficava aberta.** O runtime manda `follow_up` já na chamada, com a pessoa ainda falando o pedido.
   O pipeline abria ali o toque de escuta, e ignorava o `follow_up` seguinte, o do fim da resposta, porque o toque
   ainda estava aberto. O toque vencia contado da chamada, ou fechava no próprio pedido ou na cauda da fala do
   assistente. Agora o toque abre só quando a resposta acabou e passaram 400 ms do eco, recomeça a cada janela, e
   volta a ouvir pelo tempo que falta quando fecha por tempo ou por ruído. O teste de integração com o processo de
   voz de verdade entrega a segunda frase, sem o nome, dentro da janela, e não entrega depois dela. No código da
   rodada 6 a mesma prova falha: a segunda frase não chega.
2. **A enxurrada.** Com o diálogo da permissão aberto, cada `capture.start` recusado virava "microfone falhou". O
   runtime ficava indisponível e fechava o microfone. O pipeline zerava a espera e dizia "desligado". O runtime
   voltava a querer o microfone, e o `capture.start` saía de novo, sem pausa: 12.815 tentativas em segundos. Agora a
   permissão que falta é um estado (`microphone_permission`), conferido a cada 5 s, e nenhuma outra falha pula a sua
   espera, mesmo com o microfone fechado e aberto de novo. As reconexões ao ajudante e ao processo de voz também
   esperam mais a cada tentativa, até 5 s.
3. **O Ctrl+C deixava tudo no ar.** A ferramenta morria sem parar o serviço, e o dono do ajudante e do processo de
   voz é o serviço, que seguia vivo: por isso o `--owner-pid` não disparava. Agora a ferramenta para o serviço no
   SIGINT e no SIGTERM e espera por ele. O serviço tem o próprio dono (`CROWD_CONTROL_OWNER_PID`, só da ferramenta) e
   espera a voz parar antes de sair. O teste mata a ferramenta com SIGINT e com SIGKILL e não encontra nenhum
   processo da árvore.

**Outros achados desta rodada:**

- O conversor de taxa do ajudante entregava só 256 quadros da cauda ao fim de um trecho grande. O resto se perdia (66
  ms num trecho de 240 ms), o que podia cortar o fim de uma fala. Agora ele esvazia o conversor até o fim.
- O `capture.start` com a unidade de voz passa de 5 s em aparelho de verdade. Os comandos do motor de áudio ganharam
  20 s.
- O início da captura recusava um microfone quieto demais (abaixo de -90 dBFS). Agora recusa só silêncio digital, e o
  pipeline conta como som qualquer nível acima de -110 dBFS.

## Rodada 8: a janela compacta recebe o mouse

**Por que o clique passava.** O widget deixava todo clique ir para o app de trás, menos na borda de 12 pt ou com Option
apertado (`ignoresMouseEvents` decidido pela posição do ponteiro). Por isso o botão direito abria o menu do VS Code e
nenhum botão respondia.

**Agora:** o widget recebe os cliques dentro do círculo sem virar a janela principal, e a página responde ao primeiro
clique. Um clique no canto do quadrado, fora do círculo, vai para o que está atrás. O botão direito abre o nosso menu
em qualquer ponto.

**A dica ao passar o mouse.** O WebKit só acompanha o mouse quando a janela é a principal (a área de rastreio dele é
"ativa na janela principal"), e o widget nunca é. Uma área de rastreio sempre ativa do ajudante entrega a posição à
página, e um script do ajudante dispara os eventos de entrada e saída de verdade no elemento sob o ponteiro
(`pointerover`, `mouseenter` e os outros). O `:hover` do CSS não acontece assim: o elemento recebe o atributo
`data-window-hover`.

**Medido na janela de verdade** (`pnpm helper:devices:test`, 28/11/2026): no centro, o macOS acerta o nosso painel; no
canto, acerta o que está atrás; `ignoresMouseEvents` fica falso; o quadro é quadrado (168 pt).

**O custo do vidro** (CPU em 10 s, janela compacta à vista, duas rodadas de cada):

| | Ajudante, parado | Ajudante, linha mexendo | Página, linha mexendo | WindowServer, parado / linha |
|---|---|---|---|---|
| Rodada 7 (sem vidro, borda e Option) | 0,3 e 0,4 % | 1,4 e 2,8 % | 1,7 e 2,9 % | 14,5 e 14,6 % / 33,6 e 34,4 % |
| Rodada 8 (vidro, círculo) | 0,0 e 0,1 % | 1,2 e 1,8 % | 1,7 e 2,3 % | 14,1 e 12,9 % / 34,6 e 37,9 % |

O ajudante gasta menos: saíram o relógio de 100 ms e os monitores globais do mouse. A diferença no WindowServer fica
dentro do ruído dos outros apps na tela.

## Rodada 10: o espectro do som

**As faixas.** 24 faixas em mel, de 80 Hz a 8 kHz. A captura usa uma janela de 64 ms; a saída, de 85 ms a 24 e
48 kHz. Num tom puro, a faixa dele passa de 0,6 e nenhuma outra passa de 0,1, nas 24 faixas, a 16, 24 e 48 kHz. No
espaçamento em log, um tom abaixo de uns 280 Hz acendia as vizinhas com até 0,54.

**Os pisos.** Esta noite a sala teve som de fundo em quase toda rodada, com medianas de até -57 dBFS nas faixas da voz.
Na rodada mais quieta, o p90 de cada faixa ficou em -70,8 dBFS ou abaixo. O piso da captura ficou em -68 dBFS e o teto
em -28 dBFS. A saída começa em silêncio digital: piso em -80 dBFS e teto em -30 dBFS.

**As entregas de 100 ms.** Na primeira medida com os dispositivos, só um quadro em três tinha faixas: a unidade de voz
e o misturador entregam cerca de 100 ms de uma vez. Agora cada entrega se espalha pelo tempo dela.

**Medido com os dispositivos** (`crowd-control-helper-measure spectrum --voice-processing on --seconds 10`,
29/11/2026, ajudante de release):

- Sala quieta, microfone aberto: o nível máximo foi -63,6 dBFS. Em 254 de 303 quadros, as 24 faixas vieram em zero.
  Os outros 49 seguiram sons curtos da sala, com no máximo 0,55.
- Fala de teste tocada pela saída (um sinal com fundamental, formantes e chiado, a 24 kHz): 245 de 305 quadros com
  faixas, todas as 24 acesas na mediana desses quadros. O máximo vai de 1 no grave a 0,64–0,87 no resto.

**O custo** (CPU do ajudante em 10 s, modo de voz ligado):

| | Parado | Ouvindo | Falando |
|---|---|---|---|
| Antes (4 rodadas) | 0,03 a 0,05 % | 9,9 a 15,8 % | 10,4 a 15,9 % |
| Com o espectro (4 rodadas) | 0,04 a 0,06 % | 10,0 a 18,1 % | 10,3 a 16,9 % |

A diferença fica dentro do ruído, que vem da unidade de voz. Medido sozinho, num build otimizado, cada quadro custa
4,3 µs a 16 kHz e 12,3 µs a 48 kHz: os dois lados juntos gastam cerca de 0,05 % de um núcleo a 30 quadros por
segundo. Parado, nada muda: o relógio dos níveis só roda com som.

## Rodada 11: o nível em todo quadro e a escala da fala

**O nível piscava.** O `output` era a média do que chegou desde o quadro anterior. Como o som chega em blocos de cerca
de 100 ms, dois quadros em três não tinham nada. Agora o nível usa o mesmo relógio do espectro.

Medido com os dispositivos (`crowd-control-helper-measure spectrum --play`, a voz real do assistente, três frases, 9 s,
volume 0,8, 29/11/2026):

| | Quadros | `output` em 0 | Zeros no meio da fala (buracos de até 3 quadros) |
|---|---|---|---|
| Antes | 285 | 207 | 150 |
| Depois | 284 | 54 | 0 |

Os 54 zeros que ficam são as pausas entre as frases e o fim.

**A escala da fala.** O teto passou para o p99 da faixa mais forte da voz real no volume padrão: -23 dBFS. Medido
fora do ajudante, na mesma voz:

| | Grave (mediana / p90) | Agudo (mediana) | Quadros no teto |
|---|---|---|---|
| -80 a -30 dBFS | 0,74 a 0,84 / 0,95 a 1 | 0,15 a 0,22 | 1,5 % |
| -72 a -22 dBFS | 0,58 a 0,68 / 0,79 a 0,87 | 0 a 0,06 | 0 |

Nos quadros de consoante, o agudo fica 3,2 vezes acima do agudo das vogais (1,9 vezes antes). As consoantes do Kokoro
são fracas, cerca de -60 dBFS por faixa no agudo. O Kokoro também não sustenta uma consoante: "Shhhh." sai igual a uma
vogal.

**A sala quieta**, com o microfone aberto na mesma rodada: o nível máximo foi -79,8 dBFS, e nenhum dos 182 quadros
teve faixa acima de zero.

**Os quadros de verdade** estão em `apps/web/src/features/assistant/spectrumFrames.json`. São só números, nunca áudio:

- `assistantSpeaking`: a voz real, pelo ajudante real.
- `vowel`: um "Aaaa" do Kokoro, pelo mesmo caminho.
- `consonant`: os quadros da fala em que o agudo vence o grave.
- `personSpeaking`: uma voz do `say`, no nível de quem fala perto do microfone, pelo arquivo de captura.
- `quietRoom`: 3 s de microfone aberto numa sala quieta.

## Ainda não medido: a sessão assistida

`native/helper/measure-attended.sh` está pronto e não foi rodado. Ele precisa de alguém na frente do Mac. O roteiro
diz, em português, o que a pessoa vai ver e onde clicar:

1. **O diálogo do microfone.** O script pede a permissão. A pessoa confere que o diálogo diz "Crowd Control" e mostra o
   texto do ajudante, e clica em **Permitir**.
2. **O ponto laranja.** O microfone abre por 8 s. A pessoa confere o ponto laranja e o nome "Crowd Control" na Central
   de Controle. Quando o microfone fecha, ela aperta Enter no instante em que o ponto apaga.
3. **O cancelamento de eco.** Em silêncio, o Mac toca dois tons por 3 s, sem e com o modo de voz. O número é quanto o
   som dele volta pelo microfone acima do silêncio, nos dois casos.
4. **A linha do tempo (3b no script).** Em silêncio, o Mac toca um estalo curto, sem e com o modo de voz. O script
   acha o estalo na captura, pelo `capture.clock`, e compara a hora com a prevista pelo `play.started`. O número é o
   erro da estimativa de latência (`estimateErrorMs`).
5. **O som dos outros apps.** Com uma música tocando em outro app, o script abre o microfone em cinco configurações de
   abaixamento. A pessoa diz quanto a música abaixou em cada uma (0, 1 ou 2).
6. **Calar nos alto-falantes.** Um tom toca e para. A pessoa diz se parou na hora.
7. **Outro app no microfone.** A pessoa abre o Gravador, o FaceTime ou uma chamada. O script espera o evento
   `mic.usersChanged` com esse app na lista.
8. **A janela do assistente (6b no script).** A janela aparece com uma página de teste. A pessoa confere:
   - que ela não tirou o foco do app em que estava, e que um clique na borda deixa o texto indo para o TextEdit;
   - que um clique no meio passa para o app de baixo, e que ela se arrasta pela borda;
   - que ela fica por cima de outro app em tela cheia e vai junto para outra mesa;
   - o menu do botão direito na borda, e com Option no meio;
   - Maximizar, depois Tela cheia, uma troca de mesa enquanto um som de 12 s toca (o som não pode cortar), e Tamanho
     compacto.
   O script mede a memória que a janela soma: os processos novos do WebKit e o ajudante.
9. **A permissão depois de um novo build.** O script reconstrói o app com outra versão, assinado ad hoc, e confere se o
   microfone voltou a `notDetermined`. A pessoa olha quantas linhas "Crowd Control" ficaram em Privacidade > Microfone.
10. **Com o certificado próprio**, se `CROWD_CONTROL_HELPER_SIGN_IDENTITY` estiver definido: o mesmo, esperando que a
   permissão continue `granted`.

Os resultados vão para `native/helper/build/attended-<data>.log`.
