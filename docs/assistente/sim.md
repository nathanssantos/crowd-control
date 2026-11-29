# A memória de quem mexe no assistente (SIM)

O assistente se comporta pelo que está num punhado de arquivos: as regras fixas, a persona, as regras do conferidor e
do juiz, a descrição das ferramentas, a classe de cada uma e o que conta como fala. Mexer neles é mexer no arranjo do
assistente. Esta página diz como registrar cada mexida, para ninguém repetir o que já falhou.

A técnica vem do artigo "Self-Improvement Memory" (arXiv 2611.18856). É uma memória para quem edita o arranjo, nunca
para o agente que faz as tarefas.

## O arquivo e o registro

`docs/assistente/sim.json`, um arquivo só. Cada registro é um cartão de seis linhas curtas:

```
rootCause   Long silence while tools run before the first sentence (B: 32 s)
rationale   Do what was asked; do not announce; speak on a result
predicted   narration in 0/20 answers
observed    C: 19/20 no narration, 1 narrated a step; proof: 1 narration
model       claude-sonnet-5-5
domain      conversation
```

- **`rootCause`:** a causa que se supõe. Escrita uma vez só: os registros que atacam a mesma causa ficam juntos
  debaixo dela.
- **`rationale`:** a mudança, dita como a regra que ela traz.
- **`predicted`:** o que se espera, escrito **antes** de medir. Com número sempre que houver contagem.
- **`observed`:** o que se mediu, numa linha, com o lugar numa palavra ("C: …", "proof: …", "corpus: …"). Quando
  parte deu certo e parte não, a mesma linha diz as duas. Fica `null` enquanto nada foi medido. Um lugar que ainda
  falta medir se escreve como `untested` ("conversation untested").
- **`model` e `domain`:** de uma lista fechada no topo do arquivo, sem frase.
- **Além do cartão, só o que o portão precisa:** `id`, `files` (os arquivos que a mudança tocou), `commit` e `kept`
  (`true`, `false` ou o id do registro que a substituiu).
- Uma decisão da pessoa que contraria um conserto óbvio é um registro próprio, com a decisão no `rationale`, sem
  arquivos e com `kept: true`.

**No topo do arquivo, ditos uma vez:** `sessions` (as sessões A, B, C e o nome do log de cada uma), `models`,
`domains`, `paths` (o atalho dos caminhos: `brain:prompt.ts` é `packages/assistant-brain/src/prompt.ts`), a lista
dos arquivos vigiados (`harness`) e a marca de cada um (`covered`).

**Os limites, que o `pnpm sim:check` confere:** a causa com até 80 caracteres; `rationale`, `predicted` e
`observed` com até 90 cada. Um registro cita a sessão pela letra, nunca pelo caminho do log. A mensagem do erro diz
o registro, o campo e quanto passou.

O texto do arquivo é em inglês, como o código. Nenhum nome de pessoa.

## A regra

1. Antes de editar um arquivo vigiado, leia o `sim.json` inteiro.
2. Diga qual causa a mudança ataca. Se nenhuma serve, abra uma nova.
3. Escreva o `predicted` **antes** de medir.
4. Rode `pnpm sim:stamp <registro>`. Ele grava a marca do conteúdo dos arquivos vigiados daquele registro.
5. Depois de medir (uma sessão de verdade, uma prova, um corpus), escreva o `observed`.
6. Nunca apague um registro. Uma mudança desfeita ganha um registro novo, que diz isso, e o antigo ganha no `kept`
   o id do novo.
7. Depois de trocar de modelo, reavalie os registros mantidos em vez de confiar neles.

`pnpm sim:pending` lista os registros sem `observed` e os que ainda dizem `untested`.

## O portão

`pnpm sim:check` roda dentro do `pnpm gate`. Ele falha quando:

- o arquivo não passa no esquema (a mensagem diz o campo);
- um id se repete, ou uma referência aponta para o que não existe;
- uma linha passa do limite, ou o `model` e o `domain` não estão na lista do topo;
- um arquivo vigiado não existe;
- um arquivo vigiado mudou e nenhum registro gravou o conteúdo atual. A mensagem diz o que fazer.

Uma convenção mantida só pela disciplina não tem portão. Este é o portão.

## O assistente não lê

As ferramentas de arquivo do próprio assistente recusam o `sim.json`: ler e procurar no conteúdo. Ele não pode
ajustar o que faz pelo que mediram dele.

## A limpeza no checkpoint

A memória é lida inteira antes de cada mudança, então crescer tem custo. Por isso ela é limpa de tempos em tempos.

- **Quando:** num checkpoint, quando o assistente está funcionando bem numa conversa de verdade. Nunca no meio de uma
  rodada de consertos, e nunca com registro pendente de medição.
- **Quem decide:** a pessoa. Ela escolhe entre começar do zero e curar o que há.
- **Curar é manter o que ainda ensina:**
  - o registro que falhou e o porquê, quando o erro pode voltar. É o que impede alguém de tentar de novo;
  - a mudança que está valendo hoje, com o que foi medido;
  - uma decisão da pessoa que contraria o que pareceria um conserto óbvio.
- **E tirar o que não ensina mais:** registros intermediários já substituídos, problemas resolvidos por algo que saiu
  do produto e medições repetidas.
- **Como:** a versão antiga fica no histórico do git, com o commit citado no topo do arquivo novo. Depois da limpeza,
  `pnpm sim:stamp` e `pnpm sim:check`.

Durante o trabalho a regra de cima continua valendo: nada se apaga. A limpeza é um ato à parte, decidido, e não um
jeito de sumir com um registro que deu errado.

## O que não entra aqui

O `sim.json` vigia o arranjo do assistente. Decisões sobre como as frentes trabalham (por exemplo, quanto cada frente
testa, no `CLAUDE.md` da raiz) não entram nele. Elas vivem no `CLAUDE.md`. Para quem mexe no arranjo, vale o mesmo:
durante o trabalho roda o teste do que mudou e um `pnpm sim:check`; o portão inteiro roda quem integra.
