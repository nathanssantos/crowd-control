import importlib.resources
import json
from collections.abc import Mapping
from functools import cache

MINIMUM_COMPOUND_PART = 3
LEXICON_FILES = ("us_gold.json", "us_silver.json")
BRITISH_LEXICON_FILES = ("gb_gold.json", "gb_silver.json")


def _entry_phonemes(entry: object) -> str | None:
    if isinstance(entry, str):
        return entry
    if isinstance(entry, dict):
        default = entry.get("DEFAULT")
        if isinstance(default, str):
            return default
        return next((value for value in entry.values() if isinstance(value, str)), None)
    return None


def _merged(files: tuple[str, ...]) -> Mapping[str, object]:
    merged: dict[str, object] = {}
    data = importlib.resources.files("misaki.data")
    for name in reversed(files):
        merged.update(json.loads(data.joinpath(name).read_text()))
    return merged


@cache
def american_lexicon() -> Mapping[str, object]:
    return _merged(LEXICON_FILES)


@cache
def british_lexicon() -> Mapping[str, object]:
    return _merged(BRITISH_LEXICON_FILES)


class EnglishPhonemes:
    def __init__(self, lexicon: Mapping[str, object] | None = None) -> None:
        self._lexicon = american_lexicon() if lexicon is None else lexicon

    def word(self, word: str) -> str | None:
        for candidate in (word, word.lower(), word.capitalize()):
            phonemes = _entry_phonemes(self._lexicon.get(candidate))
            if phonemes:
                return phonemes
        return self._compound(word.lower()) or self._plural(word.lower())

    def _plural(self, word: str) -> str | None:
        if len(word) <= MINIMUM_COMPOUND_PART or not word.endswith("s"):
            return None
        singular = _entry_phonemes(self._lexicon.get(word[:-1])) or self._compound(word[:-1])
        return f"{singular}z" if singular else None

    def _compound(self, word: str) -> str | None:
        for split in range(MINIMUM_COMPOUND_PART, len(word) - MINIMUM_COMPOUND_PART + 1):
            head = _entry_phonemes(self._lexicon.get(word[:split]))
            tail = _entry_phonemes(self._lexicon.get(word[split:]))
            if head and tail:
                return head + tail.replace("ˈ", "ˌ")
        return None

    def term(self, spoken: str) -> str | None:
        words = [self.word(word) for word in spoken.split()]
        if not words or any(phonemes is None for phonemes in words):
            return None
        return " ".join(phonemes for phonemes in words if phonemes)
