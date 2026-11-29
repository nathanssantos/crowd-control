import ssl
import urllib.error

import pytest

from assistant_voice import setup
from assistant_voice.models import KOKORO_VOICES


def test_a_tls_interception_stops_the_install_and_leaves_no_file(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))

    def intercepted(*_args, **_kwargs):
        raise urllib.error.URLError(ssl.SSLCertVerificationError("self-signed certificate in certificate chain"))

    monkeypatch.setattr(setup.urllib.request, "urlopen", intercepted)
    with pytest.raises(setup.TlsInterceptedError):
        setup.install_voice("bm_george")
    assert not KOKORO_VOICES["bm_george"].path.exists()


def test_a_file_that_does_not_match_its_checksum_is_removed(tmp_path, monkeypatch):
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))

    def wrong_bytes(model):
        model.path.parent.mkdir(parents=True, exist_ok=True)
        model.path.write_bytes(b"not a voice")
        return 0.1

    monkeypatch.setattr(setup, "_download", wrong_bytes)
    with pytest.raises(RuntimeError):
        setup.install_voice("bm_george")
    assert not KOKORO_VOICES["bm_george"].path.exists()


def test_a_voice_already_on_disk_is_checked_and_not_downloaded_again(tmp_path, monkeypatch):
    content = KOKORO_VOICES["pm_alex"].path.read_bytes()
    monkeypatch.setenv("ASSISTANT_VOICE_MODELS", str(tmp_path))
    KOKORO_VOICES["pm_alex"].path.parent.mkdir(parents=True)
    KOKORO_VOICES["pm_alex"].path.write_bytes(content)
    monkeypatch.setattr(setup, "_download", lambda model: pytest.fail("downloaded again"))
    assert setup.install_voice("pm_alex")["downloaded"] is False
