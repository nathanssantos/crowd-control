# ADR-0037 — A voz do assistente roda na máquina: whisper.cpp, Kokoro, Silero VAD e openWakeWord

- **Estado:** proposta. Os números vêm de vozes sintéticas; a medição com as gravações do dono ainda falta
- **Data:** 28/11/2026

## Contexto

O assistente de voz (`docs/plano-assistente.md`) ouve, transcreve, fala e acorda pelo nome. Tudo isso roda no Mac, de
graça, e o áudio não sai da máquina (plano, seção 9.5). A fase T0 mediu cada peça sobre arquivos, num M3 Pro com 18 GB.
Os números estão em `docs/assistente/medicoes-voz.md`. Fatos que pesam:

- o ajudante nativo (ADR-0036, `native/helper/PROTOCOL.md`) entrega e recebe PCM s16le, 16 kHz, mono, por socket;
- o ditado do VS Code não transcreveu português nesta máquina, segundo a medição da trilha do ajudante;
- a memória já é disputada: 4,1 GB de swap em uso de 5,1 (plano, seção 4.2).

## Decisão

1. **Uma pasta `voice/`, em Python, com o `uv`.** O Python fica travado em 3.12, porque o Kokoro pede menos de 3.13.
   O ambiente e os modelos moram na pasta de dados (`.local/` no desenvolvimento), nunca no repositório nem no `.vsix`.
   O setup mostra o tamanho de cada arquivo antes de baixar e recusa arquivo cuja soma não bate.
2. **Transcrição: whisper.cpp com Metal, pelo `whisper-server` oficial**, compilado da tag v1.9.6.
   - **large-v3-turbo** para os pedidos e o ditado: 0,8 a 1,1 s por fala de 3 a 22 s, 7,1% de erro nos comandos com
     glossário (14,1% sem), 13,0% no ditado de pedidos com termos de código. 2,0 GB de memória.
   - **small** para a escuta da chamada e para a conferência: 0,2 a 0,6 s por fala, 0,87 GB. Na chamada ele acerta tanto
     quanto o large (16 de 24 contra 14 de 24) e custa um quarto do tempo.
   - **Por que o servidor:** o modelo carrega uma vez e fica na memória; ele roda num processo à parte, e parar o
     processo devolve a memória (o plano já prevê descarregar o whisper quando ninguém fala; ele volta em 0,7 s com o
     arquivo no cache); o serviço em Node pode chamá-lo do mesmo jeito; e ele vem do mesmo código que compilamos, com
     Metal. O binário por chamada recarregaria o modelo a cada fala (6,6 s com o disco frio). As bindings do PyPI trazem
     uma cópia própria do whisper.cpp, de outra versão.
   - **Cada transcrição leva um glossário** no `prompt`: projetos, títulos de sessão, os termos em inglês do dia a dia e
     o nome do assistente. O glossário corta o erro pela metade. O nome no glossário faz o whisper escrever o nome em vez
     de uma palavra conhecida.
3. **Fala: Kokoro na CPU, frase por frase.** O primeiro áudio sai de 0,35 a 0,45 s depois do texto; o Kokoro gera fala 9
   vezes mais rápido que o tempo real; 1,74 GB de memória no processo. A voz padrão é `pm_alex`, escolhida pelo dono
   ouvindo as amostras; a voz é um ajuste. A saída é 24 kHz. Reamostrar para os 16 kHz do ajudante custa 1 ms e tira
   menos de 1% da energia (a faixa de 8 a 12 kHz). Quando o ajudante oferece 24 kHz, o processo de voz escreve 24 kHz,
   com o cabeçalho de fluxo do ajudante.
4. **Detecção de fala: Silero VAD v6.3 em ONNX**, chamado direto pelo `onnxruntime`, sem o pacote `silero-vad` (que puxa
   o `torchaudio`). Uma fala fecha depois de 400 ms de silêncio.
5. **A chamada tem duas formas, e a escolha é pela frase:**
   - **com modelo treinado da frase:** o detector do openWakeWord roda o tempo todo, e a conferência por transcrição (o
     small, numa janela de 2,3 s) confirma cada disparo. O detector pronto (`hey_jarvis`) custou 2,9% de um núcleo,
     182 MB e 27 ms de atraso;
   - **sem modelo:** a escuta por transcrição. O VAD recorta cada fala, o small transcreve, e a frase é procurada no
     texto. Ela pegou 23 de 24 chamadas seguidas de pedido e 13 de 24 chamadas sozinhas, com 0 aceite indevido em 137
     falas, 1% de um núcleo e 0,61 s de atraso.
