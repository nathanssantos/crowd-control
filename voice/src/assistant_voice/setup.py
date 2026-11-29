import json
import os
import shutil
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from assistant_voice.checksums import digest_file, published_checksum_matches
from assistant_voice.models import (
    ENGINE_MODEL_FILES,
    KOKORO_VOICES,
    WHISPER_CPP_COMMIT,
    WHISPER_CPP_REPOSITORY,
    WHISPER_CPP_TAG,
    ModelFile,
)
from assistant_voice.paths import (
    models_dir,
    whisper_build_dir,
    whisper_server_binary,
    whisper_source_dir,
)
from assistant_voice.voices import OFFERED_VOICE_FILES

DOWNLOAD_CHUNK_BYTES = 4 * 1024 * 1024
SETUP_MODEL_FILES: tuple[ModelFile, ...] = (*ENGINE_MODEL_FILES, *OFFERED_VOICE_FILES)
VOICE_FLAG_WITH_IDS = 2
VOICE_FLAG_HELP = (
    "usage: python -m assistant_voice.setup [--voice <id> ...]\n"
    "  --voice  developer tool: fetch any voice of the engine's table,"
    " offered to the product or not"
)


class DownloadError(RuntimeError):
    reason = "network"


class TlsInterceptedError(DownloadError):
    reason = "tls"


class ChecksumMismatchError(DownloadError):
    reason = "checksum"


MANIFEST_NAME = "manifest.json"


def format_size(size_bytes: int) -> str:
    for unit, factor in (("GB", 1e9), ("MB", 1e6), ("kB", 1e3)):
        if size_bytes >= factor:
            return f"{size_bytes / factor:.2f} {unit}"
    return f"{size_bytes} B"


def _manifest_path() -> Path:
    return models_dir() / MANIFEST_NAME


def _read_manifest() -> dict[str, dict[str, object]]:
    path = _manifest_path()
    return json.loads(path.read_text()) if path.exists() else {}


def _write_manifest(manifest: dict[str, dict[str, object]]) -> None:
    _manifest_path().write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")


def _verify(model: ModelFile, path: Path) -> dict[str, object]:
    digests = digest_file(path)
    problems = []
    if digests.size_bytes != model.size_bytes:
        problems.append(f"size {digests.size_bytes} != {model.size_bytes}")
    if digests.sha256 != model.sha256:
        problems.append(f"sha256 {digests.sha256} != {model.sha256}")
    problems += [
        f"published checksum {checksum} does not match"
        for checksum in model.published_checksums
        if not published_checksum_matches(checksum, digests)
    ]
    if problems:
        raise ChecksumMismatchError(f"{model.key}: " + "; ".join(problems))
    return {
        "url": model.url,
        "size_bytes": digests.size_bytes,
        "sha256": digests.sha256,
        "published_checksums": list(model.published_checksums) or ["none published"],
    }


def _download(model: ModelFile) -> float:
    model.path.parent.mkdir(parents=True, exist_ok=True)
    partial = model.path.with_suffix(model.path.suffix + ".part")
    context = ssl.create_default_context()
    started = time.monotonic()
    try:
        with (
            urllib.request.urlopen(model.url, context=context) as response,  # noqa: S310 -- model.url is one of the fixed https sources in models.py
            partial.open("wb") as target,
        ):
            shutil.copyfileobj(response, target, DOWNLOAD_CHUNK_BYTES)
    except OSError as error:
        partial.unlink(missing_ok=True)
        cause = error.reason if isinstance(error, urllib.error.URLError) else error
        if not isinstance(cause, ssl.SSLCertVerificationError):
            raise DownloadError(f"download failed for {model.url}: {cause}") from error
        raise TlsInterceptedError(
            f"TLS certificate check failed for {model.url}. "
            "A VPN may be intercepting the connection. "
            "Certificate checks stay on: stop and report."
        ) from error
    elapsed = time.monotonic() - started
    partial.rename(model.path)
    return elapsed


