# Visão

## O problema

O trabalho com o Claude Code acontece no terminal, e é lá que ele deve ficar. O que falta fica fora do terminal:

- Vários agentes rodam ao mesmo tempo, em terminais e projetos diferentes. Quando um para com uma dúvida, só vê quem
  está olhando aquele terminal.
- Não dá para ver de relance o que está rodando, o que está parado e o que espera uma resposta.
- Uma conta do Claude bate no limite no meio do trabalho, e a troca de conta é à mão.
- Os loops, o setup da máquina e o do projeto vivem em arquivos e scripts que pouca gente lê.
- As pendências das fontes (revisão pedida, pipeline que falhou) ficam em outras abas.

## O que é o Crowd Control

O Crowd Control é uma extensão do VS Code que acompanha o Claude Code do terminal
([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). Ele não tem chat: a conversa fica no terminal. Ele faz quatro
coisas:

1. **Chama você quando um agente espera.** Som, notificação e uma lista "Precisa de você", com o botão para ir ao
   terminal certo.
2. **Mostra as sessões do terminal**, de todos os projetos, com o estado de cada uma.
3. **Cuida das contas.** A conta em uso vale para os terminais novos, e a troca perto do limite reabre a conversa na
   próxima conta, sozinha.
4. **Põe em tela o que hoje é arquivo:** os loops, o setup da máquina e do projeto, o adaptador do time e os hooks de
   observação.

O que já existe e o que falta, fase por fase, está em [`plano.md`](plano.md).

## Para quem

| Perfil | O que ganha |
|---|---|
| Dev que já usa o Claude Code no terminal | Vê todas as sessões de uma vez, sabe quem espera sem caçar a aba, não para no limite da conta |
| Dev novo no escritório | Configura a máquina e o projeto por telas de passos, em vez de ler um manual |

## Princípios

Estes princípios decidem os casos de dúvida. Uma proposta que quebra um deles precisa de uma decisão registrada
(`docs/decisions/`).

1. **A conversa é do terminal.** Nada aqui dirige o Claude Code: não há motor, pedido nem resposta pela tela.
2. **O VS Code faz o que é dele.** A barra de status, as listas, os avisos e os terminais são nativos. Só vira tela o
   que precisa de desenho próprio: o grafo de um loop, os assistentes, as contas e os ajustes.
3. **A fonte continua sendo a fonte.** O board manda no status da tarefa. O repositório manda nas skills e na
   configuração. O Crowd Control lê e mostra. Ele nunca vira uma segunda verdade.
4. **Skill nunca se reimplementa.** Falta um dado na tela: o conserto é no script da skill
   ([ADR-0005](decisions/adr-0005-skill-nunca-se-reimplementa.md)).
5. **O que pede você vem primeiro.** Nenhuma espera de agente fica escondida, e o aviso toca uma vez por máquina.
6. **Local primeiro.** O serviço e os agentes rodam na máquina de cada pessoa, com os repositórios e as credenciais
   dela.
7. **Segredo não passa pelo modelo.** Uma chave vai da tela direto para o arquivo do projeto. A tela nunca manda um
   comando: manda o id, e o comando nasce no serviço.
8. **Vários projetos, um serviço.** Um serviço atende todos os projetos e todas as janelas do VS Code. Cada pendência e
   cada sessão diz de que projeto vem.

## O que fica e o que saiu

O escopo é a tabela da ADR-0029. Saíram a conversa pela tela, o motor sobre o Agent SDK, os afazeres, o planejamento,
as horas, as worktrees, a casca Electron, o terminal embutido e os guias. O painel antigo segue parado no repositório
`crowd-control-classic`.

## Onde cada coisa aparece

| Lugar | O que mostra |
|---|---|
| Barra de status do VS Code | A conexão com o serviço e quantas coisas esperam você. Depois, a conta em uso e o consumo |
| Lista "Precisa de você" | A sessão que espera, a pendência das fontes e a do loop |
| Lista "Sessões" | As sessões do terminal, por projeto |
| Tela: lista das telas (`/`) | Os links para cada tela, por projeto |
| Tela: loops | Os loops de um projeto e o grafo de cada um, com pausar, retomar, trocar o modo e concluir |
| Tela: configuração da máquina | O Claude Code e as contas, a pasta dos projetos e o Python das skills |
| Tela: configuração do projeto | Ferramentas, chaves, identidade, notas, prova e conexões |
| Tela: adaptador | O `.claude/projeto.json` do time, em passos |
| Tela: sessões do terminal | Os hooks de observação: o texto exato, gravar e desfazer |
| Tela: contas | A ordem, os projetos de cada conta, conferir, entrar e remover |
| Tela: configurações | Avisos, intervalo das fontes e troca automática de conta |

As telas abrem num navegador hoje. Na fase 4, a extensão abre cada uma num painel do VS Code.

## Fora do escopo

- Conversar com o agente fora do terminal.
- Rodar agentes em servidor compartilhado.
- Substituir o board.
- Outro motor de agente que não o Claude Code.

## Vocabulário

| Termo | Significado |
|---|---|
| Serviço | O processo local, um por máquina. A extensão e as telas são clientes dele |
| Sessão do terminal | Um `claude` aberto num terminal, observado pelos hooks |
| Pendência | Algo de uma fonte ou de um loop que pede ação da pessoa |
| Fonte | Um sistema de onde vêm pendências: board, hospedagem de código |
| Conector | O plugin que fala com uma fonte |
| Loop | Um trabalho de vários itens, conduzido pela skill do loop, com registro próprio |
| Adaptador do time | O `.claude/projeto.json` de um projeto |
| Abertura de terminal | O pedido de um terminal para entrar numa conta ou consertar o setup. A tela pede, o serviço guarda o comando, a extensão abre |
