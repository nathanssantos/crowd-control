# A memória de quem mexe no assistente (SIM)

O assistente se comporta pelo que está num punhado de arquivos: as regras fixas, a persona, as regras do conferidor e
do juiz, a descrição das ferramentas, a classe de cada uma e o que conta como fala. Mexer neles é mexer no arranjo do
assistente. Esta página diz como registrar cada mexida, para ninguém repetir o que já falhou.

A técnica vem do artigo "Self-Improvement Memory" (arXiv 2611.18856). É uma memória para quem edita o arranjo, nunca
para o agente que faz as tarefas.

## O arquivo

`docs/assistente/sim.json`, um arquivo só, organizado por problema.

- **Problema:** a causa que se supõe, numa frase, com a data e onde foi visto (uma sessão, uma prova, um teste).
- **Tentativa,** debaixo de cada problema:
  - a mudança e os arquivos que ela tocou;
  - o modelo e o cenário em que foi medida;
  - o que se previu que ela resolveria, escrito **antes** de medir;
  - depois da medição, o que resolveu (`fixed`) e o que faltou (`missed`), e onde se mediu (`measured`);
  - se entrou (`accepted`), e qual tentativa a substituiu (`replacedBy`).
- Uma mudança medida em dois cenários (uma prova e uma conversa de verdade) vira duas tentativas. Enquanto um cenário
  não foi medido, `fixed` e `missed` ficam `null`.
- O texto do arquivo é em inglês, como o código. Nenhum nome de pessoa.
- A lista dos arquivos vigiados está no próprio arquivo, em `harness`.

## A regra

1. Antes de editar um arquivo vigiado, leia o `sim.json` inteiro.
2. Diga qual problema a mudança ataca. Se nenhum serve, abra um novo.
3. Escreva o previsto **antes** de medir.
4. Rode `pnpm sim:stamp <tentativa>`. Ele grava a marca do conteúdo dos arquivos vigiados daquela tentativa.
5. Depois de medir (uma sessão de verdade, uma prova, um corpus), preencha o que resolveu e o que faltou.
6. Nunca apague uma tentativa. Uma mudança desfeita ganha uma tentativa nova, que diz isso, e a antiga ganha
   `replacedBy`.
7. Depois de trocar de modelo, reavalie as tentativas aceitas em vez de confiar nelas.

`pnpm sim:pending` lista as tentativas que ainda esperam medição.

## O portão

`pnpm sim:check` roda dentro do `pnpm gate`. Ele falha quando:

- o arquivo não passa no esquema (a mensagem diz o campo);
- um id se repete, ou uma referência aponta para o que não existe;
- um arquivo vigiado não existe;
- um arquivo vigiado mudou e nenhuma tentativa registrou o conteúdo atual. A mensagem diz o que fazer.

Uma convenção mantida só pela disciplina não tem portão. Este é o portão.

## O assistente não lê

As ferramentas de arquivo do próprio assistente recusam o `sim.json`: ler e procurar no conteúdo. Ele não pode
ajustar o que faz pelo que mediram dele.

## A limpeza no checkpoint

A memória é lida inteira antes de cada mudança, então crescer tem custo. Por isso ela é limpa de tempos em tempos.

- **Quando:** num checkpoint, quando o assistente está funcionando bem numa conversa de verdade. Nunca no meio de uma
  rodada de consertos, e nunca com tentativa pendente de medição.
- **Quem decide:** a pessoa. Ela escolhe entre começar do zero e curar o que há.
- **Curar é manter o que ainda ensina:**
  - a tentativa que falhou e o porquê, quando o erro pode voltar. É o que impede alguém de tentar de novo;
  - a mudança que está valendo hoje, com o que foi medido;
  - uma decisão da pessoa que contraria o que pareceria um conserto óbvio.
- **E tirar o que não ensina mais:** tentativas intermediárias já substituídas, problemas resolvidos por algo que saiu
  do produto e medições repetidas.
- **Como:** a versão antiga fica no histórico do git, com o commit citado no topo do arquivo novo. Depois da limpeza,
  `pnpm sim:stamp` e `pnpm sim:check`.

Durante o trabalho a regra de cima continua valendo: nada se apaga. A limpeza é um ato à parte, decidido, e não um
jeito de sumir com uma tentativa que deu errado.

## O que não entra aqui

O `sim.json` vigia o arranjo do assistente. Decisões sobre como as frentes trabalham (por exemplo, quanto cada frente
testa, no `CLAUDE.md` da raiz) não entram nele. Elas vivem no `CLAUDE.md`. Para quem mexe no arranjo, vale o mesmo:
durante o trabalho roda o teste do que mudou e um `pnpm sim:check`; o portão inteiro roda quem integra.
