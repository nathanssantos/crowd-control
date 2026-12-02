import pytest

from assistant_voice.subtitle_credit import CreditScreen, strip_subtitle_credit

OWNER_SENTENCE = "Quando eu colo uma imagem, ela aparece no campo com um X do lado para remover."
OWNER_CREDIT = "Legenda por Sônia Ruberti"


def test_the_credit_whisper_wrote_after_the_owners_real_sentence_is_stripped():
    screened = strip_subtitle_credit(f"{OWNER_SENTENCE} {OWNER_CREDIT}")
    assert screened == CreditScreen(OWNER_SENTENCE, len(OWNER_CREDIT) + 1)
    assert not screened.credit_only


@pytest.mark.parametrize(
    "credit",
    [
        "Legendas pela comunidade Amara.org",
        "Legendas por Fulano de Tal.",
        "Legenda: Fulano",
        "Legendado por Fulano",
        "Transcrição e legendas pela comunidade Amara.org",
        "Tradução e legendas: Fulano de Tal",
        "LEGENDA POR SONIA RUBERTI!",
        "legenda por sonia ruberti",
        "Legenda Adriana Zanotto",
        "Obrigado por assistir.",
        "Inscreva-se no canal!",
        "Se inscreva no canal.",
        "Subtitles by the Amara.org community",
        "Subtitles by Jane Doe",
        "Captions by Jane Doe.",
        "Thanks for watching!",
        "Thank you for watching.",
        "Sous-titres réalisés par la communauté d'Amara.org",
        "Sous-titrage: Jean Dupont",
        "Untertitel der Amara.org-Community",
        "Untertitel im Auftrag des ZDF, 2017",
        "Untertitelung: Hans Müller",
        "Untertitel von Hans Müller",
        "Subtítulos por la comunidad de Amara.org",
        "Subtitulado por Juan Pérez",
    ],
)
def test_each_listed_credit_or_sign_off_as_the_last_sentence_is_stripped(credit):
    screened = strip_subtitle_credit(f"Abre o loop da loja. {credit}")
    assert screened.text == "Abre o loop da loja."
    assert screened.stripped_characters == len(credit) + 1


@pytest.mark.parametrize(
    "text",
    [
        "Legenda por Sônia Ruberti",
        "Legendas pela comunidade Amara.org.",
        "  Thanks for watching!  ",
    ],
)
def test_a_credit_that_is_the_whole_utterance_leaves_nothing(text):
    screened = strip_subtitle_credit(text)
    assert screened.text == ""
    assert screened.credit_only


def test_two_credits_in_a_row_are_both_stripped():
    screened = strip_subtitle_credit(
        "Abre o loop. Legendas pela comunidade Amara.org. Legenda por X"
    )
    assert screened.text == "Abre o loop."


@pytest.mark.parametrize(
    "text",
    [
        "A legenda do botão está errada.",
        "Abre o loop. A legenda do botão está errada.",
        "Abre o loop. Legenda do botão errada.",
        "Abre o loop. Legenda por favor.",
        "Abre o loop. Legenda por favor muda a cor.",
        "Troca a legenda por outra.",
        "Abre o loop. Legenda por Sônia Ruberti e depois fecha a review.",
        "Abre o loop Legenda por Sônia Ruberti",
        "Legenda por Sônia Ruberti. Abre o loop.",
        "Os subtitles by default ficam embaixo.",
        "Obrigado.",
        "Abre o loop. Obrigado.",
        "",
    ],
)
def test_a_real_sentence_or_a_credit_that_is_not_the_last_sentence_stays(text):
    assert strip_subtitle_credit(text) == CreditScreen(text, 0)
