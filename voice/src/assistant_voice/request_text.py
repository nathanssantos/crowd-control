import re
from dataclasses import dataclass

from assistant_voice.phrases import WakeMatch, WakePhraseMatcher
from assistant_voice.text_folding import fold_words

FILLER_SOUNDS = frozenset(
    {("hum",), ("hm",), ("hmm",), ("ham",), ("ha",), ("ah",), ("eh",), ("uh",), ("eita",)}
)
REPLY_WORDS = frozenset({"ok", "ta", "sim", "nao", "isso", "pode", "vai", "manda", "e"})
MAXIMUM_INTERJECTION_WORDS = 4
CONTINUATION_FILLER_WORDS = frozenset({"um", "umu", "eta", "ehm", "ahn"})
DRAWN_OUT_SOUND = re.compile(r"h?(?:a+|e+|u+|o+)h*m*n?h*|h?m{2,}")


@dataclass(frozen=True)
class Request:
    text: str
    wake: WakeMatch | None
    dropped: str


def interjection_units(matcher: WakePhraseMatcher) -> frozenset[tuple[str, ...]]:
    units = set(matcher.leading_spellings()) | FILLER_SOUNDS
    return frozenset(unit for unit in units if not (len(unit) == 1 and unit[0] in REPLY_WORDS))


def only_interjections(text: str, units: frozenset[tuple[str, ...]]) -> bool:
    words = fold_words(text)
    if not words or len(words) > MAXIMUM_INTERJECTION_WORDS:
        return False
    longest_first = sorted(units, key=len, reverse=True)
    position = 0
    while position < len(words):
        unit = next(
            (
                unit
                for unit in longest_first
                if tuple(words[position : position + len(unit)]) == unit
            ),
            None,
        )
        if unit is None:
            return False
        position += len(unit)
    return True


def _leading_phrase(
    text: str, matcher: WakePhraseMatcher, units: frozenset[tuple[str, ...]]
) -> WakeMatch | None:
    found = matcher.find(text)
    if found is None or (found.before and not only_interjections(found.before, units)):
        return None
    return found


def only_fillers(text: str) -> bool:
    words = fold_words(text)
    return 0 < len(words) <= MAXIMUM_INTERJECTION_WORDS and all(
        word not in REPLY_WORDS
        and (word in CONTINUATION_FILLER_WORDS or DRAWN_OUT_SOUND.fullmatch(word))
        for word in words
    )


def request_from(
    text: str,
    matcher: WakePhraseMatcher,
    *,
    strip_name_alone: bool = True,
    continuation: bool = False,
) -> Request:
    units = interjection_units(matcher)
    found = _leading_phrase(text, matcher, units)
    keeps_name = (
        found is not None
        and found.name_only
        and not strip_name_alone
        and fold_words(found.remainder_text)
    )
    wake = None if keeps_name else found
    remainder = wake.remainder_text if wake is not None else text.strip()
    if not fold_words(remainder):
        return Request("", wake, "wakePhraseOnly" if wake is not None else "empty")
    if only_interjections(remainder, units):
        return Request("", wake, "wakePhraseOnly" if wake is not None else "interjectionOnly")
    if continuation and only_fillers(remainder):
        return Request("", wake, "fillerOnly")
    return Request(remainder, wake, "")
