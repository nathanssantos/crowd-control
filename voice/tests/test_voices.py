import pytest

from assistant_voice.models import KOKORO_VOICES
from assistant_voice.voices import (
    VOICE_CATALOG,
    UnknownVoiceError,
    engine_speed,
    kokoro_language_code,
    speaks_english,
    voice_info,
)


def test_the_product_offers_three_british_and_three_brazilian_voices():
    assert list(VOICE_CATALOG) == [
        "pm_alex",
        "pm_santa",
        "pf_dora",
        "bm_daniel",
        "bm_george",
        "bm_lewis",
    ]
    assert {voice.language for voice in VOICE_CATALOG.values()} == {"en-GB", "pt-BR"}


def test_a_voice_of_the_engine_that_is_not_offered_is_unknown():
    assert "af_heart" in KOKORO_VOICES
    with pytest.raises(UnknownVoiceError):
        voice_info("af_heart")


def test_a_voice_says_its_language_accent_gender_grade_and_pace():
    george = voice_info("bm_george")
    assert (
        george.language,
        george.accent,
        george.gender,
        george.label,
        george.grade,
        george.pace,
    ) == (
        "en-GB",
        "British",
        "male",
        "George",
        "C",
        0.95,
    )
    assert voice_info("pm_alex").describe()["grade"] is None


def test_each_voice_keeps_the_pace_it_was_chosen_at():
    assert {voice_id: voice.describe()["pace"] for voice_id, voice in VOICE_CATALOG.items()} == {
        "pm_alex": 1.0,
        "pm_santa": 1.0,
        "pf_dora": 1.0,
        "bm_daniel": 0.95,
        "bm_george": 0.95,
        "bm_lewis": 0.92,
    }


def test_the_engine_speed_is_the_voice_pace_times_the_rate():
    assert engine_speed("bm_lewis", 1.0) == 0.92
    assert engine_speed("bm_george", 0.8) == pytest.approx(0.76)
    assert engine_speed("pm_alex", 1.3) == 1.3


def test_the_engine_language_comes_from_the_voice():
    assert [kokoro_language_code(voice) for voice in ("am_michael", "bf_emma", "pf_dora")] == [
        "a",
        "b",
        "p",
    ]
    assert speaks_english("bm_lewis")
    assert not speaks_english("pm_santa")


def test_an_unknown_voice_is_refused():
    with pytest.raises(UnknownVoiceError):
        voice_info("xx_nobody")
    with pytest.raises(UnknownVoiceError):
        kokoro_language_code("xx_nobody")


def test_installed_follows_the_file_on_disk(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))
    assert voice_info("bm_daniel").describe()["installed"] is False
    (tmp_path / "kokoro" / "voices").mkdir(parents=True)
    (tmp_path / "kokoro" / "voices" / "bm_daniel.pt").write_bytes(b"x")
    assert voice_info("bm_daniel").describe()["installed"] is True
