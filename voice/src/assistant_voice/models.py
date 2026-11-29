from dataclasses import dataclass
from pathlib import Path

from assistant_voice.paths import models_dir

WHISPER_REVISION = "5359861c739e955e79d9a303bcbc70fb988958b1"
KOKORO_REVISION = "f3ff3571791e39611d31c381e3a41a3af07b4987"
OPEN_WAKE_WORD_RELEASE = "v0.5.1"
SILERO_VAD_TAG = "v6.3"
WHISPER_CPP_TAG = "v1.9.6"
WHISPER_CPP_COMMIT = "96ec4d9823e9d0211944172da35f9f29134af990"
WHISPER_CPP_REPOSITORY = "https://github.com/ggml-org/whisper.cpp.git"


@dataclass(frozen=True)
class ModelFile:
    key: str
    url: str
    relative_path: str
    size_bytes: int
    sha256: str
    published_checksums: tuple[str, ...]

    @property
    def path(self) -> Path:
        return models_dir() / self.relative_path


def _whisper(file_name: str, size_bytes: int, sha256: str, readme_sha1: str) -> ModelFile:
    return ModelFile(
        key=file_name.removeprefix("ggml-").removesuffix(".bin"),
        url=f"https://huggingface.co/ggerganov/whisper.cpp/resolve/{WHISPER_REVISION}/{file_name}",
        relative_path=f"whisper/{file_name}",
        size_bytes=size_bytes,
        sha256=sha256,
        published_checksums=(f"sha256:{sha256}", f"sha1:{readme_sha1}"),
    )


def _kokoro(file_name: str, size_bytes: int, sha256: str, published_checksum: str) -> ModelFile:
    return ModelFile(
        key=f"kokoro/{file_name}",
        url=f"https://huggingface.co/hexgrad/Kokoro-82M/resolve/{KOKORO_REVISION}/{file_name}",
        relative_path=f"kokoro/{file_name}",
        size_bytes=size_bytes,
        sha256=sha256,
        published_checksums=(published_checksum,),
    )


def _open_wake_word(file_name: str, size_bytes: int, sha256: str) -> ModelFile:
    return ModelFile(
        key=f"openwakeword/{file_name}",
        url=f"https://github.com/dscripka/openWakeWord/releases/download/{OPEN_WAKE_WORD_RELEASE}/{file_name}",
        relative_path=f"openwakeword/{file_name}",
        size_bytes=size_bytes,
        sha256=sha256,
        published_checksums=(),
    )


WHISPER_LARGE = _whisper(
    "ggml-large-v3-turbo.bin",
    1624555275,
    "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
    "4af2b29d7ec73d781377bfd1758ca957a807e941",
)
WHISPER_SMALL = _whisper(
    "ggml-small.bin",
    487601967,
    "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    "55356645c2b361a969dfd0ef2c5a50d530afd8d5",
)
KOKORO_WEIGHTS = _kokoro(
    "kokoro-v1_0.pth",
    327212226,
    "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4",
    "sha256:496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4",
)
KOKORO_CONFIG = _kokoro(
    "config.json",
    2351,
    "5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f",
    "git-blob-sha1:14a726edd3718279eac426630879ff743955b16a",
)
KOKORO_VOICES = {
    name: _kokoro(f"voices/{name}.pt", size_bytes, sha256, f"sha256:{sha256}")
    for name, size_bytes, sha256 in (
        ("pm_alex", 523425, "cf0ba8c573c2480fc54123683a35cf1e2ae130428e441eb91f9149bdb188a526"),
        ("pm_santa", 523430, "d42103169c5c872abbafb9129133af7e942bb9d272c3cc3b95c203e7d7198c29"),
        ("pf_dora", 523425, "07e4ff987c5d5a8c3995efd15cc4f0db7c4c15e881b198d8ab7f67ecf51f5eb7"),
    )
}
OPEN_WAKE_WORD_MELSPECTROGRAM = _open_wake_word(
    "melspectrogram.onnx",
    1087958,
    "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f",
)
OPEN_WAKE_WORD_EMBEDDING = _open_wake_word(
    "embedding_model.onnx",
    1326578,
    "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f",
)
OPEN_WAKE_WORD_STOCK_MODEL = _open_wake_word(
    "hey_jarvis_v0.1.onnx",
    1271370,
    "94a13cfe60075b132f6a472e7e462e8123ee70861bc3fb58434a73712ee0d2cb",
)
SILERO_VAD = ModelFile(
    key="silero_vad",
    url=f"https://raw.githubusercontent.com/snakers4/silero-vad/{SILERO_VAD_TAG}/src/silero_vad/data/silero_vad.onnx",
    relative_path="silero/silero_vad.onnx",
    size_bytes=2204103,
    sha256="f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31",
    published_checksums=("git-blob-sha1:f3aa68d990e039c19832edc9c04f79e473bf71b3",),
)

ALL_MODEL_FILES: tuple[ModelFile, ...] = (
    WHISPER_LARGE,
    WHISPER_SMALL,
    KOKORO_CONFIG,
    KOKORO_WEIGHTS,
    *KOKORO_VOICES.values(),
    OPEN_WAKE_WORD_MELSPECTROGRAM,
    OPEN_WAKE_WORD_EMBEDDING,
    OPEN_WAKE_WORD_STOCK_MODEL,
    SILERO_VAD,
)
