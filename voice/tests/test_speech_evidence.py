import numpy as np
import pytest

from assistant_voice.speech_evidence import (
    FLOOR_FRAMES,
    FrameMeasure,
    SpeechEvidence,
    decibels,
    evidence_between,
    frame_level,
)
from assistant_voice.vad import VAD_FRAME_SAMPLES

VOICED = 0.9
QUIET = 0.1
THRESHOLD = 0.5
FAN_LEVEL = 0.01
SPEECH_LEVEL = 0.1


def frames(*runs: tuple[int, float, float]) -> list[FrameMeasure]:
    measured: list[FrameMeasure] = []
    for count, probability, level in runs:
        for _ in range(count):
            measured.append(FrameMeasure(len(measured) * VAD_FRAME_SAMPLES, probability, level))
    return measured


def test_a_steady_fan_before_the_speech_becomes_the_floor_and_the_ratio_is_speech_over_fan():
    stream = frames((50, QUIET, FAN_LEVEL), (20, VOICED, SPEECH_LEVEL), (10, QUIET, FAN_LEVEL))
    evidence = evidence_between(
        stream, 50 * VAD_FRAME_SAMPLES, 80 * VAD_FRAME_SAMPLES, voiced_threshold=THRESHOLD
    )
    assert evidence.voiced_frames == 20
    assert evidence.speech_probability == pytest.approx(VOICED)
    assert evidence.level_db == pytest.approx(-20.0)
    assert evidence.floor_db == pytest.approx(-40.0)
    assert evidence.snr_db == pytest.approx(20.0)


def test_only_the_quiet_frames_of_the_last_three_seconds_set_the_floor():
    old_loud_room = (200, QUIET, 0.05)
    recent_fan = (FLOOR_FRAMES - 5, QUIET, FAN_LEVEL)
    a_voiced_blip_before = (5, VOICED, 0.2)
    stream = frames(old_loud_room, recent_fan, a_voiced_blip_before, (20, VOICED, SPEECH_LEVEL))
    start = (200 + FLOOR_FRAMES) * VAD_FRAME_SAMPLES
    evidence = evidence_between(
        stream, start, start + 20 * VAD_FRAME_SAMPLES, voiced_threshold=THRESHOLD
    )
    assert evidence.floor_db == pytest.approx(-40.0)
    assert evidence.voiced_frames == 20


def test_speech_at_the_very_start_of_the_stream_has_no_floor_and_no_ratio():
    evidence = evidence_between(
        frames((20, VOICED, SPEECH_LEVEL)), 0, 20 * VAD_FRAME_SAMPLES, voiced_threshold=THRESHOLD
    )
    assert evidence.floor_db is None
    assert evidence.snr_db is None
    assert evidence.describe()["snrDb"] is None


def test_a_stretch_without_a_voiced_frame_has_no_evidence():
    assert (
        evidence_between(
            frames((30, QUIET, FAN_LEVEL)), 0, 30 * VAD_FRAME_SAMPLES, voiced_threshold=THRESHOLD
        )
        == SpeechEvidence()
    )


def test_the_described_evidence_is_rounded_for_the_log():
    evidence = SpeechEvidence(12, 0.55555, -42.345, -47.512)
    assert evidence.describe() == {
        "voicedFrames": 12,
        "speechProbability": 0.556,
        "levelDb": -42.3,
        "floorDb": -47.5,
        "snrDb": 5.2,
    }


def test_frame_level_is_the_root_mean_square_of_the_samples_in_full_scale():
    half_scale = np.full(VAD_FRAME_SAMPLES, 16384, dtype=np.int16)
    assert frame_level(half_scale) == pytest.approx(0.5, abs=1e-4)
    assert frame_level(np.zeros(0, dtype=np.int16)) == 0.0
    assert decibels(0.0) == pytest.approx(-120.0)
