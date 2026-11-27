# ADR-0028 — Pronto para o escritório: a política do projeto vale no motor, e o modo guiado só muda a tela

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**, menos o assistente do adaptador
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

9. **O assistente do adaptador lê o esquema das skills,** em `setup-project/projeto.schema.json`. O painel não guarda
   uma cópia do formato do `projeto.json`: quem conhece o formato são as skills, e o esquema anda com elas. Sem
   esquema, o painel não escreve o arquivo. O dono do produto confirmou em 25/11/2026: o esquema mora no repositório
   das skills.
10. **O serviço monta o arquivo e a tela o mostra inteiro antes de gravar.** A gravação leva a versão lida e é recusada
    se o arquivo mudou. As chaves que o esquema não descreve ficam como estão. Nada vai para o git sem a pessoa.
11. **A acessibilidade se mede por uma varredura automática no ponta a ponta,** nos dois temas, mais provas de teclado.
    Uma exceção à varredura nomeia a regra e o elemento, nunca a regra inteira, e tem um teste que prova o motivo
    (`docs/acessibilidade.md`).

## Como se prova

- **A negação no motor de verdade, provada em 25/11/2026,** com o Agent SDK 0.3.332 numa pasta de rascunho. Com
  `disallowedTools: ['Bash(echo:*)']`, o Claude Code recusou o comando `echo` nos modos `default`, `auto` e
  `bypassPermissions`. Nos três, a resposta foi "Permission to use Bash with command … has been denied.", e a função
  de permissão do painel nunca foi chamada.
- O resto se prova pelos testes do serviço, do motor simulado e pelo ponta a ponta (`e2e/permission-policy.spec.ts`).

## Consequências

- Uma regra escrita no repositório protege toda máquina que roda o painel, sem configurar nada na máquina.
- Uma sessão que já está com o agente no ar segue com as regras do início dele. A tela diz que a mudança vale a partir
  do próximo início.
- O formato das regras é o do Claude Code. Se ele mudar, muda para o terminal também.
- Enquanto as skills não publicarem o esquema, o assistente do adaptador não aparece para nenhum projeto real. O
  esquema de exemplo do painel serve de proposta.
- No modo guiado a pessoa não vê o comando antes de aprovar, a não ser que abra os detalhes. A frase diz o tipo de
  ação e o arquivo. Quem precisa do comando usa o modo completo.

## Alternativas descartadas

- **Conferir as regras no painel, na função de permissão.** Não cobre o modo automático, em que o classificador aprova
  sem perguntar, e seria reimplementar o reconhecimento de regras do Claude Code.
- **Gravar as regras em `.claude/settings.json` do projeto.** Mexe num arquivo que é do Claude Code e do time, e a
  regra passaria a valer também fora do painel, sem o time ter pedido.
- **Escrever o formato do `projeto.json` dentro do painel.** Ficaria para trás das skills na primeira mudança delas, e
  o painel passaria a inventar campos.
- **Rodar a skill `setup-project` para gravar.** Ela conversa com a pessoa no terminal e não tem um comando que
  receba os valores prontos. O painel só monta e grava o JSON que o esquema descreve, sem reimplementar o diagnóstico.
- **Tratar o modo inicial como teto.** Recusado pelo dono do produto em 25/11/2026: o modo inicial é só o começo, e a
  pessoa troca o modo de uma sessão pelo cabeçalho. Uma chave `maxMode` pode entrar mais tarde, se o time pedir um
  teto.
