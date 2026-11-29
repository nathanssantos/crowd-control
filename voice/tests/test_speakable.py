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


def test_vocabulary_terms_become_foreign_segments_in_their_spoken_form():
    segments = speakable_segments("Roda o Workflow-Loop e faz o deploy da release.", TERMS)
    assert segments == [
        SpeechSegment("Roda o "),
        SpeechSegment("Workflow Loop", foreign=True),
        SpeechSegment(" e faz o "),
        SpeechSegment("deploy", foreign=True),
        SpeechSegment(" da "),
        SpeechSegment("release", foreign=True),
        SpeechSegment("."),
    ]


def test_a_term_said_with_spaces_is_still_the_term():
    segments = speakable_segments("Abre o pull  request.", TERMS)
    assert SpeechSegment("pull request", foreign=True) in segments


def test_words_that_only_contain_a_term_stay_portuguese():
    assert all(
        not segment.foreign for segment in speakable_segments("O deployment e o reviewer.", TERMS)
    )


def test_without_terms_everything_is_portuguese():
    assert all(not segment.foreign for segment in speakable_segments("Faz o deploy.", ()))


@pytest.mark.parametrize(
    ("written", "spoken"),
    [
        ("Run it on ABC-123.", "Run it on A B C one hundred and twenty-three."),
        ("Open PR #480.", "Open P R four hundred and eighty."),
        ("Ship v1.0.0-rc.21.", "Ship version one point zero point zero, R C twenty-one."),
        ("At 14:30 or 9:05 or 7:00.", "At fourteen thirty or nine oh five or seven o'clock."),
        (
            "Coverage is 75%, up 12,5%.",
            "Coverage is seventy-five percent, up twelve point five percent.",
        ),
        ("It took 3 days and 2.5 hours.", "It took three days and two point five hours."),
        (
            "Open src/app/main.ts on feat/vscode-extension.",
            "Open main dot ts on feat slash vscode extension.",
        ),
        (
            "See https://www.github.com/a/b and http://localhost:5173.",
            "See github dot com and localhost, port five thousand, one hundred and seventy-three.",
        ),
        ("Run the workflow-loop.", "Run the workflow loop."),
        ("Ei, I am here.", "Ei, I am here."),
    ],
)
def test_english_text_that_cannot_be_read_as_written_becomes_speakable(written, spoken):
    assert speakable_text(written, language="en") == spoken


def test_portuguese_words_and_names_in_english_are_foreign_segments():
    segments = speakable_segments("It rains in São Paulo, ask João.", (), language="en")
    assert [s.text for s in segments if s.foreign] == ["São Paulo", "João"]


def test_portuguese_terms_given_to_an_english_voice_are_foreign_segments():
    segments = speakable_segments(
        "The revisão da loja is open.", ("revisão da loja",), language="en"
    )
    assert SpeechSegment("revisão da loja", foreign=True) in segments


def test_the_name_stays_a_word_in_english_too():
    assert (
        speakable_text("Good evening, CASE.", keep_words=["CASE"], language="en")
        == "Good evening, Case."
    )
