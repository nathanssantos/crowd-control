from collections.abc import Iterable

DEVELOPER_TERMS = (
    "merge",
    "deploy",
    "loop",
    "pull request",
    "branch",
    "commit",
    "review",
    "push",
    "pipeline",
)
PROMPT_CHARACTER_BUDGET = 600
PROMPT_OPENING = "Conversa de um desenvolvedor com o assistente. Termos usados: "


def build_initial_prompt(
    *,
    project_names: Iterable[str] = (),
    session_titles: Iterable[str] = (),
    extra_terms: Iterable[str] = DEVELOPER_TERMS,
    character_budget: int = PROMPT_CHARACTER_BUDGET,
) -> str:
    seen: set[str] = set()
    terms: list[str] = []
    for term in (*project_names, *session_titles, *extra_terms):
        cleaned = " ".join(term.split())
        if cleaned and cleaned.casefold() not in seen:
            seen.add(cleaned.casefold())
            terms.append(cleaned)
    if not terms:
        return ""
    prompt = PROMPT_OPENING
    for index, term in enumerate(terms):
        separator = "" if index == 0 else ", "
        if len(prompt) + len(separator) + len(term) + 1 > character_budget:
            break
        prompt += separator + term
    return prompt + "."
