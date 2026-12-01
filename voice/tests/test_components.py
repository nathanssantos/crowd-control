import subprocess
from pathlib import Path

import pytest

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, concatenate, read_wav, silence
from assistant_voice.glossary import build_initial_prompt
from assistant_voice.models import WHISPER_SMALL
from assistant_voice.phrases import WakePhraseMatcher, expand_wake_phrases
from assistant_voice.speakable import SpeechSegment, speakable_segments
from assistant_voice.speech import KOKORO_SAMPLE_RATE, KokoroSpeaker
from assistant_voice.transcription import WhisperServer
from assistant_voice.vad import SileroVad, detect_utterances
from assistant_voice.wake import StockWakeDetector, TranscriptionListener, check_by_transcription

TEST_NAME = "Vega"
TEST_TEMPLATES = ("ei {nome}", "ô {nome}")
NAME_PROMPT = build_initial_prompt(extra_terms=(TEST_NAME,))


def render(tmp_path: Path, text: str, voice: str = "Eddy (Português (Brasil))") -> Pcm:
    path = tmp_path / f"{abs(hash((text, voice)))}.wav"
    subprocess.run(
        [
            "say",
            "-v",
            voice,
            "--file-format=WAVE",
            f"--data-format=LEI16@{SPEECH_SAMPLE_RATE}",
            "-o",
            str(path),
            text,
        ],
        check=True,
    )
    return read_wav(path)


@pytest.fixture(scope="module")
def small_whisper():
    with WhisperServer(WHISPER_SMALL) as server:
        yield server


@pytest.fixture(scope="module")
def matcher():
    return WakePhraseMatcher(expand_wake_phrases(TEST_TEMPLATES, TEST_NAME), TEST_NAME)


def test_transcription_turns_portuguese_speech_into_text(tmp_path, small_whisper):
    transcript = small_whisper.transcribe(
        render(tmp_path, "Abre o loop da loja."), prompt="Termos: loop, loja."
    )
    assert "loja" in transcript.text.casefold()


def test_transcription_refuses_audio_that_is_not_16_khz(small_whisper):
    with pytest.raises(ValueError, match="expected 16000 Hz mono PCM, got 24000 Hz"):
        small_whisper.transcribe(Pcm(silence(1.0).samples, 24000))


def test_speech_comes_out_one_sentence_at_a_time():
    spoken = list(
        KokoroSpeaker().speak(
            "O build passou sem erro. Quer que eu avise o time?", voice="pm_santa"
        )
    )
    assert [item.sentence for item in spoken] == [
        "O build passou sem erro.",
        "Quer que eu avise o time?",
    ]
    assert all(
        item.pcm.sample_rate == KOKORO_SAMPLE_RATE and item.pcm.seconds > 0.5 for item in spoken
    )


def test_vad_finds_each_utterance_between_silences(tmp_path):
    speech = render(tmp_path, "Pausa o loop.")
    stream = concatenate([silence(1.0), speech, silence(1.5), speech, silence(1.5)])
    utterances = detect_utterances(stream, SileroVad())
    assert len(utterances) == 2
    first_start = utterances[0].start_sample / SPEECH_SAMPLE_RATE
    assert 0.6 <= first_start <= 1.2


def test_stock_detector_fires_on_its_phrase_and_not_on_portuguese(tmp_path):
    detector = StockWakeDetector()
    phrase = render(tmp_path, "Hey Jarvis.", voice="Samantha (Inglês (EUA))")
    assert list(detector.stream(concatenate([silence(1.0), phrase, silence(1.0)])))
    detector.reset()
    other = render(tmp_path, "O que está esperando por mim?")
    assert not list(detector.stream(concatenate([silence(1.0), other, silence(1.0)])))


def test_check_by_transcription_accepts_the_phrase_and_refuses_other_speech(
    tmp_path, small_whisper, matcher
):
    phrase = concatenate([silence(0.5), render(tmp_path, f"Ei, {TEST_NAME}."), silence(0.5)])
    accepted = check_by_transcription(
        phrase, len(phrase.samples) - 4000, small_whisper, matcher=matcher, prompt=NAME_PROMPT
    )
    assert accepted.accepted, accepted.transcript.text
    other = concatenate([silence(0.5), render(tmp_path, "Ei, tá pronto o café?"), silence(0.5)])
    refused = check_by_transcription(
        other, len(other.samples) - 4000, small_whisper, matcher=matcher, prompt=NAME_PROMPT
    )
    assert not refused.accepted, refused.transcript.text


