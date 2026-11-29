from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, require_speech_rate
from assistant_voice.models import (
    OPEN_WAKE_WORD_EMBEDDING,
    OPEN_WAKE_WORD_MELSPECTROGRAM,
    OPEN_WAKE_WORD_STOCK_MODEL,
)
from assistant_voice.phrases import WakeMatch, WakePhraseMatcher
from assistant_voice.transcription import Transcript, WhisperServer
from assistant_voice.vad import (
    VAD_FRAME_SAMPLES,
    SegmenterSettings,
    SileroVad,
    UtteranceSegmenter,
    frames,
)

DETECTOR_FRAME_SAMPLES = 1280
DETECTOR_THRESHOLD = 0.5
DETECTOR_REFRACTORY_SECONDS = 1.5
CHECK_WINDOW_BEFORE_SECONDS = 2.0
CHECK_WINDOW_AFTER_SECONDS = 0.3


@dataclass(frozen=True)
class Detection:
    model_name: str
    score: float
    at_sample: int


class StockWakeDetector:
    def __init__(
        self, model_path: Path | None = None, *, threshold: float = DETECTOR_THRESHOLD
    ) -> None:
        from openwakeword.model import Model

        path = model_path or OPEN_WAKE_WORD_STOCK_MODEL.path
        self.model_name = path.stem
        self._threshold = threshold
        self._model = Model(
            wakeword_models=[str(path)],
            inference_framework="onnx",
            melspec_model_path=str(OPEN_WAKE_WORD_MELSPECTROGRAM.path),
            embedding_model_path=str(OPEN_WAKE_WORD_EMBEDDING.path),
        )

    def reset(self) -> None:
        self._model.reset()

    def stream(self, pcm: Pcm) -> Iterator[Detection]:
        require_speech_rate(pcm)
        refractory_samples = round(DETECTOR_REFRACTORY_SECONDS * SPEECH_SAMPLE_RATE)
        last_detection = -refractory_samples
        for index, frame in enumerate(frames(pcm, DETECTOR_FRAME_SAMPLES)):
            score = float(self._model.predict(frame)[self.model_name])
            at_sample = (index + 1) * DETECTOR_FRAME_SAMPLES
            if score >= self._threshold and at_sample - last_detection >= refractory_samples:
                last_detection = at_sample
                yield Detection(self.model_name, score, at_sample)


@dataclass(frozen=True)
class CheckResult:
    accepted: bool
    transcript: Transcript
    match: WakeMatch | None


def check_window(pcm: Pcm, at_sample: int) -> Pcm:
    start = max(0, at_sample - round(CHECK_WINDOW_BEFORE_SECONDS * pcm.sample_rate))
    end = min(len(pcm.samples), at_sample + round(CHECK_WINDOW_AFTER_SECONDS * pcm.sample_rate))
    return Pcm(pcm.samples[start:end], pcm.sample_rate)


def check_by_transcription(
    pcm: Pcm,
    at_sample: int,
    whisper: WhisperServer,
    matcher: WakePhraseMatcher,
    *,
    prompt: str = "",
) -> CheckResult:
    transcript = whisper.transcribe(check_window(pcm, at_sample), prompt=prompt)
    match = matcher.find(transcript.text)
    return CheckResult(match is not None, transcript, match)


@dataclass(frozen=True)
class HeardWake:
    utterance_start_sample: int
    utterance_end_sample: int
    decided_at_sample: int
    transcript: Transcript
    match: WakeMatch | None


class TranscriptionListener:
    def __init__(
        self,
        vad: SileroVad,
        whisper: WhisperServer,
        matcher: WakePhraseMatcher,
        *,
        settings: SegmenterSettings | None = None,
        prompt: str = "",
    ) -> None:
        self._vad = vad
        self._whisper = whisper
        self._matcher = matcher
        self._settings = settings or SegmenterSettings()
        self._prompt = prompt

    def listen(self, pcm: Pcm) -> Iterator[HeardWake]:
        require_speech_rate(pcm)
        self._vad.reset()
        segmenter = UtteranceSegmenter(self._settings)
        for frame in frames(pcm, VAD_FRAME_SAMPLES):
            utterance = segmenter.push(self._vad.probability(frame))
            if utterance is None:
                continue
            clip = Pcm(
                np.array(pcm.samples[utterance.start_sample : utterance.end_sample]),
                pcm.sample_rate,
            )
            transcript = self._whisper.transcribe(clip, prompt=self._prompt)
            yield HeardWake(
                utterance.start_sample,
                utterance.end_sample,
                utterance.decided_at_sample,
                transcript,
                self._matcher.find(transcript.text),
            )
