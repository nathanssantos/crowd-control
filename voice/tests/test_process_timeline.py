from assistant_voice.process.timeline import PlaybackTimeline


def test_sentences_of_one_speech_extend_one_interval():
    timeline = PlaybackTimeline()
    timeline.extend("a", now=10.0, seconds=2.0)
    timeline.extend("a", now=10.5, seconds=3.0)
    assert [(i.start, i.end) for i in timeline.intervals] == [(10.0, 15.0)]


def test_a_new_speech_queues_after_the_one_still_playing():
    timeline = PlaybackTimeline()
    timeline.extend("a", now=10.0, seconds=2.0)
    timeline.extend("b", now=11.0, seconds=1.0)
    assert [(i.speech_id, i.start, i.end) for i in timeline.intervals] == [
        ("a", 10.0, 12.0),
        ("b", 12.0, 13.0),
    ]


def test_stop_cuts_what_was_still_to_play():
    timeline = PlaybackTimeline()
    timeline.extend("a", now=10.0, seconds=5.0)
    timeline.stop(now=11.0)
    assert timeline.speech_at(12.0) is None
    assert timeline.speech_at(10.5) == "a"


def test_the_echo_tail_counts_as_speaking():
    timeline = PlaybackTimeline()
    timeline.extend("a", now=10.0, seconds=1.0)
    assert timeline.speech_at(11.2) == "a"
    assert timeline.speech_at(11.5) is None
    assert timeline.overlaps(11.1, 12.0)
    assert not timeline.overlaps(11.4, 12.0)


def test_the_helper_timing_corrects_the_estimated_interval():
    timeline = PlaybackTimeline()
    timeline.extend("a", now=10.0, seconds=2.0)
    assert timeline.correct("a", start=10.2, end=12.4)
    assert timeline.speech_at(12.6) == "a"
    assert timeline.speech_at(10.1) is None
    assert not timeline.correct("missing", start=1.0, end=2.0)
