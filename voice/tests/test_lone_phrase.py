import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm
from assistant_voice.lone_phrase import (
    may_be_a_lone_phrase,
    only_reply_words,
    starts_and_ends_quiet,
    syllables,
)


def _pcm(*parts: tuple[float, int]) -> Pcm:
    pieces = [
        np.full(round(seconds * SPEECH_SAMPLE_RATE), level, dtype=np.int16)
        for seconds, level in parts
    ]
    return Pcm(np.concatenate(pieces), SPEECH_SAMPLE_RATE)


def test_speech_framed_by_quiet_starts_and_ends_quiet():
    assert starts_and_ends_quiet(_pcm((0.15, 40), (0.6, 3000), (0.15, 40)))


def test_a_cut_out_of_continuous_speech_does_not():
    assert not starts_and_ends_quiet(_pcm((0.6, 3000)))
    assert not starts_and_ends_quiet(_pcm((0.15, 40), (0.6, 3000), (0.15, 2500)))


def test_a_reply_word_alone_is_a_reply():
    assert only_reply_words("Ok.")
    assert only_reply_words("Tá, sim.")
    assert not only_reply_words("Opsar.")
    assert not only_reply_words("")


def test_only_a_short_quiet_edged_utterance_that_is_not_a_reply_may_be_a_lone_phrase():
    phrase = _pcm((0.15, 40), (0.6, 3000), (0.15, 40))
    assert may_be_a_lone_phrase(phrase, "E está.")
    assert not may_be_a_lone_phrase(phrase, "Ok.")
    assert not may_be_a_lone_phrase(_pcm((0.15, 40), (1.4, 3000), (0.15, 40)), "E está.")


def test_syllables_are_the_vowel_groups_of_what_was_heard():
    assert [syllables(text) for text in ("Ei, Juno.", "E está.", "Para listar os loops.")] == [
        3,
        3,
        6,
    ]


def test_a_short_sentence_heard_in_full_is_not_a_lone_phrase():
    phrase = _pcm((0.15, 40), (0.9, 3000), (0.15, 40))
    assert not may_be_a_lone_phrase(phrase, "Para listar os loops.")
    assert may_be_a_lone_phrase(phrase, "Pull request.")
