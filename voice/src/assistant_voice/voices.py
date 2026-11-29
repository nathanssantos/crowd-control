from dataclasses import dataclass

from assistant_voice.models import KOKORO_VOICES, VOICE_CATALOG_ROWS

LANGUAGES = {
    "a": ("en-US", "American"),
    "b": ("en-GB", "British"),
    "p": ("pt-BR", "Brazilian"),
}
GENDERS = {"f": "female", "m": "male"}


class UnknownVoiceError(ValueError):
    pass


@dataclass(frozen=True)
class VoiceInfo:
    voice_id: str
    grade: str
    size_bytes: int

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
        }


VOICE_CATALOG: dict[str, VoiceInfo] = {
    voice_id: VoiceInfo(voice_id, grade, size_bytes) for voice_id, grade, size_bytes, _sha256 in VOICE_CATALOG_ROWS
}


def voice_info(voice_id: str) -> VoiceInfo:
    try:
        return VOICE_CATALOG[voice_id]
    except KeyError as error:
        raise UnknownVoiceError(f"unknown voice {voice_id!r}") from error


def kokoro_language_code(voice_id: str) -> str:
    return voice_info(voice_id).voice_id[0]


def speaks_english(voice_id: str) -> bool:
    return voice_info(voice_id).language.startswith("en")
