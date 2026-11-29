import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from assistant_voice.text_folding import fold_text
from assistant_voice.text_metrics import edit_distance

WORD = re.compile(r"[\w'-]+")
MAXIMUM_WINDOW_WORDS = 4
WORD_BREAK = re.compile(r"[\s_-]+")
PORTUGUESE_ACCENT = re.compile(r"[áâãàéêíóôõúç]", re.IGNORECASE)
TRAILING_ADDED_VOWEL = re.compile(r"(?<=[^aeiou])[eio]$")
SOUND_DISTANCE_DIVISOR = 4

MEASURED_ALIASES: Mapping[str, tuple[str, ...]] = {"loop": ("lobby", "lope")}
COMMAND_VERBS = ("roda", "pausa", "retoma", "abre", "para", "fecha", "liga")

SOUND_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"ph"), "f"),
    (re.compile(r"th"), "t"),
    (re.compile(r"ck"), "k"),
    (re.compile(r"c(?=[eiy])"), "s"),
    (re.compile(r"[cq]"), "k"),
    (re.compile(r"w"), "u"),
    (re.compile(r"y"), "i"),
    (re.compile(r"oo"), "u"),
    (re.compile(r"ee|ea"), "i"),
    (re.compile(r"(.)\1+"), r"\1"),
)


def compact(text: str) -> str:
    return fold_text(text).replace(" ", "")


def sound_key(text: str) -> str:
    key = compact(text)
    for pattern, replacement in SOUND_RULES:
        key = pattern.sub(replacement, key)
    return TRAILING_ADDED_VOWEL.sub("", key)


def sounds_alike(window: str, term: str) -> bool:
    window_key, term_key = sound_key(window), sound_key(term)
    if not window_key or window_key[0] != term_key[0]:
        return False
    return edit_distance(window_key, term_key) <= len(term_key) // SOUND_DISTANCE_DIVISOR


@dataclass(frozen=True)
class CorrectionRules:
    joined_spelling: bool = True
    sound_alike: bool = True
    context_aliases: bool = True
    sound_alike_minimum_letters: int = 5
    aliases: Mapping[str, tuple[str, ...]] = field(default_factory=lambda: dict(MEASURED_ALIASES))
    alias_context: tuple[str, ...] = COMMAND_VERBS


@dataclass(frozen=True)
class Correction:
    heard: str
    term: str
    rule: str


@dataclass(frozen=True)
class CorrectedText:
    text: str
    raw: str
    corrections: tuple[Correction, ...]


@dataclass(frozen=True)
class _Token:
    text: str
    start: int
    end: int


def _rule_for(
    window: str,
    term: str,
    rules: CorrectionRules,
    *,
    tokens_before: Sequence[str],
    known: frozenset[str],
) -> str | None:
    if window == term:
        return None
    window_compact, term_compact = compact(window), compact(term)
    if window_compact == term_compact:
        separators_differ = " ".join(window.casefold().split()) != term.casefold()
        return "joinedSpelling" if rules.joined_spelling and separators_differ else None
    if (
        rules.sound_alike
        and len(term_compact) >= rules.sound_alike_minimum_letters
        and len(WORD_BREAK.split(window)) <= len(WORD_BREAK.split(term))
        and window_compact not in known
        and not PORTUGUESE_ACCENT.search(window)
        and sounds_alike(window, term)
    ):
        return "soundAlike"
    in_context = not rules.alias_context or any(
        word in rules.alias_context for word in tokens_before
    )
    if (
        rules.context_aliases
        and window_compact in rules.aliases.get(term_compact, ())
        and in_context
    ):
        return "contextAlias"
    return None


def correct_terms(
    text: str, terms: Sequence[str], rules: CorrectionRules | None = None
) -> CorrectedText:
    rules = rules or CorrectionRules()
    tokens = [_Token(match.group(), match.start(), match.end()) for match in WORD.finditer(text)]
    folded = [fold_text(token.text) for token in tokens]
    ordered_terms = sorted(
        {term for term in terms if term.strip()}, key=lambda term: -len(term.split())
    )
    known = frozenset(compact(term) for term in ordered_terms)
    replacements: list[tuple[int, int, str, Correction]] = []
    index = 0
    while index < len(tokens):
        replaced = False
        for size in range(min(MAXIMUM_WINDOW_WORDS, len(tokens) - index), 0, -1):
            start, end = tokens[index].start, tokens[index + size - 1].end
            window = text[start:end]
            before = folded[max(0, index - 2) : index]
            for term in ordered_terms:
                rule = _rule_for(window, term, rules, tokens_before=before, known=known)
                if rule is not None:
                    replacements.append((start, end, term, Correction(window, term, rule)))
                    index += size
                    replaced = True
                    break
            if replaced:
                break
        if not replaced:
            index += 1
    corrected = text
    for start, end, term, _ in reversed(replacements):
        corrected = corrected[:start] + term + corrected[end:]
    return CorrectedText(corrected, text, tuple(correction for *_, correction in replacements))
