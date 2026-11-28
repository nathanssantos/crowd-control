import re

SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")
MINIMUM_SENTENCE_CHARACTERS = 12


def split_sentences(text: str) -> list[str]:
    pieces = [piece.strip() for piece in SENTENCE_END.split(" ".join(text.split()))]
    sentences: list[str] = []
    for piece in pieces:
        if not piece:
            continue
        if sentences and len(sentences[-1]) < MINIMUM_SENTENCE_CHARACTERS:
            sentences[-1] = f"{sentences[-1]} {piece}"
        else:
            sentences.append(piece)
    return sentences
