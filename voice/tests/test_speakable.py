import pytest

from assistant_voice.speakable import SpeechSegment, speakable_segments, speakable_text

TERMS = ("workflow-loop", "deploy", "release", "pull request", "review")


@pytest.mark.parametrize(
    ("written", "spoken"),
    [
        ("Roda o workflow-loop.", "Roda o workflow loop."),
        ("Olha a ABC-123.", "Olha a á bê cê cento e vinte e três."),
        ("Abre o PR #480.", "Abre o pê erre quatrocentos e oitenta."),
        ("Mescla feat/vscode-extension hoje.", "Mescla feat barra vscode extension hoje."),
        ("Abre src/app/main.ts agora.", "Abre main ponto ts agora."),
        ("Veja https://www.github.com/org/repo/pull/9.", "Veja github ponto com."),
        (
            "Abre http://localhost:5173 agora.",
            "Abre localhost, porta cinco mil, cento e setenta e três agora.",
        ),
        ("Sobe a v1.0.0-rc.21.", "Sobe a versão um ponto zero ponto zero, erre cê vinte e um."),
        ("Saiu a 2.4.1 ontem.", "Saiu a versão dois ponto quatro ponto um ontem."),
        ("Começa às 14:30.", "Começa às catorze e trinta."),
        ("Começa às 9:00.", "Começa às nove horas."),
        ("Cobertura de 75%.", "Cobertura de setenta e cinco por cento."),
        ("Subiu 12,5%.", "Subiu doze vírgula cinco por cento."),
        ("A API caiu.", "A á pê i caiu."),
        ("Ô, Vega, tudo certo?", "Oh, Vega, tudo certo?"),
        ("Ei, Vega.", "Êi, Vega."),
        ("Dei a ele o meu ei.", "Dei a ele o meu êi."),
    ],
)
def test_text_that_cannot_be_read_as_written_becomes_speakable(written, spoken):
    assert speakable_text(written) == spoken


def test_the_configured_name_is_never_spelled_letter_by_letter():
    assert speakable_text("Ei, ZED, tudo bem?", keep_words=["ZED"]) == "Êi, Zed, tudo bem?"
    assert speakable_text("Ei, ZED, tudo bem?") == "Êi, zê é dê, tudo bem?"


@pytest.mark.parametrize(
    ("name", "written", "spoken"),
    [
        ("CASE", "O CASE está ouvindo. Diga ei CASE.", "O Case está ouvindo. Diga êi Case."),
        ("CASE", "Ô, case, abre o loop.", "Oh, case, abre o loop."),
        ("Ana-Lu", "Ei, Ana-Lu.", "Êi, Ana-Lu."),
        ("R2D2", "Ei, R2D2.", "Êi, R2D2."),
    ],
)
def test_the_name_is_written_as_a_word_whatever_its_case(name, written, spoken):
    assert speakable_text(written, keep_words=[name]) == spoken


def test_vocabulary_terms_become_english_segments_in_their_spoken_form():
    segments = speakable_segments("Roda o Workflow-Loop e faz o deploy da release.", TERMS)
    assert segments == [
        SpeechSegment("Roda o "),
        SpeechSegment("Workflow Loop", english=True),
        SpeechSegment(" e faz o "),
        SpeechSegment("deploy", english=True),
        SpeechSegment(" da "),
        SpeechSegment("release", english=True),
        SpeechSegment("."),
    ]


def test_a_term_said_with_spaces_is_still_the_term():
    segments = speakable_segments("Abre o pull  request.", TERMS)
    assert SpeechSegment("pull request", english=True) in segments


def test_words_that_only_contain_a_term_stay_portuguese():
    assert all(
        not segment.english for segment in speakable_segments("O deployment e o reviewer.", TERMS)
    )


def test_without_terms_everything_is_portuguese():
    assert all(not segment.english for segment in speakable_segments("Faz o deploy.", ()))
