from collections.abc import Mapping
from dataclasses import dataclass, replace
from functools import cached_property

from assistant_voice.defaults import DEFAULT_ASSISTANT_NAME, DEFAULT_VOICE, DEFAULT_WAKE_PHRASE_TEMPLATES
from assistant_voice.glossary import DEVELOPER_TERMS, build_initial_prompt
from assistant_voice.models import KOKORO_VOICES
from assistant_voice.phrases import NAME_PLACEHOLDER, WakePhraseMatcher, expand_wake_phrases, spelling_key

SUPPORTED_PLAYBACK_RATES = (16000, 24000)
MAXIMUM_GLOSSARY_TERMS = 200


class ConfigurationError(ValueError):
    def __init__(self, field: str, message: str) -> None:
        super().__init__(f"{field}: {message}")
        self.field = field


@dataclass(frozen=True)
class VoiceSettings:
    name: str = DEFAULT_ASSISTANT_NAME
    wake_phrases: tuple[str, ...] = DEFAULT_WAKE_PHRASE_TEMPLATES
    glossary: tuple[str, ...] = ()
    language: str = "pt"
    voice: str = DEFAULT_VOICE
    playback_sample_rate: int = 16000
    echo_cancelled: bool = False
    follow_up_seconds: float = 6.0
    large_idle_seconds: float = 90.0

    @cached_property
    def phrases(self) -> tuple[str, ...]:
        return expand_wake_phrases(self.wake_phrases, self.name)

    @cached_property
    def matcher(self) -> WakePhraseMatcher:
        return WakePhraseMatcher(self.phrases, self.name)

    @cached_property
    def wake_prompt(self) -> str:
        return build_initial_prompt(extra_terms=(*self.glossary, self.name))

    def request_prompt(self, utterance_terms: tuple[str, ...] = ()) -> str:
        return build_initial_prompt(extra_terms=(*utterance_terms, *self.glossary, *DEVELOPER_TERMS, self.name))

    def describe(self) -> dict[str, object]:
        return {
            "name": self.name,
            "wakePhrases": list(self.wake_phrases),
            "phrases": list(self.phrases),
            "glossary": list(self.glossary),
            "language": self.language,
            "voice": self.voice,
            "playbackSampleRate": self.playback_sample_rate,
            "echoCancelled": self.echo_cancelled,
            "followUpSeconds": self.follow_up_seconds,
            "largeIdleSeconds": self.large_idle_seconds,
        }


def _text(params: Mapping[str, object], field: str) -> str:
    value = params[field]
    if not isinstance(value, str) or not value.strip():
        raise ConfigurationError(field, "must be a non-empty string")
    return " ".join(value.split())


def _terms(params: Mapping[str, object], field: str) -> tuple[str, ...]:
    value = params[field]
    if not isinstance(value, list) or not all(isinstance(term, str) for term in value):
        raise ConfigurationError(field, "must be a list of strings")
    if len(value) > MAXIMUM_GLOSSARY_TERMS:
        raise ConfigurationError(field, f"must have at most {MAXIMUM_GLOSSARY_TERMS} terms")
    return tuple(" ".join(term.split()) for term in value if term.strip())


def _positive(params: Mapping[str, object], field: str) -> float:
    value = params[field]
    if isinstance(value, bool) or not isinstance(value, int | float) or value <= 0:
        raise ConfigurationError(field, "must be a positive number")
    return float(value)


def utterance_terms(params: Mapping[str, object]) -> tuple[str, ...]:
    return _terms(params, "glossary") if "glossary" in params else ()


def configure(current: VoiceSettings, params: Mapping[str, object]) -> VoiceSettings:
    unknown = sorted(set(params) - CONFIGURE_FIELDS)
    if unknown:
        raise ConfigurationError(unknown[0], "is not a setting")
    changes: dict[str, object] = {}
    if "name" in params:
        name = _text(params, "name")
        if not spelling_key(name):
            raise ConfigurationError("name", "must have letters")
        changes["name"] = name
    if "wakePhrases" in params:
        phrases = _terms(params, "wakePhrases")
        if not phrases:
            raise ConfigurationError("wakePhrases", "must have at least one phrase")
        missing = [phrase for phrase in phrases if NAME_PLACEHOLDER not in phrase]
        if missing:
            raise ConfigurationError("wakePhrases", f"every phrase needs {NAME_PLACEHOLDER}: {missing}")
        changes["wake_phrases"] = phrases
    if "glossary" in params:
        changes["glossary"] = _terms(params, "glossary")
    if "language" in params:
        language = _text(params, "language")
        if not language.isalpha() or len(language) > 3:
            raise ConfigurationError("language", "must be a language code such as pt")
        changes["language"] = language.lower()
    if "voice" in params:
        voice = _text(params, "voice")
        if voice not in KOKORO_VOICES:
            raise ConfigurationError("voice", f"must be one of {sorted(KOKORO_VOICES)}")
        changes["voice"] = voice
    if "playbackSampleRate" in params:
        rate = params["playbackSampleRate"]
        if rate not in SUPPORTED_PLAYBACK_RATES or isinstance(rate, bool):
            raise ConfigurationError("playbackSampleRate", f"must be one of {list(SUPPORTED_PLAYBACK_RATES)}")
        changes["playback_sample_rate"] = rate
    if "echoCancelled" in params:
        if not isinstance(params["echoCancelled"], bool):
            raise ConfigurationError("echoCancelled", "must be true or false")
        changes["echo_cancelled"] = params["echoCancelled"]
    if "followUpSeconds" in params:
        changes["follow_up_seconds"] = _positive(params, "followUpSeconds")
    if "largeIdleSeconds" in params:
        changes["large_idle_seconds"] = _positive(params, "largeIdleSeconds")
    return replace(current, **changes)


CONFIGURE_FIELDS = frozenset(
    {
        "name",
        "wakePhrases",
        "glossary",
        "language",
        "voice",
        "playbackSampleRate",
        "echoCancelled",
        "followUpSeconds",
        "largeIdleSeconds",
    }
)
