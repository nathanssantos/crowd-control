# ADR-0018 — Várias contas do Claude, com ordem de preferência e troca automática

- **Estado:** aceita. A prova com duas contas reais ainda falta
- **Data:** 25/11/2026

## Contexto

A pessoa tem mais de uma conta do Claude: a da empresa e a pessoal, por exemplo. Ela quer gastar uma primeiro e
passar para a seguinte sozinha, sem ser perguntada, quando a conta em uso chega perto do limite da sessão ou atinge
o limite semanal.

O que as fontes oficiais dizem, lidas em 25/11/2026:

| Ponto | O que está escrito | Onde |
|---|---|---|
| Mais de uma conta na mesma máquina | Cada conta ganha a própria pasta de configuração (`CLAUDE_CONFIG_DIR`). Cada pasta tem as próprias configurações, o próprio histórico e o próprio login. No macOS, a entrada do Keychain é ligada à pasta | Página de autenticação do Claude Code |
| Quem pode lidar com credencial | Uma ferramenta não pode coletar, guardar nem intermediar credencial ou token de sessão. O login se completa no fluxo da própria Anthropic | Página legal do Claude Code |
| Limites | Sessão de 5 horas e limite semanal nos planos. O motor informa o estado, o tipo do limite, o uso e a hora em que ele volta | Central de ajuda e referência do SDK |
| Seguir depois do limite | Dois caminhos nomeados: créditos de uso, ligados na conta, e uma conta do Console com créditos de API | Central de ajuda |
| Trocar de conta ao atingir um limite | **Não é tratado.** As cláusulas mais próximas falam de fugir de banimento, de detecção ou de proteções, e de "burlar sistemas ou medidas de proteção" | Termos de consumidor e política de uso |
| Dados | Nos planos de consumidor (Pro, Max, Ultra), o conteúdo pode ser usado em treino, salvo se a pessoa desligar. Nos planos comerciais (Team, Enterprise, API), não | Termos de consumidor e termos comerciais |

## Decisão

1. **Uma conta é uma pasta de configuração do Claude Code.** O painel guarda o caminho da pasta, nunca uma credencial.
   Isso mantém a regra 1 da ADR-0007.
2. **O login é da pessoa, no fluxo oficial.** Ao adicionar uma conta, o painel cria a pasta e mostra um comando. A
   pessoa roda o comando no terminal e entra na conta ali. O painel depois pergunta ao próprio Claude Code quem está
   logado e mostra o plano, a organização e o e-mail mascarado.
3. **A pasta da conta enxerga o que é da pessoa, não o login.** As skills, os agentes, os comandos, as regras, as
   configurações, os plugins e as conversas são ligações para a pasta principal. O login e o `.claude.json` são
   próprios de cada conta.
4. **A ordem é a preferência.** A primeira conta da lista trabalha enquanto tem folga. A conta desta máquina, que é o
   login que o Claude Code já tinha, vem primeiro até a pessoa mudar.
5. **A troca é automática e acontece assim:**

   | Situação | O que o painel faz |
   |---|---|
   | Sessão de 5 horas perto do fim: 90% de uso, ou o aviso do motor | Termina o turno. O pedido seguinte vai para a próxima conta |
   | Limite atingido no meio de um turno | Reabre a mesma conversa na próxima conta e manda continuar |
   | Limite semanal | Só troca quando ele é atingido, não quando está perto |
   | A conta passou a gastar créditos de uso | Conta como limite atingido: o turno termina e a sessão sai dela |
   | A janela da conta preferida renovou | O pedido seguinte volta para ela |
   | Todas as contas no limite | O turno falha como o motor disse, e a conversa mostra a hora em que a primeira volta |

6. **A conversa é a mesma.** As conversas ficam numa pasta só, então a sessão é retomada na outra conta com o
   histórico inteiro. A troca aparece na conversa, com o motivo.
7. **Cada conta diz em quais projetos pode trabalhar.** Uma conta fora da lista de um projeto nunca roda aquele
   projeto, nem com as outras no limite.
8. **A troca automática pode ser desligada,** e a marca de 90% é configurável.
9. **Um limite sem hora de volta prende a conta por uma hora,** não para sempre.
10. **O painel lê o consumo de cada conta,** pelo mesmo dado que o `/usage` do Claude Code mostra: a sessão de 5
    horas, a semana e as janelas por modelo, cada uma com a porcentagem usada e a hora em que volta. A leitura
    acontece ao subir, a cada 5 minutos e quando a pessoa confere uma conta. Ela não gasta requisição do plano. O
    rodapé da barra lateral mostra a conta em uso e esses níveis.

## Consequências

- O painel continua sem lidar com credencial. Remover uma conta apaga a pasta dela e o login que estava ali.
- **Os termos não tratam da troca de conta no limite.** Usar duas contas ao mesmo tempo é documentado. Trocar entre
  elas para seguir trabalhando não é permitido nem proibido com essas palavras. A decisão de ligar isso é de quem usa.
  Na dúvida, vale a resposta escrita da Anthropic, como na ADR-0007.
- **O código de um projeto passa a ir também pela outra conta.** Numa conta pessoal valem os termos de consumidor:
  vale conferir a opção de treino da conta e a regra da empresa. A lista de projetos por conta é o controle para isso.
- Ao trocar, a conta nova relê a conversa inteira. Isso gasta mais do limite dela do que um turno comum.
- Os servidores MCP do escopo do usuário ficam no `.claude.json`, que é de cada conta. Eles precisam ser
  adicionados na conta nova. Os do projeto seguem valendo.
- Uma conta do Console entra do mesmo jeito: a pessoa entra com ela na pasta da conta.

## O que foi provado e o que falta

| Ponto | Situação |
|---|---|
| Perguntar ao Claude Code quem está logado, sem gastar requisição | Provado na conta desta máquina: 0,15 s |
| A pasta de uma conta nova enxerga as skills e não herda o login | Provado: o Claude Code respondeu que ninguém entrou |
| A escolha da conta, a troca e a volta | Testes com o motor falso e com o motor simulado |
| Ler o consumo de uma conta | Provado na conta desta máquina: as janelas vieram com porcentagem e hora de volta. A chamada do SDK é marcada como experimental, então o painel segue funcionando sem ela: a troca continua guiada pelos avisos de limite do motor |
| Retomar a conversa em outra pasta de conta, com duas contas reais | **Falta.** A documentação não trata. Prova-se ao conectar a segunda conta: basta pôr a outra conta em primeiro e mandar um pedido |
| O formato exato do fim de um turno que atinge o limite | **Falta.** Não dá para provocar de propósito. O painel se guia pela leitura de limite, e a mensagem de continuação serve aos dois formatos possíveis |

## Alternativas descartadas

- **Guardar um token de cada conta no painel.** O Claude Code tem um token de um ano para scripts. Guardá-lo faria do
  painel um intermediário de credencial, que é o que a página legal proíbe.
- **Sair de uma conta e entrar na outra.** Só uma conta por vez, com passo interativo. Não dá para automatizar.
- **Só avisar e deixar a pessoa trocar.** É o que o terminal faz hoje, e é o que o pedido quer evitar.
- **Perguntar antes de cada troca.** A pessoa já respondeu ao configurar a ordem e os projetos de cada conta.
