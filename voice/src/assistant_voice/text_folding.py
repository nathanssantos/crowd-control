import re
import unicodedata

NON_WORD = re.compile(r"[^0-9a-z]+")


def fold_text(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    without_marks = "".join(char for char in decomposed if not unicodedata.combining(char))
    return NON_WORD.sub(" ", without_marks).strip()


def fold_words(text: str) -> list[str]:
    folded = fold_text(text)
    return folded.split() if folded else []
