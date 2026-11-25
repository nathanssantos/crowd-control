# Pronto para o escritório

O que o painel tem para um time usar: a política de permissão de cada projeto, o modo guiado para quem não programa,
o assistente do adaptador e o guia de entrada. As decisões estão na [ADR-0028](decisions/adr-0028-pronto-para-o-escritorio.md).

## Política de permissão do projeto

O projeto declara a política no mesmo arquivo versionado das ações, `.claude/crowd-control.json`:

```json
{
  "permissions": {
    "initialMode": "default",
    "deny": ["Bash(git push --force:*)", "Bash(rm -rf:*)", "Read(./.env.local)"]
  }
}
```

| Campo | O que é |
|---|---|
| `initialMode` | O modo em que toda sessão nova do projeto começa: `default`, `acceptEdits`, `plan` ou `auto`. Sem ele, o modo padrão do painel |
| `deny` | As regras que valem sempre, no formato das regras de permissão do Claude Code: `Ferramenta` ou `Ferramenta(argumento)`, com `:*` no fim para "começa com". Até 100 regras, cada uma com até 300 caracteres |

- **O motor recebe as regras como negação.** O serviço passa `deny` ao Claude Code em `disallowedTools`. Uma ação
  barrada por elas não vira pedido de permissão: o agente recebe a recusa e segue por outro caminho.
- **Nada no painel afrouxa a política.** "Permitir sempre" cria uma regra de permitir, e a negação vence. O modo
  automático não aprova o que uma regra barrou, e o painel não oferece aprovar (ADR-0013).
- **O modo inicial vence o padrão do painel.** Trocar o modo padrão nas configurações não mexe nas sessões de um
  projeto que declara `initialMode`. A pessoa ainda pode trocar o modo de uma sessão, no cabeçalho dela.
- **O arquivo é lido a cada início do agente.** Uma regra nova vale para a próxima sessão, ou para a próxima vez que
  o agente de uma sessão parada voltar.
- **O que está escrito errado não vale, e a tela diz.** Um modo que o painel não conhece não é aplicado. Uma regra
  fora do formato fica de fora, com a posição dela. As outras valem.
- **A política aparece na página de configuração do projeto,** com o modo inicial, cada regra e o que não valeu.

O contrato está em `packages/protocol/src/project-config.ts`, e a leitura em `apps/daemon/src/project-config.ts`.

## Modo guiado

Uma configuração do painel, "Modo guiado", para quem não programa. Ela muda a tela da pessoa, não o que o agente faz.

| Onde | O que muda |
|---|---|
| Novo pedido | Primeiro vêm os pedidos comuns do projeto, as ações de `.claude/crowd-control.json`. Escolher um abre um formulário: cada lacuna do pedido (`{key}`, `{title}`, `{url}`) vira um campo, há um campo de detalhes, e o texto que vai para o agente aparece antes do envio. O texto livre continua embaixo |
| Sessão | Os pedidos comuns ficam acima do campo de mensagem, e vão para a própria sessão |
| Conversa | Cada trecho de trabalho vira uma frase ("O agente leu 2 arquivos e rodou 1 comando."), com o que não deu certo dito à parte. Sem comando, caminho, saída de ferramenta, raciocínio, custo nem tempo do turno. Um ajudante aparece com o que faz e o estado |
| Linha ao vivo | O tipo de trabalho, não o nome da ferramenta: "Rodando um comando há 12 s" |
| Permissão | Uma frase do que vai acontecer ("O agente vai mudar o arquivo cart.ts."), o comando atrás de "Ver os detalhes técnicos", e dois botões grandes: "Sim, pode" e "Não". "Permitir sempre" não aparece |
| Pergunta | O botão de responder é grande |
| Cabeçalho e painel | Sem o motor, o modo de permissão, o custo e a aba de detalhes |

- **Nada é enviado sem o clique em "Enviar pedido".** O formulário só monta o texto.
- **A política do projeto vale igual.** O modo guiado não muda permissão nenhuma.
- Um projeto sem ações declaradas fica com o texto livre.
