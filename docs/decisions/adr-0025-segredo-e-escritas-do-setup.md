# ADR-0025 — Segredo digitado na tela e as escritas do setup

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

A skill de setup pede chaves (tokens das fontes, senhas das personas locais) e grava cada uma no arquivo de ambiente
do projeto. No terminal, a pessoa cola o valor numa pergunta do agente, e o valor passa pela conversa. Na tela, ele
pode ir direto ao arquivo, sem passar por modelo nenhum. O assistente também grava a identidade da pessoa e mexe nas
notas pessoais que contradizem o time.

## Decisão

1. **O campo é mascarado e vai direto ao serviço.** O valor sai da tela numa única requisição. O campo é limpo no
   envio, antes da resposta. Nada fica no estado da página, no armazenamento do navegador ou no endereço.
2. **O serviço grava só no arquivo que a skill nomeia**, e só uma chave que o projeto pede (`local_env.required`).
   Nome e arquivo vêm da ponte da skill (`apps/daemon/bridge/setup_project.py`), que usa o `env_keys` do `doctor.py`.
3. **Antes de gravar, o git precisa ignorar o arquivo.** O serviço confere o caminho e o destino real dele com
   `git check-ignore`. Arquivo fora da pasta do projeto, link para fora dela, arquivo já versionado ou pasta sem git:
   o serviço recusa e a tela diz por quê, antes de a pessoa digitar.
4. **O arquivo fica com permissão 0600,** inclusive quando já existia aberto a todos. A linha da chave é trocada; o
   resto do arquivo fica como estava.
5. **O valor é uma linha.** Quebra de linha ou caractere de controle é recusado, para ninguém injetar outra chave.
6. **O padrão do projeto não passa pela tela.** "Usar o padrão do ambiente local" manda só o nome. O serviço pede o
   valor à ponte e grava.
7. **O valor nunca vai para o registro de eventos, log, resposta ou mensagem de erro.** O evento `setup.saved` leva o
   nome da chave e o arquivo. A recusa não repete o corpo da requisição.
8. **A identidade vai para `projeto.local.json`**, mesclada com o que já estava, e com a mesma conferência do git. As
   notas pessoais só mudam no arquivo do projeto, uma linha por clique, e só se a linha ainda é a mesma que foi lida.
   O arquivo global da pessoa só é mostrado.
9. **O diagnóstico que acha falta não é um erro.** O `doctor.py` sai com código 1 quando falta algo. O serviço lê a
   resposta mesmo assim, desde que ela exista.

## Como se prova

- Um teste do serviço grava uma chave e procura o valor no banco (com o WAL), em todo arquivo da pasta de dados, em
  toda resposta da API, nos quadros do WebSocket, na saída do processo e no console. Ele só aparece no arquivo do
  projeto. Pôr o valor no evento faz o teste falhar.
- O teste de ponta a ponta digita a chave na tela e procura o valor nos arquivos do projeto, nos dados do serviço, no
  log do serviço, no HTML e no armazenamento do navegador.

## Alternativas descartadas

- **Cofre do sistema para as chaves do projeto.** As skills leem o arquivo de ambiente. Um segundo lugar faria a skill
  e o painel discordarem. O cofre fica para os tokens de conector do próprio painel.
- **Mandar o valor ao agente da skill de setup.** É o caminho do terminal, e o motivo desta decisão é evitá-lo.
