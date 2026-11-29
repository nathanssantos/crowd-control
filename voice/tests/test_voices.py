import pytest

from assistant_voice.models import KOKORO_VOICES
from assistant_voice.voices import VOICE_CATALOG, UnknownVoiceError, kokoro_language_code, speaks_english, voice_info


def test_the_catalog_has_american_british_and_brazilian_voices():
    languages = {voice.language for voice in VOICE_CATALOG.values()}
    assert languages == {"en-US", "en-GB", "pt-BR"}
    assert len(VOICE_CATALOG) == len(KOKORO_VOICES)


def test_a_voice_says_its_language_accent_gender_and_grade():
    george = voice_info("bm_george")
    assert (george.language, george.accent, george.gender, george.label, george.grade) == (
        "en-GB",
        "British",
        "male",
        "George",
        "C",
    )
    assert voice_info("af_heart").grade == "A"
    assert voice_info("pm_alex").describe()["grade"] is None


def test_the_engine_language_comes_from_the_voice():
    assert [kokoro_language_code(voice) for voice in ("am_michael", "bf_emma", "pf_dora")] == ["a", "b", "p"]
    assert speaks_english("bm_lewis") and not speaks_english("pm_santa")


def test_an_unknown_voice_is_refused():
    with pytest.raises(UnknownVoiceError):
        voice_info("xx_nobody")


def test_installed_follows_the_file_on_disk(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))
    assert voice_info("bm_fable").describe()["installed"] is False
    (tmp_path / "kokoro" / "voices").mkdir(parents=True)
    (tmp_path / "kokoro" / "voices" / "bm_fable.pt").write_bytes(b"x")
    assert voice_info("bm_fable").describe()["installed"] is True
