from assistant_voice.vad import SegmenterSettings, UtteranceSegmenter

SETTINGS = SegmenterSettings(
    start_threshold=0.5,
    end_threshold=0.3,
    minimum_silence_ms=96,
    minimum_speech_ms=96,
    minimum_voiced_frames=1,
    minimum_voiced_run_frames=1,
    padding_ms=0,
    frame_samples=16,
    sample_rate=1000,
)


def feed(probabilities):
    segmenter = UtteranceSegmenter(SETTINGS)
    found = [utterance for p in probabilities if (utterance := segmenter.push(p)) is not None]
    if (last := segmenter.flush()) is not None:
        found.append(last)
    return found


def test_speech_starts_at_the_start_threshold_and_ends_after_the_minimum_silence():
    utterances = feed([0.1] + [0.9] * 6 + [0.1] * 6)
    assert [(u.start_sample, u.end_sample, u.decided_at_sample) for u in utterances] == [
        (16, 112, 208)
    ]


def test_probability_between_thresholds_keeps_the_utterance_open():
    utterances = feed([0.9, 0.9, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.9] + [0.0] * 6)
    assert len(utterances) == 1
    assert utterances[0].end_sample == 9 * 16


def test_probability_between_thresholds_does_not_start_an_utterance():
    assert feed([0.4] * 20) == []


def test_blip_shorter_than_the_minimum_speech_is_dropped():
    assert feed([0.9] + [0.0] * 10) == []


def test_speech_still_open_at_the_end_is_flushed():
    utterances = feed([0.0, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9])
    assert [(u.start_sample, u.decided_at_sample) for u in utterances] == [(16, 112)]


def test_padding_widens_the_utterance_without_crossing_the_stream_edges():
    segmenter = UtteranceSegmenter(SegmenterSettings(**{**SETTINGS.__dict__, "padding_ms": 32}))
    found = [u for p in [0.9] * 8 + [0.0] * 6 if (u := segmenter.push(p)) is not None]
    assert (found[0].start_sample, found[0].end_sample) == (0, 8 * 16 + 32)


def test_an_utterance_with_too_few_voiced_frames_is_not_speech():
    gated = UtteranceSegmenter(
        SegmenterSettings(**{**SETTINGS.__dict__, "minimum_voiced_frames": 6})
    )
    found = [
        u
        for p in [0.9, 0.4, 0.4, 0.9, 0.4, 0.4, 0.4] + [0.0] * 6
        if (u := gated.push(p)) is not None
    ]
    assert found == []


def test_an_utterance_without_a_long_enough_voiced_run_is_not_speech():
    settings = SegmenterSettings(
        **{**SETTINGS.__dict__, "minimum_voiced_frames": 1, "minimum_voiced_run_frames": 4}
    )
    clicks = UtteranceSegmenter(settings)
    assert [u for p in [0.9, 0.4] * 6 + [0.0] * 6 if (u := clicks.push(p)) is not None] == []
    speech = UtteranceSegmenter(settings)
    found = [u for p in [0.9] * 4 + [0.4] * 4 + [0.0] * 6 if (u := speech.push(p)) is not None]
    assert [(u.voiced_frames, u.longest_voiced_run) for u in found] == [(4, 4)]


def test_the_default_gate_needs_six_voiced_frames_and_a_run_of_four():
    defaults = SegmenterSettings()
    assert (defaults.minimum_voiced_frames, defaults.minimum_voiced_run_frames) == (6, 4)


def test_a_longer_silence_given_per_frame_keeps_the_utterance_open_through_a_pause():
    segmenter = UtteranceSegmenter(SETTINGS)
    probabilities = [0.9] * 6 + [0.0] * 8 + [0.9] * 6 + [0.0] * 20
    found = [
        u for p in probabilities if (u := segmenter.push(p, minimum_silence_ms=320)) is not None
    ]
    assert [(u.start_sample, u.end_sample) for u in found] == [(0, 20 * 16)]
    quick = UtteranceSegmenter(SETTINGS)
    pushed = [quick.push(p) for p in probabilities]
    assert len([u for u in pushed if u is not None]) == 2
