from collections.abc import Mapping
from dataclasses import dataclass, replace
from functools import cached_property

from assistant_voice.defaults import (
    DEFAULT_ASSISTANT_NAME,
    DEFAULT_VOICE,
    DEFAULT_WAKE_PHRASE_TEMPLATES,
)
from assistant_voice.glossary import build_initial_prompt
from assistant_voice.phrases import (
    NAME_PLACEHOLDER,
    WakePhraseMatcher,
    expand_wake_phrases,
    spelling_key,
)
from assistant_voice.vocabulary import Vocabulary
from assistant_voice.voices import OFFERED_VOICE_IDS, VOICE_CATALOG, speaks_english

SUPPORTED_PLAYBACK_RATES = (16000, 24000)
DEFAULT_END_OF_SPEECH_MS = 1000
SHORTEST_END_OF_SPEECH_MS = 400
LONGEST_END_OF_SPEECH_MS = 3000
SLOWEST_SPEECH_RATE = 0.7
FASTEST_SPEECH_RATE = 1.3
MAXIMUM_GLOSSARY_TERMS = 200
LONGEST_LANGUAGE_CODE = 3


class ConfigurationError(ValueError):
    def __init__(self, field: str, message: str) -> None:
        super().__init__(f"{field}: {message}")
        self.field = field


@dataclass(frozen=True)
class VoiceSettings:
    name: str = DEFAULT_ASSISTANT_NAME
    wake_phrases: tuple[str, ...] = DEFAULT_WAKE_PHRASE_TEMPLATES
    glossary: tuple[str, ...] = ()
    skills: tuple[str, ...] = ()
    projects: tuple[str, ...] = ()
    sessions: tuple[str, ...] = ()
    focus_project: str = ""
    language: str = "pt"
    voice: str = DEFAULT_VOICE
    playback_sample_rate: int = 16000
    playback_header: bool = True
    echo_cancelled: bool = False
    follow_up_seconds: float = 6.0
    end_of_speech_ms: int = DEFAULT_END_OF_SPEECH_MS
    speech_rate: float = 1.0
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

    @cached_property
    def vocabulary(self) -> Vocabulary:
        return Vocabulary.build(
            skills=self.skills,
            projects=self.projects,
            sessions=self.sessions,
            extra=self.glossary,
            focus_project=self.focus_project,
        )

    def request_prompt(self, utterance_terms: tuple[str, ...] = ()) -> str:
        return self.vocabulary.prompt(leading=(*utterance_terms, self.name))

    def correction_terms(self, utterance_terms: tuple[str, ...] = ()) -> tuple[str, ...]:
        return (*utterance_terms, *self.vocabulary.canonical_terms())

    @cached_property
    def english_terms(self) -> tuple[str, ...]:
        return tuple(term.canonical for term in self.vocabulary.spoken_english_terms())

    def foreign_terms_for(self, voice: str) -> tuple[str, ...]:
        return self.sessions if speaks_english(voice) else self.english_terms

    def describe(self) -> dict[str, object]:
        return {
            "name": self.name,
            "wakePhrases": list(self.wake_phrases),
            "phrases": list(self.phrases),
            "glossary": list(self.glossary),
            "skills": list(self.skills),
            "projects": list(self.projects),
            "sessions": list(self.sessions),
            "focusProject": self.focus_project,
            "language": self.language,
            "voice": self.voice,
            "playbackSampleRate": self.playback_sample_rate,
            "playbackHeader": self.playback_header,
            "echoCancelled": self.echo_cancelled,
            "followUpSeconds": self.follow_up_seconds,
            "endOfSpeechMs": self.end_of_speech_ms,
            "rate": self.speech_rate,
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


def end_of_speech_ms(params: Mapping[str, object], field: str = "endOfSpeechMs") -> int:
    value = params[field]
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or not (SHORTEST_END_OF_SPEECH_MS <= value <= LONGEST_END_OF_SPEECH_MS)
    ):
        raise ConfigurationError(
            field,
            "must be a whole number of milliseconds from "
            f"{SHORTEST_END_OF_SPEECH_MS} to {LONGEST_END_OF_SPEECH_MS}",
        )
    return value


def speech_rate(params: Mapping[str, object], field: str = "rate") -> float:
    value = params[field]
    if (
        isinstance(value, bool)
        or not isinstance(value, int | float)
        or not (SLOWEST_SPEECH_RATE <= value <= FASTEST_SPEECH_RATE)
    ):
        raise ConfigurationError(
            field, f"must be a number from {SLOWEST_SPEECH_RATE} to {FASTEST_SPEECH_RATE}"
        )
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
            raise ConfigurationError(
                "wakePhrases",
                f"every phrase is a template with {NAME_PLACEHOLDER}, "
                f"and the name goes in name: {missing}",
            )
        changes["wake_phrases"] = phrases
    for field, attribute in (
        ("glossary", "glossary"),
        ("skills", "skills"),
        ("projects", "projects"),
        ("sessions", "sessions"),
    ):
        if field in params:
            changes[attribute] = _terms(params, field)
    if "focusProject" in params:
        value = params["focusProject"]
        if not isinstance(value, str):
            raise ConfigurationError("focusProject", "must be a string")
        changes["focus_project"] = " ".join(value.split())
    if "language" in params:
        language = _text(params, "language")
        if not language.isalpha() or len(language) > LONGEST_LANGUAGE_CODE:
            raise ConfigurationError("language", "must be a language code such as pt")
        changes["language"] = language.lower()
    if "voice" in params:
        voice = _text(params, "voice")
        if voice not in VOICE_CATALOG:
            raise ConfigurationError(
                "voice", f"unknown voice: must be one of {list(OFFERED_VOICE_IDS)}"
            )
        changes["voice"] = voice
    if "playbackSampleRate" in params:
        rate = params["playbackSampleRate"]
        if rate not in SUPPORTED_PLAYBACK_RATES or isinstance(rate, bool):
            raise ConfigurationError(
                "playbackSampleRate", f"must be one of {list(SUPPORTED_PLAYBACK_RATES)}"
            )
        changes["playback_sample_rate"] = rate
    if "playbackHeader" in params:
        if not isinstance(params["playbackHeader"], bool):
            raise ConfigurationError("playbackHeader", "must be true or false")
        changes["playback_header"] = params["playbackHeader"]
    if "echoCancelled" in params:
        if not isinstance(params["echoCancelled"], bool):
            raise ConfigurationError("echoCancelled", "must be true or false")
        changes["echo_cancelled"] = params["echoCancelled"]
    if "followUpSeconds" in params:
        changes["follow_up_seconds"] = _positive(params, "followUpSeconds")
    if "endOfSpeechMs" in params:
        changes["end_of_speech_ms"] = end_of_speech_ms(params)
    if "rate" in params:
        changes["speech_rate"] = speech_rate(params)
    if "largeIdleSeconds" in params:
        changes["large_idle_seconds"] = _positive(params, "largeIdleSeconds")
    configured = replace(current, **changes)
    if (
        configured.playback_sample_rate != SUPPORTED_PLAYBACK_RATES[0]
        and not configured.playback_header
    ):
        raise ConfigurationError("playbackSampleRate", "rates other than 16000 need playbackHeader")
    return configured


CONFIGURE_FIELDS = frozenset(
    {
        "name",
        "wakePhrases",
        "glossary",
        "skills",
        "projects",
        "sessions",
        "focusProject",
        "language",
        "voice",
        "playbackSampleRate",
        "playbackHeader",
        "echoCancelled",
        "followUpSeconds",
        "largeIdleSeconds",
        "endOfSpeechMs",
        "rate",
    }
)
