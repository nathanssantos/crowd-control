# ADR-0031 — O pacote da extensão aponta para a checkout, sem levar o serviço

- **Estado:** aceita
- **Data:** 27/11/2026

## Contexto

A fase 5 instala a extensão por um pacote `.vsix`. A extensão sobe o serviço quando ele não está no ar
([ADR-0029](adr-0029-extensao-do-vscode.md), item 11). Duas formas eram possíveis: o pacote leva o serviço e as
telas, ou o pacote aponta para uma checkout do repositório, onde o serviço já roda.

Medido em 27/11/2026 nesta máquina (macOS, arm64):

- O serviço lê a conta pelo Agent SDK. O pacote de plataforma dele tem **366 MB** (`claude-agent-sdk-darwin-arm64`).
- O banco usa `better-sqlite3`, nativo. Ele traz um binário por plataforma (2 MB cada) e só carrega no Node para o
  qual foi feito.
- O serviço precisa do Node 24. O Node da extensão é o do VS Code, que é outro. Levar o serviço no pacote não
  dispensa o Node 24 na máquina.

## Decisão

1. **O pacote leva só a extensão** (o `dist/extension.cjs`, o ícone e o manifesto).
2. **O pacote grava, ao ser feito, a pasta da checkout de onde saiu.** A extensão sobe o serviço pelo
   `bin/crowd-control` dessa pasta. O ajuste `crowdControl.repository` troca a pasta, e o ajuste
   `crowdControl.serviceCommand` troca o comando inteiro.
3. **A extensão acha o Node como o `bin/crowd-control` acha:** a versão de `.nvmrc`, na pasta do nvm, ou o `node` do
   PATH, se for a mesma versão. Sem ele, a barra de status diz qual Node falta e como instalar. Nada sobe.
4. **Uma subida por vez.** Antes de subir o serviço, a janela cria `service.lock` na pasta de dados, de forma
   exclusiva. A outra janela que achar o arquivo espera o serviço responder. Um arquivo de processo morto, ou de mais
   de um minuto, vale como abandonado.
5. **O serviço fica no ar** depois que a última janela fecha, como diz a ADR-0029. A decisão 1 do plano fecha assim.

## Consequências

- O pacote tem menos de 1 MB e serve a qualquer plataforma. Ele só funciona na máquina que tem a checkout, com
  `pnpm install` feito. Instalar é um pacote local, não uma publicação.
- A primeira subida roda `pnpm start`, que constrói as telas antes de subir o serviço: leva alguns segundos.
- Mudar de lugar a checkout pede o ajuste `crowdControl.repository`, ou um pacote novo.

## Alternativas descartadas

- **Levar o serviço e as telas no pacote.** Centenas de MB por causa do Agent SDK, um pacote por plataforma por causa
  do `better-sqlite3`, e o Node 24 continuaria fazendo falta.
- **Rodar o serviço no Node do VS Code.** A versão muda a cada VS Code, e o binário nativo quebraria.
- **Pedir sempre a pasta num ajuste.** Instalar e abrir uma pasta deixaria de bastar.
