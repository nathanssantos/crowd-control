import queue
import threading
import time
import uuid
from collections import deque
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm
from assistant_voice.faint_speech import screen_faint
from assistant_voice.lone_phrase import may_be_a_lone_phrase
from assistant_voice.phantom_phrases import screen_phantom
from assistant_voice.phrases import WakeMatch
from assistant_voice.process.kept_audio import KEPT_AUDIO_SECONDS, KeptAudio
from assistant_voice.process.settings import VoiceSettings, configure
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.request_text import request_from
from assistant_voice.speech_evidence import (
    FrameMeasure,
    SpeechEvidence,
    evidence_between,
    frame_level,
)
from assistant_voice.subtitle_credit import SUBTITLE_CREDIT, CreditScreen, strip_subtitle_credit
from assistant_voice.term_correction import correct_terms
from assistant_voice.transcript_quality import screen_transcript
from assistant_voice.transcription import Transcript
from assistant_voice.vad import (
    VAD_FRAME_SAMPLES,
    SegmenterSettings,
    UtteranceSegmenter,
    has_enough_voice,
)

KEPT_VAD_FRAMES = KEPT_AUDIO_SECONDS * SPEECH_SAMPLE_RATE // VAD_FRAME_SAMPLES
WAKE_SOURCE = "wake"
FOLLOW_UP_SOURCE = "followUp"
PUSH_TO_TALK_SOURCE = "pushToTalk"

Emit = Callable[[str, dict[str, object]], None]


class Transcribing(Protocol):
    name: str

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript: ...


@dataclass(frozen=True)
class TranscriptionJob:
    source: str
    pcm: Pcm
    start_time: float
    end_time: float
    utterance_id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    utterance_terms: tuple[str, ...] = ()
    continuation: bool = False
    evidence: SpeechEvidence = field(default_factory=SpeechEvidence)

    @property
    def voiced_frames(self) -> int:
        return self.evidence.voiced_frames


LITTLE_VOICE = "littleVoice"
WAKE_DIAGNOSTICS_SECONDS = 300.0
HEARD_WOKE = "woke"
HEARD_NO_WAKE_PHRASE = "noWakePhrase"
HEARD_TOO_LITTLE_VOICE = "tooLittleVoice"
HOLD_MODE = "hold"
TAP_MODE = "tap"
PUSH_TO_TALK_MODES = (HOLD_MODE, TAP_MODE)
DEFAULT_TAP_TIMEOUT_SECONDS = 8.0
TAP_MAXIMUM_SECONDS = 60.0


@dataclass
class _PushToTalk:
    utterance_id: str
    start_sample: int
    terms: tuple[str, ...]
    mode: str = HOLD_MODE
    opened_at: float = 0.0
    timeout_seconds: float = DEFAULT_TAP_TIMEOUT_SECONDS
    end_of_speech_ms: int | None = None
    continuation: bool = False
    started_speaking: bool = False
    voiced_frames: int = 0
    voiced_run: int = 0
    longest_voiced_run: int = 0

    def count_voice(self, voiced: bool) -> None:
        self.voiced_run = self.voiced_run + 1 if voiced else 0
        self.voiced_frames += voiced
        self.longest_voiced_run = max(self.longest_voiced_run, self.voiced_run)


class PushToTalkError(RuntimeError):
    pass


@dataclass(frozen=True)
class EngineParts:
    vad_probability: Callable[[np.ndarray], float]
    vad_reset: Callable[[], None]
    small: Transcribing
    large: Transcribing
    preload_large: Callable[[], None]
    emit: Emit
    timeline: PlaybackTimeline


@dataclass(frozen=True)
class HeardSpeech:
    outcome: str
    start_time: float
    end_time: float
    text: str | None
    lone_phrase_text: str | None = None


@dataclass(frozen=True)
class PushToTalkRequest:
    utterance_id: str
    terms: tuple[str, ...]
    mode: str = HOLD_MODE
    timeout_seconds: float = DEFAULT_TAP_TIMEOUT_SECONDS
    end_of_speech_ms: int | None = None
    continuation: bool = False


