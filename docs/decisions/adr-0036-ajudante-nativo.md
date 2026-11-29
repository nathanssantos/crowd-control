# ADR-0036 — O ajudante nativo é um app próprio, aberto pelo LaunchServices, com assinatura estável

- **Estado:** aceita. O certificado próprio e a prova com o microfone de verdade ficam para a sessão assistida
- **Data:** 28/11/2026

## Contexto

O assistente de voz precisa de permissões do macOS: microfone, acessibilidade, automação e, talvez, gravação de tela
(`docs/plano-assistente.md`, seções 4, 7 e 11). O plano pôs todas num processo só, o ajudante "Crowd Control", em
`native/helper/`. Duas perguntas ficaram abertas:

1. **Em nome de quem o macOS pede e guarda a permissão?** O ajudante é subido pelo serviço, e o serviço nasce da
   extensão do VS Code.
2. **O que faz a permissão sobreviver a um novo build?** Sem isso, cada build pede o microfone de novo.

### Como o macOS atribui o pedido

- O TCC, o sistema de privacidade do macOS, procura o **código responsável**: "the nearest 'parent' of the process that
  the user knows about". O algoritmo "is complex and evolves over time" ([thread 751802](https://developer.apple.com/forums/thread/751802), resposta da Apple, DTS).
