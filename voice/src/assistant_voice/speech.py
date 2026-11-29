from collections.abc import Iterator, Sequence
from dataclasses import dataclass

import numpy as np

from assistant_voice.audio import Pcm, float_to_pcm16
from assistant_voice.defaults import DEFAULT_VOICE
from assistant_voice.english_phonemes import EnglishPhonemes
from assistant_voice.models import KOKORO_CONFIG, KOKORO_VOICES, KOKORO_WEIGHTS
from assistant_voice.sentences import split_sentences
from assistant_voice.speakable import SpeechSegment, speakable_segments

KOKORO_SAMPLE_RATE = 24000
KOKORO_REPOSITORY = "hexgrad/Kokoro-82M"
PORTUGUESE_LANGUAGE_CODE = "p"


MAXIMUM_PHONEMES = 510
PLACEHOLDER_WORD = "casa"


@dataclass(frozen=True)
class SpokenSentence:
    sentence: str
    spoken: str
    pcm: Pcm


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

    def _portuguese(self, text: str) -> str:
        return str(self._pipeline.g2p(text)[0])

    def phonemes(
        self, segments: Sequence[SpeechSegment], *, english_pronunciation: bool = True
    ) -> str:
        english = [
            self._english.term(segment.text) if segment.english and english_pronunciation else None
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
        output = KPipeline.infer(self._model, phonemes, pack, speed)
        return output.audio.detach().cpu().numpy()

    def _render_text(self, text: str, voice_path: str, speed: float) -> np.ndarray:
        pieces = [
            result.audio.detach().cpu().numpy()
            for result in self._pipeline(text, voice=voice_path, speed=speed, split_pattern=None)
            if result.audio is not None
        ]
        return np.concatenate(pieces) if pieces else np.zeros(0, dtype=np.float32)

    def speak(
        self,
        text: str,
        *,
        voice: str = DEFAULT_VOICE,
        speed: float = 1.0,
        english_terms: Sequence[str] = (),
        keep_words: Sequence[str] = (),
        english_pronunciation: bool = True,
    ) -> Iterator[SpokenSentence]:
        voice_path = str(KOKORO_VOICES[voice].path)
        for sentence in split_sentences(text):
            segments = speakable_segments(sentence, english_terms, keep_words)
            spoken = " ".join("".join(segment.text for segment in segments).split())
            phonemes = self.phonemes(segments, english_pronunciation=english_pronunciation)
            if 0 < len(phonemes) <= MAXIMUM_PHONEMES:
                samples = self._render(phonemes, voice_path, speed)
            else:
                samples = self._render_text(spoken, voice_path, speed)
            yield SpokenSentence(sentence, spoken, Pcm(float_to_pcm16(samples), KOKORO_SAMPLE_RATE))
