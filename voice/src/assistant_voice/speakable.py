import re
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass

from num2words import num2words

PORTUGUESE_LETTER_NAMES = {
    "a": "á",
    "b": "bê",
    "c": "cê",
    "d": "dê",
    "e": "é",
    "f": "efe",
    "g": "gê",
    "h": "agá",
    "i": "i",
    "j": "jota",
    "k": "cá",
    "l": "ele",
    "m": "eme",
    "n": "ene",
    "o": "ó",
    "p": "pê",
    "q": "quê",
    "r": "erre",
    "s": "esse",
    "t": "tê",
    "u": "u",
    "v": "vê",
    "w": "dáblio",
    "x": "xis",
    "y": "ípsilon",
    "z": "zê",
}
INTERJECTION_RESPELLINGS = {"ô": "oh", "ei": "êi"}
LONGEST_SPELLED_TAG = 3

URL = re.compile(r"\bhttps?://([^\s/]+)(?:/\S*?)?(?=[.,;:!?]?(?:\s|$))")
VERSION = re.compile(r"\b[vV](\d+(?:\.\d+){0,3})(?:-([A-Za-z]+)\.?(\d+)?)?\b|\b(\d+\.\d+\.\d+)\b")
TICKET = re.compile(r"\b([A-Z]{2,10})-(\d+)\b")
PATH = re.compile(r"(?<![\w/])(?:[\w.-]+/)+[\w.-]+")
TIME = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)\b")
PERCENT = re.compile(r"(\d+(?:[.,]\d+)?)\s?%")
NUMBER_SIGN = re.compile(r"#(\d+)\b")
ACRONYM = re.compile(r"\b[A-Z]{2,3}\b")
IDENTIFIER = re.compile(r"\b[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+\b")
INTERJECTION = re.compile(r"(?<!\w)(ô|Ô|ei|Ei|EI)(?!\w)")
FILE_EXTENSION = re.compile(r"\.([A-Za-z0-9]{1,5})$")


@dataclass(frozen=True)
class SpeechSegment:
    text: str
    english: bool = False


@dataclass(frozen=True)
class _Piece:
    text: str
    english: bool = False
    final: bool = False


def number_words(digits: str) -> str:
    value = float(digits.replace(",", ".")) if ("," in digits or "." in digits) else int(digits)
    return num2words(value, lang="pt_BR")


def spelled(letters: str) -> str:
    return " ".join(PORTUGUESE_LETTER_NAMES.get(letter, letter) for letter in letters.lower())


def _words(text: str) -> str:
    return " ".join(text.replace("-", " ").replace("_", " ").split())


def _url(match: re.Match[str]) -> str:
    host, _, port = match.group(1).removeprefix("www.").partition(":")
    spoken = " ponto ".join(host.split("."))
    return f"{spoken}, porta {number_words(port)}" if port.isdigit() else spoken


def _version(match: re.Match[str]) -> str:
    numbers = match.group(1) or match.group(4)
    spoken = "versão " + " ponto ".join(number_words(part) for part in numbers.split("."))
    if match.group(2):
        tag = match.group(2)
        spoken += ", " + (spelled(tag) if len(tag) <= LONGEST_SPELLED_TAG else tag.lower())
        if match.group(3):
            spoken += " " + number_words(match.group(3))
    return spoken


def _ticket(match: re.Match[str]) -> str:
    return f"{spelled(match.group(1))} {number_words(match.group(2))}"


def _path(match: re.Match[str]) -> str:
    parts = [part for part in match.group(0).split("/") if part]
    last = parts[-1]
    extension = FILE_EXTENSION.search(last)
    if extension and not last.startswith("."):
        return f"{_words(last[: extension.start()])} ponto {extension.group(1).lower()}"
    return " barra ".join(_words(part) for part in parts)


def _time(match: re.Match[str]) -> str:
    hours, minutes = int(match.group(1)), int(match.group(2))
    hour_words = num2words(hours, lang="pt_BR")
    if minutes == 0:
        return f"{hour_words} hora" if hours == 1 else f"{hour_words} horas"
    return f"{hour_words} e {num2words(minutes, lang='pt_BR')}"


