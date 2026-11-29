from dataclasses import replace

import pytest

from assistant_voice.phrases import (
    STRICT,
    MatchTolerance,
    WakePhraseMatcher,
    expand_wake_phrases,
    spelling_key,
    without_inserted_vowels,
    written_wake_phrases,
)

NAME = "Juno"
TEMPLATES = ("ei {nome}", "oi {nome}", "ô {nome}")
FULL = MatchTolerance()


def matcher(
    name: str = NAME, tolerance: MatchTolerance = FULL, templates=TEMPLATES
) -> WakePhraseMatcher:
    return WakePhraseMatcher(expand_wake_phrases(templates, name), name, tolerance)


def test_templates_take_the_configured_name():
    assert expand_wake_phrases(TEMPLATES, NAME) == ("ei Juno", "oi Juno", "ô Juno")


def test_template_without_the_name_placeholder_is_refused():
    with pytest.raises(ValueError, match="wake phrase without"):
        expand_wake_phrases(("ei você",), NAME)


def test_phrase_matches_with_accents_case_and_punctuation_folded():
    assert matcher(tolerance=STRICT).find("Ô, JUNO!") is not None


def test_text_without_the_name_does_not_match():
    assert matcher().find("ei, tá pronto o café?") is None


def test_name_inside_a_sentence_without_the_call_does_not_match():
    assert matcher().find("abre o loop do Juno") is None


def test_match_returns_the_request_after_the_phrase():
    match = matcher().find("Ei, Juno, abre o loop da loja.")
    assert match is not None
    assert (match.phrase, match.heard, match.remainder) == (
        "ei Juno",
        "ei juno",
        "abre o loop da loja",
    )


@pytest.mark.parametrize(
    "heard", ["Ou, Juno.", "Oh, Juno.", "Ao Juno, abre o loop.", "E aí, Juno.", "E, Juno."]
)
def test_interjection_spelled_the_way_whisper_writes_it_matches(heard):
    assert matcher().find(heard) is not None
    assert (
        matcher(tolerance=replace(FULL, word_spellings={}, name_alone_at_start=False)).find(heard)
        is None
    )


def test_name_alone_at_the_start_of_the_transcript_matches():
    assert matcher().find("Juno, abre o loop da loja.") is not None
    assert (
        matcher(tolerance=replace(FULL, name_alone_at_start=False)).find(
            "Juno, abre o loop da loja."
        )
        is None
    )


def test_name_one_edit_away_matches_for_names_of_four_to_seven_letters():
    assert matcher(tolerance=STRICT).find("ei, Juna") is not None
    assert matcher(tolerance=STRICT).find("ei, Jana") is None


def test_names_up_to_three_letters_must_match_exactly():
    assert matcher("Ivo", STRICT).find("ei, Ivo") is not None
    assert matcher("Ivo", STRICT).find("ei, Iva") is None


def test_names_of_eight_letters_or_more_accept_two_edits():
    assert matcher("Leopoldo", STRICT).find("ei, Liopoldu") is not None


@pytest.mark.parametrize(("name", "heard"), [("Teo", "Theo"), ("Ros", "Roz"), ("Ana", "Anna")])
def test_spelling_rules_bring_whisper_spellings_back_to_the_name(name, heard):
    assert matcher(name, STRICT).find(f"ei, {heard}") is not None


def test_spelling_key_applies_each_rule():
    assert spelling_key("Thazza") == "tasa"


def test_vowels_inserted_after_the_first_vowel_are_tolerated():
    assert without_inserted_vowels("maurus") == "mars"
    assert matcher("Mars").find("ei, Maurus") is not None
    assert matcher("Mars", replace(FULL, inserted_vowels_in_name=False)).find("ei, Maurus") is None


def test_a_different_first_vowel_is_not_an_inserted_vowel():
    assert matcher("Mars").find("ei, Mirus") is None


def test_interjection_glued_to_the_name_matches():
    assert matcher().find("Eijuno, abre o loop.") is not None
    assert (
        matcher(tolerance=replace(FULL, word_glued_to_name=False)).find("Eijuno, abre o loop.")
        is None
    )


def test_words_after_the_name_in_the_template_are_required():
    custom = matcher(templates=("{nome} acorda",))
    assert custom.find("Juno, acorda!") is not None
    assert custom.find("Juno, dorme") is None


def test_name_with_two_words_matches_across_two_heard_words():
    assert matcher("Dona Ana", STRICT).find("Ei, dona Ana.") is not None


def test_name_without_letters_is_refused():
    with pytest.raises(ValueError, match="assistant name has no letters"):
        matcher("!!")


def test_exact_phrase_has_full_confidence_and_keeps_the_request_as_written():
    match = matcher().find("Ei, Juno, abre o loop do web-port.")
    assert match is not None
    assert match.confidence == 1.0
    assert match.remainder_text == "abre o loop do web-port."


def test_each_tolerance_used_lowers_the_confidence():
    alias = matcher().find("Ou, Juno.")
    approximate = matcher().find("ei, Juna")
    alone = matcher().find("Juno, abre")
    glued = matcher().find("Eijuno, abre")
    assert [m.confidence for m in (alias, approximate, alone, glued)] == [0.9, 0.85, 0.75, 0.9]


def test_request_text_is_empty_when_the_phrase_ends_the_transcript():
    match = matcher().find("Ô, Juno!")
    assert match is not None
    assert match.remainder_text == ""


@pytest.mark.parametrize(
    "heard",
    [
        "Oi, Juno. Abra o calendário.",
        "Oi Juno, que horas são?",
        "Oijuno, abre o calendário.",
        "OIJUNO QUE HORAS SÃO",
    ],
)
def test_oi_calls_the_assistant_as_the_synthetic_voices_were_transcribed(heard):
    found = matcher().find(heard)
    assert found is not None
    assert found.phrase == "oi Juno"


def test_a_name_spelled_letter_by_letter_still_calls_the_assistant():
    found = matcher().find("Oi, J-U-N-O. Abra o calendário.")
    assert found is not None
    assert (found.phrase, found.remainder_text) == ("oi Juno", "Abra o calendário.")


def test_letters_that_spell_another_word_do_not_call_the_assistant():
    assert matcher().find("Oi, J-U-N-H-O. Abra o calendário.") is None


def test_strict_tolerance_refuses_the_spelled_name():
    assert matcher(tolerance=STRICT).find("Oi, J-U-N-O.") is None


def test_the_small_whisper_writing_eita_for_ei_still_wakes():
    found = matcher().find("Eita, Juno.")
    assert found is not None
    assert found.phrase == "ei Juno"
    assert found.remainder == ""
    assert matcher(tolerance=STRICT).find("Eita, Juno.") is None


def test_wake_phrases_are_written_the_way_they_are_said():
    assert written_wake_phrases(TEMPLATES, NAME) == "Ei, Juno. Oi, Juno. Ô, Juno."
