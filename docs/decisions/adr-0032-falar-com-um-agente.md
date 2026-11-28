# ADR-0032 — Falar com um agente pelo ditado do VS Code

- **Estado:** aceita
- **Data:** 28/11/2026

## Contexto

A pessoa quer mandar o pedido a um agente falando, sem digitar. A conversa fica no terminal, com o próprio Claude
Code ([ADR-0029](adr-0029-extensao-do-vscode.md)). O pedido precisava de uma solução gratuita e confiável, e de um
lugar claro para o botão.

Lido no VS Code 1.148 instalado (pasta `Contents/Resources/app/out`, só leitura) e medido na prova:

- O ditado no terminal são dois comandos: `workbench.action.terminal.startVoice` ("Start Dictation in Terminal") e
  `workbench.action.terminal.stopVoice` ("Stop Dictation in Terminal"). O primeiro também para, se já está gravando.
  Os nomes `workbench.action.terminal.startDictation` e `stopDictation` só existem como chave de tradução desses
  títulos: a lista de comandos do VS Code não os tem.
- O motor embutido roda no próprio computador. O áudio sai do microfone na janela (`getUserMedia`, 16 kHz, mono). A
  transcrição roda num processo à parte do VS Code (`localTranscriptionMain`), com o modelo
  `nemotron-3.5-asr-streaming-0.6b`. Medido nesta máquina: o modelo tem 757 MB e o motor que o roda, 70 MB. Os dois
  ficam na pasta de usuário do VS Code e baixam uma vez.
- O embutido roda em macOS com Apple silicon, Linux (x64 e arm64) e Windows (x64 e arm64). Não roda em Mac com Intel.
  Ele não pede conta do Copilot. Ele respeita `dictation.enabled`.
- O texto entra no terminal pelo `sendText` sem quebra de linha: nunca aperta Enter.
- O ditado para sozinho quando outro terminal fica ativo, quando o terminal fecha, aos 20 min, e quando a pessoa
  clica no microfone que ele desenha no terminal.
- A dica de idioma é `agents.voice.language`. Português é o valor `pt`, que o VS Code lê como `pt-PT`. Com a dica
  automática, o VS Code usa o idioma da própria interface, não o do sistema.
- Medido com um microfone simulado: com a dica `pt` ou `pt-BR`, o ditado não transcreve nada e para depois de um
  minuto ("transcription stream stalled for 60000ms"). Com `en` ou a automática numa interface em inglês, ele
  transcreve: "fix the total of the cart" virou "fix the total of the card". A fala em português, com a dica
  automática, sai trocada: "corrige o total do carrinho" virou "Toda do curso".
- Com `dictation.experimental.llmCleanup` ligado (o padrão), o VS Code manda o TEXTO transcrito a um modelo do
  Copilot para limpar. O áudio não vai.
- O comando do VS Code some da paleta quando os recursos de IA estão desligados (`chat.disableAIFeatures`). Chamado
  pela extensão, ele roda assim mesmo: a prova roda com esse ajuste desligado.
- Nenhuma API diz à extensão se o ditado está gravando. Os menus e as teclas leem a chave `terminalDictationInProgress`.

## Decisão

1. **O motor é o ditado do VS Code.** A extensão não grava áudio nem leva modelo. Ela só foca o terminal certo e chama
   `startVoice` ou `stopVoice`.
2. **O microfone fica na sessão.** Cada sessão de "Sessões" e cada sessão que espera em "Precisa de você" tem a ação
   "Falar com esta sessão". Ela acha o terminal da sessão como "Ir para o terminal" acha (a cadeia de processos, depois
   a pasta), foca esse terminal e começa o ditado nele. Enquanto grava, a mesma linha mostra "Parar de gravar".
3. **Uma sessão fora do VS Code não tem microfone.** O ditado só chega a um terminal do VS Code.
4. **A barra de status mostra a gravação**: "● Gravando · <projeto>", com o nome da sessão no nome acessível. Clicar
   para o ditado.
5. **⌥⌘V liga e desliga o ditado no terminal com o foco** (Ctrl+Alt+V no Linux e no Windows). É a tecla que o VS Code
   já usa para ditar no editor. A ⌥⌘M, proposta antes, não tem atalho no VS Code, mas o menu Janela do VS Code no macOS
   tem "Minimizar" (⌘M), e o macOS costuma ligar ⌥⌘M a "Minimizar todas". Isso não foi medido: por isso a troca.
6. **Enviar é sempre da pessoa.** O texto entra na entrada do Claude Code. A pessoa confere e aperta Enter. Não existe
   ajuste para enviar sozinho.
7. **"Crowd Control: Preparar o ditado"** mostra o estado (o ditado roda nesta máquina? `dictation.enabled`, a dica de
   idioma, a limpeza por modelo) e oferece, só num clique, desligar a limpeza. Nenhum ajuste do VS Code muda sem esse
   clique. Ela não oferece a dica `pt`, porque essa dica faz o ditado parar de transcrever. Com a dica em português,
   ela avisa e oferece voltar ao automático.
8. **Onde o embutido não roda**, o microfone diz isso e aponta a extensão VS Code Speech, que traz o ditado ao VS Code.
   Não existe motor de reserva nosso.

## Consequências

- O ditado é gratuito e o áudio não sai da máquina. O primeiro uso baixa o modelo (cerca de 830 MB).
- **Português ainda não funciona bem no ditado embutido do VS Code 1.148.** O microfone, a gravação e a entrada do
  texto funcionam. O que falha é a transcrição em português. Isso é do VS Code, e a escolha do motor fica de pé para
  quando ele melhorar. Se a prova com a voz da pessoa confirmar a falha, a alternativa mais próxima é o `/voice` do
  Claude Code, com o custo de privacidade descrito abaixo.
- O ditado do VS Code é marcado como experimental. Um VS Code novo pode mudar os comandos. A prova automática pega isso.
- A barra de status é nossa e não vê o ditado parar sozinho. Ela some quando paramos, quando outro terminal fica ativo,
  quando o terminal fecha e aos 20 min. Se a pessoa parar pelo microfone dentro do terminal, a barra fica até o próximo
  clique nela, que só confirma a parada. Os botões da linha e as teclas sempre leem o estado certo.
- Numa rodada da prova, parar logo depois de começar, antes de o ditado ouvir a primeira palavra, não parou o ditado
  do VS Code. A causa provável é o modelo ainda carregando. A prova agora para só depois de ouvir a palavra.
- Com a limpeza ligada e o Copilot conectado, o texto ditado vai a um modelo do Copilot. "Preparar o ditado" deixa
  desligar isso.

## Alternativas descartadas

- **O `/voice` do próprio Claude Code.** É gratuito, não gasta token e entende português (`language: pt`). Mas o áudio
  vai aos servidores da Anthropic, e ele grava segurando a barra de espaço dentro do programa. Uma extensão não
  consegue segurar essa tecla.
- **whisper.cpp.** Roda no computador, mas a extensão teria de gravar o microfone e levar o modelo. Isso é o que o VS
  Code já faz.
