# ADR-0004 — Fonte de tarefa é conector, e o primeiro é a ponte para as skills

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

Os afazeres vêm de boards, de hospedagem de código e de chat, e novas fontes vão aparecer. O painel roda sem endereço
público. Os projetos já têm scripts que leem essas fontes e resolvem as regras de status de cada time.

## Decisão

1. Toda fonte entra por um **conector** com contrato único: manifesto com esquema de configuração, teste de conexão,
   sincronização com cursor e ações opcionais. O serviço local guarda as credenciais.
2. Todo conector funciona por **consulta periódica**. Webhook não é requisito.
3. O primeiro conector é a **ponte para as skills**: ele chama os scripts de coleta dos projetos e converte a saída.
4. Conector nativo só nasce para o que a ponte não alcança. O primeiro é o do Microsoft Teams.

## Consequências

- Registrar um projeto já traz as fontes dele, sem configurar nada no painel.
- O painel e a skill de fila mostram a mesma coisa, porque usam o mesmo código.
- Fonte nova não muda tela: o passo do assistente e os controles nascem do manifesto.
- Um afazer leva até dois minutos para aparecer. Pergunta de agente não passa por conector e chega na hora.
- A ponte depende do formato de saída dos scripts, que por isso ganha número de versão.

## Alternativas descartadas

- **Webhooks.** Pedem endereço público em todas as fontes pesquisadas.
- **Servidores MCP oficiais como conector.** Foram feitos para um modelo chamar, não para sincronizar com cursor, e
  alguns só aceitam OAuth. Continuam sendo o caminho do agente dentro da sessão.
- **Conectores nativos para tudo desde o início.** Duplicaria as regras que o adaptador de cada projeto já resolve.
