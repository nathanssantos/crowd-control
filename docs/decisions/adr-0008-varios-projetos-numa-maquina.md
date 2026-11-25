# ADR-0008 — Vários projetos numa máquina: isolamento por projeto, arbitragem pela máquina

- **Estado:** aceita. O mecanismo da fila se confirma na fase 0
- **Data:** 25/11/2026

## Contexto

O painel orquestra vários projetos ao mesmo tempo. Cada projeto tem as suas skills, as suas regras e as suas fontes.
Todos disputam a mesma máquina e o mesmo plano do Claude: dois portões inteiros juntos deixam a máquina lenta, dois
testes de ponta a ponta podem usar as mesmas portas, e todas as sessões gastam o mesmo limite.

O modo de um loop já limita os agentes dentro daquele loop. Nada limita a soma entre projetos.

## Decisão

1. **Isolamento por projeto.** Toda sessão nasce no diretório de um projeto e carrega só a configuração dele. Política
   de permissão, fontes, ações, loops e worktrees são do projeto.
2. **Uma visão para todos.** A caixa de atenção, a árvore de agentes, a lista de tarefas e o plano são únicos. Todo
   item diz de que projeto vem.
3. **Orçamento da máquina.** Há um teto de sessões e de agentes ao mesmo tempo, somando todos os projetos. Ele vale por
   cima do modo de cada loop.
4. **Fila de trabalho pesado.** Os comandos pesados vêm do adaptador de cada projeto. O projeto declara os recursos
   exclusivos de cada um (portas, contêineres). O serviço local segura a chamada até o recurso ficar livre.

## Consequências

- Dá para tocar vários projetos sem um derrubar o teste do outro.
- O tempo medido de um portão volta a ser confiável, porque ele não divide a máquina com outro.
- Uma sessão na fila parece parada. A árvore precisa dizer "na fila da máquina", com o que ela espera.
- Sessão aberta no terminal fica fora da fila. O painel só avisa quando ela colide com outra.
- O projeto precisa declarar os recursos exclusivos. Sem a declaração, a fila usa a regra padrão: um trabalho pesado
  por vez.

## A confirmar na fase 0

A chamada fica presa na função de permissão (`canUseTool`), que a documentação diz poder ficar pendente sem prazo. As
funções de hook têm prazo e não servem para segurar. Falta confirmar:

- Se um hook `PreToolUse` consegue mandar para a função de permissão um comando que uma regra do projeto já
  liberou. Se não conseguir, a alternativa é negar a chamada com a mensagem "na fila", e avisar a sessão quando o
  recurso ficar livre.

## Alternativas descartadas

- **Um serviço local por projeto.** Isola bem, mas ninguém enxerga a soma. A colisão entre projetos seguiria sem dono.
- **Só avisar da colisão, sem fila.** Mais simples, mas deixa para a pessoa o trabalho que o painel existe para tirar.
- **Deixar o limite só com o modo do loop.** O modo não sabe que existe outro projeto rodando.