6. **A busca da frase é uma função pura e genérica.** O nome e as frases são ajustes (`{nome}` dentro da frase). A
   tolerância saiu de como o whisper escreveu o nome padrão dito por 12 vozes, e cada regra tem um teste que falha sem
   ela. O nome padrão só aparece em `voice/src/assistant_voice/defaults.py`, e um teste trava isso.
7. **Um processo de voz de longa duração** junta tudo (`voice/PROTOCOL.md`). Ele lê o `capture.sock` e escreve no
   `playback.sock` do ajudante, e fala com o serviço por JSON em linhas num socket próprio. Ele não manda comandos ao
   ajudante: o serviço é o dono do socket de controle. O large descarrega depois de 90 s sem uso; o small fica para a
   chamada. Medido de ponta a ponta com o ajudante em modo de teste: o pedido chega 1,4 s depois do fim da fala (2,8 s
   com o large descarregado), a voz começa 0,31 s depois do `speak`, e a fala da pessoa sobre a voz dele é avisada em
   46 ms. Parado, o processo pesa 1,7 GB e 3,3% de um núcleo.
8. **Inglês no meio do português, nos dois sentidos** (plano, seção 4.3).
   - **Ao ouvir:** um vocabulário que o serviço manda (skills, projetos, sessões) mais 47 termos fixos num arquivo de
     dados vira o prompt do whisper, cortado em 700 caracteres, o melhor medido. Depois, uma correção conservadora traz
     o termo de volta à forma certa. Com vozes sintéticas, o large foi de 30% dos termos certos (sem nada) a 52% (com o
     vocabulário) e 65% (com a correção), sem corrigir nenhuma palavra das 160 falas sem termo. O idioma fica `pt`
     fixo: o automático trocou frases para outros idiomas.
   - **Ao falar:** o termo do vocabulário sai com os fonemas do inglês, do dicionário que vem com o Kokoro, dentro da
     frase em português, na mesma voz. Transcrita de volta, a fala manteve 58 de 81 termos, contra 30 lidos em
     português. Texto que não se lê como está vira texto falável; a legenda mantém o original.
9. **O modelo treinado da frase vem depois,** treinado no próprio Mac, com falas do Kokoro e do Piper em português. A
   pesquisa e a lista do que baixar estão em `docs/assistente/medicoes-voz.md`. Ele não foi treinado nesta fase.

## Consequências

- Tudo carregado (Kokoro, detector, VAD, whisper large e small) pede 4,4 GB de pico. Sem o small, 3,6 GB. Com um portão
  do web-port rodando junto, a memória aperta: descarregar o large quando ninguém fala vira requisito, não opção.
- O primeiro áudio da resposta depende do cérebro, não da voz.
- O PyTorch entra só por causa do Kokoro: 569 MB dos 1,3 GB do ambiente.
- A pasta `voice/` tem os próprios testes (`pnpm voice:test`), fora do `pnpm gate`, porque pedem os modelos.
- A ligação com o ajudante e com o serviço vem depois das trilhas se juntarem. Todos os componentes já recebem PCM de
  16 kHz mono e devolvem PCM, como o ajudante fala.

## Alternativas descartadas

- **Porcupine:** o plano grátis acabou em 30/06/2026 (plano, seção 3).
- **Vosk com gramática:** a gramática só escolhe entre palavras que o modelo conhece, e um nome inventado não está lá.
- **whisper large na escuta da chamada:** acerta o mesmo que o small e custa 3,6 vezes mais tempo e 2,3 vezes mais memória.
- **Só o small para tudo:** o dobro do erro do large nos comandos (15,1% contra 7,1%) e no ditado (24,6% contra 13,0%).
- **Bindings Python do whisper.cpp (PyPI):** trazem outra cópia e outra versão do whisper.cpp, com o Metal a conferir.
- **Kokoro em ONNX (`kokoro-onnx`):** tiraria o PyTorch, mas os pesos e as vozes vêm de um repositório de terceiros, fora
  das fontes oficiais.
- **Pacote `silero-vad` do PyPI:** puxa o `torchaudio`; o modelo ONNX sozinho basta.
- **Ditado do VS Code para as sessões:** não transcreveu português nesta máquina.
