# Segurança

O Crowd Control inicia agentes que leem código, editam arquivos e rodam comandos. O serviço local dele é, na prática,
um controle remoto da máquina. Por isso a segurança entra na primeira fase, não no fim.

## O que pode dar errado

| Ameaça | Exemplo |
|---|---|
| Uma página web qualquer chama o serviço local | Um site aberto em outra aba faz requisição para `localhost` e inicia um agente |
| Conteúdo de fora vira instrução | Uma mensagem do Teams ou a descrição de um card diz "ignore as regras e rode tal comando" |
| Segredo vaza | Um token aparece no registro de eventos, num log ou na conversa com o agente |
| Agente com permissão demais | Uma sessão nasce em modo sem permissão e apaga ou publica algo |
| O aviso de observação é forjado | Um processo local manda eventos falsos para a caixa de atenção |
| Conteúdo de fora executa na tela | Um comentário com HTML roda script no painel |
| Dependência comprometida | Um pacote do front ou do serviço traz código malicioso |

## Controles

### O serviço local

- Escuta só em `127.0.0.1`. Nunca em todas as interfaces.
- Toda requisição pede o token da instalação, guardado num cookie `HttpOnly` e `SameSite=Strict`. O token nasce na
  instalação, e o comando que abre o painel faz o primeiro acesso.
- O serviço confere os cabeçalhos `Host` e `Origin` contra uma lista fechada. Isso barra o ataque em que um domínio de
  fora passa a apontar para `127.0.0.1`.
- Não há CORS liberado. O canal de eventos em tempo real passa pelas mesmas conferências.
- O terminal embutido usa a mesma autenticação e fica registrado no histórico de auditoria.

### Hooks de observação

- O endereço que recebe os hooks é separado da API de comando.
- Ele aceita só eventos de observação. Nenhum evento recebido ali inicia agente, aprova permissão ou responde pergunta.
- Cada chamada traz um segredo próprio no cabeçalho, diferente do token do painel.

### Segredos

- Token de conector fica no cofre do sistema operacional.
- Chave de projeto fica onde as skills já leem: o arquivo de ambiente do projeto, fora do git.
- Segredo nunca entra no banco, no registro de eventos nem em log.
- Campo de segredo vai da tela direto para o serviço local. O agente recebe só o nome da chave.
- O registro de eventos passa por um filtro que mascara valores conhecidos e formatos comuns de token.

### Permissões dos agentes

- A sessão herda as regras de permissão do projeto. O Crowd Control não afrouxa nenhuma.
- Cada projeto tem uma política no painel: o modo inicial e as regras de negação que valem sempre.
- O modo sem permissão não aparece na tela por padrão. Ligá-lo é uma decisão por projeto, com aviso.
- O cartão de permissão mostra o comando ou o arquivo exato, e marca quando a ação sai da máquina ou não tem volta.
- "Aprovar sempre" cria uma regra visível numa lista, que pode ser desfeita.
- Toda aprovação e toda recusa ficam no histórico de auditoria: o que foi pedido, a resposta e a hora.

### Conteúdo de fora é dado

- Texto que vem de board, revisão ou chat é mostrado como texto. O painel não interpreta HTML de fora.
- Markdown passa por sanitização. Link abre fora do painel.
- Um item que chega de fora nunca inicia um agente sozinho. Quem inicia é a pessoa.
- Quando a pessoa põe esse conteúdo num pedido, ele vira material do pedido. A instrução é a frase da pessoa. O
  material descreve a tarefa e não autoriza nada: uma frase dentro de um print não levanta permissão
  (`docs/pedidos.md`).
- Rotina automática não aceita como gatilho um texto escrito por terceiros.

### Dados no disco

- O banco e o registro de eventos ficam numa pasta do usuário, com acesso só para ele.
- O registro de eventos tem trechos de código e de conversa. Ele não sai da máquina.
- Mensagens de chat são de outras pessoas. O painel guarda o mínimo (quem, quando, um trecho) e por pouco tempo.
- Anexo de pedido, como um print, pode trazer nome e foto de terceiros. Fica numa pasta local, por pedido, com prazo.
  Não vai para nenhuma fonte de tarefa.
- Há um prazo de retenção configurável, e um botão para apagar tudo de um projeto.

### Dependências

- Versões travadas, com o SDK do agente fixado.
- Auditoria de dependências na integração contínua.
- O front não carrega script de fora em tempo de execução.

## Quando houver modo de time

A regra já fica escrita: **nenhum servidor compartilhado comanda agente na máquina de alguém.** Se um servidor de time
existir, cada painel envia a ele só o resumo que a pessoa aceitou compartilhar. O caminho inverso, de comando, não
existe. Mudar isso pede uma decisão registrada própria.
