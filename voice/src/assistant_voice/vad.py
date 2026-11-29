from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, pcm16_to_float, require_speech_rate
from assistant_voice.models import SILERO_VAD

VAD_FRAME_SAMPLES = 512
VAD_CONTEXT_SAMPLES = 64
VAD_STATE_SHAPE = (2, 1, 128)


@dataclass(frozen=True)
class SegmenterSettings:
    start_threshold: float = 0.5
    end_threshold: float = 0.35
    minimum_silence_ms: int = 400
    minimum_speech_ms: int = 200
    minimum_voiced_frames: int = 6
    minimum_voiced_run_frames: int = 4
    padding_ms: int = 150
    frame_samples: int = VAD_FRAME_SAMPLES
    sample_rate: int = SPEECH_SAMPLE_RATE

    def frames_for(self, milliseconds: int) -> int:
        return max(1, round(milliseconds * self.sample_rate / 1000 / self.frame_samples))


@dataclass(frozen=True)
class Utterance:
    start_sample: int
    end_sample: int
    decided_at_sample: int
    voiced_frames: int = 0
    longest_voiced_run: int = 0
    speech_frames: int = 0

    @property
    def voiced_share(self) -> float:
        return self.voiced_frames / self.speech_frames if self.speech_frames else 0.0


def has_enough_voice(
    voiced_frames: int, longest_voiced_run: int, settings: SegmenterSettings
) -> bool:
    return (
        voiced_frames >= settings.minimum_voiced_frames
        and longest_voiced_run >= settings.minimum_voiced_run_frames
    )


@dataclass
class UtteranceSegmenter:
    settings: SegmenterSettings = field(default_factory=SegmenterSettings)
    _frame_index: int = 0
    _speech_start_frame: int | None = None
    _last_speech_frame: int = 0
    _silent_frames: int = 0
    _voiced_frames: int = 0
    _voiced_run: int = 0
    _longest_voiced_run: int = 0

    def _count_voiced(self, speech_probability: float) -> None:
        if speech_probability >= self.settings.start_threshold:
            self._voiced_frames += 1
            self._voiced_run += 1
            self._longest_voiced_run = max(self._longest_voiced_run, self._voiced_run)
        else:
            self._voiced_run = 0

    @property
    def in_speech(self) -> bool:
        return self._speech_start_frame is not None

    @property
    def speech_start_sample(self) -> int | None:
        if self._speech_start_frame is None:
            return None
        return self._speech_start_frame * self.settings.frame_samples

    def push(
        self, speech_probability: float, minimum_silence_ms: int | None = None
    ) -> Utterance | None:
        frame = self._frame_index
        self._frame_index += 1
        if self._speech_start_frame is None:
            if speech_probability >= self.settings.start_threshold:
                self._speech_start_frame = frame
                self._last_speech_frame = frame
                self._silent_frames = 0
                self._voiced_frames = self._voiced_run = self._longest_voiced_run = 0
                self._count_voiced(speech_probability)
            return None
        self._count_voiced(speech_probability)
        if speech_probability >= self.settings.end_threshold:
            self._last_speech_frame = frame
            self._silent_frames = 0
            return None
        self._silent_frames += 1
        silence_ms = (
            self.settings.minimum_silence_ms if minimum_silence_ms is None else minimum_silence_ms
        )
        if self._silent_frames < self.settings.frames_for(silence_ms):
            return None
        return self._close(decided_at_frame=frame + 1)

    def flush(self) -> Utterance | None:
        if self._speech_start_frame is None:
            return None
        return self._close(decided_at_frame=self._frame_index)

    def _close(self, decided_at_frame: int) -> Utterance | None:
        start_frame = self._speech_start_frame
        self._speech_start_frame = None
        self._silent_frames = 0
        if start_frame is None:
            return None
        speech_frames = self._last_speech_frame - start_frame + 1
        if speech_frames < self.settings.frames_for(self.settings.minimum_speech_ms):
            return None
        if not has_enough_voice(self._voiced_frames, self._longest_voiced_run, self.settings):
            return None
        frame_samples = self.settings.frame_samples
        padding = round(self.settings.padding_ms * self.settings.sample_rate / 1000)
        return Utterance(
            start_sample=max(0, start_frame * frame_samples - padding),
            end_sample=min(
                decided_at_frame * frame_samples,
                (self._last_speech_frame + 1) * frame_samples + padding,
            ),
            decided_at_sample=decided_at_frame * frame_samples,
            voiced_frames=self._voiced_frames,
            longest_voiced_run=self._longest_voiced_run,
            speech_frames=speech_frames,
        )


class SileroVad:
    def __init__(self, model_path: Path | None = None) -> None:
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.inter_op_num_threads = 1
        options.intra_op_num_threads = 1
        self._session = onnxruntime.InferenceSession(
            str(model_path or SILERO_VAD.path),
            sess_options=options,
            providers=["CPUExecutionProvider"],
        )
        self.reset()

    def reset(self) -> None:
        self._state = np.zeros(VAD_STATE_SHAPE, dtype=np.float32)
        self._context = np.zeros((1, VAD_CONTEXT_SAMPLES), dtype=np.float32)

    def probability(self, frame: np.ndarray) -> float:
        if len(frame) != VAD_FRAME_SAMPLES:
            raise ValueError(f"expected {VAD_FRAME_SAMPLES} samples, got {len(frame)}")
        window = np.concatenate([self._context, pcm16_to_float(frame).reshape(1, -1)], axis=1)
        output, self._state = self._session.run(
            None,
            {
                "input": window,
                "state": self._state,
                "sr": np.array(SPEECH_SAMPLE_RATE, dtype=np.int64),
            },
        )
        self._context = window[:, -VAD_CONTEXT_SAMPLES:]
        return float(output[0][0])


def frames(pcm: Pcm, frame_samples: int) -> Iterator[np.ndarray]:
    for start in range(0, len(pcm.samples) - frame_samples + 1, frame_samples):
        yield pcm.samples[start : start + frame_samples]


def detect_utterances(
    pcm: Pcm, vad: SileroVad, settings: SegmenterSettings | None = None
) -> list[Utterance]:
    require_speech_rate(pcm)
    vad.reset()
    segmenter = UtteranceSegmenter(settings or SegmenterSettings())
    utterances = [
        utterance
        for frame in frames(pcm, VAD_FRAME_SAMPLES)
        if (utterance := segmenter.push(vad.probability(frame))) is not None
    ]
    if (last := segmenter.flush()) is not None:
        utterances.append(last)
    return utterances
