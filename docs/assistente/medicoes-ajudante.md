# Medições do ajudante nativo

Fase T0 do `docs/plano-assistente.md`, a parte do ajudante. O protocolo está em `native/helper/PROTOCOL.md`, e a
identidade na [ADR-0036](../decisions/adr-0036-ajudante-nativo.md).

- **Data:** 28/11/2026.
- **Máquina:** Apple M3 Pro, 18 GB de memória, macOS 27.2.1 (26B131), Swift 6.3.3 das ferramentas de linha de comando,
  sem o Xcode.
- **Commit do código medido:** `bf37545`, branch `front/assistant-helper`.
- **Nenhuma medição usou o microfone nem os alto-falantes.** A entrada é um WAV, e a saída é renderizada fora do
  dispositivo (o modo offline do `AVAudioEngine`). O que pede o som de verdade está na última seção.

## Medido

| Medição | Número | Como |
|---|---|---|
| Build limpo (release) | **67 s** de relógio (51 s de CPU) | `rm -rf .build build` e `time pnpm helper:build` |
| Build sem mudança | **1,2 s** | o mesmo comando de novo |
| Tamanho do app | **700 KB** (o binário tem 692 KB) | `du -sk "build/Crowd Control.app"` |
| Memória do ajudante parado | **9,8 MB** de footprint; RSS de 52 MB | aberto pelo `launch.sh`, em modo de uso, 30 s parado; `footprint -p` e `ps -o rss`. O RSS conta as páginas das bibliotecas do sistema, divididas com outros processos |
| Processador do ajudante parado | **0,11 s** de CPU em 35 s | `ps -o time` |
| `play.stop` até o silêncio, 20 vezes | mínimo **10,2 ms**, mediana **17,7 ms**, máximo **19,9 ms** | ver abaixo |
| Atraso da captura com o WAV, 10 vezes | mínimo **5,5 ms**, mediana **5,7 ms**, máximo **6,4 ms** | ver abaixo |
| O mesmo atraso, depois que o bloco encheu | mínimo **0,2 ms**, mediana **0,3 ms**, máximo **1,1 ms** | ver abaixo |
| Quem gravava o microfone na hora | **ninguém**: `{"processes": []}` | `mic.users`, às 16:48 UTC |
| Os testes automáticos | **59 testes, 8 suítes, 18 s** com o build | `pnpm helper:test` |

### `play.stop` até o silêncio

- O ajudante, em modo de teste, toca um tom de 3 s pelo socket. Depois de 300 ms vem o `play.stop`. O número é o tempo
  entre o comando chegar e o primeiro bloco de saída sem som. A saída se renderiza em blocos de 10 ms, puxados a cada
  5 ms.
- Os 20 valores, em ms: 19,3 · 10,2 · 13,6 · 19,3 · 19,3 · 19,5 · 19,9 · 19,4 · 14,1 · 19,8 · 16,1 · 14,9 · 19,6 ·
  19,4 · 14,0 · 11,9 · 14,3 · 10,2 · 13,4 · 19,4.
- Ida e volta do comando, vista pelo cliente: mínimo 10,4 ms, mediana 17,9 ms, máximo 20,2 ms.
- **A meta é 300 ms.** O que falta somar nos alto-falantes é a latência do dispositivo de saída. Em modo de uso, o
  `play.stop` responde com uma estimativa (o tempo da chamada, mais o buffer de E/S, mais a latência de apresentação),
  não com uma observação. A sessão assistida confere de ouvido.

### Atraso da captura

- O WAV tem 0,4 s de silêncio e um tom de 1 kHz, em 48 kHz estéreo. O ajudante o entrega em blocos de 1024 quadros
  (21,3 ms), como faz o microfone, e converte para 16 kHz mono. O cliente lê o socket e marca a hora de cada leitura.
- O primeiro número vai do instante em que o tom "soou" no WAV até os bytes chegarem ao cliente. O tom começa 5,3 ms
  antes do fim do bloco, e por isso o número fica perto de 5,5 ms. Num microfone, essa espera vai de 0 ao tamanho do
  bloco.
- O segundo número tira essa espera: é o caminho do ajudante (conversão, socket e leitura).

## Ainda não medido: a sessão assistida

`native/helper/measure-attended.sh` está pronto e não foi rodado. Ele precisa de alguém na frente do Mac. O roteiro
diz, em português, o que a pessoa vai ver e onde clicar:

1. **O diálogo do microfone.** O script pede a permissão. A pessoa confere que o diálogo diz "Crowd Control" e mostra o
   texto do ajudante, e clica em **Permitir**.
2. **O ponto laranja.** O microfone abre por 8 s. A pessoa confere o ponto laranja e o nome "Crowd Control" na Central
   de Controle. Quando o microfone fecha, ela aperta Enter no instante em que o ponto apaga.
3. **O cancelamento de eco.** Em silêncio, o Mac toca dois tons por 3 s, sem e com o modo de voz. O número é quanto o
   som dele volta pelo microfone acima do silêncio, nos dois casos.
4. **O som dos outros apps.** Com uma música tocando em outro app, o script abre o microfone em cinco configurações de
   abaixamento. A pessoa diz quanto a música abaixou em cada uma (0, 1 ou 2).
5. **Calar nos alto-falantes.** Um tom toca e para. A pessoa diz se parou na hora.
6. **Outro app no microfone.** A pessoa abre o Gravador, o FaceTime ou uma chamada. O script espera o evento
   `mic.usersChanged` com esse app na lista.
7. **A permissão depois de um novo build.** O script reconstrói o app com outra versão, assinado ad hoc, e confere se o
   microfone voltou a `notDetermined`. A pessoa olha quantas linhas "Crowd Control" ficaram em Privacidade > Microfone.
8. **Com o certificado próprio**, se `CROWD_CONTROL_HELPER_SIGN_IDENTITY` estiver definido: o mesmo, esperando que a
   permissão continue `granted`.

Os resultados vão para `native/helper/build/attended-<data>.log`.