- Uma ferramenta rodada do Terminal tem o Terminal como responsável. Um processo filho de um app tem esse app como
  responsável ([thread 756510](https://developer.apple.com/forums/thread/756510), DTS). O macOS segue a cadeia de pai
  para filho, com exceções que ele não documenta ([thread 805245](https://developer.apple.com/forums/thread/805245), DTS).
- **Não há API pública para abrir mão da responsabilidade:** "There is no general API for managing this"
  ([thread 731504](https://developer.apple.com/forums/thread/731504), DTS). A função `responsibility_spawnattrs_setdisclaim`,
  que o LLDB, o Chromium e o Qt Creator usam, não está em nenhum cabeçalho público. Só fontes de fora a descrevem
  ([blog do Qt](https://www.qt.io/blog/the-curious-case-of-the-responsible-process)).
- O mesmo blog mediu que um app aberto pelo `open` (LaunchServices) tem o launchd como pai e vira responsável por si
  mesmo. Ele mediu também um app aberto de dentro do VS Code: o responsável era o Electron do VS Code. A descrição de uso
  do microfone (`NSMicrophoneUsageDescription`) também é lida do responsável. Isso é medição de terceiros, não texto da
  Apple.

**Medido nesta máquina em 28/11/2026, sem nenhum diálogo** (Apple M3 Pro, macOS 27.2.1):

| Como o ajudante subiu | Pai | `permissions.status` |
|---|---|---|
| Como filho, pelos testes, dentro de um terminal do VS Code | o processo de teste | microfone `granted`, acessibilidade `granted`, gravação de tela `granted` |
| Pelo `launch.sh` (`open -n -g -j`) | launchd (pid 1) | microfone `notDetermined`, acessibilidade `notGranted`, gravação de tela `notGranted` |

Como filho, o ajudante herda as permissões do VS Code e falaria em nome dele. Aberto pelo LaunchServices, ele tem as
próprias permissões, ainda não pedidas. O nome no diálogo ainda não foi visto: isso é da sessão assistida.

### O que faz a permissão sobreviver a um novo build

- O macOS grava o **requisito designado** (DR) da assinatura do app e, a cada acesso, confere se a versão atual o
  satisfaz ([TN3127](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements)).
- **Assinatura ad hoc:** "has a DR but it's tied to that specific version of the code". "If you tweak the code and run it
  again, macOS repeats that prompt" (TN3127). "Ad hoc signed code does not include a stable DR"
  ([thread 795739](https://developer.apple.com/forums/thread/795739), DTS). "99 times out of a 100 this is caused by the
  program not having a stable signing identity" ([thread 707177](https://developer.apple.com/forums/thread/707177), DTS).
- **Certificado próprio (autoassinado):** "Stability is determined through the DR, and does not depend on the nature of
  the certificate authority used. … Self-signed identities and homemade certificate authorities (CA) work by default for
  this case" ([Code Signing Guide, About](https://developer.apple.com/library/archive/documentation/Security/Conceptual/CodeSigningGuide/AboutCS/AboutCS.html)).
  O certificado do Certificate Assistant só serve para isso: validar o DR do código assinado
  ([Code Signing Guide, Procedures](https://developer.apple.com/library/archive/documentation/Security/Conceptual/CodeSigningGuide/Procedures/Procedures.html)).
  Que o TCC aceita esse DR entre builds é inferência: junta as duas frases acima. A sessão assistida prova.
- **Developer ID:** o DR leva `anchor apple generic`, o identificador e o Team ID (`certificate leaf[subject.OU]`).
  É estável, e é o único que outro Mac aceita sem aviso (TN3127). Pede a conta paga de desenvolvedor da Apple.
- Trocar de identidade também troca o DR, e o macOS pede de novo (TN3127).

**Medido nesta máquina em 28/11/2026:**

- O DR do ajudante assinado ad hoc é `cdhash H"2796251e…"`.
- Um build sem mudança dá o mesmo cdhash.
- Mudar só o `CFBundleVersion` do `Info.plist` dá outro: `80a1c0a6…` com a versão 1, `b7534fa1…` com a versão 2.
  Qualquer mudança no código ou no pacote vira um app novo para o TCC.

### O resto do que o ajudante usa

- **Microfone sem sandbox e sem hardened runtime:** o direito `com.apple.security.device.audio-input` pertence ao
  hardened runtime ([documentação](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.device.audio-input)).
  Sem hardened runtime, ele não faz falta (inferência, apoiada na [thread 698926](https://developer.apple.com/forums/thread/698926)).
  A descrição de uso é obrigatória: sem ela, pedir o microfone "raises an exception"
  ([requestAccess](https://developer.apple.com/documentation/avfoundation/avcapturedevice/requestaccess(for:completionhandler:))).
- **Conferir sem pedir:** `AVCaptureDevice.authorizationStatus`
  ([documentação](https://developer.apple.com/documentation/avfoundation/avcapturedevice/authorizationstatus(for:))),
  `AXIsProcessTrusted` ([documentação](https://developer.apple.com/documentation/applicationservices/1460720-axisprocesstrusted)),
  `CGPreflightScreenCaptureAccess` ("reports the current state without prompting",
  [thread 839069](https://developer.apple.com/forums/thread/839069)) e `AEDeterminePermissionToAutomateTarget` com
  `askUserIfNeeded` falso ("do not prompt the user", cabeçalho `AppleEvents.h`).
- **Títulos de janela:** `CGWindowListCopyWindowInfo` "never triggers an authorization prompt"; sem gravação de tela,
  o nome da janela não vem ([WWDC19, sessão 701](https://developer.apple.com/videos/play/wwdc2019/701/)). Desde então,
  quais campos vêm sem permissão não é documentado (thread 839069). A ausência do título não serve de teste de permissão.
- **Atalho global:** `NSEvent.addGlobalMonitorForEvents` precisa de acessibilidade
  ([documentação](https://developer.apple.com/documentation/appkit/nsevent/addglobalmonitorforevents(matching:handler:))),
  e o `CGEventTap` precisa de Monitoramento de Entrada ([thread 724608](https://developer.apple.com/forums/thread/724608)).
  O `RegisterEventHotKey` do Carbon é o que a Apple "likes the most", embora não o recomende por ser do Carbon
  ([thread 735223](https://developer.apple.com/forums/thread/735223)). Nenhuma fonte da Apple diz que ele dispensa
  permissão: isso vem de quem usa. Nos testes, ele registrou sem pedir nada. Desde o macOS 15, o sistema recusou em
  algumas versões o atalho com só `option` e `shift` ([thread 763878](https://developer.apple.com/forums/thread/763878)).
- **O som dos outros apps:** o modo de voz abaixa o resto do áudio. Desde o macOS 14, a propriedade
  `voiceProcessingOtherAudioDuckingConfiguration` escolhe o quanto (`default`, `min`, `mid`, `max`) e liga o abaixamento
  avançado, que abaixa mais quando alguém fala e menos no silêncio
  ([documentação](https://developer.apple.com/documentation/avfaudio/avaudioinputnode/voiceprocessingotheraudioduckingconfiguration),
  [WWDC23, sessão 10235](https://developer.apple.com/videos/play/wwdc2023/10235/)). Nenhuma fonte mostra como desligar
  de todo ([thread 839831](https://developer.apple.com/forums/thread/839831), sem resposta).
- **Quem usa o microfone:** as propriedades de processo do Core Audio (`kAudioHardwarePropertyProcessObjectList`,
  `kAudioProcessPropertyIsRunningInput`, PID e bundle id) não pedem permissão nesta máquina. O cabeçalho não diz desde
  que versão existem; as torneiras de áudio que dependem delas são do macOS 14.2. Um relato sem resposta da Apple diz
  que o aviso de mudança do `IsRunningInput` não disparava no macOS 15.0.1
  ([thread 770348](https://developer.apple.com/forums/thread/770348)).

Todas as fontes foram consultadas em 28/11/2026.

## Decisão

1. **O ajudante é um app próprio**, `Crowd Control.app`, com o bundle id `local.crowd-control.helper`, `LSUIElement`
   (sem ícone no Dock) e a descrição de uso do microfone em português. O nome do assistente nunca entra no pacote.
2. **Ele sobe pelo LaunchServices, nunca como filho.** O serviço chama `native/helper/launch.sh <pasta> --owner-pid
   <pid do serviço>`, que usa `open -n -g -j`. O ajudante sai sozinho quando o serviço sai. Isso troca o "filho do
   serviço" da tabela da seção 4 do plano: o ciclo de vida fica preso ao serviço pelo `--owner-pid`, e a permissão fica
   em nome do ajudante.
3. **Nenhum comando abre diálogo, salvo `permissions.request`.** Os outros conferem a permissão sem pedir e falham com
   `permission.missing`. O setup é quem pede, uma permissão por vez, com o motivo na tela.
4. **Agora, assinatura ad hoc.** Ela serve aos testes e ao desenvolvimento, que nunca usam o microfone de verdade.
5. **Recomendado para o uso diário: um certificado próprio, criado na máquina.** Ele é grátis e dá um DR estável. A
   pessoa cria o certificado uma vez; ninguém o cria por ela, e nada aqui toca as chaves:
   1. Abra o Acesso às Chaves (Keychain Access) e escolha **Acesso às Chaves > Assistente de Certificado > Criar um
      Certificado**.
   2. Nome: `Crowd Control Local`. Tipo de identidade: **Raiz autoassinada**. Tipo de certificado: **Assinatura de
      código**. Clique em **Criar**.
   3. No terminal, na checkout: `CROWD_CONTROL_HELPER_SIGN_IDENTITY="Crowd Control Local" pnpm helper:build`.
   4. Na primeira assinatura, o macOS pergunta se o `codesign` pode usar a chave. Clique em **Sempre Permitir**.
   5. Confira o DR: `codesign -d -r - "native/helper/build/Crowd Control.app"` deve mostrar `identifier
      "local.crowd-control.helper" and certificate leaf = H"…"`, e não `cdhash`.
   6. Rode `native/helper/measure-attended.sh` com a mesma variável: a etapa 8 prova que a permissão sobrevive a um
      novo build.
6. **Para levar a outro Mac: Developer ID.** Só ele passa pelo Gatekeeper sem aviso. Fica para quando houver
   distribuição.

## Consequências

- Com ad hoc, cada build é um app novo para o TCC: a permissão do microfone se perde, e o macOS pergunta de novo. A
  lista de Privacidade pode ganhar linhas repetidas de "Crowd Control". Nos testes automáticos isso não aparece, porque
  eles nunca usam o microfone de verdade.
- Trocar de ad hoc para o certificado próprio, ou do certificado para o Developer ID, pede as permissões uma vez mais.
- O serviço não é o pai do ajudante: ele não lê a saída nem o código de saída do processo. O canal é o socket de
  controle, e o log vai para `<pasta>/helper.log`.
- Um app aberto pelo LaunchServices fica registrado no banco do LaunchServices com o caminho da checkout. Mudar a
  checkout de lugar só pede um novo `pnpm helper:build`.

## Alternativas descartadas

- **Subir o ajudante como filho do serviço.** O responsável seria o VS Code: o diálogo e a lista de Privacidade
  mostrariam o VS Code, a descrição de uso lida seria a dele, e o ajudante herdaria tudo o que o VS Code já tem
  (medido acima). Mudar de janela ou de terminal mudaria quem responde.
- **Abrir mão da responsabilidade com `responsibility_spawnattrs_setdisclaim`.** Funciona no LLDB e no Chromium, mas é
  interface privada. Pode mudar ou sumir em qualquer versão do macOS.
- **Um `LaunchAgent` com `AssociatedBundleIdentifiers`.** Instala arquivo em `~/Library/LaunchAgents` e põe o ajudante
  para subir com a sessão, mesmo sem o VS Code. O assistente só deve ouvir com a extensão ativa (seção 11 do plano).
- **Só assinatura ad hoc.** A permissão se perde a cada build.
- **Developer ID já.** Pede a conta paga, e hoje só esta máquina usa o ajudante.

## A janela do assistente (construída na rodada 3)

A janela flutuante do VS Code foi medida e recusada: 1024 × 768, sem controle de tamanho, e fecha com a janela de onde
saiu. A cara fora do VS Code passa a ser uma janela do ajudante (seção 8 do plano). O protocolo está em
`native/helper/PROTOCOL.md`, seção "The assistant window". Decidido assim:

- **Dois modos, duas janelas, uma página.** O widget é um `NSPanel` que não ativa o app: nível flutuante, em todo
  espaço e sobre apps em tela cheia, fundo transparente, 360 × 140 por padrão. A janela é um `NSWindow` comum: nível
  normal, pode ser ampliada e entrar na tela cheia do macOS num espaço só dela. A mesma `WKWebView` passa de uma para a
  outra. Trocar o estilo de um painel já criado (tirar o `nonactivatingPanel`) não funciona bem no AppKit; duas janelas
  evitam isso. No modo janela o app aparece no Dock e no Cmd+Tab, como qualquer app; no widget, não.
- **O menu do botão direito é dado.** O serviço manda a lista (`window.setMenu`), e o clique volta como evento com o
  id. Cinco ids o ajudante também executa sozinho: maximizar, tela cheia, tamanho compacto, sempre na frente e ocultar.
  Uma entrada nova não pede mudança no Swift. Até o serviço mandar o menu, vale uma lista de reserva com rótulos em
  português.
- **O clique que passa e o botão direito.** O macOS deixa a janela receber todos os cliques ou nenhum
  (`ignoresMouseEvents`). Decidir clique a clique pediria um event tap, e o event tap pede a permissão de Monitoramento
  de Entrada. O ajudante decide pela posição do ponteiro, com um monitor global só de movimento do mouse, que não pede
  permissão:
  - na borda (12 pt), o widget recebe o clique: o botão direito abre o menu, e arrastar move;
  - com Option apertado, o widget inteiro recebe;
  - no meio, sem Option, o clique passa para o app de baixo.
  O limite: o botão direito no meio do widget só funciona com Option, ou quando o serviço torna o widget interativo
  (`window.setInteractive`).
- **O token** vai pelo socket de controle e entra no fragmento do endereço. O ajudante não o guarda em disco, não o
  registra em log e não o devolve em estado nem em evento.
- **Memória.** Modo, tamanho e posição de cada modo, e o "sempre na frente", ficam em `window.json` na pasta de dados.
- **Nos testes automáticos a janela é invisível:** alfa 0, nunca ativa o app, nunca muda a política de ativação, nunca
  entra em tela cheia, e o clique sempre passa. Por isso os testes não provam: a janela acima de outro app, sobre a tela
  cheia ou em todo espaço; o foco que fica onde a pessoa digita; o arrasto; o menu aparecendo de verdade; a tela cheia.
  A etapa 6b do `measure-attended.sh` confere tudo isso com a pessoa, e mede a memória dos processos do WebKit.

### Antes de construir: o que tinha sido anotado

O plano põe a cara numa janela flutuante do VS Code (seção 8). A raia da cara mede essa janela primeiro. Se ela não
ficar acima dos outros apps, a reserva é uma janela do próprio ajudante, mostrando a página `/assistant` do serviço.
Isto registra o que ela pede, lido no SDK do macOS desta máquina (`AppKit/NSWindow.h`) em 28/11/2026. Nada foi
construído nem medido.

- **O tipo de janela:** um `NSPanel` com o estilo `nonactivatingPanel`. O cabeçalho diz que esse painel "does not
  activate the owning application": clicar nele não tira o foco do app em que a pessoa trabalha. Com
  `hidesOnDeactivate = false`, ele não some quando outro app está na frente. O ajudante já é `LSUIElement`, então a
  janela não põe ícone no Dock.
- **O nível:** `NSFloatingWindowLevel` fica acima das janelas comuns de todos os apps. `NSStatusWindowLevel` fica
  acima também dos outros painéis flutuantes. O segundo cobre menus de outros apps, então o primeiro é o ponto de
  partida.
- **Todos os espaços e tela cheia:** `collectionBehavior` com `canJoinAllSpaces` (aparece em todo espaço do Mission
  Control), `fullScreenAuxiliary` ("can be shown with the fullscreen window", diz o cabeçalho), `stationary` (o Mission
  Control não a move) e `ignoresCycle` (o Cmd+` não passa por ela). Se ela aparece de fato sobre um app em tela cheia no
  macOS 27, e com o Stage Manager, só a medição diz.
- **Clique que atravessa:** `ignoresMouseEvents = true` deixa todo clique passar para o app de baixo, e vale para a
  janela inteira. A cara precisa de clique quando espera uma autorização (seção 9). Então o modo muda pelo estado: ela
  deixa o clique passar enquanto só ouve ou fala, e o recebe quando há um item para autorizar. O serviço manda a troca
  por um comando do ajudante. Seguir o mouse para alternar sozinha pediria um monitor global de eventos, que não precisa
  de acessibilidade para o mouse, mas é mais uma peça.
- **A página:** um `WKWebView` (WebKit, presente no SDK das ferramentas de linha de comando) abre
  `http://127.0.0.1:<porta>/assistant`. A janela é de primeiro nível, sem moldura de outro site: a regra
  `frame-ancestors` não se aplica. A origem da página é a do próprio serviço, que já passa nas conferências de `Host` e
  `Origin`. O nível do som chega pelo canal de eventos, como na aba do VS Code. A página não usa microfone: o áudio é do
  ajudante.
- **O token:** o mesmo caminho da tela embutida no VS Code (`docs/seguranca.md`). O serviço manda ao ajudante, pelo
  socket de controle (modo 0600 numa pasta 0700), um comando com o endereço e o token. O ajudante guarda o token só em
  memória e abre a página com o token no fragmento (`#token=…`). A página tira o fragmento e usa o cabeçalho
  `Authorization`. O token nunca vai na linha de comando (o `ps` mostra os argumentos), no ambiente, num arquivo ou num
  log do ajudante.
- **Permissões:** nenhuma. Mostrar uma janela não pede gravação de tela nem acessibilidade.
- **O que custa:** três comandos novos no protocolo (`panel.show` com endereço e token, `panel.hide` e
  `panel.setInteractive`), a janela, e o WebKit ligado ao ajudante. Cada `WKWebView` sobe um processo de conteúdo à
  parte. A memória que isso soma ao ajudante (hoje 9,8 MB) não foi medida.
- **O que medir antes de construir:** se a janela fica acima de um app em tela cheia e em todo espaço; se o clique num
  painel que não ativa leva o foco do teclado para a página; e quanto o WebKit soma de memória.

## Rodada 5: a captura sempre pela unidade de voz

A sessão ao vivo com a pessoa mostrou a captura falhando (-10875) e o assistente surdo por 3 minutos. As medidas da
causa estão em `docs/assistente/medicoes-ajudante.md`, seção "Rodada 5". Decidido:

- **A captura sempre usa a unidade de voz do macOS.** O ajuste `voiceProcessing` liga ou desvia o processamento
  (`isVoiceProcessingBypassed`), na hora, sem refazer o motor. Refazer o motor custava 1,5 s e uma pausa na fala. Isto
  muda a seção 10 do plano, que deixava o modo de voz desligado na escuta da chamada: a unidade agora roda sempre que
  o microfone está aberto, só desviada. Se a unidade desviada ainda abaixa o som dos outros apps é medida da sessão
  assistida. Se abaixar, a saída é o abaixamento mínimo, já o padrão, ou voltar a trocar de motor só fora das falas.
- **A fala troca de motor sem buraco**, e o microfone só conta como ligado quando entrega áudio. Uma falha volta como
  estado ao pipeline e em voz alta na sessão, nunca em silêncio.

## Rodada 6: o canal 0 e o motor simples de volta

A unidade desviada da rodada 5 parecia funcionar, mas o microfone entregava só zeros. As medidas estão em
`docs/assistente/medicoes-ajudante.md`, seção "Rodada 6". Decidido:

- **A captura converte só o canal 0** quando o motor entrega mais de 2 canais. A unidade de voz entrega 9 canais iguais,
  e o conversor não sabe misturar 9 canais sem mapa.
- **Sem o modo de voz, a captura volta ao motor simples de entrada.** Desviada, a unidade entrega o som 35 dB mais baixo.
  Trocar o modo de voz volta a trocar de motor, com uma pausa de cerca de 0,6 s na fala. Por isso o pipeline deixa o
  modo de voz sempre ligado com o microfone aberto.
- **Ligado quer dizer som.** O ajudante recusa um início cujo primeiro trecho fica abaixo de -90 dBFS, e o pipeline só
  chama o microfone de ligado com níveis acima disso. O teste dos dispositivos mede o nível, nunca bytes.

## Rodada 7: a conversa aberta e a vida dos processos

As medidas estão em `docs/assistente/medicoes-ajudante.md`, seção "Rodada 7". Decidido:

- **A janela de conversa é um toque de escuta que abre depois da resposta**, 400 ms depois do fim do som, e recomeça a
  cada janela. Ele não abre enquanto o assistente fala nem enquanto o pedido da chamada ainda não chegou.
- **Silêncio é silêncio digital.** O ajudante recusa só um início sem nenhuma amostra diferente de zero, e o pipeline
  conta como som qualquer nível acima de -110 dBFS. O limite de -90 dBFS da rodada 6 recusava um microfone quieto.
- **A permissão do microfone que falta é um estado**, com motivo próprio, conferido a cada 5 s. Nenhuma tentativa
  repete sem espera.
- **A árvore de processos segue o dono.** A ferramenta é dona do serviço, e o serviço é dono do ajudante e do
  processo de voz. Cada um para quando o dono some, de qualquer jeito que ele suma.
- **Dois comandos novos:** `play.tone`, um som curto gerado na hora, no volume da fala; e `url.open`, só para endereços
  `http` e `https`. O `app.open` também acha um app pelo nome que a pessoa vê. O pipeline exporta um objeto `desktop`
  no formato que o serviço espera (`AssistantDesktop`), e uma recusa do ajudante chega como erro com o código dele.

## Rodada 8: a janela compacta é um círculo de vidro que recebe o mouse

As medidas estão em `docs/assistente/medicoes-ajudante.md`, seção "Rodada 8". Decidido:

- **A janela recebe o mouse.** Saíram a borda de 12 pt e a regra do Option. O painel continua sem virar a janela
  principal: recebe o clique sem tirar o foco do que a pessoa digita.
- **A página marca onde se arrasta.** Um elemento dentro de `[data-window-drag]` move a janela, menos os controles e
  o que estiver dentro de `[data-window-no-drag]`. O ajudante põe o script na página e move a janela.
- **A dica chega pela ponte do ajudante.** Com a janela fora de foco, o ajudante entrega a posição do mouse à página
  e dispara os eventos de entrada e saída. A página usa `data-window-hover`, nunca `:hover`, para o que precisa
  aparecer no widget.
- **Compacta, é um círculo:** quadro quadrado, de 168 pt (120 a 360) (since round 12: 240 pt, 160 to 480), com o vidro (`hudWindow`, desfoque do que está
  atrás, seguindo a aparência do sistema), a página e a sombra recortados no círculo. Um retângulo guardado por um
  ajudante antigo volta quadrado. Maximizada e em tela cheia, ela fica opaca, com o fundo da página: o vidro foi
  pedido para o widget, e o texto longo lê melhor sobre fundo firme.

## Rodada 10: o espectro do som para a cara

As medidas estão em `docs/assistente/medicoes-ajudante.md`, seção "Rodada 10". Decidido:

- **O ajudante mede o espectro onde o som está**: o que o microfone ouve, depois da unidade de voz, e a fala do
  assistente, como é tocada. São 24 faixas em mel, de 80 Hz a 8 kHz, cada uma de 0 a 1 numa escala de decibéis com
  piso, medidas com o Accelerate no ritmo dos níveis.
- **Em mel, não em log.** Com a janela de 64 ms, um tom abaixo de uns 280 Hz acendia as faixas vizinhas no log. Em mel,
  um tom acende só a faixa dele.
- **O espectro vai junto com os níveis**, na mesma mensagem e no mesmo canal, e segue a mesma regra: nunca vai para o
  registro de eventos nem para o disco, e só chega à cara local. São 24 energias grossas, 30 vezes por segundo, das
  quais não se reconstrói a fala.
- **Cada entrega de som se espalha pelo tempo dela.** As unidades de áudio entregam cerca de 100 ms de uma vez, e o
  relógio de 33 ms achava o espectro vazio duas vezes em três.

## Rodada 11: o nível em todo quadro e a escala da fala

As medidas estão em `docs/assistente/medicoes-ajudante.md`, seção "Rodada 11". Decidido:

- **O nível segue o mesmo relógio do espectro.** `input` e `output` são o RMS do som espalhado desde o quadro anterior.
  Antes, dois quadros em três vinham em zero enquanto o assistente falava, e a linha piscava.
- **A escala da fala vai de -72 a -22 dBFS.** O teto é o p99 da faixa mais forte da voz real no volume padrão (0,8).
  Com -80 a -30, o grave ficava quase sempre perto do teto.
- **Uma captura nova começa um trecho de fala novo.** O serviço manda `capture.reset` ao processo de voz antes de cada
  `capture.start`. Antes, uma fala cortada pelo fim de uma captura engolia o começo da fala seguinte, e a pessoa
  falando por cima do assistente se perdia.

## Round 12: dragging by the face, a larger circle and a glass to choose

Decided:

- **The drag does not wait for the page.** Before, the page told the helper asynchronously, and the helper called
  `performDrag` with a press the web view had already taken. On the real window the circle did not move. Now the page
  reports the rectangles of its drag areas and of its controls whenever it changes. At the press, the helper decides at
  once and follows the mouse itself. A press on a control, or one that does not move, reaches the page.
- **The position is kept.** The window stores its place after every drag. A place off every screen comes back in the
  default corner. The live tool keeps the window state in `.local/assistant-live/window.json`.
- **The compact circle is 240 pt** (160 to 480). A stored size equal to the old default (168) becomes the new default;
  any other size is kept, within the limits.
- **Larger and Smaller in the menu** (`window.larger` and `window.smaller`, 40 pt at a time). The edge cannot be
  grabbed: the circle touches its square at four points only, and the corners pass the clicks through.
- **The glass is chosen while the window is open** (`window.setGlass`, and `--glass` in the live tool). The list holds
  only the system materials that AppKit does not describe as opaque. The default stays `hudWindow` until the choice is
  made by eye.

## Round 12: the rest of a request while the assistant thinks

Decided:

- **A continuation tap opens at the end of every request's audio**, for 4 s (the service's `CONTINUE_WINDOW_MS`): at a
  tap's `ptt.closed` and at a `wake` that carries the request. Before, the tap opened only after the spoken answer, and
  speech that came back during the thinking was neither announced nor transcribed. The spoken answer closes the tap,
  unless the person is already speaking in it. A request the person ended (releasing the key, or tapping again) opens
  no continuation.
- **A speech that starts before the previous request's text arrives waits for that text.** Its `speech_started`
  reaches the port right after the request, in the order of the audio, so the service can join the two pieces. If the
  text does not come within 15 s, it goes out anyway.
- **Waiting for a yes or a no, the window ends on a short silence**: the service sends `endOfSpeechMs: 400` in
  `follow_up`, and the pipeline passes it to the tap's `ptt.open`.
