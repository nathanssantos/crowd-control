# ADR-0024 — Terminal embutido só para o que o painel propõe

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**, menos a regra de onde nasce o comando: a tela manda o id, e o
  comando nasce no serviço
- **Data:** 25/11/2026

## Contexto

Parte do setup exige digitar num prompt: entrar numa conta do Claude Code, entrar no `gh`, instalar uma versão do
Node com o `nvm`. Até aqui o painel mostrava o comando e mandava a pessoa abrir um terminal. O plano pede um terminal
dentro da tela de configuração.

Um terminal no navegador é o recurso mais perigoso que o serviço pode ter. Se qualquer página conseguir abrir um,
ela roda o que quiser na máquina.

## Decisão

1. **A tela nunca manda um comando.** Ela pede um terminal pelo que ele é: entrar numa conta (`account_login`, com o
   id da conta) ou consertar um item do diagnóstico (`setup_fix`, com o projeto e o nome do item). O serviço monta o
   comando do lado dele.
2. **O comando de um item sai do diagnóstico da skill.** O serviço só oferece um conserto quando o texto inteiro, ou
   um único trecho entre crases, é um comando de setup: começa por um programa conhecido (`gh`, `nvm`, `claude`,
   `brew`, `npm`, `az` e poucos outros), traz um verbo de setup (`login`, `install`, `add`, `use`) e só tem palavras
   simples. Encadear comandos, redirecionar, substituir, ou deixar um `<valor>` para preencher desqualifica. A regra
   mora em `packages/core/src/setup.ts`, com teste.
3. **Abrir é um clique explícito, com o comando à vista.** A linha do item mostra o comando antes do botão.
4. **O comando roda no shell da pessoa, com o perfil dela** (`zsh -l -i -c`), para o `nvm` e o `PATH` dela valerem.
   O ambiente perde as variáveis do painel, de um agente pai e do gerenciador de pacotes.
5. **A abertura é em dois passos.** O pedido devolve um bilhete que vale uma vez e por 30 segundos. O processo só
   nasce quando a tela conecta o WebSocket do bilhete, no tamanho da tela.
6. **Mesma proteção de toda a API.** Cookie da instalação, `Host` conhecido e `Origin` do painel, também no WebSocket.
7. **Fecha com o painel.** Fechar a aba, sair da tela de configuração ou cair a conexão encerra o comando. Parar o
   serviço encerra todos. No máximo quatro ao mesmo tempo.
8. **Toda abertura fica na auditoria,** como evento: para que era, o comando, a pasta, como terminou e o código de
   saída. O que foi digitado e o que o comando respondeu nunca são gravados.
9. **xterm.js e node-pty, com versões fixas** (`@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `node-pty` 1.1.0). O
   xterm fica num pedaço do painel carregado só quando o terminal abre.

## Consequências

- Um projeto pode propor um comando de setup no próprio adaptador. Quem decide rodar é a pessoa, vendo o comando. É
  o mesmo nível de confiança de rodar o `doctor.py` do projeto, que o painel já roda.
- O `node-pty` 1.1.0 publica o `spawn-helper` do macOS sem permissão de execução. O serviço corrige isso no primeiro
  uso.
- O terminal aceita o teclado inteiro, inclusive Tab. F6 sai dele, e a tela diz isso.
- Windows não foi provado.

## Alternativas descartadas

- **Um shell livre na tela.** É exatamente o controle remoto que a segurança proíbe.
- **Aceitar o comando vindo da tela, conferido por lista.** A lista passaria a ser a única barreira contra um pedido
  forjado. Pelo propósito, a tela não tem como pedir nada fora do que o serviço já sabe.
- **Mandar copiar o comando para o terminal do sistema.** Continua valendo nos diálogos, mas não serve a quem não
  programa.
