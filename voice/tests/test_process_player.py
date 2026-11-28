from assistant_voice.process.player import stream_header


def test_default_rate_streams_stay_raw_for_any_helper():
    assert stream_header("reply-1", 16000) == b""


def test_24_khz_streams_declare_the_rate_and_the_speech():
    assert stream_header("reply-1", 24000) == b"CCPCM/1 rate=24000 speech=reply-1\n"


def test_a_speech_id_the_helper_would_refuse_is_left_out_of_the_header():
    assert stream_header("fala com espaço", 24000) == b"CCPCM/1 rate=24000\n"
