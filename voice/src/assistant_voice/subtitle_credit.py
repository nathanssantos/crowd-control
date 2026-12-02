import re
import unicodedata
from dataclasses import dataclass

SUBTITLE_CREDIT = "subtitleCredit"
SENTENCE_START = re.compile(r"(?<=[.!?…])\s+(?=\S)")
SPACES = re.compile(r"\s+")
CLOSING_MARKS = ".!?…。 "
CREDITED_NAME = r"(?!favor\b)[\w'’&.\-]+(?: [\w'’&.\-]+){0,3}"
CREDIT_CONNECTOR = r"(?: (?:por|pela|pelo|by|par|von)(?= )|\s?:)\s?"
SUBTITLE_WORKS = (
    r"legendas?",
    r"legendado",
    r"legendagem",
    r"(?:transcricao|traducao|revisao) e legendas?",
    r"subtitulos?",
    r"subtitulado",
    r"subtitulacion",
    r"(?:subtitles?|captions?)(?: and (?:translation|transcription|editing))?",
    r"(?:translation|transcription) and (?:subtitles?|captions?)",
    r"subtitled",
    r"captioned",
    r"sous[- ]titres?(?: realises)?",
    r"sous[- ]titrage(?: realise)?",
    r"(?:transcription|traduction) et sous[- ]titres?",
    r"untertitel(?:ung)?",
)
CREDIT_LINES = tuple(rf"{work}{CREDIT_CONNECTOR}{CREDITED_NAME}" for work in SUBTITLE_WORKS)
FIXED_LINES = (
    r"legenda adriana zanotto",
    r"untertitel der amara\.org-community",
    r"untertitel im auftrag des zdf(?:, \d{4})?",
    r"obrigad[oa] por assistir",
    r"inscreva-se no canal",
    r"se inscreva no canal",
    r"thanks for watching",
    r"thank you for watching",
    r"merci d'avoir regarde",
    r"vielen dank furs zuschauen",
)
SUBTITLE_TAIL = re.compile("|".join(f"(?:{line})" for line in (*CREDIT_LINES, *FIXED_LINES)))


@dataclass(frozen=True)
class CreditScreen:
    text: str
    stripped_characters: int

    @property
    def credit_only(self) -> bool:
        return self.stripped_characters > 0 and not self.text


def fold_sentence(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    without_marks = "".join(char for char in decomposed if not unicodedata.combining(char))
    return SPACES.sub(" ", without_marks).strip().rstrip(CLOSING_MARKS)


def is_subtitle_tail(sentence: str) -> bool:
    return SUBTITLE_TAIL.fullmatch(fold_sentence(sentence)) is not None


def without_last_tail(text: str) -> str | None:
    starts = [0, *(match.end() for match in SENTENCE_START.finditer(text))]
    for start in starts:
        if is_subtitle_tail(text[start:]):
            return text[:start].rstrip()
    return None


def strip_subtitle_credit(text: str) -> CreditScreen:
    kept = text
    while (shorter := without_last_tail(kept)) is not None:
        kept = shorter
    if kept == text:
        return CreditScreen(text, 0)
    return CreditScreen(kept, len(text.rstrip()) - len(kept))
