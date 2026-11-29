import pytest

from assistant_voice.phrases import WakePhraseMatcher, expand_wake_phrases
from assistant_voice.request_text import (
    FILLER_SOUNDS,
    REPLY_WORDS,
    interjection_units,
    only_interjections,
    request_from,
)

NAME = "Vega"
MATCHER = WakePhraseMatcher(expand_wake_phrases(("ei {nome}", "ô {nome}", "oi {nome}"), NAME), NAME)
UNITS = interjection_units(MATCHER)


@pytest.mark.parametrize(
    "heard",
    [
        "E aí, Vega.",
        "Ei, Vega!",
        "Hey, Vega.",
        "Oi, Vega.",
        "Ô, Vega!",
        "Oh, Vega.",
        "Opa, Vega.",
        "Ou, Vega.",
        "E, Vega.",
    ],
)
def test_a_wake_phrase_said_alone_is_a_wake_and_no_request(heard):
    request = request_from(heard, MATCHER)
    assert (request.text, request.dropped) == ("", "wakePhraseOnly")
    assert request.wake is not None


def test_the_request_after_the_phrase_survives_whatever_the_interjection_spelling():
    assert request_from("E aí, Vega, abre o loop da loja.", MATCHER).text == "abre o loop da loja."


def test_interjections_left_after_the_phrase_are_not_a_request():
    assert request_from("Ei, Vega, e aí?", MATCHER).dropped == "wakePhraseOnly"


def test_the_phrase_after_leading_interjections_is_still_the_phrase():
    assert request_from("Ou, ô Vega.", MATCHER).dropped == "wakePhraseOnly"
    assert request_from("Hum, ei Vega, pausa o loop.", MATCHER).text == "pausa o loop."


def test_the_phrase_in_the_middle_of_a_sentence_is_not_stripped():
    request = request_from("abre o loop e ei Vega pausa", MATCHER)
    assert (request.text, request.wake) == ("abre o loop e ei Vega pausa", None)


@pytest.mark.parametrize("heard", ["E aí?", "E aí", "Oi.", "Hum.", "Eita!", "Opa!"])
def test_an_utterance_that_is_only_interjections_is_dropped_even_without_the_name(heard):
    assert request_from(heard, MATCHER).dropped == "interjectionOnly"


@pytest.mark.parametrize(
    "heard", ["E aí, tudo certo?", "Tá.", "Ok.", "Sim.", "Pode.", "É.", "tá me ouvindo?"]
)
def test_short_replies_and_real_sentences_pass(heard):
    assert request_from(heard, MATCHER).text == heard


def test_the_name_alone_at_the_start_is_kept_in_a_request_inside_a_conversation():
    assert (
        request_from("Vega, abre o loop.", MATCHER, strip_name_alone=False).text
        == "Vega, abre o loop."
    )
    assert request_from("Vega, abre o loop.", MATCHER).text == "abre o loop."
    assert request_from("Vega.", MATCHER, strip_name_alone=False).dropped == "wakePhraseOnly"


def test_reply_words_never_count_as_interjections():
    assert all(not (len(unit) == 1 and unit[0] in REPLY_WORDS) for unit in UNITS)
    assert FILLER_SOUNDS <= UNITS


def test_a_long_run_of_interjections_is_not_taken_for_one():
    assert not only_interjections("oi oi oi oi oi", UNITS)
    assert only_interjections("oi oi", UNITS)


@pytest.mark.parametrize(
    "heard", ["Um.", "Um...", "Umu.", "Eta.", "Ehm.", "Ehhh.", "Eeeeee", "Ahn."]
)
def test_a_lone_filler_spelling_is_dropped_in_a_continuation(heard):
    assert request_from(heard, MATCHER, continuation=True).dropped == "fillerOnly"


def test_outside_a_continuation_a_lone_um_is_still_an_answer():
    assert request_from("Um.", MATCHER).text == "Um."


@pytest.mark.parametrize(
    "heard", ["Um minuto.", "Um card novo.", "É.", "Tá.", "Bom.", "Abre o loop."]
)
def test_a_real_um_or_a_reply_in_a_continuation_passes(heard):
    assert request_from(heard, MATCHER, continuation=True).text == heard