def fetch_models() -> None:
    manifest = _read_manifest()
    total = sum(model.size_bytes for model in SETUP_MODEL_FILES)
    count = len(SETUP_MODEL_FILES)
    print(f"Models: {count} files, {format_size(total)} in total, into {models_dir()}")
    for model in SETUP_MODEL_FILES:
        if model.path.exists():
            manifest[model.key] = {**manifest.get(model.key, {}), **_verify(model, model.path)}
            print(f"  ok      {model.key} ({format_size(model.size_bytes)})")
            continue
        print(
            f"  fetch   {model.key}: {format_size(model.size_bytes)} from {model.url}", flush=True
        )
        elapsed = _download(model)
        entry = _verify(model, model.path)
        entry["download_seconds"] = round(elapsed, 1)
        manifest[model.key] = entry
        _write_manifest(manifest)
        print(f"          {elapsed:.1f} s, sha256 {entry['sha256']}")


def install_voice(voice_id: str) -> dict[str, object]:
    voice = KOKORO_VOICES[voice_id]
    if voice.path.exists():
        return {"id": voice_id, **_verify(voice, voice.path), "downloaded": False}
    elapsed = _download(voice)
    try:
        verified = _verify(voice, voice.path)
    except ChecksumMismatchError:
        voice.path.unlink(missing_ok=True)
        raise
    return {"id": voice_id, **verified, "downloaded": True, "download_seconds": round(elapsed, 1)}


def _run(command: list[str], cwd: Path | None = None) -> None:
    print("  $ " + " ".join(command), flush=True)
    subprocess.run(command, cwd=cwd, check=True)


def build_whisper_cpp() -> None:
    source = whisper_source_dir()
    if not source.exists():
        print(f"whisper.cpp {WHISPER_CPP_TAG}: cloning {WHISPER_CPP_REPOSITORY} (about 15 MB)")
        started = time.monotonic()
        _run(
            [
                "git",
                "clone",
                "--depth",
                "1",
                "--branch",
                WHISPER_CPP_TAG,
                WHISPER_CPP_REPOSITORY,
                str(source),
            ]
        )
        print(f"  cloned in {time.monotonic() - started:.1f} s")
    commit = subprocess.run(
        ["git", "-C", str(source), "rev-parse", "HEAD"],  # noqa: S607 -- the developer's own git, from the PATH
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    if commit != WHISPER_CPP_COMMIT:
        raise RuntimeError(
            f"whisper.cpp at {commit}, expected {WHISPER_CPP_COMMIT} for {WHISPER_CPP_TAG}"
        )
    if whisper_server_binary().exists():
        print(f"whisper.cpp: ok ({whisper_server_binary()})")
        return
    cmake = shutil.which("cmake") or str(Path(sys.executable).parent / "cmake")
    started = time.monotonic()
    _run(
        [
            cmake,
            "-S",
            str(source),
            "-B",
            str(whisper_build_dir()),
            "-DCMAKE_BUILD_TYPE=Release",
            "-DGGML_METAL=ON",
            "-DGGML_METAL_EMBED_LIBRARY=ON",
            "-DWHISPER_BUILD_TESTS=OFF",
            "-DWHISPER_BUILD_EXAMPLES=ON",
            "-DWHISPER_SDL2=OFF",
            "-DWHISPER_CURL=OFF",
            "-DBUILD_SHARED_LIBS=OFF",
        ]
    )
    jobs = str(max(1, (os.cpu_count() or 2) // 2))
    _run(
        [
            cmake,
            "--build",
            str(whisper_build_dir()),
            "--config",
            "Release",
            "-j",
            jobs,
            "--target",
            "whisper-server",
            "whisper-cli",
        ]
    )
    print(f"  built in {time.monotonic() - started:.1f} s")


def main() -> None:
    if sys.argv[1:2] in (["-h"], ["--help"]) or sys.argv[1:] == ["--voice"]:
        print(VOICE_FLAG_HELP)
        return
    if len(sys.argv) > VOICE_FLAG_WITH_IDS and sys.argv[1] == "--voice":
        for voice_id in sys.argv[2:]:
            print(json.dumps(install_voice(voice_id)))
        return
    fetch_models()
    build_whisper_cpp()


if __name__ == "__main__":
    main()
