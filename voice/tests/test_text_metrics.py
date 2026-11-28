import pytest

from assistant_voice.text_metrics import edit_distance, total_word_error_rate, word_errors


def test_edit_distance_counts_substitutions_insertions_and_deletions():
    assert edit_distance("kitten", "sitting") == 3
    assert edit_distance([], ["a"]) == 1
    assert edit_distance(["a", "b"], ["a", "b"]) == 0


def test_word_errors_ignore_accents_case_and_punctuation():
    assert word_errors("O que está esperando por mim?", "o que esta esperando por mim").errors == 0


def test_word_errors_count_each_wrong_word():
    errors = word_errors("abre o loop da loja", "abre o nome da loja")
    assert (errors.errors, errors.reference_words) == (1, 5)
    assert errors.rate == pytest.approx(0.2)


def test_total_rate_weights_sentences_by_their_word_count():
    pairs = [("um dois três quatro", "um dois três quatro"), ("cinco", "seis")]
    assert total_word_error_rate(pairs) == pytest.approx(1 / 5)
