import pytest

from assistant_voice.process.settings import (
    ConfigurationError,
    VoiceSettings,
    configure,
    utterance_terms,
)

BASE = VoiceSettings(name="Vega", wake_phrases=("ei {nome}",))


def test_rename_changes_phrases_and_prompts_together():
    renamed = configure(BASE, {"name": "Nina"})
    assert renamed.phrases == ("ei Nina",)
    assert renamed.matcher.find("Ei, Nina, abre o loop") is not None
    assert renamed.matcher.find("Ei, Vega, abre o loop") is None
    assert renamed.wake_prompt.endswith("Nina.")
    assert "Nina" in renamed.request_prompt()


def test_glossary_and_utterance_terms_reach_the_request_prompt():
    settings = configure(BASE, {"glossary": ["web-port"]})
    prompt = settings.request_prompt(("useEffect",))
    assert prompt.index("useEffect") < prompt.index("web-port") < prompt.index("merge")


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"wakePhrases": ["ei você"]}, "wakePhrases"),
        ({"wakePhrases": []}, "wakePhrases"),
        ({"name": "!!"}, "name"),
        ({"voice": "af_heart"}, "voice"),
        ({"playbackSampleRate": 44100}, "playbackSampleRate"),
        ({"followUpSeconds": 0}, "followUpSeconds"),
        ({"echoCancelled": "yes"}, "echoCancelled"),
        ({"playbackHeader": "yes"}, "playbackHeader"),
        ({"playbackSampleRate": 24000, "playbackHeader": False}, "playbackSampleRate"),
        ({"language": "português"}, "language"),
        ({"glossary": "loja"}, "glossary"),
        ({"colour": "blue"}, "colour"),
    ],
)
def test_invalid_settings_are_refused_with_the_field(params, field):
    with pytest.raises(ConfigurationError) as raised:
        configure(BASE, params)
    assert raised.value.field == field


def test_settings_not_mentioned_stay_as_they_were():
    changed = configure(BASE, {"voice": "pm_santa", "playbackSampleRate": 24000})
    assert (changed.name, changed.voice, changed.playback_sample_rate) == (
        "Vega",
        "pm_santa",
        24000,
    )


def test_utterance_terms_are_optional():
    assert utterance_terms({}) == ()
    assert utterance_terms({"glossary": [" useEffect ", ""]}) == ("useEffect",)


def test_the_vocabulary_follows_skills_projects_sessions_and_focus():
    settings = configure(
        BASE,
        {
            "skills": ["workflow-loop"],
            "projects": ["crowd-control", "web-port"],
            "focusProject": "web-port",
        },
    )
    assert settings.vocabulary.canonical_terms()[:3] == (
        "web-port",
        "crowd-control",
        "workflow-loop",
    )
    assert "workflow-loop" in settings.english_terms
    assert settings.request_prompt(("useEffect",)).index(
        "useEffect"
    ) < settings.request_prompt().index("web-port")


def test_the_end_of_speech_silence_defaults_to_a_second_and_stays_within_bounds():
    assert BASE.end_of_speech_ms == 1000
    assert configure(BASE, {"endOfSpeechMs": 1500}).end_of_speech_ms == 1500
    for refused in (399, 3001, 1.5, True, "1000"):
        with pytest.raises(ConfigurationError):
            configure(BASE, {"endOfSpeechMs": refused})
