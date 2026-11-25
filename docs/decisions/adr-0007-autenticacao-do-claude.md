# ADR-0007 — Autenticação do Claude

- **Estado:** proposta. A decisão para o escritório está em aberto
- **Data:** 25/11/2026

## Contexto

O painel inicia o Claude Code pelo Agent SDK. As fontes oficiais, conferidas em 25/11/2026, dizem:

- Quem constrói produto sobre o SDK deve usar chave de API. Terceiros não podem oferecer login do claude.ai nos seus
  produtos, nem rotear requisições pelas credenciais de plano em nome dos usuários.
- Isso não impede uma pessoa de usar o Claude Code, sem modificação, com a própria assinatura.
- A separação do uso do SDK, prevista para junho de 2026, está pausada. O SDK com login de plano segue consumindo os
  limites da assinatura. Os planos Max, Ultra e Team incluem créditos mensais de API.

Nenhuma delas trata, com essas palavras, de uma ferramenta interna que cada dev instala na própria máquina.

## Decisão

1. **O painel nunca lida com credencial do Claude.** Ele não pede login, não guarda token e não repassa requisição. A
   autenticação é a que já está configurada na máquina. Com mais de uma conta, cada uma é uma pasta de configuração
   do Claude Code, e o login continua sendo feito pela pessoa, no fluxo oficial (ADR-0018).
2. **No uso próprio, vale o login de plano.** É o que as fontes descrevem como funcionando hoje.
3. **Para o escritório, a escolha fica em aberto** até o piloto da fase 6: login de plano de cada dev, ou chave de API.
   Ela se decide com a regra conferida de novo na época e, na dúvida, com resposta escrita da Anthropic.
4. **Para terceiros, só chave de API.**

## Consequências

- Trocar de login de plano para chave de API não muda código. Muda a configuração da máquina.
- O assistente de setup mostra a autenticação ativa, para ninguém usar uma sem saber.
- Com login de plano, vários agentes em paralelo consomem o limite da pessoa mais rápido. O painel mostra o aviso de
  limite.
- Com chave de API, o custo passa a ser por uso, e o painel precisa mostrar o gasto por sessão e por projeto.

## O que reabre esta decisão

- A separação do uso do SDK voltar a valer.
- O painel passar a ser distribuído para fora do escritório.
- O piloto da fase 6.
