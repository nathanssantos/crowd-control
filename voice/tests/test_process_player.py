import socket
import threading
from pathlib import Path

import numpy as np
import pytest

from assistant_voice.audio import Pcm
from assistant_voice.process.player import (
    SpeechPlayer,
    SpeechPlayerParts,
    SpeechRequest,
    stream_header,
)
from assistant_voice.process.settings import VoiceSettings, configure
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.speech import SpokenSentence


def test_every_stream_names_its_rate_and_speech_so_the_helper_can_time_it():
    assert stream_header("reply-1", 16000) == b"CCPCM/1 rate=16000 speech=reply-1\n"
    assert stream_header("reply-1", 24000) == b"CCPCM/1 rate=24000 speech=reply-1\n"


def test_a_helper_without_the_header_gets_raw_pcm():
    assert stream_header("reply-1", 16000, header=False) == b""


def test_a_speech_id_the_helper_would_refuse_is_left_out_of_the_header():
    assert stream_header("fala com espaço", 24000) == b"CCPCM/1 rate=24000\n"


class _RecordingSpeaker:
    def __init__(self, between_sentences):
        self.speeds = []
        self._between_sentences = between_sentences

    def speak(self, text, *, voice, wording, speed):
        for index, sentence in enumerate(("First one.", "Second one.")):
            if index:
                self._between_sentences()
            self.speeds.append(speed())
            yield SpokenSentence(sentence, sentence, Pcm(np.zeros(2400, dtype=np.int16), 24000))


class _ReadyKokoro:
    def __init__(self, speaker):
        self._speaker = speaker

    def speaker(self, _timeout):
        return self._speaker


def _drain(server):
    connection, _ = server.accept()
    with connection:
        while connection.recv(65536):
            pass


def _play(tmp_path, monkeypatch, request_rate, *, voice="pm_alex"):
    monkeypatch.chdir(tmp_path)
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind("playback.sock")
    server.listen(1)
    threading.Thread(target=_drain, args=(server,), daemon=True).start()
    settings = [VoiceSettings(name="Vega")]
    speaker = _RecordingSpeaker(lambda: settings.append(configure(settings[-1], {"rate": 0.8})))
    finished = threading.Event()

    def emit(name, data):
        if name == "speak.finished":
            finished.set()

    player = SpeechPlayer(
        SpeechPlayerParts(
            playback_path=Path("playback.sock"),
            kokoro=_ReadyKokoro(speaker),
            timeline=PlaybackTimeline(),
            emit=emit,
            settings=lambda: settings[-1],
        )
    )
    player.speak(SpeechRequest("reply-1", "First one. Second one.", voice, request_rate))
    assert finished.wait(5)
    player.close()
    server.close()
    return speaker.speeds


def test_a_rate_set_by_configure_applies_from_the_next_sentence(tmp_path, monkeypatch):
    assert _play(tmp_path, monkeypatch, None) == [1.0, 0.8]


def test_a_rate_on_the_speech_overrides_the_configured_one(tmp_path, monkeypatch):
    assert _play(tmp_path, monkeypatch, 0.9) == [0.9, 0.9]


def test_a_preview_in_another_voice_speaks_at_that_voice_pace_times_the_rate(tmp_path, monkeypatch):
    assert _play(tmp_path, monkeypatch, None, voice="bm_lewis") == [
        pytest.approx(0.92),
        pytest.approx(0.736),
    ]


def test_the_slowest_rate_on_the_slowest_voice_reaches_the_engine(tmp_path, monkeypatch):
    assert _play(tmp_path, monkeypatch, 0.7, voice="bm_lewis") == [
        pytest.approx(0.644),
        pytest.approx(0.644),
    ]
