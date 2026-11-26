# Tarefas

A tela de tarefas junta, por projeto, os cards do board, as revisões abertas e as entregas em voo. Tudo vem dos
scripts da skill de fila do projeto. O painel guarda a última coleta para abrir sem esperar.

## Quadro e lista

O quadro mostra as colunas reais do board, na ordem dele. A lista mostra os mesmos cards em linhas. Um card que está
numa coluna que a coleta não conhece aparece em "Outros".

O título do card abre a página dele. A chave abre o card no board, fora do painel.

### Mover um card

Há dois caminhos, com a mesma janela no fim:

- **Arrastar** o card para outra coluna. Enquanto arrasta, as colunas que o aceitam ganham contorno, e as outras
  apagam.
- **"Mover para…"**, no menu do card ou na página dele. É o caminho do teclado e do leitor de tela.

A janela diz o card, de onde ele sai e para onde vai. Antes de liberar o botão, o painel pergunta à skill se o passo
existe. Se ela recusa, a janela mostra o motivo dela. Só o sim da pessoa escreve no board. Depois, o painel relê o
card e mostra o estado que o board tem.

O que a tela não oferece, e onde isso está declarado:

| Regra | Onde |
|---|---|
| Estado final não é destino | `tasks.final_statuses` |
| Nada depois do último estado do time | `tasks.terminal_status_for_us` |
| Provedor que só assume: só o fim do caminho, a partir de um passo dele | `tasks.claim.path` |
| Campo obrigatório antes de uma coluna | `tasks.required_fields_by_type`, conferido pelo ensaio da skill |
| Caminho de cada tipo de card | `tasks.close_path_by_type`, conferido pelo ensaio da skill |
| Sem chave de escrita, nada se move | `tasks.write_secret` |

A decisão, e o que cada provedor sabe fazer, está na
[ADR-0020](decisions/adr-0020-mover-um-card-pelo-provedor-da-skill.md).

## A página de um card

| Parte | De onde vem |
|---|---|
| Título, estado, responsável, descrição, pai e filhos | Lidos no board na hora, pelo provedor da skill. Se o board não responde, vale a última coleta, com a data e o motivo |
| Branch e revisão | A coleta, pelo card que a revisão nomeia, e o registro de entregas |
| Sessões | Os pedidos do projeto que citam a chave ou o endereço do card. A chave vale como palavra inteira: `SHOP-3` não é `SHOP-31` |
| Entregáveis | O que essas sessões entregaram |
| Horas lançadas | `log-time/log_time.py entries`. Quando o projeto não lê horas para aquele card, as do registro de entregas. O botão "Lançar horas" abre o formulário ([`planejamento.md`](planejamento.md)) |

A descrição aparece como texto. Nada dela é interpretado como HTML.

## Ações de um card

Um projeto declara os botões dos cards num arquivo versionado, `.claude/crowd-control.json`:

```json
{
  "actions": [
    {
      "label": "Implementar",
      "icon": "build",
      "request": "/implement {key}\n{title}\n{url}",
      "to": "new_session"
    },
    { "label": "Lançar horas", "icon": "time", "request": "/log-time no card {key}" }
  ]
}
```

| Campo | O que é |
|---|---|
| `label` | O texto do botão, de 1 a 40 caracteres. Obrigatório |
| `request` | O pedido que o botão escreve, com até 4.000 caracteres. `{key}`, `{title}` e `{url}` viram os dados do card. Obrigatório |
| `icon` | `ask`, `build`, `review`, `deliver`, `loop`, `survey`, `write`, `time`, `document`, `branch` ou `skill`. Sem ele, `ask` |
| `to` | `project_agent`, o agente do projeto, ou `new_session`, uma sessão nova. Sem ele, `project_agent` |

- **Clicar abre "Novo pedido" já escrito. Nada é enviado sozinho.**
- A primeira ação vira o botão do card. As outras ficam no menu dele, e todas na página do card.
- Sem o arquivo, ou sem `actions`, há uma ação só: "Pedir a um agente".
- O painel mostra até 12 ações. Uma ação escrita errado fica de fora, e a tela diz qual e por quê. As outras seguem.
- O texto do card entra no pedido como dado. Um título com `{key}` escrito nele não é trocado de novo.
- O arquivo pode ter outras chaves, de outras partes do painel. Elas não atrapalham as ações. A política de permissão,
  no bloco `permissions`, está em [`escritorio.md`](escritorio.md).

O contrato está em `packages/protocol/src/project-config.ts`.

## Entregas em voo

A seção mostra cada entrega do registro da skill (`.claude/deliveries.json`): o estágio, o que falta, de quem é a vez e
o link. **Olhar não mede.** O botão "Medir entregas" roda `queue/deliveries.py measure`, que:

- lê cada revisão na hospedagem de código e o card no board;
- roda `git fetch` das branches da entrega;
- grava o estágio medido no registro local.

Ele não escreve no board nem na hospedagem.

## Loops

A tela de um loop tem os botões de pausar, retomar e trocar o modo, com a trava de loop rodando. A decisão está na
[ADR-0021](decisions/adr-0021-pausar-retomar-e-trocar-o-modo-pela-tela.md).
