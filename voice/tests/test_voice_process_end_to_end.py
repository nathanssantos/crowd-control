import time

import pytest

from assistant_voice.audio import write_wav
from assistant_voice.measurement.noise import ThumpShape, thumps
from assistant_voice.measurement.voice_harness import (
    SpokenFile,
    VoiceRig,
    seconds_to_ns,
    spoken_file,
    uptime_ns,
)

TEST_NAME = "Vega"
RENAMED = "Nina"
QUIET_WAIT_SECONDS = 4.0
CONVERSATION_TAIL_SECONDS = 2.0


@pytest.fixture(scope="module")
def rig():
    voice_rig = VoiceRig()
    try:
        client = voice_rig.start_voice()
        reply = client.request(
            "configure", {"name": TEST_NAME, "glossary": ["loja", "crowd control"]}
        )
        assert reply["ok"], reply
        assert client.request("wake.set", {"enabled": True})["ok"]
        yield voice_rig
    finally:
        voice_rig.close()


def voice_client(rig: VoiceRig):
    assert rig.voice is not None
    assert rig.voice.client is not None
    return rig.voice.client


def test_phrase_and_request_in_one_breath_give_one_wake_and_one_utterance(rig):
    client = voice_client(rig)
    spoken = spoken_file(
        rig.audio_dir, "wake", [1.0, f"Ei, {TEST_NAME}, abre o loop da loja.", 2.0]
    )
    marker = uptime_ns()
    _, started = rig.play_as_microphone(spoken)
    utterance = client.wait_event("utterance", 60, after=marker)
    wakes = client.events("wake", after=marker)
    assert len(wakes) == 1
    assert wakes[0].message["data"]["phrase"] == f"ei {TEST_NAME}"
    data = utterance.message["data"]
    assert data["source"] == "wake"
    assert "loja" in data["text"].casefold()
    assert TEST_NAME.casefold() not in data["text"].casefold()
    assert data["overlappedOwnSpeech"] is False
    assert utterance.uptime_ns > started + seconds_to_ns(spoken.segments[0][1])


def test_speech_without_the_phrase_gives_nothing(rig):
    client = voice_client(rig)
    spoken = spoken_file(
        rig.audio_dir, "quiet", [1.0, "O build do crowd control passou de novo.", 2.0]
    )
    marker = uptime_ns()
    rig.play_as_microphone(spoken)
    time.sleep(spoken.segments[-1][1] + QUIET_WAIT_SECONDS)
    for name in ("wake", "utterance", "speech.started"):
        assert client.events(name, after=marker) == []


def test_push_to_talk_gives_the_utterance_without_a_phrase(rig):
    client = voice_client(rig)
    spoken = spoken_file(
        rig.audio_dir, "ptt", [0.5, "Pausa o loop do crowd control.", CONVERSATION_TAIL_SECONDS]
    )
    marker = uptime_ns()
    opened = client.request("ptt.open", {"id": "ptt-1", "glossary": ["useEffect"]})
    assert opened["ok"], opened
    rig.play_as_microphone(spoken)
    client.wait_event("speech.ended", 30, after=marker)
    assert client.request("ptt.close")["result"]["id"] == "ptt-1"
    utterance = client.wait_event(
        "utterance", 60, after=marker, where=lambda data: data["id"] == "ptt-1"
    )
    assert utterance.message["data"]["source"] == "pushToTalk"
    assert "crowd control" in utterance.message["data"]["text"].casefold()
    assert client.events("wake", after=marker) == []


def test_speak_plays_on_the_helper_with_started_and_finished(rig):
    client = voice_client(rig)
    spoken = spoken_file(rig.audio_dir, "silent", [1.0])
    control, _ = rig.play_as_microphone(spoken)
    marker = uptime_ns()
    reply = client.request(
        "speak", {"id": "say-1", "text": "O build passou. Quer que eu avise o time?"}
    )
    assert reply["ok"], reply
    control.wait_event("play.started", 30, after=marker)
    control.wait_event("levels", 10, after=marker, where=lambda data: data.get("output", 0) > 0.01)
    control.wait_event("play.finished", 30, after=marker)
    finished = client.wait_event(
        "speak.finished", 30, after=marker, where=lambda data: data["id"] == "say-1"
    )
    assert finished.message["data"]["reason"] == "done"
    assert [e.message["data"]["index"] for e in client.events("speak.sentence", after=marker)] == [
        0,
        1,
    ]


def test_speaking_over_the_assistant_signals_at_once_and_marks_the_utterance(rig):
    client = voice_client(rig)
    spoken = spoken_file(rig.audio_dir, "overlap", [1.0, f"Ei, {TEST_NAME}, para de falar.", 2.0])
    marker = uptime_ns()
    client.request("speak", {"id": "long-1", "text": "O loop da loja está parado. " * 3})
    client.wait_event("speak.started", 30, after=marker)
    _, started = rig.play_as_microphone(spoken)
    signal = client.wait_event("speech.overAssistant", 15, after=marker)
    assert signal.message["data"]["speechId"] == "long-1"
    speech_start = started + seconds_to_ns(spoken.segments[0][0])
    assert signal.uptime_ns - speech_start < seconds_to_ns(1.0)
    utterance = client.wait_event("utterance", 60, after=marker)
    assert utterance.message["data"]["overlappedOwnSpeech"] is True
    client.request("speak.stop")


