import pytest

from assistant_voice.defaults import DEFAULT_ASSISTANT_NAME
from assistant_voice.faint_speech import (
    FAINT_SPEECH,
    LEAST_SNR_DB_OF_A_SHORT_TRANSCRIPT,
    LEAST_SNR_DB_OF_ANY_TRANSCRIPT,
    least_snr_db_for,
    screen_faint,
)
from assistant_voice.speech_evidence import SpeechEvidence

FAN_FLOOR_DB = -45.0
LOWEST_MEASURED_SNR_OF_NORMAL_SPEECH_ON_THE_BUILT_IN_MIC_NEXT_TO_A_FAN = 7.6
LOWEST_MEASURED_SNR_OF_NORMAL_SPEECH_ON_THE_HEADSET_NEXT_TO_A_FAN = 18.1
LOWEST_MEASURED_SNR_OF_NORMAL_SPEECH_ON_THE_BUILT_IN_MIC_NEXT_TO_A_LOUD_FAN = 4.8
MEASURED_SNR_OF_A_MURMUR_WHISPER_WROTE_AS_OBRIGADO = 5.7
MEASURED_SNR_OF_DISTANT_SPEECH_WHISPER_WROTE_IN_FULL = 2.9

PHRASES_THE_OWNER_NEVER_SAID = (
    "Obrigado.",
    "A",
    "Rrrr.",
    "Ehm.",
    "Um, shkaltem.",
    "Pegou coisa do pai.",
    "So, how do you start with the problem?",
)
SHORT_REPLIES_THE_OWNER_SAYS = (
    "Sim.",
    "Pode.",
    "Segue.",
    "Ok, perfeito. Bom saber.",
    "Tá, tudo bem, entendi agora.",
    "Pergunta novamente.",
)
MIXED_REQUESTS_THE_OWNER_SAYS = (
    "Roda o workflow-loop na review.",
    "Faz o merge do PR e o deploy.",
    "Abre o Claude Code.",
    "Lança as horas com o log-time.",
    f"Pede pro {DEFAULT_ASSISTANT_NAME} abrir o VS Code.",
)


def heard_at(snr_db: float, voiced_frames: int = 20) -> SpeechEvidence:
    return SpeechEvidence(voiced_frames, 0.9, FAN_FLOOR_DB + snr_db, FAN_FLOOR_DB)


def just_below_the_line_of(text: str) -> SpeechEvidence:
    return heard_at(least_snr_db_for(text) - 0.1)


@pytest.mark.parametrize("text", PHRASES_THE_OWNER_NEVER_SAID)
def test_each_phrase_the_owner_never_said_is_dropped_when_it_barely_rises_above_the_room(text):
    assert screen_faint(text, just_below_the_line_of(text)) == FAINT_SPEECH


def test_a_murmur_written_as_obrigado_is_dropped_at_its_measured_level():
    evidence = heard_at(MEASURED_SNR_OF_A_MURMUR_WHISPER_WROTE_AS_OBRIGADO)
    assert screen_faint("Obrigado.", evidence) == FAINT_SPEECH


def test_distant_speech_written_as_a_full_sentence_is_dropped_at_its_measured_level():
    evidence = heard_at(MEASURED_SNR_OF_DISTANT_SPEECH_WHISPER_WROTE_IN_FULL)
    assert screen_faint("Está tudo certo com o deploy de hoje.", evidence) == FAINT_SPEECH


@pytest.mark.parametrize("text", [*SHORT_REPLIES_THE_OWNER_SAYS, *MIXED_REQUESTS_THE_OWNER_SAYS])
@pytest.mark.parametrize(
    "snr_db",
    [
        LOWEST_MEASURED_SNR_OF_NORMAL_SPEECH_ON_THE_BUILT_IN_MIC_NEXT_TO_A_FAN,
        LOWEST_MEASURED_SNR_OF_NORMAL_SPEECH_ON_THE_HEADSET_NEXT_TO_A_FAN,
    ],
)
def test_what_the_owner_says_at_a_normal_level_next_to_a_fan_passes_on_both_mics(text, snr_db):
    assert screen_faint(text, heard_at(snr_db)) == ""


@pytest.mark.parametrize("text", MIXED_REQUESTS_THE_OWNER_SAYS)
def test_a_mixed_request_said_normally_next_to_a_loud_fan_on_the_built_in_mic_passes(text):
    evidence = heard_at(LOWEST_MEASURED_SNR_OF_NORMAL_SPEECH_ON_THE_BUILT_IN_MIC_NEXT_TO_A_LOUD_FAN)
    assert screen_faint(text, evidence) == ""


def test_a_thanks_said_clearly_is_not_banned_for_its_words():
    assert screen_faint("Obrigado.", heard_at(12.0)) == ""


def test_a_short_transcript_needs_more_room_than_a_long_one():
    assert least_snr_db_for("Sim.") == LEAST_SNR_DB_OF_A_SHORT_TRANSCRIPT
    assert least_snr_db_for("Roda o workflow-loop na review.") == LEAST_SNR_DB_OF_ANY_TRANSCRIPT
    assert LEAST_SNR_DB_OF_A_SHORT_TRANSCRIPT > LEAST_SNR_DB_OF_ANY_TRANSCRIPT


def test_speech_exactly_on_the_line_passes():
    assert screen_faint("Sim.", heard_at(LEAST_SNR_DB_OF_A_SHORT_TRANSCRIPT)) == ""


def test_without_quiet_audio_before_the_speech_the_room_is_unknown_and_nothing_is_dropped():
    no_floor = SpeechEvidence(8, 0.9, -40.0, None)
    assert screen_faint("Obrigado.", no_floor) == ""
