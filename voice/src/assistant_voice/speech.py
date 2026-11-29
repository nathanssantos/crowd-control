from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass

import numpy as np

from assistant_voice.audio import Pcm, float_to_pcm16
from assistant_voice.defaults import DEFAULT_VOICE
from assistant_voice.english_g2p import EnglishG2P
from assistant_voice.english_phonemes import EnglishPhonemes
from assistant_voice.models import KOKORO_CONFIG, KOKORO_VOICES, KOKORO_WEIGHTS
from assistant_voice.sentences import split_sentences
from assistant_voice.speakable import ENGLISH, PORTUGUESE, SpeechSegment, speakable_segments
from assistant_voice.voices import kokoro_language_code, speaks_english

KOKORO_SAMPLE_RATE = 24000
KOKORO_REPOSITORY = "hexgrad/Kokoro-82M"
PORTUGUESE_LANGUAGE_CODE = "p"
BRITISH_CODE = "b"


MAXIMUM_PHONEMES = 510
PLACEHOLDER_WORD = "casa"


@dataclass(frozen=True)
class SpokenSentence:
    sentence: str
    spoken: str
    pcm: Pcm


class VoiceNotInstalledError(RuntimeError):
    pass


@dataclass(frozen=True)
class SpeechWording:
    foreign_terms: Sequence[str] = ()
    keep_words: Sequence[str] = ()
    foreign_pronunciation: bool = True


PLAIN_WORDING = SpeechWording()


def phoneme_chunks(phonemes: str, limit: int = MAXIMUM_PHONEMES) -> list[str]:
    chunks: list[str] = []
    current = ""
    for word in phonemes.split(" "):
        candidate = f"{current} {word}" if current else word
        if len(candidate) > limit and current:
            chunks.append(current)
            current = word[:limit]
        else:
            current = candidate[:limit]
    if current:
        chunks.append(current)
    return chunks


class KokoroSpeaker:
    def __init__(self, *, device: str = "cpu") -> None:
        from kokoro import KModel, KPipeline

        self._model = KModel(
            repo_id=KOKORO_REPOSITORY,
            config=str(KOKORO_CONFIG.path),
            model=str(KOKORO_WEIGHTS.path),
        )
        self._model = self._model.to(device).eval()
        self._pipeline = KPipeline(
            lang_code=PORTUGUESE_LANGUAGE_CODE, repo_id=KOKORO_REPOSITORY, model=self._model
        )
        self._english = EnglishPhonemes()
        self._english_speech: dict[bool, EnglishG2P] = {}

    def _portuguese(self, text: str) -> str:
        return str(self._pipeline.g2p(text)[0])

    def _english_sentence(self, british: bool) -> EnglishG2P:
        if british not in self._english_speech:
            self._english_speech[british] = EnglishG2P(british=british)
        return self._english_speech[british]

    def phonemes(
        self,
        segments: Sequence[SpeechSegment],
        *,
        language: str = PORTUGUESE,
        british: bool = False,
        foreign_pronunciation: bool = True,
    ) -> str:
        if language == ENGLISH:
            return self._english_phonemes(segments, british, foreign_pronunciation)
        return self._portuguese_phonemes(segments, foreign_pronunciation)

    def _english_phonemes(
        self, segments: Sequence[SpeechSegment], british: bool, foreign_pronunciation: bool
    ) -> str:
        english = self._english_sentence(british)
        parts = [
            self._portuguese(segment.text)
            if segment.foreign and foreign_pronunciation
            else english.phonemes(segment.text)
            for segment in segments
        ]
        return " ".join(part.strip() for part in parts if part.strip())

    def _portuguese_phonemes(
        self, segments: Sequence[SpeechSegment], foreign_pronunciation: bool
    ) -> str:
        english = [
            self._english.term(segment.text) if segment.foreign and foreign_pronunciation else None
            for segment in segments
        ]
        if not any(english):
            return self._portuguese("".join(segment.text for segment in segments))
        placeholder_phonemes = self._portuguese(PLACEHOLDER_WORD)
        text = "".join(
            PLACEHOLDER_WORD if phonemes else segment.text
            for segment, phonemes in zip(segments, english, strict=True)
        )
        pieces = self._portuguese(text).split(placeholder_phonemes)
        inserted = [phonemes for phonemes in english if phonemes]
        if len(pieces) != len(inserted) + 1:
            return " ".join(
                phonemes or self._portuguese(segment.text)
                for segment, phonemes in zip(segments, english, strict=True)
            )
        return "".join(
            piece + (inserted[index] if index < len(inserted) else "")
            for index, piece in enumerate(pieces)
        )

    def _render(self, phonemes: str, voice_path: str, speed: float) -> np.ndarray:
        from kokoro import KPipeline

        pack = self._pipeline.load_voice(voice_path).to(self._model.device)
        pieces = [
            KPipeline.infer(self._model, chunk, pack, speed).audio.detach().cpu().numpy()
            for chunk in phoneme_chunks(phonemes)
        ]
        return np.concatenate(pieces) if pieces else np.zeros(0, dtype=np.float32)

    def speak(
        self,
        text: str,
        *,
        voice: str = DEFAULT_VOICE,
        speed: float | Callable[[], float] = 1.0,
        wording: SpeechWording = PLAIN_WORDING,
    ) -> Iterator[SpokenSentence]:
        voice_file = KOKORO_VOICES[voice]
        if not voice_file.path.exists():
            raise VoiceNotInstalledError(f"voice {voice} is not installed")
        language = ENGLISH if speaks_english(voice) else PORTUGUESE
        british = kokoro_language_code(voice) == BRITISH_CODE
        for sentence in split_sentences(text):
            segments = speakable_segments(
                sentence, wording.foreign_terms, keep_words=wording.keep_words, language=language
            )
            spoken = " ".join("".join(segment.text for segment in segments).split())
            phonemes = self.phonemes(
                segments,
                language=language,
                british=british,
                foreign_pronunciation=wording.foreign_pronunciation,
            )
            sentence_speed = speed() if callable(speed) else speed
            samples = (
                self._render(phonemes, str(voice_file.path), sentence_speed)
                if phonemes
                else np.zeros(0, np.float32)
            )
            yield SpokenSentence(sentence, spoken, Pcm(float_to_pcm16(samples), KOKORO_SAMPLE_RATE))
