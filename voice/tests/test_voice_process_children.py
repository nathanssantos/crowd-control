import os
import signal
import time

import psutil

from assistant_voice.measurement.voice_harness import VoiceRun, short_directory

CHILD_EXIT_SECONDS = 10.0


def test_a_killed_voice_process_leaves_no_whisper_server_behind():
    root = short_directory("kill")
    (root / "h").mkdir()
    voice = VoiceRun(root, root / "h")
    client = voice.start()
    deadline = time.monotonic() + 120
    while client.request("voice.hello")["result"]["models"]["whisperSmall"] != "ready":
        assert time.monotonic() < deadline
        time.sleep(0.1)
    client.request("model.load", {"model": "whisperLarge"})
    client.wait_event(
        "model.state",
        120,
        where=lambda data: data["model"] == "whisperLarge" and data["state"] == "ready",
    )
    children = client.request("voice.hello")["result"]["children"]
    pids = [child["pid"] for child in children]
    assert {child["model"] for child in children} == {"whisperSmall", "whisperLarge"}
    assert any(psutil.Process(pid).name().startswith("whisper-server") for pid in pids)
    assert voice.process is not None
    os.kill(voice.process.pid, signal.SIGKILL)
    voice.process.wait()
    deadline = time.monotonic() + CHILD_EXIT_SECONDS
    while time.monotonic() < deadline and any(
        psutil.pid_exists(pid) and psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
        for pid in pids
    ):
        time.sleep(0.1)
    alive = [
        pid
        for pid in pids
        if psutil.pid_exists(pid) and psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
    ]
    assert alive == []
