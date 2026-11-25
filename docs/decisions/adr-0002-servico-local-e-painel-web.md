# ADR-0002 — Serviço local separado do painel web

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

Os agentes rodam por minutos ou horas e precisam continuar quando a janela fecha. Eles usam os repositórios, as
ferramentas e as credenciais da máquina de quem pediu. O painel precisa servir, mais tarde, a outros devs e a quem não
programa.

## Decisão

O Crowd Control tem duas peças, na máquina de cada pessoa:

- um **serviço local** em Node, dono das sessões, dos dados e das conexões;
- um **painel web**, aberto no navegador, que só desenha e envia comandos.

O serviço escuta apenas em `127.0.0.1`. Uma casca de aplicativo, com ícone na bandeja, pode vir depois. Ela só sobe o
serviço e abre o painel.

## Consequências

- Fechar ou recarregar o painel não derruba agente nenhum.
- O Agent SDK roda no ambiente dele, um processo Node, sem adaptação.
- A instalação, no começo, é coisa de dev: Node e um comando. A instalação simples é tarefa da fase 6.
- Um serviço local que roda comandos é alvo. Os controles de `docs/seguranca.md` entram na primeira fase.

## Alternativas descartadas

- **Aplicativo Tauri desde o início.** O SDK exige Node, que no Tauri vira um binário auxiliar. O guia oficial só cobre
  processo de vida curta, e manter agentes vivos ali seria trabalho nosso.
- **Aplicativo Electron desde o início.** Funciona, mas amarra o ciclo de vida dos agentes ao da janela e pesa a
  entrega antes de o produto existir.
- **Servidor compartilhado que roda os agentes.** Os agentes precisam da máquina de cada pessoa. Um servidor que
  comanda máquinas alheias também quebra a regra de segurança do projeto.
