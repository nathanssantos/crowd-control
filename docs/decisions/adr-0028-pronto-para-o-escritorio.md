# ADR-0028 — Pronto para o escritório: a política do projeto vale no motor, e o modo guiado só muda a tela

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

Um time quer dizer, num arquivo do repositório, o que um agente nunca faz naquele projeto e em que modo ele começa.
O painel já perguntava as permissões pela tela, e o modo padrão era uma configuração da pessoa. Faltava o que é do
projeto, e faltava a garantia de que nada na tela passa por cima disso.

## Decisão

1. **A política mora em `.claude/crowd-control.json`,** no bloco `permissions`, ao lado das ações. É versionada com o
   código, e quem revisa o repositório vê quem mudou o quê.
2. **As regras de negação vão para o motor.** O serviço as passa ao Claude Code em `disallowedTools`, no formato das
   regras dele. O Claude Code aplica a negação em todo modo, antes de perguntar. O painel não tenta reconhecer as
   regras por conta própria.
3. **O que uma regra barrou não tem aprovação.** Vale a ADR-0013: só o que o classificador nega vira pedido de
   autorização.
4. **O modo inicial do projeto vence o padrão do painel** nas sessões novas, e a troca do padrão não mexe nas sessões
   desse projeto. A pessoa ainda troca o modo de uma sessão pelo cabeçalho.
5. **O arquivo é lido a cada início do agente.** Não há cópia guardada que possa ficar para trás do repositório.
6. **O que está errado no arquivo não vale, e a tela diz.** Nada de "melhor esforço" silencioso numa regra de
   segurança.

7. **O modo guiado é uma configuração do painel, de quem usa.** Ele muda a tela: palavras comuns no lugar da
   conversa técnica, formulários para os pedidos comuns, botões grandes para responder. Ele não muda o que o agente
   pode fazer, nem a política do projeto.
8. **Os formulários vêm das ações do projeto.** Cada lacuna do pedido vira um campo. O texto montado aparece antes do
   envio, e só o clique envia. Não há formulário sem ação declarada: o projeto decide o que é comum.

## Consequências

- Uma regra escrita no repositório protege toda máquina que roda o painel, sem configurar nada na máquina.
- Uma sessão que já está com o agente no ar segue com as regras do início dele. A tela diz que a mudança vale a partir
  do próximo início.
- O formato das regras é o do Claude Code. Se ele mudar, muda para o terminal também.
- No modo guiado a pessoa não vê o comando antes de aprovar, a não ser que abra os detalhes. A frase diz o tipo de
  ação e o arquivo. Quem precisa do comando usa o modo completo.

## Alternativas descartadas

- **Conferir as regras no painel, na função de permissão.** Não cobre o modo automático, em que o classificador aprova
  sem perguntar, e seria reimplementar o reconhecimento de regras do Claude Code.
- **Gravar as regras em `.claude/settings.json` do projeto.** Mexe num arquivo que é do Claude Code e do time, e a
  regra passaria a valer também fora do painel, sem o time ter pedido.
- **Tratar o modo inicial como teto.** Fica como pergunta aberta: hoje a pessoa ainda pode trocar o modo de uma sessão.
