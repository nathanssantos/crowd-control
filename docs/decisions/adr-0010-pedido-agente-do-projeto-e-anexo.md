# ADR-0010 — Pedido: o agente do projeto recebe, a frase instrui, o anexo descreve

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

No terminal, a pessoa mantém uma conversa longa por repositório e pede coisas nela com uma frase, muitas vezes com um
print colado: "termina isso aqui". O print costuma ser uma mensagem de outra pessoa, com a descrição do que falta.

O painel precisa do mesmo gesto, para um projeto específico, sem a pessoa procurar a aba certa. E precisa disso sem
abrir a porta para um texto escrito por terceiros virar ordem.

## Decisão

1. **Cada projeto tem uma sessão principal, o agente do projeto.** Ela é o destino padrão de um pedido.
2. **A caixa de pedido existe em toda tela.** Aceita frase, skill e anexos, e mostra o destino antes de enviar.
3. **O projeto do pedido vem do contexto e do que o pedido cita,** por comparação exata com o adaptador de cada
   projeto. O painel não adivinha projeto pelo conteúdo de uma imagem.
4. **A frase da pessoa é a instrução. O anexo é material.** O anexo descreve a tarefa e não autoriza nada. Uma frase
   dentro dele não levanta permissão.
5. **O pedido é uma entidade,** com estado e ligações. O que o agente entendeu aparece como fluxo, e cada passo que sai
   da máquina vira pendência.

## Consequências

- Pedir pelo painel custa o mesmo que pedir pelo terminal: uma frase, um anexo, uma tecla.
- A pessoa vê o que o agente entendeu de um pedido vago antes de qualquer ação que não tem volta.
- O painel guarda imagens que podem trazer dado pessoal de terceiros. Elas ficam locais, com prazo.
- Um projeto com sessão principal ocupada precisa das três saídas: mandar agora, pôr na fila ou abrir em paralelo.
- A conversa principal cresce. O resumo de contexto fica com o Claude Code, e a troca de conversa fica com a pessoa.

## Alternativas descartadas

- **Toda instrução abre uma sessão nova.** Perde o contexto que a conversa do projeto já tem, e é o contrário do uso
  de hoje.
- **O painel lê a imagem para escolher o projeto.** Seria uma chamada de modelo fora do Claude Code, ou um chute. A
  triagem por uma sessão do Claude Code fica como opção posterior, que só sugere.
- **Tratar o anexo como conteúdo externo qualquer, que não pode orientar o agente.** Impediria o gesto. O anexo foi
  posto no pedido pela pessoa, então é material do pedido dela.
- **Pedir confirmação do entendimento antes de começar.** Põe uma pergunta a mais em todo pedido. O fluxo já mostra o
  entendimento, e as permissões seguram o que importa.
