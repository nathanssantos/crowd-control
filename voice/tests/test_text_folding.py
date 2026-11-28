from assistant_voice.text_folding import fold_text, fold_words


def test_accents_and_case_are_folded():
    assert fold_text("Ô, AÇÃO é Último") == "o acao e ultimo"


def test_punctuation_and_hyphens_become_word_breaks():
    assert fold_words("web-port: abre... o loop!") == ["hub", "port", "abre", "o", "loop"]


def test_empty_text_has_no_words():
    assert fold_words(" ,.! ") == []
