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
8. **A permissão depois de um novo build.** O script reconstrói o app com outra versão, assinado ad hoc, e confere se o
   microfone voltou a `notDetermined`. A pessoa olha quantas linhas "Crowd Control" ficaram em Privacidade > Microfone.
9. **Com o certificado próprio**, se `CROWD_CONTROL_HELPER_SIGN_IDENTITY` estiver definido: o mesmo, esperando que a
   permissão continue `granted`.

Os resultados vão para `native/helper/build/attended-<data>.log`.
