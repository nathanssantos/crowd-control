# ADR-0019 — O agente entrega pela ferramenta do painel, e a entrega aparece na conversa

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

Um pedido costuma terminar em algo feito para a pessoa abrir: um relatório, uma planilha, uma página, uma revisão.
Na aba de entregáveis isso já aparecia, mas só para dois casos que o painel reconhece sozinho: a página publicada
pela ferramenta de páginas e a revisão aberta pela linha de comando. No meio da conversa não aparecia nada.

Para um arquivo não existe sinal seguro. O agente escreve dezenas de arquivos num pedido, e quase todos são código.
Adivinhar pelo tipo do arquivo erra para os dois lados: um `.md` pode ser documentação do projeto ou o relatório
pedido. O Claude Code também não tem uma ferramenta de "entregar arquivo" no terminal.

## Decisão

1. **O painel dá ao agente uma ferramenta de entregar.** Ela recebe um título e um caminho de arquivo ou um endereço.
   O agente chama uma vez por coisa, quando ela está pronta. É a única ferramenta que o painel acrescenta ao Claude
   Code, e ela não faz nada além de registrar a entrega.
2. **Quem decide o que é entregável é o agente,** porque só ele sabe para quem o arquivo foi feito. As instruções do
   painel dizem quando entregar e o que não entregar: arquivo de código editado não é entregável.
3. **O que o painel já reconhecia continua automático:** página publicada e revisão aberta não precisam da
   ferramenta.
4. **Toda entrega vira um cartão na conversa,** no ponto em que aconteceu, com o link. Ela também entra na aba de
   entregáveis. A entrega de um subagente aparece na conversa da sessão, fora do bloco dele.
5. **A mesma coisa entregue de novo atualiza a entrada.** Uma página publicada outra vez no mesmo endereço, ou o mesmo
   arquivo, não vira um segundo entregável. A conversa mostra a atualização.
6. **A ferramenta confere antes de aceitar.** Arquivo que não existe, pasta, ou endereço que não é `http` é recusado,
   com a razão, para o agente corrigir. Uma entrega recusada não aparece.
7. **O painel serve o arquivo entregue,** pelo identificador da chamada que o entregou. Nenhum caminho vem da tela.

## Como o arquivo é servido

- Só abre o que um agente entregou. Um identificador que não é de uma entrega não acha nada.
- Pede o cookie da instalação, como toda a API.
- Página e desenho que o agente escreveu (`.html`, `.svg`) abrem sem poder rodar script nem falar com o painel. É a
  defesa contra uma página feita pelo agente comandar o serviço com a sessão da pessoa.
- Texto abre como texto. Imagem, PDF e vídeo abrem no navegador. O resto é baixado, com o nome do arquivo.
- Nada da pasta de dados do painel é servido, nem das pastas de chave do usuário (`.ssh`, `.aws` e parecidas).

## Consequências

- O painel passa a ter uma ferramenta própria no motor. Ela não muda o que o agente pode fazer: não lê, não escreve
  e não sai da máquina. A chamada não pede permissão.
- Uma conversa iniciada no terminal não tem a ferramenta. Ali vale só o que o painel reconhece sozinho.
- Um relatório em HTML com gráfico feito por script abre sem o gráfico. O jeito de ver inteiro é abrir o arquivo
  pelo sistema. Um botão para isso fica para depois.

## O que foi provado

| Ponto | Situação |
|---|---|
| O agente entrega sozinho um arquivo feito para a pessoa, sem o pedido mandar | Provado com o Claude Code real em 25/11/2026 (`pnpm proof:engine deliver`): escreveu o relatório, entregou e não pediu permissão |
| O painel serve o arquivo entregue | Provado na mesma rodada, e por testes do serviço |
| O cartão na conversa e a aba | Núcleo testado. A tela tem o teste de ponta a ponta `e2e/deliverables.spec.ts` |

## Alternativas descartadas

- **Reconhecer arquivo pelo tipo.** Erra para os dois lados e enche a conversa: um revisor de tela tira mais de cem
  capturas numa rodada.
- **Ler os links da resposta final do agente.** É texto livre. Qualquer link citado viraria entregável.
- **Abrir o arquivo como `file://`.** O navegador recusa, a partir de uma página do painel.
