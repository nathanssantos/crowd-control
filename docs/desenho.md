# Desenho da interface

O painel é uma ferramenta de trabalho que fica aberta o dia todo. Ele precisa ser bonito do jeito que uma boa
ferramenta é: calmo, legível e com cada coisa no seu peso. Este documento fixa as escolhas de desenho, para a
interface continuar coerente quando crescer.

## Tipografia

| Uso | Fonte |
|---|---|
| Interface e texto | Geist |
| Comandos, caminhos, código e identificadores | Geist Mono |

- As duas são variáveis, têm licença livre (OFL) e foram desenhadas uma para a outra, para ferramentas de dev.
- Elas vêm embutidas no painel, pelos pacotes `@fontsource-variable/geist` e `@fontsource-variable/geist-mono`. O
  painel não busca fonte em servidor de fora: funciona sem internet e não carrega nada externo.
- Nenhum componente cita uma família de fonte. Todos leem os tokens `--font-sans` e `--font-mono`.

| Tamanho | Onde |
|---|---|
| 12 | Rótulos e metadados |
| 13 | Texto secundário e linhas densas |
| 14 | Padrão da interface |
| 15, com entrelinha 24 | A conversa |
| 16 | Título de seção |
| 20 | Título de página |

- Pesos: 400 no texto, 500 em rótulos e botões, 600 em títulos.
- Todo número que muda ou se compara usa algarismos de largura fixa: custo, tokens, duração, contadores.
- A conversa cresce com a janela. O texto, os blocos de agente, o campo de mensagem e os separadores de turno ocupam a
  largura toda, com a mesma margem lateral da página. Não há coluna central.

## Ícones

- **Uma família só: Phosphor** (`@phosphor-icons/react`, licença MIT). Nenhum ícone vem de outra família, e o lint
  recusa a importação.
- **As telas pegam os ícones de `packages/ui`,** com nome de conceito: ícone de projeto, de agente, de permissão. Um
  conceito tem um ícone, usado do mesmo jeito em toda tela.
- **Os pesos da família dão a hierarquia:**

| Peso | Onde |
|---|---|
| Regular | A interface em geral |
| Preenchido | O que está ligado ou selecionado: o sino com avisos ligados, o item ativo do menu, o estado "esperando você" |
| Negrito | Ícones de 12 a 14 px, para não afinarem |
| Duotone | Estados vazios e ilustrações dos guias, de 32 a 40 px |

- Tamanhos fixos: 16 em linhas densas, 18 em botões, 20 no cabeçalho.
- O ícone herda a cor do texto. Ícone de enfeite fica fora da leitura de tela. Botão só com ícone tem nome próprio.
- A marca e o ícone da aba vêm da mesma família.

## Cor e profundidade

- **O tema escuro é o padrão,** com alternância para o claro no cabeçalho. O escuro tem camadas, e nunca é preto
  puro: base, superfície, elevado e sobreposto. O claro é desenhado com o mesmo cuidado.
- **Um acento só,** para ação principal, foco e seleção.
- **A cor de estado é semântica,** e vem sempre com ícone e texto:

| Estado | Cor |
|---|---|
| Trabalhando | O acento, com movimento calmo |
| **Esperando você** | **Âmbar. O âmbar não é usado para mais nada na interface** |
| Ociosa | Neutra |
| Concluído | Verde |
| Falhou | Vermelha |
| Parada ou interrompido | Cinza apagado |

- **Profundidade por tom e espaço, não por caixa.** Cada região tem no máximo um nível de borda visível. Conteúdo
  aninhado ganha um trilho à esquerda e um fundo levemente tingido, em vez de outra moldura.
- **Sombra só no que flutua:** diálogo, menu, balão e guia.
- **Contraste medido:** texto, inclusive o secundário, em 4,5 para 1 ou mais. Bordas e ícones em 3 para 1 ou mais.
  Vale nos dois temas.

## Peso de cada coisa

- **A conversa é o centro.** O texto do agente é o que mais se lê.
- **Chamada de ferramenta é discreta:** uma linha apagada, fechada por padrão. Várias seguidas se juntam num grupo. A
  linha mostra o que importa (o comando, o arquivo, o padrão buscado). A entrada crua fica atrás de "ver detalhes".
