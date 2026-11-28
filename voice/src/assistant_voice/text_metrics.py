from collections.abc import Sequence
from dataclasses import dataclass

from assistant_voice.text_folding import fold_words


def edit_distance(reference: Sequence[str], hypothesis: Sequence[str]) -> int:
    previous_row = list(range(len(hypothesis) + 1))
    for reference_index, reference_item in enumerate(reference, start=1):
        current_row = [reference_index]
        for hypothesis_index, hypothesis_item in enumerate(hypothesis, start=1):
            substitution = previous_row[hypothesis_index - 1] + (reference_item != hypothesis_item)
            deletion = previous_row[hypothesis_index] + 1
            insertion = current_row[hypothesis_index - 1] + 1
            current_row.append(min(substitution, deletion, insertion))
        previous_row = current_row
    return previous_row[-1]


@dataclass(frozen=True)
class WordErrors:
    errors: int
    reference_words: int

    @property
    def rate(self) -> float:
        return self.errors / self.reference_words if self.reference_words else 0.0


def word_errors(reference: str, hypothesis: str) -> WordErrors:
    reference_words = fold_words(reference)
    return WordErrors(edit_distance(reference_words, fold_words(hypothesis)), len(reference_words))


def total_word_error_rate(pairs: Sequence[tuple[str, str]]) -> float:
    counts = [word_errors(reference, hypothesis) for reference, hypothesis in pairs]
    reference_words = sum(count.reference_words for count in counts)
    return sum(count.errors for count in counts) / reference_words if reference_words else 0.0
