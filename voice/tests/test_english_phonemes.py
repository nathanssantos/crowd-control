from assistant_voice.english_phonemes import EnglishPhonemes, american_lexicon

LEXICON = {
    "work": "wˈɜɹk",
    "tree": "tɹˈi",
    "loop": "lˈup",
    "Python": "pˈIθɑn",
    "record": {"DEFAULT": "ɹˈɛkəɹd", "VERB": "ɹəkˈɔɹd"},
}


def test_a_word_comes_from_the_lexicon_in_any_case():
    english = EnglishPhonemes(LEXICON)
    assert english.word("LOOP") == "lˈup"
    assert english.word("python") == "pˈIθɑn"


def test_a_word_with_several_readings_takes_the_default():
    assert EnglishPhonemes(LEXICON).word("record") == "ɹˈɛkəɹd"


def test_a_compound_missing_from_the_lexicon_joins_its_parts_with_secondary_stress_on_the_second():
    assert EnglishPhonemes(LEXICON).word("worktree") == "wˈɜɹktɹˌi"


def test_a_term_needs_every_word_or_falls_back_to_portuguese():
    english = EnglishPhonemes(LEXICON)
    assert english.term("work loop") == "wˈɜɹk lˈup"
    assert english.term("work flux") is None


def test_the_shipped_lexicon_knows_the_common_development_terms():
    english = EnglishPhonemes(american_lexicon())
    assert all(
        english.term(term)
        for term in ("deploy", "pull request", "merge", "rollback", "worktree", "standup")
    )


def test_a_plural_missing_from_the_lexicon_adds_a_z_to_the_singular():
    assert EnglishPhonemes(LEXICON).word("loops") == "lˈupz"
    assert EnglishPhonemes(LEXICON).word("bus") is None
