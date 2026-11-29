from dataclasses import replace

import pytest

from assistant_voice.term_correction import CorrectionRules, compact, correct_terms

TERMS = ("workflow-loop", "web-port", "pull request", "deploy", "loop")
ALL = CorrectionRules()
NONE = CorrectionRules(joined_spelling=False, sound_alike=False, context_aliases=False)


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("roda o work flow loop", "roda o workflow-loop"),
        ("roda o Workflow Loop", "roda o workflow-loop"),
        ("roda o workflowloop", "roda o workflow-loop"),
        ("no web port", "no web-port"),
        ("abre o pull-request", "abre o pull request"),
    ],
)
def test_a_term_written_with_other_breaks_comes_back_to_its_canonical_form(heard, expected):
    assert correct_terms(heard, TERMS, ALL).text == expected
    assert correct_terms(heard, TERMS, replace(ALL, joined_spelling=False)).text == heard


def test_a_term_that_only_differs_in_case_is_left_alone():
    result = correct_terms("Deploy feito.", TERMS, ALL)
    assert (result.text, result.corrections) == ("Deploy feito.", ())


def test_the_longest_term_wins_and_its_words_are_not_corrected_again():
    result = correct_terms("roda o work flow loop", TERMS, ALL)
    assert [c.term for c in result.corrections] == ["workflow-loop"]


def test_each_correction_says_what_was_heard_and_which_rule_changed_it():
    result = correct_terms("roda o work flow loop", TERMS, ALL)
    assert result.raw == "roda o work flow loop"
    assert [(c.heard, c.term, c.rule) for c in result.corrections] == [
        ("work flow loop", "workflow-loop", "joinedSpelling")
    ]


def test_with_every_rule_off_nothing_changes():
    assert correct_terms("roda o work flow loop no web port", TERMS, NONE).corrections == ()


def test_compact_form_ignores_case_accents_spaces_and_hyphens():
    assert compact("Wórk-Flow Loop") == "workflowloop"


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("faz o deploy da reliase", "faz o deploy da release"),
        ("manda o standupi", "manda o standup"),
        ("abre o pool request", "abre o pull request"),
    ],
)
def test_a_term_that_sounds_alike_comes_back_to_its_canonical_form(heard, expected):
    terms = ("release", "standup", "pull request")
    assert correct_terms(heard, terms, ALL).text == expected
    assert correct_terms(heard, terms, replace(ALL, sound_alike=False)).text == heard


@pytest.mark.parametrize(
    "sentence",
    [
        "o comitê aprovou o orçamento",
        "o porto de santos está fechado",
        "o lobby do hotel estava cheio",
        "pede o review do pull request",
    ],
)
def test_ordinary_portuguese_words_and_other_terms_are_not_corrected(sentence):
    terms = ("commit", "web-port", "loop", "reviewer", "review", "pull request")
    assert correct_terms(sentence, terms, ALL).corrections == ()


def test_a_word_with_an_extra_word_glued_is_not_taken_for_the_term():
    assert correct_terms("build a casa", ("build",), ALL).corrections == ()
    assert correct_terms("Web-port de Santos", ("web-port",), ALL).corrections == ()


def test_a_measured_confusion_is_corrected_only_after_a_command_verb():
    assert correct_terms("retoma o lobby da loja", ("loop",), ALL).text == "retoma o loop da loja"
    assert (
        correct_terms(
            "retoma o lobby da loja", ("loop",), replace(ALL, context_aliases=False)
        ).corrections
        == ()
    )
    assert correct_terms("o lobby da loja", ("loop",), ALL).corrections == ()
