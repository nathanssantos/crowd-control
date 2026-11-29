import ssl
import urllib.error

import pytest

from assistant_voice import setup
from assistant_voice.models import KOKORO_VOICES


def test_a_tls_interception_stops_the_install_and_leaves_no_file(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))

    def intercepted(*_args, **_kwargs):
        raise urllib.error.URLError(
            ssl.SSLCertVerificationError("self-signed certificate in certificate chain")
        )

    monkeypatch.setattr(setup.urllib.request, "urlopen", intercepted)
    with pytest.raises(setup.TlsInterceptedError) as raised:
        setup.install_voice("bm_george")
    assert raised.value.reason == "tls"
    assert not KOKORO_VOICES["bm_george"].path.exists()


def test_a_file_that_does_not_match_its_checksum_is_removed(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))

    def wrong_bytes(model):
        model.path.parent.mkdir(parents=True, exist_ok=True)
        model.path.write_bytes(b"not a voice")
        return 0.1

    monkeypatch.setattr(setup, "_download", wrong_bytes)
    with pytest.raises(setup.DownloadError) as raised:
        setup.install_voice("bm_george")
    assert raised.value.reason == "checksum"
    assert not KOKORO_VOICES["bm_george"].path.exists()


def test_a_voice_already_on_disk_is_checked_and_not_downloaded_again(tmp_path, monkeypatch):
    content = KOKORO_VOICES["pm_alex"].path.read_bytes()
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))
    KOKORO_VOICES["pm_alex"].path.parent.mkdir(parents=True)
    KOKORO_VOICES["pm_alex"].path.write_bytes(content)
    monkeypatch.setattr(setup, "_download", lambda model: pytest.fail("downloaded again"))
    assert setup.install_voice("pm_alex")["downloaded"] is False


def test_a_connection_that_fails_without_a_certificate_problem_is_a_network_failure(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))

    def refused(*_args, **_kwargs):
        raise urllib.error.URLError(ConnectionRefusedError(61, "Connection refused"))

    monkeypatch.setattr(setup.urllib.request, "urlopen", refused)
    with pytest.raises(setup.DownloadError) as raised:
        setup.install_voice("bm_george")
    assert raised.value.reason == "network"
    assert not KOKORO_VOICES["bm_george"].path.exists()


def test_a_connection_cut_in_the_middle_is_a_network_failure(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))

    class CutResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_exc):
            return False

        def read(self, *_args):
            raise TimeoutError("timed out")

    monkeypatch.setattr(setup.urllib.request, "urlopen", lambda *_args, **_kwargs: CutResponse())
    with pytest.raises(setup.DownloadError) as raised:
        setup.install_voice("bm_george")
    assert raised.value.reason == "network"
    assert not KOKORO_VOICES["bm_george"].path.with_suffix(".pt.part").exists()


def test_setup_installs_every_offered_voice_by_default():
    voice_files = [
        model.path.name for model in setup.SETUP_MODEL_FILES if model.path.parent.name == "voices"
    ]
    assert voice_files == [
        "pm_alex.pt",
        "pm_santa.pt",
        "pf_dora.pt",
        "bm_daniel.pt",
        "bm_george.pt",
        "bm_lewis.pt",
    ]


def test_the_voice_flag_says_it_is_a_developer_tool_for_any_engine_voice(monkeypatch, capsys):
    monkeypatch.setattr(setup.sys, "argv", ["setup", "--help"])
    setup.main()
    assert "developer tool" in capsys.readouterr().out
