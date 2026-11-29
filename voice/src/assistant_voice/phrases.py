import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from assistant_voice.text_folding import fold_text, fold_words
from assistant_voice.text_metrics import edit_distance

NAME_PLACEHOLDER = "{nome}"
VOWELS = frozenset("aeiou")
EXACT_NAME_LONGEST_KEY = 3
ONE_EDIT_NAME_LONGEST_KEY = 7

SPELLING_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"th"), "t"),
    (re.compile(r"z"), "s"),
    (re.compile(r"(.)\1+"), r"\1"),
)

PORTUGUESE_INTERJECTION_SPELLINGS: Mapping[str, tuple[str, ...]] = {
    "ei": ("e", "e ai", "em", "ok", "hey", "eita"),
    "o": ("oh", "ou", "ao", "opa"),
}


def expand_wake_phrases(templates: Sequence[str], name: str) -> tuple[str, ...]:
    expanded = []
    for template in templates:
        if NAME_PLACEHOLDER not in template:
            raise ValueError(f"wake phrase without {NAME_PLACEHOLDER}: {template!r}")
        expanded.append(template.replace(NAME_PLACEHOLDER, name))
    return tuple(expanded)


def written_wake_phrases(templates: Sequence[str], name: str) -> str:
    sentences = []
    for template in templates:
        sentence = template.replace(f" {NAME_PLACEHOLDER}", f", {NAME_PLACEHOLDER}").replace(
            NAME_PLACEHOLDER, name
        )
        sentences.append(sentence[:1].upper() + sentence[1:] + ".")
    return " ".join(sentences)


def spelling_key(word: str) -> str:
    key = fold_text(word).replace(" ", "")
    for pattern, replacement in SPELLING_RULES:
        key = pattern.sub(replacement, key)
    return key


def without_inserted_vowels(key: str) -> str:
    first_vowel = next((index for index, letter in enumerate(key) if letter in VOWELS), None)
    if first_vowel is None:
        return key
    return key[: first_vowel + 1] + "".join(
        letter for letter in key[first_vowel + 1 :] if letter not in VOWELS
    )


def allowed_name_distance(name_key: str) -> int:
    if len(name_key) <= EXACT_NAME_LONGEST_KEY:
        return 0
    if len(name_key) <= ONE_EDIT_NAME_LONGEST_KEY:
        return 1
    return 2


@dataclass(frozen=True)
class MatchTolerance:
    word_spellings: Mapping[str, tuple[str, ...]] = field(
        default_factory=lambda: dict(PORTUGUESE_INTERJECTION_SPELLINGS)
    )
    name_alone_at_start: bool = True
    word_glued_to_name: bool = True
    inserted_vowels_in_name: bool = True
    name_spelled_letter_by_letter: bool = True


STRICT = MatchTolerance(
    word_spellings={},
    name_alone_at_start=False,
    word_glued_to_name=False,
    inserted_vowels_in_name=False,
    name_spelled_letter_by_letter=False,
)


ALIAS_PENALTY = 0.1
GLUED_PENALTY = 0.1
MISSING_WORD_PENALTY = 0.25
APPROXIMATE_NAME_PENALTY = 0.15
TOKEN = re.compile(r"\S+")


@dataclass(frozen=True)
class WakeMatch:
    phrase: str
    heard: str
    remainder: str
    confidence: float = 1.0
    remainder_text: str = ""
    name_only: bool = False
    before: str = ""


@dataclass(frozen=True)
class _HeardWords:
    words: list[str]
    token_starts: list[int]
    text: str

    @classmethod
    def of(cls, text: str) -> "_HeardWords":
        words: list[str] = []
        starts: list[int] = []
        for token in TOKEN.finditer(text):
            for word in fold_words(token.group()):
                words.append(word)
                starts.append(token.start())
        return cls(words, starts, text)

    def text_from(self, index: int) -> str:
        if index >= len(self.words):
            return ""
        return self.text[self.token_starts[index] :].strip().lstrip(",.;:!?-–— ").strip()


@dataclass(frozen=True)
class _PhrasePattern:
    phrase: str
    words_before_name: tuple[str, ...]
    words_after_name: tuple[str, ...]


