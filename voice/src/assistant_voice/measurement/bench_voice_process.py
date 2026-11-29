import argparse
import re
import statistics
import subprocess
import time

import psutil

from assistant_voice.measurement.process_stats import save_result
from assistant_voice.measurement.voice_harness import (
    VoiceRig,
    object_field,
    seconds_to_ns,
    spoken_file,
    uptime_ns,
)

REPETITIONS = 3
IDLE_SECONDS = 30
FOOTPRINT = re.compile(r"Footprint:\s+(\d+)\s+B")


def footprint_mb(pid: int) -> float:
    report = subprocess.run(
        ["/usr/bin/footprint", "-p", str(pid), "-f", "bytes"],
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    found = FOOTPRINT.search(report)
    return round(int(found.group(1)) / 1e6, 1) if found else 0.0


def summary(values: list[float]) -> dict[str, float]:
    return {
        "median": round(statistics.median(values), 3),
        "min": round(min(values), 3),
        "max": round(max(values), 3),
    }


def measure_request(rig: VoiceRig, name: str, large_loaded: bool) -> dict[str, float]:
    client = rig.voice_client()
    if large_loaded:
        client.request("model.load", {"model": "whisperLarge"})
        client.wait_event(
            "model.state",
            60,
            where=lambda data: data["model"] == "whisperLarge" and data["state"] == "ready",
        )
    else:
        client.request("model.unload", {"model": "whisperLarge"})
    spoken = spoken_file(
        rig.audio_dir,
        f"request-{large_loaded}-{uptime_ns()}",
        [1.0, f"Ei, {name}, abre o loop da loja.", 2.0],
    )
    marker = uptime_ns()
    _, started = rig.play_as_microphone(spoken)
    speech_end = started + seconds_to_ns(spoken.segments[0][1])
    wake = client.wait_event("wake", 60, after=marker)
    utterance = client.wait_event("utterance", 60, after=marker)
    return {
        "wake": (wake.uptime_ns - speech_end) / 1e9,
        "utterance": (utterance.uptime_ns - speech_end) / 1e9,
    }


def measure_push_to_talk(rig: VoiceRig, large_loaded: bool) -> float:
    client = rig.voice_client()
    client.request("model.load" if large_loaded else "model.unload", {"model": "whisperLarge"})
    if large_loaded:
        client.wait_event(
            "model.state",
            60,
            where=lambda data: data["model"] == "whisperLarge" and data["state"] == "ready",
        )
    spoken = spoken_file(
        rig.audio_dir, f"ptt-{uptime_ns()}", [0.5, "Pausa o loop do crowd control.", 1.0]
    )
    marker = uptime_ns()
    client.request("ptt.open", {"id": f"ptt-{marker}"})
    rig.play_as_microphone(spoken)
    client.wait_event("speech.ended", 30, after=marker)
    closed = uptime_ns()
    utterance_id = object_field(client.request("ptt.close"), "result")["id"]
    utterance = client.wait_event(
        "utterance", 60, after=closed, where=lambda data: data["id"] == utterance_id
    )
    return (utterance.uptime_ns - closed) / 1e9


def measure_speak(rig: VoiceRig) -> dict[str, float]:
    client = rig.voice_client()
    control, _ = rig.play_as_microphone(spoken_file(rig.audio_dir, f"silent-{uptime_ns()}", [0.5]))
    marker = uptime_ns()
    speech_id = f"m{marker}"
    client.request(
        "speak", {"id": speech_id, "text": "O build do web-port passou. Quer que eu avise o time?"}
    )
    started = client.wait_event(
        "speak.started", 30, after=marker, where=lambda data: data["id"] == speech_id
    )
    played = control.wait_event("play.started", 30, after=marker)
    control.wait_event("play.finished", 30, after=marker)
    return {
        "to_written": (started.uptime_ns - marker) / 1e9,
        "to_play_started": (played.uptime_ns - marker) / 1e9,
    }


def measure_overlap(rig: VoiceRig, name: str) -> float:
    client = rig.voice_client()
    spoken = spoken_file(rig.audio_dir, f"over-{uptime_ns()}", [1.0, f"Ei, {name}, para.", 1.5])
    marker = uptime_ns()
    speech_id = f"o{marker}"
    client.request(
        "speak", {"id": speech_id, "text": "O loop da loja está parado esperando por você. " * 3}
    )
    client.wait_event("speak.started", 30, after=marker)
    _, started = rig.play_as_microphone(spoken)
    signal = client.wait_event("speech.overAssistant", 15, after=marker)
    client.request("speak.stop")
    client.wait_event(
        "speak.finished", 30, after=marker, where=lambda data: data["id"] == speech_id
    )
    return (signal.uptime_ns - (started + seconds_to_ns(spoken.segments[0][0]))) / 1e9


def measure_idle(rig: VoiceRig) -> dict[str, object]:
    client = rig.voice_client()
    client.request("model.unload", {"model": "whisperLarge"})
    rig.play_as_microphone(spoken_file(rig.audio_dir, "idle", [float(IDLE_SECONDS + 5)]))
    voice = psutil.Process(rig.voice_pid())
    time.sleep(2)
    members = [voice, *voice.children(recursive=True)]
    before = {member.pid: sum(member.cpu_times()[:2]) for member in members}
    time.sleep(IDLE_SECONDS)
    cpu = {member.pid: sum(member.cpu_times()[:2]) - before[member.pid] for member in members}
    return {
        "seconds": IDLE_SECONDS,
        "cpu_share_of_one_core": round(sum(cpu.values()) / IDLE_SECONDS, 4),
        "processes": [
            {
                "name": member.name(),
                "cpu_share_of_one_core": round(cpu[member.pid] / IDLE_SECONDS, 4),
                "footprint_mb": footprint_mb(member.pid),
                "resident_mb": round(member.memory_info().rss / 1e6, 1),
            }
            for member in members
        ],
        "models": object_field(client.request("voice.hello"), "result")["models"],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", required=True)
    arguments = parser.parse_args()
    rig = VoiceRig()
    try:
        started = time.monotonic()
        client = rig.start_voice()
        ready_seconds = time.monotonic() - started
        client.request("configure", {"name": arguments.name})
        client.request("wake.set", {"enabled": True})
        idle = measure_idle(rig)
        loaded = [measure_request(rig, arguments.name, True) for _ in range(REPETITIONS)]
        unloaded = [measure_request(rig, arguments.name, False) for _ in range(REPETITIONS)]
        ptt_loaded = [measure_push_to_talk(rig, True) for _ in range(REPETITIONS)]
        ptt_unloaded = [measure_push_to_talk(rig, False) for _ in range(REPETITIONS)]
        speak = [measure_speak(rig) for _ in range(REPETITIONS + 2)]
        overlap = [measure_overlap(rig, arguments.name) for _ in range(REPETITIONS)]
        result = {
            "start_until_ready_seconds": round(ready_seconds, 2),
            "speech_end_to_wake_seconds": summary([run["wake"] for run in loaded + unloaded]),
            "speech_end_to_utterance_large_loaded": summary([run["utterance"] for run in loaded]),
            "speech_end_to_utterance_large_unloaded": summary(
                [run["utterance"] for run in unloaded]
            ),
            "push_to_talk_close_to_utterance_large_loaded": summary(ptt_loaded),
            "push_to_talk_close_to_utterance_large_unloaded": summary(ptt_unloaded),
            "speak_to_first_audio_written": summary([run["to_written"] for run in speak]),
            "speak_to_helper_play_started": summary([run["to_play_started"] for run in speak]),
            "speech_start_to_over_assistant_signal": summary(overlap),
            "idle_large_unloaded": idle,
        }
    finally:
        rig.close()
    print(save_result("voice-process", result))


if __name__ == "__main__":
    main()
