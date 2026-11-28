from assistant_voice.process.player import stream_header


def test_every_stream_names_its_rate_and_speech_so_the_helper_can_time_it():
    assert stream_header("reply-1", 16000) == b"CCPCM/1 rate=16000 speech=reply-1\n"
    assert stream_header("reply-1", 24000) == b"CCPCM/1 rate=24000 speech=reply-1\n"


def test_a_helper_without_the_header_gets_raw_pcm():
    assert stream_header("reply-1", 16000, header=False) == b""


def test_a_speech_id_the_helper_would_refuse_is_left_out_of_the_header():
    assert stream_header("fala com espaço", 24000) == b"CCPCM/1 rate=24000\n"
