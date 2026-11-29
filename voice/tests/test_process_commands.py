from types import SimpleNamespace

import pytest

from assistant_voice.process.main import VoiceProcess, voice_install_failure
from assistant_voice.process.messages import Command, CommandError
from assistant_voice.process.settings import VoiceSettings
from assistant_voice.setup import ChecksumMismatchError, DownloadError, TlsInterceptedError


def _process():
    spoken: list[object] = []
    return SimpleNamespace(
        engine=SimpleNamespace(settings=VoiceSettings(name="Vega")),
        player=SimpleNamespace(speak=spoken.append),
        spoken=spoken,
    )


def _speak(process, **params):
    return VoiceProcess.handle(process, Command(1, "speak", {"text": "Oi.", **params}))


def test_a_speech_carries_its_own_rate_only_when_given():
    process = _process()
    _speak(process, rate=0.9)
    _speak(process)
    assert [request.rate for request in process.spoken] == [0.9, None]


@pytest.mark.parametrize("rate", [0.5, 1.4, "fast", False])
def test_a_speech_rate_out_of_range_is_refused_not_clamped(rate):
    process = _process()
    with pytest.raises(CommandError) as raised:
        _speak(process, rate=rate)
    assert (raised.value.code, raised.value.details) == ("param.invalid", {"param": "rate"})
    assert process.spoken == []


@pytest.mark.parametrize(
    ("error", "reason", "tls"),
    [
        (TlsInterceptedError("self-signed certificate"), "tls", True),
        (ChecksumMismatchError("sha256 differs"), "checksum", None),
        (DownloadError("connection refused"), "network", None),
    ],
)
def test_a_failed_install_says_why(error, reason, tls):
    failure = voice_install_failure("bm_george", error)
    assert (failure["code"], failure["voice"], failure["reason"], failure.get("tls")) == (
        "voice.installFailed",
        "bm_george",
        reason,
        tls,
    )


def test_the_slowest_rate_on_the_slowest_voice_is_accepted():
    process = _process()
    _speak(process, voice="bm_lewis", rate=0.7)
    assert [(request.voice, request.rate) for request in process.spoken] == [("bm_lewis", 0.7)]


def test_a_voice_the_product_does_not_offer_is_refused_as_unknown():
    process = _process()
    commands = (
        Command(1, "speak", {"text": "Oi.", "voice": "af_heart"}),
        Command(2, "voice.install", {"id": "af_heart"}),
    )
    for command in commands:
        with pytest.raises(CommandError) as raised:
            VoiceProcess.handle(process, command)
        assert raised.value.code == "param.invalid"
        assert "unknown voice" in str(raised.value)
    assert process.spoken == []


def test_the_voice_list_is_the_six_offered_voices_with_their_pace():
    voices = VoiceProcess.handle(_process(), Command(1, "voices.list", {}))["voices"]
    assert [(voice["id"], voice["pace"]) for voice in voices] == [
        ("pm_alex", 1.0),
        ("pm_santa", 1.0),
        ("pf_dora", 1.0),
        ("bm_daniel", 0.95),
        ("bm_george", 0.95),
        ("bm_lewis", 0.92),
    ]


def test_wake_diagnose_turns_the_diagnostics_on_and_off_and_refuses_anything_else():
    calls: list[bool] = []

    def set_wake_diagnostics(enabled: bool) -> float | None:
        calls.append(enabled)
        return 1000.5 if enabled else None

    process = SimpleNamespace(engine=SimpleNamespace(set_wake_diagnostics=set_wake_diagnostics))
    assert VoiceProcess.handle(process, Command(1, "wake.diagnose", {"enabled": True})) == {
        "enabled": True,
        "untilAt": 1000500,
    }
    assert VoiceProcess.handle(process, Command(2, "wake.diagnose", {"enabled": False})) == {
        "enabled": False,
        "untilAt": None,
    }
    with pytest.raises(CommandError):
        VoiceProcess.handle(process, Command(3, "wake.diagnose", {"enabled": "yes"}))
    assert calls == [True, False]
