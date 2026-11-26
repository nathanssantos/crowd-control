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

## Assistente do adaptador

O adaptador do time é o `.claude/projeto.json`: o arquivo que diz às skills onde moram o board, as revisões, as horas e
o resto. A página de configuração do projeto tem a seção "Adaptador do time", com "Criar o adaptador" ou "Editar o
adaptador".

- **O formulário vem do esquema das skills.** O painel procura `setup-project/projeto.schema.json` nas skills do
  projeto (as pessoais primeiro, depois as de `.claude/skills`). É um JSON Schema. Sem ele, o painel não escreve o
  arquivo e diz por quê: não há como saber o que cada campo pode ser.
- **Cada bloco do esquema é um passo.** Os campos soltos do topo formam o passo "Geral". Texto vira campo de texto,
  lista de textos vira um campo com um item por linha, `enum` vira uma lista de escolha, número e sim ou não têm o
  campo deles. O que o painel não sabe desenhar vira um campo de JSON, com aviso quando o texto não é JSON.
- **Nada é inventado.** Um arquivo novo começa vazio. Um arquivo que existe começa com o que ele tem. Só entra no
  arquivo o que a pessoa preencheu: campo vazio, lista vazia e bloco vazio ficam de fora.
- **O arquivo aparece inteiro antes de gravar.** O serviço monta o texto exato que vai gravar. Se algo não segue o
  esquema (falta um obrigatório, um valor fora da lista, um tipo errado), a tela nomeia o campo pelo título e não
  deixa gravar.
- **Gravar pede confirmação,** que diz o arquivo e lembra que ele é versionado. A mudança aparece no git do projeto,
  para a pessoa revisar e enviar. O painel não faz commit.
- **O que o esquema não descreve fica como está,** e a prévia nomeia essas chaves.
- **O painel não grava por cima de uma mudança que não viu.** A leitura leva a versão do arquivo. Se o arquivo mudou
  no disco desde então, o serviço recusa, e a tela oferece ler de novo.
- **Um arquivo que não é JSON não se edita pela tela.** A pessoa conserta à mão.

O contrato está em `packages/protocol/src/adapter.ts`, e a leitura e a escrita em `apps/daemon/src/adapter.ts`. Um
esquema de exemplo, usado nos testes, está em `apps/daemon/fixtures/setup-project/projeto.schema.json`.

## Guia de entrada

Para quem chega no time. Ele está no menu de ajuda, logo depois de "Primeiros passos", e passa por:

1. o que é o painel;
2. o aplicativo sem assinatura da Apple: como liberar a primeira abertura de uma imagem recebida, e que atualizar é
   instalar a imagem nova por cima, com os dados mantidos na pasta do usuário;
3. a configuração do projeto: o que falta na máquina, a política de permissão e o adaptador;
4. a conta do Claude em uso, com o lembrete de que o login fica no Claude Code;
5. onde pedir a um agente, com o guia "Pedir a um agente" oferecido ali;
6. o que espera a pessoa, e os outros guias.

Sem projeto, o guia aponta para "Adicionar projeto" e espera a pasta. Como os outros guias, ele avança com o que a
pessoa faz e não roda nada sozinho: não confere a máquina, não envia pedido e não grava arquivo.

A instalação numa máquina nova, antes do painel existir, está no `README`, em "Instalar do zero".
