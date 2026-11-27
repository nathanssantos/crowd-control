# ADR-0023 — Orçamento de agentes da máquina e fila de trabalho pesado

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

A ADR-0008 decidiu que a máquina arbitra os projetos: um teto de agentes somando tudo, e uma fila para o trabalho
pesado. Faltava dizer o que conta como agente, o que acontece com um pedido que não cabe, e como segurar um comando
sem gastar token e sem prender a máquina.

Medido em 25/11/2026, com o motor real (o Claude Code 2.1.332 do SDK 0.3.332, contra uma API local simulada): um hook
`PreToolUse` do serviço segurou um `Bash` por 75 s, mais que o prazo padrão dos hooks, com o prazo do grupo em 12 h.
Depois de solto, o comando passou pela permissão e rodou.

## Decisão

### Orçamento

1. **Conta como agente:** cada sessão do painel que trabalha, mais cada subagente que roda. Uma sessão que espera a
   pessoa não ocupa vaga; os subagentes dela, sim. Sessão do terminal não conta: o painel não a controla.
2. **O teto é uma configuração** (`maxAgentsAtOnce`). Sem valor, não há teto.
3. **Pedido que não cabe espera na fila**, com o estado "Na fila". Nenhum processo começa para ele. O pedido entra no
   registro na hora, com a mensagem, e a fila guarda a ordem.
4. **A fila anda sozinha** quando abre vaga: fim de turno, subagente que termina, sessão que para, teto que sobe. A
   ordem é a de chegada. Mensagem para uma sessão que já trabalha não precisa de vaga.
5. **O painel nunca para um agente por causa do teto.** Baixar o teto só segura os próximos.
6. **A fila sobrevive a um reinício,** com as imagens de cada pedido, e anda sozinha na volta. A pessoa pode tirar um
   pedido da fila.
7. **Agentes de um serviço que morreu não ocupam vaga:** na volta, o serviço os dá como parados.

### Fila de trabalho pesado

1. **O projeto declara os comandos pesados** em `.claude/crowd-control.json`, na chave `heavyWork`: nome, padrão do
   comando e os recursos exclusivos (portas, contêineres, `machine`). Sem recurso declarado, o comando usa a máquina
   inteira.
2. **O padrão casa com cada passo do comando,** depois de tirar a troca de pasta, as variáveis, o redirecionamento e
   os executores (`time`, `nohup`, `timeout N`). `*` aceita qualquer texto. O casamento é linear, sem expressão
   regular vinda do repositório.
3. **O serviço segura a chamada num hook `PreToolUse`** até os recursos ficarem livres. Nenhum laço de espera: a
   chamada fica parada e não gasta token. O agente, ao ser solto, recebe uma nota com quanto esperou, e o tempo de
   espera fica fora do tempo medido do comando.
4. **Quem chegou primeiro vai primeiro.** Um comando que não colide com ninguém à frente não espera.
5. **Enquanto a pessoa decide uma permissão, a vaga fica livre.** Se ela aprovar, o comando volta para a fila.
6. **A vaga volta** quando o comando termina; quando o comando mandado para segundo plano termina lá; quando o
   subagente que o rodou termina; no fim do turno, se o motor não avisou mais nada; quando a sessão fecha; quando a
   pessoa interrompe.
7. **As instruções da sessão dizem quais comandos são pesados** e pedem para só rodar o comando, sem esperar, repetir
   ou sondar.
8. **A tela mostra quem segura o quê:** no início, a lista do que roda e do que espera, com quem segura; na sessão, o
   comando que espera a vez.

## Consequências

- Dois portões de projetos diferentes não rodam juntos; o tempo medido de cada um volta a ser o dele.
- Um comando escondido dentro de um script (`./ci.sh`) só entra na fila se o script for declarado.
- Uma sessão do terminal não entra na fila. O painel não avisa ainda quando ela colide com um trabalho pesado.
- O hook segura por até 12 h. Depois disso o motor desiste e a chamada não roda.

## Alternativas descartadas

- **Negar a chamada com "na fila" e avisar depois.** O agente teria de tentar de novo, e cada tentativa gasta token.
- **Segurar na função de permissão.** Ela não é chamada para um comando que uma regra do projeto já libera.
- **Contar a sessão que espera a pessoa como agente.** Uma pergunta esquecida à noite travaria a máquina toda.
- **Expressão regular no padrão do comando.** Um padrão ruim num repositório travaria o serviço.
