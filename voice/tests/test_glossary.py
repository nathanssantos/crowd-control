from assistant_voice.glossary import PROMPT_OPENING, build_initial_prompt


def test_prompt_lists_projects_then_sessions_then_terms():
    prompt = build_initial_prompt(
        project_names=["loja"], session_titles=["testes"], extra_terms=["merge"]
    )
    assert prompt == f"{PROMPT_OPENING}loja, testes, merge."


def test_repeated_terms_appear_once_whatever_the_case():
    prompt = build_initial_prompt(project_names=["Deploy"], extra_terms=["deploy", "loop"])
    assert prompt == f"{PROMPT_OPENING}Deploy, loop."


def test_terms_beyond_the_budget_are_left_out():
    terms = [f"termo{index}" for index in range(100)]
    prompt = build_initial_prompt(extra_terms=terms, character_budget=len(PROMPT_OPENING) + 20)
    assert len(prompt) <= len(PROMPT_OPENING) + 20
    assert prompt.endswith("termo1.")


def test_no_terms_gives_no_prompt():
    assert build_initial_prompt(extra_terms=[" "]) == ""