def _percent(match: re.Match[str]) -> str:
    return f"{number_words(match.group(1))} por cento"


def _number_sign(match: re.Match[str]) -> str:
    return number_words(match.group(1))


def _interjection(match: re.Match[str]) -> str:
    respelled = INTERJECTION_RESPELLINGS[match.group(1).lower()]
    return respelled.capitalize() if match.group(1)[0].isupper() else respelled


Rule = tuple[re.Pattern[str], Callable[[re.Match[str]], str]]
RULES: tuple[Rule, ...] = (
    (URL, _url),
    (VERSION, _version),
    (TICKET, _ticket),
    (PATH, _path),
    (TIME, _time),
    (PERCENT, _percent),
    (NUMBER_SIGN, _number_sign),
)


def _apply(
    pieces: list[_Piece],
    pattern: re.Pattern[str],
    replace: Callable[[re.Match[str]], _Piece | None],
) -> list[_Piece]:
    result: list[_Piece] = []
    for piece in pieces:
        if piece.final:
            result.append(piece)
            continue
        position = 0
        for match in pattern.finditer(piece.text):
            replacement = replace(match)
            if replacement is None:
                continue
            if match.start() > position:
                result.append(_Piece(piece.text[position : match.start()]))
            result.append(replacement)
            position = match.end()
        if position < len(piece.text):
            result.append(_Piece(piece.text[position:]))
    return result


def _term_pattern(english_terms: Iterable[str]) -> re.Pattern[str] | None:
    spoken = sorted(
        {_words(term).casefold() for term in english_terms if term.strip()}, key=len, reverse=True
    )
    if not spoken:
        return None
    alternatives = "|".join(r"[\s_-]+".join(map(re.escape, term.split())) for term in spoken)
    return re.compile(rf"(?<![\w-])(?:{alternatives})(?![\w-])", re.IGNORECASE)


def spoken_as_word(name: str) -> str:
    return name.capitalize() if name.isalpha() and name.isupper() else name


def _name_pattern(names: Sequence[str]) -> re.Pattern[str] | None:
    words = sorted({name for name in names if name.strip()}, key=len, reverse=True)
    if not words:
        return None
    return re.compile(rf"(?<![\w-])(?:{'|'.join(map(re.escape, words))})(?![\w-])", re.IGNORECASE)


def speakable_segments(
    text: str, english_terms: Sequence[str] = (), keep_words: Sequence[str] = ()
) -> list[SpeechSegment]:
    pieces = [_Piece(text)]
    name_pattern = _name_pattern(keep_words)
    if name_pattern is not None:
        pieces = _apply(
            pieces, name_pattern, lambda match: _Piece(spoken_as_word(match.group(0)), final=True)
        )
    for pattern, rule in RULES:
        pieces = _apply(pieces, pattern, lambda match, rule=rule: _Piece(rule(match), final=True))
    term_pattern = _term_pattern(english_terms)
    if term_pattern is not None:
        pieces = _apply(
            pieces,
            term_pattern,
            lambda match: _Piece(_words(match.group(0)), english=True, final=True),
        )
    pieces = _apply(pieces, ACRONYM, lambda match: _Piece(spelled(match.group(0)), final=True))
    pieces = _apply(pieces, IDENTIFIER, lambda match: _Piece(_words(match.group(0)), final=True))
    pieces = _apply(pieces, INTERJECTION, lambda match: _Piece(_interjection(match), final=True))
    segments: list[SpeechSegment] = []
    for piece in pieces:
        if segments and segments[-1].english == piece.english and not piece.english:
            segments[-1] = SpeechSegment(segments[-1].text + piece.text)
        else:
            segments.append(SpeechSegment(piece.text, piece.english))
    return segments


def speakable_text(
    text: str, english_terms: Sequence[str] = (), keep_words: Sequence[str] = ()
) -> str:
    return " ".join(
        "".join(
            segment.text for segment in speakable_segments(text, english_terms, keep_words)
        ).split()
    )
