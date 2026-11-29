from types import SimpleNamespace

import pytest

from assistant_voice.process.main import VoiceProcess, voice_install_failure
from assistant_voice.process.messages import Command, CommandError
from assistant_voice.process.settings import VoiceSettings
from assistant_voice.setup import ChecksumMismatchError, DownloadError, TlsInterceptedError


def _process():
    spoken = []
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