- **A mensagem da pessoa se distingue** da do agente, com os anexos em miniatura.
- **O bloco de um subagente** tem um trilho colorido pelo estado e uma linha de identidade: nome, modelo e esforço.
- **A pendência de atenção é a coisa mais forte da tela,** onde quer que apareça. Ela nunca parece um cartão comum.
- **O painel lateral é mais quieto que a conversa.** Os passos se leem como uma lista de conferência ligada por uma
  linha.
- **No início,** o que espera a pessoa vem primeiro e maior.

## Acabamento

- Grade de espaçamento de 4 px. Tudo que está numa linha divide a mesma linha de base.
- **Uma escala de altura para os controles.** Botão, seletor, campo, botão de ícone e escolha segmentada seguem a mesma:

| Tamanho | Altura | Onde |
|---|---|---|
| Pequeno | 32 px | Linhas densas: o cabeçalho da sessão, as ações de uma linha de lista |
| Normal | 36 px | O resto: formulários, rodapé de diálogo, o campo de mensagem, barras com escolha segmentada |
| Toque | 44 px | Todo controle, em tela estreita ou com o dedo |
| Grande | 44 px | Só botão: as respostas e o envio do modo guiado |

- **Uma linha tem um tamanho só.** Controles lado a lado têm a mesma altura. A escolha segmentada e o campo só existem no
  tamanho normal: quem divide a linha com eles também é normal.
- **O controle diz o que escolhe dentro dele** ("Modo · Automático"), quando o rótulo ao lado só repetiria o espaço.
- Todo controle tem os estados de passar o mouse, pressionado, foco visível e desabilitado.
- **Alvo de no mínimo 24 px,** mesmo para um link de texto pequeno fora de uma frase.
- **Nada rola para o lado a 320 px.** Quando o cabeçalho tem menos de 320 px de conteúdo, o botão de avisos sai dele.
  A mesma chave fica em Configurações.
- Movimento curto e com motivo (150 a 200 ms), e nenhum quando a pessoa pediu menos movimento.
- Caminho e comando longos são cortados com o valor inteiro numa dica. Bloco de código rola dentro de si mesmo.
- Estado vazio: um ícone, uma frase, uma ação. Carregando: linhas de esqueleto.
- Sem emoji, sem degradê de enfeite, sem vidro fosco, sem sombra em cartão plano.
- **Um degradê só, e com motivo:** o texto da linha de atividade ao vivo ("Pensando…", "Rodando…") tem um brilho que
  atravessa a palavra e muda de tom, enquanto o agente trabalha. Ele diz "está vivo". Os números da linha ficam
  parados. Com menos movimento pedido, a linha fica em texto comum.

## Modo guiado

Para quem não programa, uma configuração do painel troca a conversa técnica por palavras comuns
([`escritorio.md`](escritorio.md)):

- O trabalho vira uma frase por trecho: "O agente leu 2 arquivos, mudou 1 arquivo e rodou 1 comando." Comando,
  caminho, saída de ferramenta e raciocínio não aparecem.
- A linha ao vivo diz o tipo de trabalho, não o nome da ferramenta: "Rodando um comando há 12 s".
- O pedido de permissão diz o que vai acontecer, em uma frase, e o comando fica atrás de "Ver os detalhes técnicos".
  As respostas são dois botões grandes.
- Os pedidos comuns do projeto viram formulários: cada lacuna do pedido vira um campo, e o texto que vai para o agente
  aparece antes do envio.

## Responsivo

O painel funciona em telefone (390 px), tablet (768 px) e desktop (1280 px ou mais), sem rolagem horizontal da página.
Em tela estreita, a barra lateral e o painel da sessão viram gavetas, e os alvos de toque têm pelo menos 44 px.

## Como conferir

Toda mudança de tela se confere olhando: capturas nas três larguras e nos dois temas, abertas e revisadas contra este
documento. Contraste e fonte se medem no navegador, não a olho.
