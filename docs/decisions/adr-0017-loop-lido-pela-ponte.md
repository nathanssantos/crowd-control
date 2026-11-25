# ADR-0017 — O loop é lido por uma ponte, com o código da própria skill

- **Estado:** aceita, provisória
- **Data:** 25/11/2026

## Contexto

O loop é o fluxo que mais importa mostrar. O registro dele já tem tudo: itens, raia, dependências, estado, modo e
perguntas. Mas o script do loop só responde em texto para pessoas. A saída em JSON é uma melhoria pedida no
repositório das skills (`docs/skills-e-setup.md`), e ainda não existe.

A regra da ADR-0005 proíbe o painel de reimplementar o que um script de skill faz. Ler o arquivo do registro por
conta própria quebraria essa regra em dois pontos: o formato da tabela e a decisão do que pode começar agora, que
depende do modo e do limite por raia.

## Decisão

1. **Uma ponte pequena, em Python, dentro do serviço** (`apps/daemon/bridge/loop_ledger.py`). Ela carrega o
   `ledger.py` da skill instalada e chama as funções dele: ler o registro, listar os itens, dizer o que pode começar,
   o que está travado e qual é o modo. A ponte só converte a resposta em JSON.
2. **A skill usada é a mesma que o Claude Code usa:** a cópia pessoal, se existir, senão a do projeto.
3. **Nenhuma regra do loop mora no painel.** O que pode começar agora vem de `ready_items`, da skill.
4. **A ponte lê, e escreve só o que a pessoa clicou.** Dar um item como concluído, reabrir ou descartar um item usa o
   comando `mark` da skill. Dar o loop inteiro como concluído grava `status: DONE` e a hora do fim com as funções de
   escrita da própria skill; reabrir grava `PAUSED`. O painel nunca edita o arquivo por conta própria. Pausar com
   pergunta, retomar e trocar o modo passaram para a tela, com a mesma trava, na
   [ADR-0021](adr-0021-pausar-retomar-e-trocar-o-modo-pela-tela.md).
5. **Loop que está rodando não se altera pela tela.** Se a última batida é recente, pelo limite que a skill declara, o
   painel recusa a mudança: há uma sessão conduzindo aquele registro.
6. **O serviço lê de novo só quando um registro muda.** A lista fica guardada por nome, data e tamanho de cada arquivo.
7. **Quando a skill ganhar a saída em JSON, a ponte sai.** O contrato (`loopLedgerSchema`) fica igual.

A única leitura que a ponte faz por conta própria é a tabela de perguntas, que a skill não expõe em função.

## O estado de um loop, como a tela mostra

O campo `status` do registro não basta: um loop largado sem fechar continua dizendo `RUNNING` por semanas. A regra,
numa função só (`loopStatus`, em `packages/core`), usada pela lista, pela tela do loop e pelo vigia:

| No registro | Na tela |
|---|---|
| `RUNNING` com batida dentro do limite da skill (6 minutos) | Rodando |
| `RUNNING` sem batida recente | Parado, com a data da última batida |
| `PAUSED` mexido nos últimos 14 dias | Pausado, espera você |
| `PAUSED` mais antigo | Pausado, com a data |
| `DONE`, com ou sem texto depois | Concluído |
| `PLANEJADO` ou `PLANNED` | Planejado |
| Sem o campo | Sem estado |
| Qualquer outro texto | O texto, só com a primeira letra maiúscula |

## Consequências

- O grafo do loop funciona hoje, sem mudar o repositório das skills.
- A ponte depende do nome de doze funções e de duas constantes do `ledger.py`. Se a skill renomear uma, a ponte falha com erro claro, e a
  tela mostra "a skill do loop não respondeu como esperado". Ela nunca mostra dado errado em silêncio.
- O serviço passa a precisar de `python3`, que a própria skill já exige.
- Medido no projeto de referência: 47 loops listados em 0,15 s.

## Alternativas descartadas

- **Ler o arquivo do registro no serviço.** Duplica o formato e a regra do que pode começar.
- **Esperar a saída em JSON da skill.** Deixa o fluxo mais pedido sem tela, por uma mudança que depende de outro
  repositório.
- **Ler a saída de texto do script.** O texto é para pessoas e muda sem aviso.
