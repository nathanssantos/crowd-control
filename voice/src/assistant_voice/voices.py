from dataclasses import dataclass

from assistant_voice.models import KOKORO_VOICES, VOICE_CATALOG_ROWS, ModelFile

LANGUAGES = {
    "a": ("en-US", "American"),
    "b": ("en-GB", "British"),
    "p": ("pt-BR", "Brazilian"),
}
GENDERS = {"f": "female", "m": "male"}
OFFERED_VOICE_PACES = {
    "pm_alex": 1.0,
    "pm_santa": 1.0,
    "pf_dora": 1.0,
    "bm_daniel": 0.95,
    "bm_george": 0.95,
    "bm_lewis": 0.92,
}
OFFERED_VOICE_IDS = tuple(OFFERED_VOICE_PACES)


class UnknownVoiceError(ValueError):
    pass


@dataclass(frozen=True)
class VoiceInfo:
    voice_id: str
    grade: str
    size_bytes: int
    pace: float

    @property
    def language(self) -> str:
        return LANGUAGES[self.voice_id[0]][0]

    @property
    def accent(self) -> str:
        return LANGUAGES[self.voice_id[0]][1]

    @property
    def gender(self) -> str:
        return GENDERS[self.voice_id[1]]

    @property
    def label(self) -> str:
        return self.voice_id.split("_", 1)[1].capitalize()

    @property
    def installed(self) -> bool:
        return KOKORO_VOICES[self.voice_id].path.exists()

    def describe(self) -> dict[str, object]:
        return {
            "id": self.voice_id,
            "label": self.label,
            "language": self.language,
            "accent": self.accent,
            "gender": self.gender,
            "grade": self.grade or None,
            "installed": self.installed,
            "sizeBytes": self.size_bytes,
            "pace": self.pace,
        }


_ENGINE_ROWS = {
    voice_id: (grade, size_bytes) for voice_id, grade, size_bytes, _sha256 in VOICE_CATALOG_ROWS
}
VOICE_CATALOG: dict[str, VoiceInfo] = {
    voice_id: VoiceInfo(voice_id, *_ENGINE_ROWS[voice_id], pace)
    for voice_id, pace in OFFERED_VOICE_PACES.items()
}
OFFERED_VOICE_FILES: tuple[ModelFile, ...] = tuple(
    KOKORO_VOICES[voice_id] for voice_id in OFFERED_VOICE_IDS
)


def voice_info(voice_id: str) -> VoiceInfo:
    try:
        return VOICE_CATALOG[voice_id]
    except KeyError as error:
        raise UnknownVoiceError(f"unknown voice {voice_id!r}") from error


def kokoro_language_code(voice_id: str) -> str:
    if voice_id not in KOKORO_VOICES:
        raise UnknownVoiceError(f"unknown voice {voice_id!r}")
    return voice_id[0]


def speaks_english(voice_id: str) -> bool:
    return LANGUAGES[kokoro_language_code(voice_id)][0].startswith("en")


def engine_speed(voice_id: str, rate: float) -> float:
    return voice_info(voice_id).pace * rate
