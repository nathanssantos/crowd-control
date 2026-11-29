import math

import pytest

from assistant_voice.lone_phrase import syllables
from assistant_voice.phantom_phrases import (
    ENGLISH_PHANTOM_PHRASES,
    PHANTOM_PHRASE,
    PORTUGUESE_PHANTOM_PHRASES,
    VOICED_FRAME_SECONDS,
    is_phantom_phrase,
    screen_phantom,
)
from assistant_voice.vad import SegmenterSettings

LISTED_PHRASES = (*PORTUGUESE_PHANTOM_PHRASES, *ENGLISH_PHANTOM_PHRASES)
LEAST_VOICE_THE_DETECTOR_LETS_THROUGH = SegmenterSettings().minimum_voiced_frames
FASTEST_MEASURED_VOICED_SECONDS_PER_SYLLABLE = 0.092
LEAST_MEASURED_VOICE_OF_A_SPOKEN_PHANTOM = 8


def clear_speech_frames(text: str) -> int:
    seconds = syllables(text) * FASTEST_MEASURED_VOICED_SECONDS_PER_SYLLABLE
    return int(
        max(LEAST_MEASURED_VOICE_OF_A_SPOKEN_PHANTOM, math.ceil(seconds / VOICED_FRAME_SECONDS))
    )


@pytest.mark.parametrize("phrase", LISTED_PHRASES)
def test_each_listed_phantom_phrase_on_the_least_voice_the_detector_lets_through_is_dropped(
    phrase,
):
    assert screen_phantom(phrase, phrase, LEAST_VOICE_THE_DETECTOR_LETS_THROUGH) == PHANTOM_PHRASE


@pytest.mark.parametrize("phrase", LISTED_PHRASES)
def test_each_listed_phrase_said_with_the_voice_of_clear_speech_passes(phrase):
    assert screen_phantom(phrase, phrase, clear_speech_frames(phrase)) == ""


@pytest.mark.parametrize(
    "text",
    ["OBRIGADO!", "obrigado", "Obrigado...", "  Obrigado .", "Até mais!", "ate mais", "THANK YOU"],
)
def test_case_punctuation_and_accents_do_not_hide_a_phantom_phrase(text):
    assert is_phantom_phrase(text)


@pytest.mark.parametrize(
    "text",
    [
        "Abre o loop da loja.",
        "Obrigado, agora abre o loop.",
        "Obrigadão.",
        "Pode.",
        "Tá.",
        "Ok.",
        "Sim.",
    ],
)
def test_normal_requests_and_replies_on_the_least_voice_are_untouched(text):
    assert screen_phantom(text, text, LEAST_VOICE_THE_DETECTOR_LETS_THROUGH) == ""


def test_a_phantom_after_a_wake_phrase_must_be_carried_by_the_voice_of_the_whole_transcript():
    transcript = "Ei, Vega, obrigado."
    voice_of_the_wake_phrase_alone = clear_speech_frames("Ei, Vega")
    assert screen_phantom("obrigado.", transcript, voice_of_the_wake_phrase_alone) == PHANTOM_PHRASE
    assert screen_phantom("obrigado.", transcript, clear_speech_frames(transcript)) == ""