class WakePhraseMatcher:
    def __init__(
        self, phrases: Sequence[str], name: str, tolerance: MatchTolerance | None = None
    ) -> None:
        self._name_key = spelling_key(name)
        if not self._name_key:
            raise ValueError("assistant name has no letters")
        self._name_words = fold_words(name)
        self._tolerance = tolerance or MatchTolerance()
        self._patterns = tuple(self._pattern(phrase) for phrase in phrases)

    def _pattern(self, phrase: str) -> _PhrasePattern:
        words = fold_words(phrase)
        size = len(self._name_words)
        for index in range(len(words) - size + 1):
            if words[index : index + size] == self._name_words:
                return _PhrasePattern(phrase, tuple(words[:index]), tuple(words[index + size :]))
        raise ValueError(f"wake phrase without the assistant name: {phrase!r}")

    def _spellings(self, expected: str) -> list[list[str]]:
        accepted = [expected, *self._tolerance.word_spellings.get(expected, ())]
        return sorted((spelling.split() for spelling in accepted), key=len, reverse=True)

    def _name_penalty(self, heard_word: str) -> float:
        return 0.0 if spelling_key(heard_word) == self._name_key else APPROXIMATE_NAME_PENALTY

    def _is_name(self, heard_word: str) -> bool:
        heard_key = spelling_key(heard_word)
        if edit_distance(self._name_key, heard_key) <= allowed_name_distance(self._name_key):
            return True
        return self._tolerance.inserted_vowels_in_name and without_inserted_vowels(
            heard_key
        ) == without_inserted_vowels(self._name_key)

    def _name_glued_after(self, expected: str, heard_word: str) -> bool:
        if not self._tolerance.word_glued_to_name:
            return False
        return any(
            heard_word.startswith(prefix) and self._is_name(heard_word[len(prefix) :])
            for spelling in self._spellings(expected)
            if len(spelling) == 1 and (prefix := spelling[0])
        )

    def _spelled_name_span(self, heard: list[str], position: int) -> int | None:
        letters = len(self._name_key)
        spelled = heard[position : position + letters]
        if (
            len(spelled) == letters
            and all(len(word) == 1 for word in spelled)
            and "".join(spelled) == self._name_key
        ):
            return letters
        return None

    def _name_span(self, heard: list[str], position: int) -> int | None:
        if self._tolerance.name_spelled_letter_by_letter and (
            spelled := self._spelled_name_span(heard, position)
        ):
            return spelled
        for size in sorted({len(self._name_words), 1}, reverse=True):
            if position + size <= len(heard) and self._is_name(
                "".join(heard[position : position + size])
            ):
                return size
        return None

    def _words_at(
        self, expected_words: Sequence[str], heard: list[str], position: int
    ) -> tuple[int, float] | None:
        penalty = 0.0
        for expected in expected_words:
            for spelling in self._spellings(expected):
                if heard[position : position + len(spelling)] == spelling:
                    position += len(spelling)
                    penalty += 0.0 if spelling == [expected] else ALIAS_PENALTY
                    break
            else:
                return None
        return position, penalty

    def _after_name(
        self, pattern: _PhrasePattern, heard: list[str], position: int, *, penalty: float
    ) -> tuple[int, float] | None:
        after = self._words_at(pattern.words_after_name, heard, position)
        return None if after is None else (after[0], penalty + after[1])

    def _match_at(
        self, pattern: _PhrasePattern, heard: list[str], start: int
    ) -> tuple[int, float] | None:
        before = pattern.words_before_name
        if before and self._tolerance.word_glued_to_name and start < len(heard):
            leading = self._words_at(before[:-1], heard, start)
            if (
                leading is not None
                and leading[0] < len(heard)
                and self._name_glued_after(before[-1], heard[leading[0]])
            ):
                return self._after_name(
                    pattern, heard, leading[0] + 1, penalty=leading[1] + GLUED_PENALTY
                )
        found = self._words_at(before, heard, start)
        if found is None and start == 0 and self._tolerance.name_alone_at_start and before:
            found = (start, MISSING_WORD_PENALTY * len(before))
        if found is None or (name_size := self._name_span(heard, found[0])) is None:
            return None
        name_penalty = self._name_penalty("".join(heard[found[0] : found[0] + name_size]))
        return self._after_name(
            pattern, heard, found[0] + name_size, penalty=found[1] + name_penalty
        )

    def _is_name_span_at(self, heard: list[str], start: int, end: int) -> bool:
        return self._name_span(heard, start) == end - start

    def leading_spellings(self) -> frozenset[tuple[str, ...]]:
        return frozenset(
            tuple(spelling)
            for pattern in self._patterns
            for expected in pattern.words_before_name
            for spelling in self._spellings(expected)
        )

    def find(self, transcript: str) -> WakeMatch | None:
        heard = _HeardWords.of(transcript)
        for start in range(len(heard.words)):
            for pattern in self._patterns:
                matched = self._match_at(pattern, heard.words, start)
                if matched is not None:
                    end, penalty = matched
                    name_only = bool(pattern.words_before_name) and self._is_name_span_at(
                        heard.words, start, end
                    )
                    return WakeMatch(
                        phrase=pattern.phrase,
                        heard=" ".join(heard.words[start:end]),
                        remainder=" ".join(heard.words[end:]),
                        confidence=round(max(0.0, 1.0 - penalty), 2),
                        remainder_text=heard.text_from(end),
                        name_only=name_only,
                        before=" ".join(heard.words[:start]),
                    )
        return None
