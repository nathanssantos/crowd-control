import pytest

from assistant_voice.transcript_quality import (
    compression_ratio,
    foreign_letter_share,
    is_annotation_only,
    is_repetition_loop,
    longest_repetition,
    screen_transcript,
)

LOGGED_LOOP = '"Fortem, hvað er það?" ' * 14


def test_the_logged_icelandic_loop_is_a_repetition_loop():
    repetition = longest_repetition(LOGGED_LOOP)
    assert repetition.repeats == 14
    assert is_repetition_loop(LOGGED_LOOP)


@pytest.mark.parametrize(
    "text",
    [
        "Pode, pode abrir. Tá autorizado. Ouviu? Pode abrir. Tá autorizado.",
        "não, não, não, para",
        "roda os testes, roda os testes de novo",
        "abre o loop da loja",
    ],
)
def test_real_requests_with_some_repetition_are_not_loops(text):
    assert not is_repetition_loop(text)


def test_a_single_word_repeated_six_times_is_a_loop():
    assert is_repetition_loop("e e e e e e")
    assert not is_repetition_loop("e e e e e")


def test_a_short_span_needs_three_repeats():
    assert not is_repetition_loop("abre o loop abre o loop")
    assert is_repetition_loop("abre o loop abre o loop abre o loop")


def test_compression_ratio_grows_with_repetition():
    assert compression_ratio(LOGGED_LOOP) > 5
    assert compression_ratio("abre o loop da loja e me diz se o build passou") < 1.5
    assert compression_ratio("") == 0.0


def test_foreign_letters_count_per_word():
    assert foreign_letter_share("Fortem, hvað er það?") == 0.5
    assert foreign_letter_share("Ação, você está aí? Façam o deploy.") == 0.0
    assert foreign_letter_share("Привет мир") == 1.0
    assert foreign_letter_share("123 ?!") == 0.0


def test_the_logged_case_is_dropped_by_the_repetition_rule_alone():
    assert screen_transcript(LOGGED_LOOP) == "repetitionLoop"


def test_a_portuguese_loop_without_foreign_letters_is_still_a_loop():
    assert screen_transcript("abre o loop " * 5) == "repetitionLoop"


def test_one_icelandic_sentence_is_dropped_by_the_language_rule_alone():
    assert screen_transcript("Fortem, hvað er það?") == "foreignLanguage"


def test_a_transcript_that_compresses_too_well_is_a_loop_even_without_word_repeats():
    assert (
        screen_transcript("ahahahahahahahahahahahahahahahahahahahahahahahahahahahah")
        == "repetitionLoop"
    )


@pytest.mark.parametrize(
    "text", ["*music*", "*sad music*", "[Música]", "(risos)", "*slam* *slam* *slam*"]
)
def test_annotations_alone_are_not_speech(text):
    assert is_annotation_only(text)
    assert screen_transcript(text) in ("notSpeech", "repetitionLoop")


@pytest.mark.parametrize(
    "text",
    [
        "Abre o loop da loja.",
        "O ebok do žič ubedeo či meo.",
        "Faz o deploy (de novo) da release.",
        "Isso.",
        "E aí, tudo certo?",
    ],
)
def test_real_requests_pass_the_screen(text):
    assert screen_transcript(text) == ""


@pytest.mark.parametrize(
    "text",
    [
        "ENDE",
        "END.",
        "So,",
        "Se inscreva no canal e ative o sininho para receber notificações",
        "Subtitulado por Jnkoil",
    ],
)
def test_what_the_whisper_wrote_over_pure_noise_is_not_speech(text):
    assert screen_transcript(text) == "notSpeech"


@pytest.mark.parametrize(
    "text", ["So, abre o loop.", "Até o end do sprint.", "Se inscreve no evento de amanhã."]
)
def test_a_request_that_only_contains_those_words_passes(text):
    assert screen_transcript(text) == ""
