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

DICTATION_PROMPTS = (
    (
        "Refatora o hook useSessionState para usar um reducer. Mantém a mesma API pública e roda "
        "os testes do pacote core."
    ),
    (
        "O build quebrou no typecheck do daemon. Lê o erro, corrige o tipo do payload e não mexe "
        "no schema do Zod."
    ),
    (
        "Cria um endpoint GET para listar os loops ativos. Usa o mesmo padrão de rota do "
        "workspace manager "
        "e escreve um teste de integração."
    ),
    (
        "Faz o rebase da branch na main e resolve os conflitos no package.json. Depois abre o pull "
        "request como draft."
    ),
    (
        "Tem um memory leak no WebSocket do painel. Confere se o listener sai no cleanup do "
        "useEffect. "
        "Me mostra o diff antes do commit."
    ),
    (
        "Adiciona uma feature flag para a cara do assistente. O default fica desligado, e a flag "
        "vem das settings."
    ),
    (
        "Roda o lint e o prettier no repositório inteiro. Se algum teste falhar, me explica o "
        "motivo "
        "antes de atualizar o snapshot."
    ),
    (
        "Troca o fetch por um AbortController com timeout de cinco segundos. Loga um warning "
        "quando cancelar "
        "e cobre o caso com um teste."
    ),
)

DICTATION_TERMS = (
    "hook",
    "reducer",
    "typecheck",
    "daemon",
    "payload",
    "schema",
    "endpoint",
    "workspace",
    "rebase",
    "draft",
    "WebSocket",
    "cleanup",
    "useEffect",
    "diff",
    "feature flag",
    "settings",
    "lint",
    "prettier",
    "snapshot",
    "fetch",
    "AbortController",
    "timeout",
    "warning",
)
