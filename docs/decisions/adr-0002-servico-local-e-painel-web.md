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

O serviço escuta apenas em `127.0.0.1`.

A instalação fácil vem de uma **casca em Electron**, que entra na fase 3: instalador, ícone na bandeja, e nada mais.
Ela sobe o serviço como processo à parte e abre o painel. O Electron foi escolhido para a casca porque já traz o
Node, que o Agent SDK exige.

## Consequências

- Fechar ou recarregar o painel não derruba agente nenhum.
- O Agent SDK roda no ambiente dele, um processo Node, sem adaptação.
- Até a casca existir, a instalação é coisa de dev: Node e um comando.
- As peças nativas (banco e terminal) precisam ser recompiladas para o Electron, e o aplicativo passa de 100 MB.
- Instalar sem aviso de segurança pede aplicativo assinado. Isso fica para a fase 6.
- Um serviço local que roda comandos é alvo. Os controles de `docs/seguranca.md` entram na primeira fase.

## Alternativas descartadas

- **Aplicativo Tauri desde o início.** O SDK exige Node, que no Tauri vira um binário auxiliar. O guia oficial só cobre
  processo de vida curta, e manter agentes vivos ali seria trabalho nosso.
- **Aplicativo Electron com tudo dentro do processo principal.** Amarra o ciclo de vida dos agentes ao da janela. O
  Electron fica como casca, com o serviço num processo à parte.
- **Servidor compartilhado que roda os agentes.** Os agentes precisam da máquina de cada pessoa. Um servidor que
  comanda máquinas alheias também quebra a regra de segurança do projeto.