def test_listening_by_transcription_wakes_on_the_phrase_and_keeps_the_request(
    tmp_path, small_whisper, matcher
):
    stream = concatenate(
        [
            silence(1.0),
            render(tmp_path, "O build passou de novo."),
            silence(1.0),
            render(tmp_path, f"Ô, {TEST_NAME}, abre o loop da loja."),
            silence(1.0),
        ]
    )
    heard = list(
        TranscriptionListener(SileroVad(), small_whisper, matcher, prompt=NAME_PROMPT).listen(
            stream
        )
    )
    woken = [item for item in heard if item.match is not None]
    assert len(woken) == 1, [item.transcript.text for item in heard]
    assert "loja" in woken[0].match.remainder


@pytest.fixture(scope="module")
def speaker():
    return KokoroSpeaker()


def test_english_terms_keep_english_phonemes_inside_the_portuguese_sentence(speaker):
    segments = speakable_segments("Faz o deploy da release.", ("deploy", "release"))
    assert speaker.phonemes(segments) == "faz ʊ dəplˈY da ɹəlˈis."
    assert "dəplˈY" not in speaker.phonemes(segments, foreign_pronunciation=False)


def test_a_sentence_that_already_has_the_placeholder_word_still_gets_english_phonemes(speaker):
    segments = speakable_segments("A casa da release.", ("release",))
    assert "ɹəlˈis" in speaker.phonemes(segments)


@pytest.mark.parametrize(
    "question", ["Posso rodar agora?", "Você quer que eu faça o merge?", "Faço o merge? Ou espero?"]
)
def test_a_question_reaches_the_engine_ending_in_its_question_mark(speaker, question):
    phonemes = speaker.phonemes(speakable_segments(question, ("merge",)))
    assert phonemes.endswith("?")
    assert phonemes.count("?") == question.count("?")


def test_spoken_sentences_keep_the_caption_and_the_speakable_form(speaker):
    spoken = list(speaker.speak("Abre o PR #480.", voice="pm_alex"))
    assert [(item.sentence, item.spoken) for item in spoken] == [
        ("Abre o PR #480.", "Abre o pê erre quatrocentos e oitenta.")
    ]


def test_an_upper_case_name_is_spoken_as_a_word_not_spelled(speaker):
    spelled = speaker.phonemes(speakable_segments("Diga ei EVA.", ()))
    as_word = speaker.phonemes(speakable_segments("Diga ei EVA.", (), keep_words=("EVA",)))
    assert "ˈɛvæ" in as_word
    assert "ˈɛvæ" not in spelled


def test_an_english_sentence_gets_english_phonemes_and_a_portuguese_name_keeps_portuguese_ones(
    speaker,
):
    segments = speakable_segments("Good evening. It rains in São Paulo.", (), language="en")
    phonemes = speaker.phonemes(segments, language="en")
    assert "ɡˈʊd ˈivnɪŋ" in phonemes
    assert speaker.phonemes([SpeechSegment("São Paulo")]) in phonemes
    assert speaker.phonemes(segments, language="en", british=True) != phonemes


def test_an_english_voice_speaks_the_speakable_english_form(speaker, tmp_path, monkeypatch):
    from assistant_voice.models import KOKORO_VOICES

    standing_in = tmp_path / "kokoro" / "voices"
    standing_in.mkdir(parents=True)
    (standing_in / "bm_george.pt").write_bytes(KOKORO_VOICES["pm_alex"].path.read_bytes())
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))
    spoken = list(speaker.speak("Open PR #480 at 14:30.", voice="bm_george"))
    assert [item.spoken for item in spoken] == [
        "Open P R four hundred and eighty at fourteen thirty."
    ]
    assert spoken[0].pcm.seconds > 1.0


def test_a_voice_that_is_not_installed_is_refused(speaker, tmp_path, monkeypatch):
    from assistant_voice.speech import VoiceNotInstalledError

    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))
    with pytest.raises(VoiceNotInstalledError):
        list(speaker.speak("Hello.", voice="am_puck"))
