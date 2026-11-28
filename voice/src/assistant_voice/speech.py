from collections.abc import Iterator
from dataclasses import dataclass

import numpy as np

from assistant_voice.audio import Pcm, float_to_pcm16
from assistant_voice.defaults import DEFAULT_VOICE
from assistant_voice.models import KOKORO_CONFIG, KOKORO_VOICES, KOKORO_WEIGHTS
from assistant_voice.sentences import split_sentences

KOKORO_SAMPLE_RATE = 24000
KOKORO_REPOSITORY = "hexgrad/Kokoro-82M"
PORTUGUESE_LANGUAGE_CODE = "p"


@dataclass(frozen=True)
class SpokenSentence:
    sentence: str
    pcm: Pcm


class KokoroSpeaker:
    def __init__(self, *, device: str = "cpu") -> None:
        from kokoro import KModel, KPipeline

        self._model = KModel(
            repo_id=KOKORO_REPOSITORY, config=str(KOKORO_CONFIG.path), model=str(KOKORO_WEIGHTS.path)
        )
        self._model = self._model.to(device).eval()
        self._pipeline = KPipeline(lang_code=PORTUGUESE_LANGUAGE_CODE, repo_id=KOKORO_REPOSITORY, model=self._model)

    def speak(self, text: str, *, voice: str = DEFAULT_VOICE, speed: float = 1.0) -> Iterator[SpokenSentence]:
        voice_path = str(KOKORO_VOICES[voice].path)
        for sentence in split_sentences(text):
            pieces = [
                result.audio.detach().cpu().numpy()
                for result in self._pipeline(sentence, voice=voice_path, speed=speed, split_pattern=None)
                if result.audio is not None
            ]
            samples = np.concatenate(pieces) if pieces else np.zeros(0, dtype=np.float32)
            yield SpokenSentence(sentence, Pcm(float_to_pcm16(samples), KOKORO_SAMPLE_RATE))
