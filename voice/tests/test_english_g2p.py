from assistant_voice.english_g2p import EnglishG2P

LEXICON = {
    "good": "ɡˈʊd",
    "evening": "ˈivnɪŋ",
    "sir": "sˌɜɹ",
    "test": "tˈɛst",
    "end": "ˈɛnd",
    "A": "ˈA",
}


def g2p(fallback=lambda word: None):
    return EnglishG2P(british=False, lexicon=LEXICON, fallback=fallback)


def test_words_come_from_the_lexicon_and_punctuation_stays_on_the_word():
    assert g2p().phonemes("Good evening, sir.") == "ɡˈʊd ˈivnɪŋ, sˌɜɹ."


def test_a_word_missing_from_the_lexicon_asks_the_fallback():
    assert (
        g2p(lambda word: "vˈeɡə" if word == "Vega" else None).phonemes("Good evening, Vega.")
        == "ɡˈʊd ˈivnɪŋ, vˈeɡə."
    )


def test_a_word_nobody_knows_is_left_out_instead_of_spelled_wrong():
    assert g2p().phonemes("Good zzyzx evening") == "ɡˈʊd ˈivnɪŋ"


def test_the_article_a_is_a_schwa_but_the_letter_a_is_its_name():
    assert g2p().phonemes("a test") == "ə tˈɛst"
    assert g2p().phonemes("A") == "ˈA"


def test_the_article_the_follows_the_next_sound():
    assert g2p().phonemes("the test, the end.") == "ðə tˈɛst, ði ˈɛnd."


def test_the_shipped_lexicons_differ_by_accent():
    american = EnglishG2P(british=False).phonemes("sir")
    british = EnglishG2P(british=True).phonemes("sir")
    assert american != british
