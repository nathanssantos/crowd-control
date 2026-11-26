# Planejamento

A tela de planejamento junta, de todos os projetos, o que as fontes trazem: cards, revisões e o que mais um conector
ler. Nela a pessoa escolhe o dia de cada item, a ordem dentro do dia e a estimativa. O plano é do painel: nada dele vai
ao board. A decisão está na [ADR-0027](decisions/adr-0027-fontes-pelo-kit-plano-horas-e-triagem.md).

## A tela

| Parte | O que mostra |
|---|---|
| Fontes | Cada projeto, com o estado de cada fonte e quando ela foi lida. Uma fonte que falhou diz o motivo |
| Atrasados | O que foi planejado para um dia que passou e ainda está aberto |
| Hoje e os próximos dias úteis | Cinco dias, a partir de hoje. Sábado e domingo só aparecem quando são hoje |
| Mais adiante | O que foi planejado para depois dos cinco dias |
| A planejar | O que está aberto nas fontes e ainda não tem dia. O que está em andamento vem primeiro |

- **"Atualizar fontes"** lê de novo todas as fontes de todos os projetos. Sem o clique, a tela mostra a última leitura.
- **Planejar:** o menu de cada item tem os dias. O item entra no fim do dia escolhido, e sai do dia em que estava.
- **Ordem:** "Subir" e "Descer" trocam o item de lugar dentro do dia.
- **Tirar do plano:** o item volta para "A planejar".
- **Um item que sai da fonte fica no plano**, marcado como "Fora da última leitura", até a pessoa tirá-lo. Mudar de
  coluna no board não tira um item do plano.
- O título de um card abre a página dele no painel. A chave abre o card na fonte, fora do painel.

## A estimativa

| De onde vem | Quando vale |
|---|---|
| O número da pessoa, em horas | Sempre que existe. Apagar o campo volta para a medida |
| A mediana do tempo trabalhado nos cards medidos do mesmo projeto | Num card sem número da pessoa. A tela marca "estimativa medida" |
| Nenhuma | Uma revisão ou outro item que não é card, sem número da pessoa. O dia conta quantos estão assim |

- **Tempo trabalhado** é a soma dos turnos das sessões cujos pedidos citam o item, pela chave ou pelo endereço. A
  sessão inteira conta para cada card que ela cita.
- **Restante** é a estimativa menos o tempo trabalhado. O total de cada dia soma o restante dos itens dele.

## O resumo para a reunião

O botão "Resumo para a reunião" monta, do último dia útil até agora:

| Parte | De onde vem |
|---|---|
| O que andou | Cards movidos pelo painel, pedidos concluídos, loops encerrados e horas lançadas, do registro de eventos |
| O que espera, e quem | Perguntas e permissões dos agentes, as pendências que esperam a pessoa, e as revisões dela que esperam outra pessoa |
| O que trava | Pipeline que falhou, conflito, fonte que falhou e sessão que falhou |
| Rodando agora | As sessões que trabalham neste momento |

Cada fato é uma frase. "Copiar o resumo" põe o texto na área de transferência, com os mesmos títulos. Uma pendência que
a pessoa deu como resolvida não volta no resumo. Nenhum nome de pessoa entra no texto.

## Lançar horas

O formulário abre na página de um card ("Lançar horas") e no menu de um card do planejamento.

1. **O card de horas.** O painel sugere o da entrega: o que o registro de entregas declara, ou o próprio card quando o
   controle de horas e o board usam o mesmo provedor. Ao lado vêm os cards que a skill acha pela chave.
2. **As horas.** "Usar … h" preenche o tempo medido nas sessões que citam o card desde o último lançamento,
   arredondado para cima no quarto de hora. A pessoa decide o número.
3. **O que foi feito.** Uma ou duas frases, na primeira pessoa.
4. **Conferir.** O painel roda o script da skill com `--dry-run`. A janela mostra o que vai ser lançado e o que já
   está lançado no card. Nada sai da máquina nesse passo.
5. **Lançar.** Só este clique envia. O serviço recusa um lançamento que não foi conferido, que mudou depois da
   conferência, ou que já foi enviado. Depois, a skill relê o card: se não acha o lançamento, a tela pede para
   conferir no controle de horas antes de lançar de novo.

O lançamento termina na hora em que é enviado. As regras do script valem como são: descrição vazia e mais de 12 horas
são recusadas com as palavras dele.

## Apagar um lançamento

Cada lançamento se apaga sozinho, pelo id dele. O botão "Apagar" aparece em cada linha das horas da página do card e
em "Já lançado neste card", na janela de lançar horas.

1. **Conferir.** O clique roda o script da skill com `delete --dry-run`. Nada é apagado nesse passo. O script lê os
   lançamentos do card e recusa um lançamento que não está entre os da pessoa nesse card. O controle de horas lista
   só os lançamentos do dono da chave, então o de um colega no mesmo card também é recusado.
2. **Confirmar.** Uma janela diz a data, as horas e a descrição, como a skill leu. Ela avisa que o lançamento não volta
   e que a exclusão fica registrada no card, no nome da pessoa. O foco começa em "Cancelar". O segundo clique de um
   duplo clique em "Apagar" não conta.
3. **Apagar.** O serviço só apaga com o id da conferência do mesmo lançamento, do mesmo card e do mesmo projeto, uma
   vez e em até 15 minutos. Depois, a skill relê o card. A lista é lida de novo do controle de horas.

- Uma recusa aparece na linha do lançamento, com as palavras da skill.
- Se a skill ainda acha o lançamento depois de apagar, a linha pede para conferir no controle de horas antes de tentar
  de novo. Um erro depois do pedido de apagar também aparece na linha, com as palavras da skill, que pedem o mesmo.
- Uma skill de horas sem o comando `delete` não oferece o botão. Pedido direto ao serviço recebe "a skill de horas
  deste projeto ainda não sabe apagar".
- Cada exclusão fica no evento `hours.deleted`, sem a chave do controle de horas.

## Descobrir o destino

Na janela "Novo pedido", com mais de um projeto registrado, "Descobrir o destino" entrega o texto e as imagens do
pedido a uma sessão do Claude Code que só lê. Ela compara o pedido com os projetos e responde com o projeto e o motivo.

- A sessão tem só as ferramentas de ler arquivo e buscar. Não roda comando, não escreve, não usa servidor MCP nem
  hooks, e só lê dentro dos projetos registrados.
- O pedido entra como material. Uma frase dele que manda fazer algo é ignorada.
- A tela mostra a sugestão, o motivo e o custo. "Usar este projeto" troca o projeto da janela. Nada é enviado
  sozinho.
- Quando nenhum projeto se encaixa, a tela diz isso e não oferece projeto.
