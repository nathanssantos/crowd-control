# ADR-0009 — Fluxo genérico: um modelo, várias fontes

- **Estado:** aceita. Os sinais se confirmam na fase 0
- **Data:** 25/11/2026

## Contexto

O painel precisa mostrar em que passo um trabalho está, qual vem depois e quais rodam em paralelo. Isso vale para o
loop, que é o caso principal, e para qualquer skill ou fluxo com mais de um passo, inclusive os que ainda não existem.

As skills são texto para um agente seguir. Elas não emitem "passo 3 de 9". O que o Claude Code emite são fatos: uma
skill foi chamada, um subagente começou, um comando rodou, uma tarefa da lista do agente mudou de estado. Algumas
skills, como o loop, já guardam o próprio estado em arquivo.

## Decisão

1. **Um modelo só:** um grafo com níveis. Nós com estado, setas de ordem e de dependência, raias e nós dentro de nós.
   O modelo não conhece skill nenhuma.
2. **Quatro fontes, que se somam:**
   - a estrutura observada na sessão, que não pede nada;
   - a lista de tarefas do agente, que não pede nada;
   - o fluxo declarado pela skill, num `flow.json` ao lado dela;
   - o estado gravado pela skill, lido de um script em JSON.
3. **Sinal natural antes de marcador.** O painel descobre o passo atual pelo que a skill já faz ali. O marcador
   explícito fica para o passo sem ação própria.
4. **Confirmado ou suposto.** Todo nó diz como o painel sabe o estado dele. Passo sem sinal nunca aparece como feito.
5. **O fluxo é só leitura.** Quem decide o próximo passo é a skill. No loop, a lista do que pode começar vem do script
   do loop, não de uma regra do painel.
6. **Duas apresentações do mesmo dado:** o grafo e a lista de passos.

O `flow.json` mora no repositório das skills, junto da skill que descreve. Um teste confere cada passo contra os
títulos do `SKILL.md`.

## Consequências

- Qualquer sessão tem um fluxo, mesmo sem declarar nada. Ele melhora conforme a skill declara mais.
- O loop, a construção, a revisão e a entrega usam o mesmo desenho. O assistente de setup também.
- O painel não ganha uma tela por skill. Skill nova não muda código do painel.
- Sessão aberta no terminal também tem fluxo, porque os hooks de observação trazem os mesmos fatos.
- O fim de uma skill que roda na conversa principal é sempre suposto, porque o Claude Code não avisa esse fim.
- Há um arquivo a mais para manter por skill. O teste dos títulos segura o descompasso.
- A lista de tarefas do agente depende de ferramentas que não vêm ligadas em todo modelo. O painel as liga nas
  sessões que gerencia.

## Alternativas descartadas

- **Uma tela feita à mão para cada skill.** Fica bonita para o loop e não serve ao resto. Cada skill nova pediria
  código no painel.
- **Exigir que toda skill avise cada passo.** Põe instrução nova em toda skill, e o desenho passa a depender de o
  agente lembrar de avisar.
- **Tirar os passos dos títulos do `SKILL.md`, sem declaração.** Os títulos são texto para o agente. Nem todo título é
  um passo, e a ordem do texto nem sempre é a ordem de execução. Os títulos ficam só como âncora do teste.
- **O painel calcular o próximo item do loop.** Duplicaria a regra de modo e de raia que o script do loop já tem.
- **Só o grafo, sem a lista.** Um grafo sozinho não serve a leitor de tela nem a tela pequena.