def test_rename_changes_the_phrase_at_once(rig):
    client = voice_client(rig)
    assert client.request("configure", {"name": RENAMED})["result"]["settings"]["phrases"] == [
        f"ei {RENAMED}",
        f"oi {RENAMED}",
        f"ô {RENAMED}",
    ]
    spoken = spoken_file(
        rig.audio_dir,
        "rename",
        [1.0, f"Ei, {TEST_NAME}, abre o loop da loja.", 2.0, f"Ei, {RENAMED}, pausa o loop.", 2.0],
    )
    marker = uptime_ns()
    rig.play_as_microphone(spoken)
    client.wait_event("utterance", 60, after=marker)
    time.sleep(QUIET_WAIT_SECONDS)
    wakes = client.events("wake", after=marker)
    assert [wake.message["data"]["phrase"] for wake in wakes] == [f"ei {RENAMED}"]
    client.request("configure", {"name": TEST_NAME})


def test_a_skill_said_aloud_arrives_written_as_the_skill(rig):
    client = voice_client(rig)
    assert client.request("configure", {"skills": ["workflow-loop"], "projects": ["web-port"]})[
        "ok"
    ]
    spoken = spoken_file(
        rig.audio_dir,
        "skill",
        [0.5, "Roda o workflow loop no web port.", CONVERSATION_TAIL_SECONDS],
    )
    marker = uptime_ns()
    client.request("ptt.open", {"id": "ptt-skill"})
    rig.play_as_microphone(spoken)
    client.wait_event("speech.ended", 30, after=marker)
    client.request("ptt.close")
    data = client.wait_event(
        "utterance", 60, after=marker, where=lambda d: d["id"] == "ptt-skill"
    ).message["data"]
    assert "workflow-loop" in data["text"], data
    assert isinstance(data["rawText"], str)
    assert all(correction["term"] in data["text"] for correction in data["corrections"])


def test_speech_reports_the_caption_and_what_the_voice_said(rig):
    client = voice_client(rig)
    rig.play_as_microphone(spoken_file(rig.audio_dir, "silent-2", [1.0]))
    marker = uptime_ns()
    client.request("speak", {"id": "say-2", "text": "Abre o PR #480 e faz o deploy."})
    sentence = client.wait_event(
        "speak.sentence", 30, after=marker, where=lambda d: d["id"] == "say-2"
    )
    assert sentence.message["data"]["text"] == "Abre o PR #480 e faz o deploy."
    assert (
        sentence.message["data"]["spoken"]
        == "Abre o pê erre quatrocentos e oitenta e faz o deploy."
    )
    client.wait_event("speak.finished", 30, after=marker, where=lambda d: d["id"] == "say-2")


def test_a_tap_gives_the_utterance_when_the_person_stops_speaking(rig):
    client = voice_client(rig)
    spoken = spoken_file(
        rig.audio_dir, "tap", [0.5, "Pausa o loop do crowd control.", CONVERSATION_TAIL_SECONDS]
    )
    marker = uptime_ns()
    assert client.request("ptt.open", {"id": "tap-1", "mode": "tap", "timeoutSeconds": 5})["ok"]
    rig.play_as_microphone(spoken)
    closed = client.wait_event("ptt.closed", 30, after=marker, where=lambda d: d["id"] == "tap-1")
    assert closed.message["data"]["reason"] == "speechEnded"
    utterance = client.wait_event("utterance", 60, after=marker, where=lambda d: d["id"] == "tap-1")
    assert utterance.message["data"]["source"] == "pushToTalk"
    assert client.request("ptt.close")["error"]["code"] == "ptt.notOpen"


def test_a_lone_wake_phrase_gives_a_wake_and_no_utterance(rig):
    client = voice_client(rig)
    spoken = spoken_file(rig.audio_dir, "lone", [1.0, f"Ei, {TEST_NAME}.", 2.0])
    marker = uptime_ns()
    rig.play_as_microphone(spoken)
    wake = client.wait_event("wake", 30, after=marker)
    assert wake.message["data"]["utteranceId"] is None
    assert wake.message["data"]["awaitingRequestUntil"] is not None
    time.sleep(QUIET_WAIT_SECONDS)
    assert client.events("utterance", after=marker) == []


def test_a_refused_configure_says_which_field_and_changes_nothing(rig):
    client = voice_client(rig)
    before = client.request("voice.hello")["result"]["settings"]["wakePhrases"]
    marker = uptime_ns()
    reply = client.request("configure", {"wakePhrases": [f"ei {TEST_NAME}"]})
    assert reply["error"]["code"] == "param.invalid"
    error = client.wait_event(
        "error", 5, after=marker, where=lambda d: d["code"] == "configure.refused"
    )
    assert error.message["data"]["field"] == "wakePhrases"
    assert client.request("voice.hello")["result"]["settings"]["wakePhrases"] == before


def test_keyboard_thumps_during_an_open_tap_give_no_utterance(rig):
    client = voice_client(rig)
    path = rig.audio_dir / "thumps.wav"
    write_wav(
        path,
        thumps(
            10.0,
            0.004,
            seed=2,
            keys_per_second=6.0,
            shape=ThumpShape(burst_ms=200, low=80, high=800),
        ),
    )
    marker = uptime_ns()
    client.request("ptt.open", {"id": "tap-noise", "mode": "tap", "timeoutSeconds": 11})
    rig.play_as_microphone(SpokenFile(path, ()))
    closed = client.wait_event(
        "ptt.closed", 30, after=marker, where=lambda d: d["id"] == "tap-noise"
    )
    assert closed.message["data"]["reason"] == "timeout"
    time.sleep(1.0)
    assert client.events("utterance", after=marker) == []
