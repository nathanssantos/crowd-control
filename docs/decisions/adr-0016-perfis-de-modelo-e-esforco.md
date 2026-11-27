# ADR-0016 — Perfis de tarefa: qual modelo e qual esforço

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

Modelo e esforço decidem a qualidade, a velocidade e o gasto de um agente. No terminal isso se escolhe com um comando,
sessão por sessão, e o padrão vem da configuração da máquina. Num painel com vários agentes, a pessoa precisa de uma
regra simples e visível: tarefa pesada no máximo, tarefa pequena sem desperdício.

O SDK aceita o modelo e o esforço ao iniciar uma sessão e permite trocar os dois no meio dela. Ele também informa os
modelos disponíveis e os níveis de esforço que cada um aceita.

Prova de 25/11/2026: com os perfis padrão, o agente principal lançou dois subagentes sem que o pedido dissesse o
nível. Ele pediu esforço `medium` para ler um título e `xhigh` para avaliar um documento.

## Decisão

1. **Dois perfis de tarefa,** guardados na configuração do painel:

   | Perfil | Modelo | Esforço |
   |---|---|---|
   | Tarefa complexa | Opus | `high` |
   | Tarefa simples | Opus | `medium` |

   Os dois são editáveis. O perfil padrão de um pedido novo é o complexo.
2. **Quem diz o motor é o pedido, e há um controle só.** Ele fica na caixa de escrever e no novo pedido: um botão
   que mostra o modelo e o esforço do próximo pedido, com um menu de esforço e um de modelo. Os níveis que são os dos
   dois perfis levam a etiqueta "tarefa complexa" e "tarefa simples". Um pedido sem escolha mantém o que a sessão já
   tem. O cabeçalho da sessão só mostra o que está em uso. Em 25/11/2026 um segundo controle no cabeçalho, que fazia a
   mesma coisa, saiu.
3. **A sessão lembra a última escolha.** Mudar o perfil no meio troca o modelo e o esforço antes de entregar o pedido.
4. **Qualquer par continua possível:** o menu escolhe o modelo e o esforço à mão. Quando o par é o de um perfil, a
   sessão volta a seguir aquele perfil, e muda junto se o perfil mudar nas configurações.
5. **O painel não adivinha a complexidade.** Ele não classifica o texto do pedido. Mais adiante, o botão de cada skill
   poderá declarar o perfil dele (`docs/skills-e-setup.md`): lançar horas nasce simples, implementar nasce complexo.
6. **O agente do projeto escolhe o nível de cada subagente.** No início da sessão, o painel entrega os dois perfis
   ao agente principal, como instrução acrescentada ao fim das instruções do Claude Code. A cada subagente que
   lança, ele decide se a tarefa delegada é complexa ou simples e passa o modelo e o esforço na chamada. É o que a
   thread principal já faz no terminal.
7. **O arquivo do tipo de agente vence o perfil.** Quando a definição em `.claude/agents` já fixa o modelo ou o
   esforço, o agente principal mantém a definição.
8. **O que vale é o observado.** A linha de identidade mostra o modelo e o esforço que o motor informou. Se o motor
   reduzir o esforço pedido, a tela mostra o que está em uso e o que foi pedido.

## Consequências

- O gasto fica previsível: a pessoa sabe o que cada pedido vai usar antes de enviar.
- Mudar o que um perfil significa alcança, na resposta seguinte, as sessões que rodam nele.
- A escolha depende de a pessoa marcar o pedido. Um pedido pequeno enviado como complexo gasta mais do que precisava.
- A escolha do nível de cada subagente é do agente principal. O painel mostra o que foi pedido e o que o motor
  informou, e a pessoa vê quando um subagente rodou num nível que ela não esperava.
- A instrução dos níveis entra quando a sessão inicia. Mudar os perfis alcança o agente principal na resposta
  seguinte, e a escolha dos subagentes quando a sessão for retomada.
- O padrão do painel passa por cima do modelo padrão da máquina. Para usar o padrão do Claude Code, o perfil aceita
  "sem modelo definido".

## Alternativas descartadas

- **Um modelo só para tudo.** Ou gasta demais nas tarefas pequenas, ou entrega menos nas grandes.
- **Classificar o pedido automaticamente.** Seria uma chamada de modelo fora do Claude Code, ou um palpite por tamanho
  de texto. Um palpite errado custa caro nos dois sentidos, e a pessoa não veria por quê.
- **Só o seletor de modelo e esforço, sem perfis.** Obriga a pensar em dois campos a cada pedido.
- **O painel fixar o modelo e o esforço de cada tipo de subagente.** Criaria uma segunda fonte para o que os arquivos
  do projeto já definem, e tiraria do agente principal a decisão que é dele.

## Mudança em 25/11/2026

O esforço padrão da tarefa complexa passou de `xhigh` para `high`. Quem quer mais esforço num pedido escolhe no botão do
motor. As provas de antes desta data citam `xhigh`, que era o padrão então.
