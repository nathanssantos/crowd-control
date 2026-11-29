import re
from collections.abc import Callable, Mapping
from types import SimpleNamespace

from assistant_voice.english_phonemes import EnglishPhonemes, american_lexicon, british_lexicon

TOKEN = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*|\d+|[^\w\s]")
SPOKEN_PUNCTUATION = frozenset(",.!?;:—…")
VOWEL_PHONEMES = frozenset("aeiouæɑɒɔəɛɜɪʊʌAEIOUWYQˈˌ")
ARTICLE_A = "ə"
ARTICLE_THE_BEFORE_VOWEL = "ði"
ARTICLE_THE_BEFORE_CONSONANT = "ðə"
Fallback = Callable[[str], str | None]


def espeak_fallback(british: bool) -> Fallback:
    from misaki.espeak import EspeakFallback

    backend = EspeakFallback(british=british)

    def phonemes(word: str) -> str | None:
        result, _rating = backend(SimpleNamespace(text=word))
        return result if isinstance(result, str) else None

    return phonemes


class EnglishG2P:
    def __init__(
        self,
        *,
        british: bool,
        lexicon: Mapping[str, object] | None = None,
        fallback: Fallback | None = None,
    ) -> None:
        chosen = (
            lexicon
            if lexicon is not None
            else (british_lexicon() if british else american_lexicon())
        )
        self._words = EnglishPhonemes(chosen)
        self._fallback = fallback if fallback is not None else espeak_fallback(british)

    def word(self, word: str) -> str:
        normalized = word.replace("’", "'")
        return self._words.word(normalized) or self._fallback(normalized) or ""

    def phonemes(self, text: str) -> str:
        words: list[tuple[str, str]] = []
        for token in TOKEN.findall(text):
            if token in SPOKEN_PUNCTUATION:
                if words:
                    words[-1] = (words[-1][0], words[-1][1] + token)
                continue
            if token[0].isalnum():
                words.append((token, self.word(token)))
        spoken = []
        for index, (token, phonemes) in enumerate(words):
            following = words[index + 1][1] if index + 1 < len(words) else ""
            spoken.append(_article(token, phonemes, following))
        return " ".join(part for part in spoken if part)


def _article(token: str, phonemes: str, following: str) -> str:
    trailing = phonemes[len(phonemes.rstrip("".join(SPOKEN_PUNCTUATION))) :]
    lowered = token.lower()
    if lowered == "a" and token != "A":
        return ARTICLE_A + trailing
    if lowered == "the":
        starts_with_vowel = bool(following) and following.lstrip("ˈˌ")[:1] in VOWEL_PHONEMES
        return (
            ARTICLE_THE_BEFORE_VOWEL if starts_with_vowel else ARTICLE_THE_BEFORE_CONSONANT
        ) + trailing
    return phonemes
