from assistant_voice.sentences import split_sentences


def test_text_splits_after_each_sentence_ending():
    text = "O build passou. Quer que eu avise o time? Pode deixar!"
    assert split_sentences(text) == ["O build passou.", "Quer que eu avise o time?", "Pode deixar!"]


def test_short_fragment_joins_the_next_sentence():
    assert split_sentences("Pronto. O loop da loja voltou a rodar.") == [
        "Pronto. O loop da loja voltou a rodar."
    ]


def test_numbers_with_a_dot_do_not_split():
    assert split_sentences("A versão 1.5 saiu hoje de manhã.") == [
        "A versão 1.5 saiu hoje de manhã."
    ]


def test_line_breaks_and_spaces_collapse():
    assert split_sentences("  O build\n passou.  ") == ["O build passou."]
