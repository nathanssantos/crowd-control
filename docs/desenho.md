# Desenho da interface

As telas são ferramentas de trabalho, abertas ao lado do terminal. Elas precisam ser bonitas do jeito que uma boa
ferramenta é: calmas, legíveis e com cada coisa no seu peso. Este documento fixa as escolhas de desenho, para as telas
continuarem coerentes quando crescerem.

O que é nativo do VS Code (barra de status, listas, avisos, terminais) segue o desenho do VS Code, e não este.

## A moldura

Cada tela abre sozinha, num navegador ou num painel do VS Code. A moldura é só o título da tela e o conteúdo. Não há
barra lateral, cabeçalho nem menu. Acima do conteúdo aparecem, só quando valem, a faixa "sem conexão com o serviço" e a
faixa "o painel foi atualizado". A lista das telas, em `/`, leva a cada uma por links simples.

## Tipografia

| Uso | Fonte |
|---|---|
| Interface e texto | Geist |
| Comandos, caminhos, código e identificadores | Geist Mono |

- As duas são variáveis, têm licença livre (OFL) e foram desenhadas uma para a outra, para ferramentas de dev.
- Elas vêm embutidas, pelos pacotes `@fontsource-variable/geist` e `@fontsource-variable/geist-mono`. As telas não
  buscam fonte em servidor de fora: funcionam sem internet e não carregam nada externo.
- Nenhum componente cita uma família de fonte. Todos leem os tokens `--font-sans` e `--font-mono`.

| Tamanho | Onde |
|---|---|
| 12 | Rótulos e metadados |
| 13 | Texto secundário e linhas densas |
| 14 | Padrão da interface |
| 16 | Título de seção |
| 20 | Título de página |

- Pesos: 400 no texto, 500 em rótulos e botões, 600 em títulos.
- Todo número que muda ou se compara usa algarismos de largura fixa: consumo, contadores, horários.

## Ícones

- **Uma família só: Phosphor** (`@phosphor-icons/react`, licença MIT). Nenhum ícone vem de outra família, e o lint
  recusa a importação.
- **As telas pegam os ícones de `packages/ui`,** com nome de conceito: ícone de loop, de passo, de conexão. Um conceito
  tem um ícone, usado do mesmo jeito em toda tela.
- **Os pesos da família dão a hierarquia:**

| Peso | Onde |
|---|---|
| Regular | A interface em geral |
| Preenchido | O que está ligado ou selecionado: a aba ativa, o estado "esperando você" |
| Negrito | Ícones de 12 a 14 px, para não afinarem |
| Duotone | Estados vazios, de 32 a 40 px |

- Tamanhos fixos: 16 em linhas densas, 18 em botões, 20 nos títulos.
- O ícone herda a cor do texto. Ícone de enfeite fica fora da leitura de tela. Botão só com ícone tem nome próprio.

## Cor e profundidade

- **O tema escuro é o padrão.** O tema vem do endereço (`?theme=dark` ou `?theme=light`), que o VS Code preenche com
  o dele. Sem o parâmetro, vale o que ficou guardado no navegador. O escuro tem camadas, e nunca é preto puro: base,
  superfície, elevado e sobreposto. O claro é desenhado com o mesmo cuidado.
- **Um acento só,** para ação principal, foco e seleção.
- **A cor de estado é semântica,** e vem sempre com ícone e texto:

| Estado | Cor |
|---|---|
| Rodando | O acento |
| **Esperando você** | **Âmbar. O âmbar não é usado para mais nada na interface** |
| Parado ou pendente | Neutra |
| Concluído | Verde |
| Falhou ou bloqueado | Vermelha |
| Pulado ou interrompido | Cinza apagado |

- **Profundidade por tom e espaço, não por caixa.** Cada região tem no máximo um nível de borda visível. Conteúdo
  aninhado ganha um trilho à esquerda e um fundo levemente tingido, em vez de outra moldura.
- **Sombra só no que flutua:** diálogo, menu e balão.
- **Contraste medido:** texto, inclusive o secundário, em 4,5 para 1 ou mais. Bordas e ícones em 3 para 1 ou mais.
  Vale nos dois temas.

## Peso de cada coisa

- **O que espera você é a coisa mais forte da tela,** onde quer que apareça: o loop pausado com pergunta, a pergunta
  que bloqueia. Ele nunca parece um cartão comum.
- **No grafo do loop,** o item que roda e o que pode começar se destacam. O resto fica quieto.
- **Os passos de um assistente** se leem como uma lista de conferência ligada por uma linha, e o primeiro que falta
  abre sozinho.
- **O comando que a pessoa vai rodar** aparece inteiro, em fonte mono, com o botão de copiar.

## Acabamento

- Grade de espaçamento de 4 px. Tudo que está numa linha divide a mesma linha de base.
- **Uma escala de altura para os controles.** Botão, seletor, campo, botão de ícone e escolha segmentada seguem a mesma:

| Tamanho | Altura | Onde |
|---|---|---|
| Pequeno | 32 px | Linhas densas: o cabeçalho de um loop, as ações de uma linha de lista |
| Normal | 36 px | O resto: formulários, rodapé de diálogo, barras com escolha segmentada |
| Toque | 44 px | Todo controle, em tela estreita ou com o dedo |

- **Uma linha tem um tamanho só.** Controles lado a lado têm a mesma altura. A escolha segmentada e o campo só existem no
  tamanho normal: quem divide a linha com eles também é normal.
- **O controle diz o que escolhe dentro dele** ("Modo · equilibrado"), quando o rótulo ao lado só repetiria o espaço.
- Todo controle tem os estados de passar o mouse, pressionado, foco visível e desabilitado.
- **Alvo de no mínimo 24 px,** mesmo para um link de texto pequeno fora de uma frase.
- **Nada rola para o lado a 320 px.**
- Movimento curto e com motivo (150 a 200 ms), e nenhum quando a pessoa pediu menos movimento.
- Caminho e comando longos quebram a linha ou são cortados com o valor inteiro numa dica. Bloco de código rola dentro
  de si mesmo.
- Estado vazio: um ícone, uma frase, uma ação. Carregando: linhas de esqueleto.
- Sem emoji, sem degradê de enfeite, sem vidro fosco, sem sombra em cartão plano.

## Responsivo

As telas funcionam em telefone (390 px), tablet (768 px) e desktop (1280 px ou mais), sem rolagem horizontal da
página. Um painel estreito do VS Code se comporta como a tela estreita. Em tela estreita, os alvos de toque têm pelo
menos 44 px, e o grafo do loop vira lista.

## Como conferir

Toda mudança de tela se confere olhando: capturas nas três larguras e nos dois temas, abertas e revisadas contra este
documento. Contraste e fonte se medem no navegador, não a olho.
