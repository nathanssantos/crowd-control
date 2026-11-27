# ADR-0026 — A casca Electron: bandeja, serviço à parte e janela trancada

- **Estado:** aceita. Sem assinatura da Apple, por decisão; só macOS por enquanto
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

A ADR-0002 pediu uma casca para instalar sem terminal: ícone na bandeja que sobe o serviço e abre o painel, com o
serviço num processo à parte. A janela da casca carrega o painel, que conversa com um serviço capaz de rodar agentes.

## Decisão

1. **`apps/desktop`, com Electron 45.3.0 fixo.** O build da casca não entra no `pnpm gate`. O gate roda só os testes
   das regras dela, que não importam o Electron.
2. **O serviço é um processo à parte.** Em desenvolvimento, é o mesmo comando do terminal, no Node do repositório. No
   aplicativo, é o serviço empacotado, rodado pelo próprio binário com `ELECTRON_RUN_AS_NODE`. Ele não morre se a
   casca cair, e a casca seguinte o encontra.
3. **A casca só confia num serviço que prova ser o dela.** O serviço grava `service.json` (pid e porta) na pasta de
   dados, com acesso só do dono. A casca usa um serviço já no ar só se o pid está vivo e a porta responde como o
   painel. Ela entrega o token só ao processo que acabou de iniciar, ou a esse serviço provado. Porta tomada por
   outro programa: a casca avisa e não inicia nada.
4. **A janela entra pelo cookie, não pelo link.** O token vai para um cookie `HttpOnly` da sessão da janela. O
   endereço nunca o carrega.
5. **A janela é trancada.** `contextIsolation`, `sandbox` e `webSecurity` ligados, `nodeIntegration` e `webview`
   desligados, sem preload. A sessão só carrega o endereço do serviço em `127.0.0.1`. Link de fora abre no navegador
   do sistema. Navegar para fora, anexar `webview` ou pedir permissão além de notificação e cópia é recusado.
6. **Bandeja:** abrir o painel, iniciar ou parar o serviço, abrir ao entrar no sistema e sair. Parar o serviço, ou
   sair, com agentes trabalhando pede confirmação e diz quantos param. Um serviço aberto fora do aplicativo não se
   para pela bandeja.
7. **Uma instância só.** Abrir de novo traz a janela que existe.
8. **Fechar a janela não para nada.** A casca fica na bandeja.
9. **O `PATH` do serviço é o do shell de login da pessoa,** para ele achar `claude`, `gh` e o Python, mesmo aberto
   pelo Finder.
10. **Imagem local sem assinatura:** `pnpm --filter @crowd-control/desktop dist:mac` gera o `.dmg`.

## Consequências

- O aplicativo passa de 800 MB, quase tudo o binário do Claude Code que vem com o Agent SDK. O `.dmg` tem 320 MB.
- O binário aceita rodar como Node (`ELECTRON_RUN_AS_NODE`). Para tirar isso, o serviço vai para um `utilityProcess`
  e o fusível de rodar como Node sai. Isso não depende de assinatura da Apple: a assinatura local do próprio
  empacotador basta. Fica como item da fase 6.
- **O aplicativo não terá assinatura da Apple** (decisão de 25/11/2026). Uma imagem gerada na própria máquina abre
  normalmente. Uma imagem baixada de outro lugar abre só depois de a pessoa liberar em Ajustes do Sistema, Privacidade
  e Segurança, "Abrir mesmo assim". O guia de entrada explica esse passo. Sem assinatura também não há atualização
  automática pelo mecanismo do macOS: a atualização é instalar a imagem nova por cima, e os dados ficam na pasta do
  usuário, fora do aplicativo.
- O download do Electron e do que o empacotador baixa usa os certificados do sistema (`--use-system-ca`). Numa rede
  que inspeciona o TLS, o Node não confia na autoridade da empresa sem isso. A soma de verificação do Electron é a
  fixada no pacote.

## Como se prova

`pnpm --filter @crowd-control/desktop proof` abre a casca com o motor simulado numa pasta de rascunho e confere catorze
pontos: a janela abre o painel, sem token no endereço, abre a configuração da máquina com os arquivos carregados sob
demanda, todo arquivo do painel é servido (também depois de recarregar numa tela interna), um arquivo que falta
responde 404, a janela é isolada e sem Node, não alcança fora da máquina, não navega para fora, o serviço roda noutro
processo, a segunda cópia cede à primeira, fechar a janela mantém o serviço e sair
para o serviço que ela iniciou. Com `CROWD_CONTROL_PROOF_APP` apontando o binário do `.app`, confere o aplicativo
empacotado.

## Alternativas descartadas

- **Tauri.** Já descartado na ADR-0002: o SDK exige Node.
- **`utilityProcess` agora.** O serviço morreria junto com a casca, e os agentes também.
- **Abrir o painel no navegador do sistema.** Funciona, e é o que o comando de terminal faz. A casca existe para
  quem não quer terminal, e a janela própria permite trancar a navegação.
