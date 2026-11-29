from assistant_voice.glossary import PROMPT_OPENING
from assistant_voice.vocabulary import (
    DEVELOPMENT,
    PROJECT,
    SESSION,
    SKILL,
    Term,
    Vocabulary,
    development_terms,
)


def test_the_shipped_development_terms_include_the_owner_list():
    terms = development_terms()
    for term in (
        "merge",
        "deploy",
        "pull request",
        "rebase",
        "standup",
        "rollback",
        "worktree",
        "loop",
    ):
        assert term in terms


def test_the_project_in_focus_comes_first_then_skills_sessions_and_development_terms():
    vocabulary = Vocabulary.build(
        skills=["workflow-loop"],
        projects=["crowd-control", "web-port"],
        sessions=["testes"],
        focus_project="web-port",
    )
    head = vocabulary.terms[:5]
    assert head == (
        Term("web-port", PROJECT),
        Term("crowd-control", PROJECT),
        Term("workflow-loop", SKILL),
        Term("testes", SESSION),
        Term(development_terms()[0], DEVELOPMENT),
    )


def test_a_term_repeated_in_two_lists_stays_where_it_first_appears():
    vocabulary = Vocabulary.build(skills=["Deploy"], include_development=True)
    assert [term for term in vocabulary.terms if term.canonical.casefold() == "deploy"] == [
        Term("Deploy", SKILL)
    ]


def test_a_skill_is_spoken_without_its_hyphens():
    assert Term("workflow-loop", SKILL).spoken == "workflow loop"


def test_session_titles_are_not_spoken_as_english():
    vocabulary = Vocabulary.build(
        skills=["self-review"], sessions=["revisão da loja"], include_development=False
    )
    assert [term.canonical for term in vocabulary.spoken_english_terms()] == ["self-review"]


def test_the_prompt_keeps_the_first_terms_when_the_budget_is_short():
    vocabulary = Vocabulary.build(
        projects=["web-port"], skills=["workflow-loop", "self-review"], include_development=False
    )
    prompt = vocabulary.prompt(character_budget=len(PROMPT_OPENING) + 25)
    assert prompt == f"{PROMPT_OPENING}web-port, workflow-loop."
