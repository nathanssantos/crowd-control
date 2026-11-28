COMMAND_SENTENCES = (
    "abre o loop da loja",
    "manda o agente do web-port rodar os testes",
    "o que está esperando por mim?",
    "pausa o loop do crowd control",
    "retoma o loop da loja no modo econômico",
    "qual sessão está pedindo permissão?",
    "faz o merge do pull request da loja",
    "lê para mim a pergunta do agente do web-port",
    "quanto de limite ainda sobra na conta da empresa?",
    "abre o Slack no canal do deploy",
    "manda uma mensagem para o time dizendo que o deploy terminou",
    "traz o VS Code para a frente",
    "quais pull requests estão esperando revisão?",
    "responde a primeira opção para o agente da loja",
    "o build do web-port passou?",
    "cancela o que você está fazendo",
    "abre o navegador na página do pipeline",
    "lê as mensagens novas do Teams",
    "muda o modo do loop para performance",
    "qual branch o agente da loja está usando?",
    "para de falar",
    "fica quieto até eu chamar de novo",
    "abre uma sessão nova no crowd control e pede para revisar o último commit",
    "quantas horas eu lancei hoje no card da loja?",
)

TIMING_UTTERANCES = {
    "short": "abre o loop da loja e me diz se o build passou.",
    "medium": (
        "manda o agente do web-port rodar os testes de novo, e quando o build terminar "
        "me avisa aqui e no canal do deploy, por favor."
    ),
    "long": (
        "o loop da loja parou esperando por mim, então lê a pergunta do agente, "
        "depois abre o pull request da revisão no navegador, confere se o pipeline passou "
        "e, se estiver tudo verde, manda uma mensagem no canal do deploy dizendo "
        "que o merge sai hoje à tarde, e depois pausa o loop do crowd control até amanhã de manhã, "
        "porque hoje eu não volto mais."
    ),
}

PROJECT_NAMES = ("web-port", "crowd control", "loja")
SESSION_TITLES = ("revisão do pull request da loja", "testes do web-port")
GLOSSARY_EXTRA_TERMS = (
    "merge",
    "deploy",
    "loop",
    "pull request",
    "branch",
    "build",
    "commit",
    "pipeline",
    "card",
    "Slack",
    "Teams",
    "VS Code",
)

ANSWERS = {
    "one-sentence": "O loop da loja está parado esperando por você.",
    "two-sentences": (
        "O build do web-port passou e o pull request está pronto para o merge. "
        "Quer que eu avise o time no canal do deploy?"
    ),
    "persona": "Honestidade em noventa por cento. Os testes falharam, e não fui eu.",
}

NON_WAKE_SENTENCES = (
    "e tá tudo certo com o deploy de hoje",
    "o tal do loop parou de novo",
    "ei, tá pronto o café?",
    "ô, vai lá ver se o build passou",
    "ela disse que os testes estão verdes",
    "o carro está na oficina desde ontem",
    "temos três reuniões hoje à tarde",
    "o Marte é o quarto planeta do sistema solar",
)