class VoiceEngine:
    def __init__(
        self,
        parts: EngineParts,
        *,
        settings: VoiceSettings | None = None,
        segmenter_settings: SegmenterSettings | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._vad_probability = parts.vad_probability
        self._vad_reset = parts.vad_reset
        self._small = parts.small
        self._large = parts.large
        self._preload_large = parts.preload_large
        self._emit = parts.emit
        self._timeline = parts.timeline
        self._settings = settings or VoiceSettings()
        self._segmenter_settings = segmenter_settings or SegmenterSettings()
        self._clock = clock
        self._lock = threading.RLock()
        self.jobs: queue.Queue[TranscriptionJob] = queue.Queue()
        self.wake_listening = False
        self._awaiting_request_until = 0.0
        self._push_to_talk: _PushToTalk | None = None
        self._audio = KeptAudio()
        self._received_samples = 0
        self._last_arrival = clock()
        self._pending = np.zeros(0, dtype=np.int16)
        self._frames: deque[FrameMeasure] = deque(maxlen=KEPT_VAD_FRAMES)
        self._segmenter = UtteranceSegmenter(self._segmenter_settings)
        self._segmenter_base = 0
        self._announced = False
        self._segment_started_at = 0.0
        self._segment_over_assistant = False
        self._wake_diagnostics_until: float | None = None

    @property
    def wake_diagnostics_until(self) -> float | None:
        return self._wake_diagnostics_until

    def set_wake_diagnostics(self, enabled: bool) -> float | None:
        with self._lock:
            self._wake_diagnostics_until = (
                self._clock() + WAKE_DIAGNOSTICS_SECONDS if enabled else None
            )
            return self._wake_diagnostics_until

    def _diagnosing_wake(self) -> bool:
        until = self._wake_diagnostics_until
        if until is None:
            return False
        if self._clock() <= until:
            return True
        self._wake_diagnostics_until = None
        self._emit("wake.diagnostics", {"enabled": False, "reason": "expired"})
        return False

    def _heard(self, heard: HeardSpeech) -> None:
        with self._lock:
            diagnosing = self._diagnosing_wake()
        if diagnosing:
            self._emit(
                "wake.heard",
                {
                    "outcome": heard.outcome,
                    "text": heard.text,
                    "lonePhraseText": heard.lone_phrase_text,
                    "seconds": round(heard.end_time - heard.start_time, 2),
                    "audioStartAt": round(heard.start_time * 1000),
                    "audioEndAt": round(heard.end_time * 1000),
                },
            )

    @property
    def settings(self) -> VoiceSettings:
        return self._settings

    def configure(self, params: Mapping[str, object]) -> VoiceSettings:
        with self._lock:
            self._settings = configure(self._settings, params)
            return self._settings

    def reset_stream(self) -> None:
        with self._lock:
            open_speech = self._segmenter.speech_start_sample
            if open_speech is not None:
                self._not_speech(self._segmenter_base + open_speech)
            self._vad_reset()
            self._pending = np.zeros(0, dtype=np.int16)
            self._segmenter = UtteranceSegmenter(self._segmenter_settings)
            self._segmenter_base = self._received_samples
            self._announced = False

    def sample_time(self, sample: int) -> float:
        return self._last_arrival - (self._received_samples - sample) / SPEECH_SAMPLE_RATE

    def _slice(self, start: int, end: int) -> Pcm:
        return self._audio.between(start, end)

    def _evidence_between(self, start: int, end: int) -> SpeechEvidence:
        return evidence_between(
            self._frames, start, end, voiced_threshold=self._segmenter_settings.start_threshold
        )

    def on_audio(self, samples: np.ndarray, arrival: float) -> None:
        with self._lock:
            self._audio.keep(samples)
            self._received_samples += len(samples)
            self._last_arrival = arrival
            self._pending = np.concatenate([self._pending, samples])
            first_pending_sample = self._received_samples - len(self._pending)
            frame_count = len(self._pending) // VAD_FRAME_SAMPLES
            for index in range(frame_count):
                frame = self._pending[index * VAD_FRAME_SAMPLES : (index + 1) * VAD_FRAME_SAMPLES]
                self._push_frame(frame, first_pending_sample + index * VAD_FRAME_SAMPLES)
            self._pending = self._pending[frame_count * VAD_FRAME_SAMPLES :]
        self.expire_push_to_talk()
        with self._lock:
            self._diagnosing_wake()

    def _attending(self, moment: float) -> bool:
        return self._push_to_talk is not None or moment <= self._awaiting_request_until

    def _push_frame(self, frame: np.ndarray, frame_start: int) -> None:
        was_speaking = self._segmenter.in_speech
        probability = self._vad_probability(frame)
        voiced = probability >= self._segmenter_settings.start_threshold
        self._frames.append(FrameMeasure(frame_start, probability, frame_level(frame)))
        if self._push_to_talk is not None:
            self._push_to_talk.count_voice(voiced)
        speech_start = self._segmenter.speech_start_sample
        utterance = self._segmenter.push(probability, self._closing_silence_ms())
        start_sample = self._segmenter.speech_start_sample
        if not was_speaking and start_sample is not None:
            self._speech_started(self._segmenter_base + start_sample)
        if utterance is not None:
            self._speech_ended(
                self._segmenter_base + utterance.start_sample,
                self._segmenter_base + utterance.end_sample,
            )
        elif was_speaking and not self._segmenter.in_speech and speech_start is not None:
            self._not_speech(self._segmenter_base + speech_start)
            if (
                self.wake_listening
                and self._push_to_talk is None
                and not self._attending(self._last_arrival)
            ):
                self._heard(
                    HeardSpeech(
                        HEARD_TOO_LITTLE_VOICE,
                        self.sample_time(self._segmenter_base + speech_start),
                        self._last_arrival,
                        None,
                    )
                )

    def _closing_silence_ms(self) -> int:
        quick = self._segmenter_settings.minimum_silence_ms
        if self._segment_over_assistant:
            return quick
        opened = self._push_to_talk
        if opened is not None:
            return opened.end_of_speech_ms or self._settings.end_of_speech_ms
        if self._segment_started_at <= self._awaiting_request_until:
            return self._settings.end_of_speech_ms
        return quick

    def _not_speech(self, start: int) -> None:
        if self._announced:
            moment = self.sample_time(start)
            self._emit(
                "speech.ended",
                {
                    "audioStartAt": round(moment * 1000),
                    "audioEndAt": round(self._last_arrival * 1000),
                    "voiced": False,
                },
            )
            self._announced = False
        if self._push_to_talk is not None:
            self._push_to_talk.started_speaking = False

    def _speech_started(self, sample: int) -> None:
        moment = self.sample_time(sample)
        self._segment_started_at = moment
        if self._push_to_talk is not None and sample >= self._push_to_talk.start_sample:
            self._push_to_talk.started_speaking = True
        speech_id = self._timeline.speech_at(moment)
        self._segment_over_assistant = speech_id is not None
        if speech_id is not None:
            self._emit(
                "speech.overAssistant",
                {
                    "speechId": speech_id,
                    "audioAt": round(moment * 1000),
                    "echoCancelled": self._settings.echo_cancelled,
                },
            )
        self._announced = speech_id is not None or self._attending(moment)
        if self._announced:
            self._emit(
                "speech.started",
                {"audioAt": round(moment * 1000), "overAssistant": speech_id is not None},
            )

    def _speech_ended(self, start: int, end: int) -> None:
        start_time, end_time = self.sample_time(start), self.sample_time(end)
        if self._announced:
            self._emit(
                "speech.ended",
                {
                    "audioStartAt": round(start_time * 1000),
                    "audioEndAt": round(end_time * 1000),
                    "voiced": True,
                },
            )
            self._announced = False
        opened = self._push_to_talk
        if opened is not None:
            if opened.mode == TAP_MODE and opened.started_speaking and start >= opened.start_sample:
                self._close_tap(opened, end, reason="speechEnded", start=start)
            return
        if start_time <= self._awaiting_request_until:
            source = FOLLOW_UP_SOURCE
        elif self.wake_listening:
            source = WAKE_SOURCE
        else:
            return
        self.jobs.put(
            TranscriptionJob(
                source,
                self._slice(start, end),
                start_time,
                end_time,
                evidence=self._evidence_between(start, end),
            )
        )

    def open_push_to_talk(self, request: PushToTalkRequest) -> None:
        if request.mode not in PUSH_TO_TALK_MODES:
            raise PushToTalkError(f"mode must be one of {list(PUSH_TO_TALK_MODES)}")
        with self._lock:
            if self._push_to_talk is not None:
                raise PushToTalkError(
                    f"push-to-talk {self._push_to_talk.utterance_id} is already open"
                )
            self._push_to_talk = _PushToTalk(
                request.utterance_id,
                self._received_samples,
                request.terms,
                request.mode,
                self._clock(),
                request.timeout_seconds,
                request.end_of_speech_ms,
                request.continuation,
            )
        self._preload_large()

    def _job_for(self, opened: _PushToTalk, end: int, start: int | None = None) -> TranscriptionJob:
        first = opened.start_sample if start is None else max(opened.start_sample, start)
        return TranscriptionJob(
            PUSH_TO_TALK_SOURCE,
            self._slice(first, end),
            self.sample_time(first),
            self.sample_time(end),
            utterance_id=opened.utterance_id,
            utterance_terms=opened.terms,
            continuation=opened.continuation,
            evidence=self._evidence_between(first, end),
        )

    def _queue_push_to_talk(self, job: TranscriptionJob, opened: _PushToTalk) -> None:
        if has_enough_voice(
            opened.voiced_frames, opened.longest_voiced_run, self._segmenter_settings
        ):
            self.jobs.put(job)
        else:
            self._drop(job, "", LITTLE_VOICE)

    def _open_speech_of_the_tap(self, opened: _PushToTalk) -> int | None:
        speech_start = self._segmenter.speech_start_sample
        if opened.mode != TAP_MODE or not opened.started_speaking or speech_start is None:
            return None
        settings = self._segmenter_settings
        padding = round(settings.padding_ms * settings.sample_rate / 1000)
        return self._segmenter_base + max(0, speech_start - padding)

    def close_push_to_talk(self) -> str:
        with self._lock:
            opened = self._push_to_talk
            if opened is None:
                raise PushToTalkError("no push-to-talk is open")
            self._push_to_talk = None
            speech_start = self._open_speech_of_the_tap(opened)
            job = self._job_for(opened, self._received_samples, speech_start)
            if speech_start is not None:
                self.reset_stream()
        self._queue_push_to_talk(job, opened)
        return opened.utterance_id

    def _close_tap(
        self, opened: _PushToTalk, end: int, *, reason: str, start: int | None = None
    ) -> None:
        self._push_to_talk = None
        self._emit("ptt.closed", {"id": opened.utterance_id, "reason": reason})
        self._queue_push_to_talk(self._job_for(opened, end, start), opened)

    def expire_push_to_talk(self) -> None:
        with self._lock:
            opened = self._push_to_talk
            if opened is None or opened.mode != TAP_MODE:
                return
            waited = self._clock() - opened.opened_at
            if not opened.started_speaking and waited > opened.timeout_seconds:
                self._push_to_talk = None
                self._emit("ptt.closed", {"id": opened.utterance_id, "reason": "timeout"})
            elif opened.started_speaking and waited > TAP_MAXIMUM_SECONDS:
                self._close_tap(opened, self._received_samples, reason="maximumLength")

    def cancel_push_to_talk(self) -> str | None:
        with self._lock:
            opened, self._push_to_talk = self._push_to_talk, None
        return opened.utterance_id if opened else None

    def process_pending(self) -> None:
        while True:
            try:
                job = self.jobs.get_nowait()
            except queue.Empty:
                return
            self.run(job)

    def run(self, job: TranscriptionJob) -> None:
        try:
            if job.source == WAKE_SOURCE:
                self._run_wake(job)
            else:
                self._run_spoken_request(job)
        except Exception as error:
            self._emit(
                "error",
                {"code": "transcription.failed", "message": str(error), "source": job.source},
            )

    def _transcribe_request(self, job: TranscriptionJob) -> Transcript:
        settings = self._settings
        return self._large.transcribe(
            job.pcm, prompt=settings.request_prompt(job.utterance_terms), language=settings.language
        )

    def _emit_wake(
        self, job: TranscriptionJob, match: WakeMatch, text: str, *, request_follows: bool
    ) -> float | None:
        awaiting_until = (
            None if request_follows else job.end_time + self._settings.follow_up_seconds
        )
        self._emit(
            "wake",
            {
                "phrase": match.phrase,
                "text": text,
                "heard": match.heard,
                "confidence": match.confidence,
                "source": job.source,
                "audioStartAt": round(job.start_time * 1000),
                "audioEndAt": round(job.end_time * 1000),
                "overAssistant": self._timeline.overlaps(job.start_time, job.end_time),
                "utteranceId": job.utterance_id if request_follows else None,
                "awaitingRequestUntil": round(awaiting_until * 1000) if awaiting_until else None,
            },
        )
        if awaiting_until is not None:
            with self._lock:
                self._awaiting_request_until = awaiting_until
            self._preload_large()
        return awaiting_until

    def _drop(self, job: TranscriptionJob, text: str, reason: str) -> None:
        self._emit(
            "utterance.dropped",
            {
                "id": job.utterance_id,
                "source": job.source,
                "reason": reason,
                "rawText": text,
                "evidence": job.evidence.describe(),
            },
        )

    def _run_wake(self, job: TranscriptionJob) -> None:
        settings = self._settings
        transcript = self._small.transcribe(
            job.pcm, prompt=settings.wake_prompt, language=settings.language
        )
        match = settings.matcher.find(transcript.text)
        heard_text = transcript.text
        lone_phrase_text = None
        if match is None and may_be_a_lone_phrase(job.pcm, transcript.text):
            lone_phrase_text = self._small.transcribe(
                job.pcm, prompt=settings.lone_phrase_prompt, language=settings.language
            ).text
            lone = settings.matcher.find(lone_phrase_text)
            if lone is not None and not lone.before and not lone.remainder:
                match, heard_text = lone, lone_phrase_text
        self._heard(
            HeardSpeech(
                HEARD_NO_WAKE_PHRASE if match is None else HEARD_WOKE,
                job.start_time,
                job.end_time,
                transcript.text,
                lone_phrase_text,
            )
        )
        if match is None:
            return
        heard_request = request_from(match.remainder_text, settings.matcher)
        if heard_request.dropped:
            self._emit_wake(job, match, heard_text, request_follows=False)
            return
        self._emit_wake(job, match, heard_text, request_follows=True)
        screened = self._heard_request(job)
        if screened is None:
            return
        text = screened.text
        request = request_from(text, settings.matcher)
        if request.wake is None:
            request = heard_request
        if request.dropped:
            self._drop(job, text, request.dropped)
            return
        if phantom := screen_phantom(request.text, text, job.voiced_frames):
            self._drop(job, text, phantom)
            return
        if faint := screen_faint(text, job.evidence):
            self._drop(job, text, faint)
            return
        self._deliver(job, request.text, screened.stripped_characters)

    def _run_spoken_request(self, job: TranscriptionJob) -> None:
        screened = self._heard_request(job)
        if screened is None:
            return
        text = screened.text
        request = request_from(
            text, self._settings.matcher, strip_name_alone=False, continuation=job.continuation
        )
        if request.dropped:
            if request.wake is not None:
                self._emit_wake(job, request.wake, text, request_follows=False)
            if job.source == PUSH_TO_TALK_SOURCE or request.wake is not None:
                self._drop(job, text, request.dropped)
            return
        if phantom := screen_phantom(request.text, text, job.voiced_frames):
            self._drop(job, text, phantom)
            return
        if faint := screen_faint(text, job.evidence):
            self._drop(job, text, faint)
            return
        if job.source == FOLLOW_UP_SOURCE:
            with self._lock:
                self._awaiting_request_until = 0.0
        self._deliver(job, request.text, screened.stripped_characters)

    def _heard_request(self, job: TranscriptionJob) -> CreditScreen | None:
        heard = self._transcribe_request(job).text
        screened = strip_subtitle_credit(heard)
        if screened.credit_only:
            self._drop(job, heard, SUBTITLE_CREDIT)
            return None
        if rejected := screen_transcript(screened.text):
            self._drop(job, screened.text, rejected)
            return None
        return screened

    def _deliver(self, job: TranscriptionJob, text: str, stripped_tail_characters: int) -> None:
        corrected = correct_terms(text, self._settings.correction_terms(job.utterance_terms))
        self._emit(
            "utterance",
            {
                "id": job.utterance_id,
                "text": corrected.text,
                "rawText": text,
                "corrections": [
                    {"heard": correction.heard, "term": correction.term, "rule": correction.rule}
                    for correction in corrected.corrections
                ],
                "source": job.source,
                "audioStartAt": round(job.start_time * 1000),
                "audioEndAt": round(job.end_time * 1000),
                "overlappedOwnSpeech": self._timeline.overlaps(job.start_time, job.end_time),
                "model": self._large.name,
                "strippedTailCharacters": stripped_tail_characters,
                "evidence": job.evidence.describe(),
            },
        )
