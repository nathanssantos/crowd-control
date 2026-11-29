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


def _whisper(file_name: str, size_bytes: int, *, sha256: str, readme_sha1: str) -> ModelFile:
    return ModelFile(
        key=file_name.removeprefix("ggml-").removesuffix(".bin"),
        url=f"https://huggingface.co/ggerganov/whisper.cpp/resolve/{WHISPER_REVISION}/{file_name}",
        relative_path=f"whisper/{file_name}",
        size_bytes=size_bytes,
        sha256=sha256,
        published_checksums=(f"sha256:{sha256}", f"sha1:{readme_sha1}"),
    )


def _kokoro(file_name: str, size_bytes: int, *, sha256: str, published_checksum: str) -> ModelFile:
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
    sha256="1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
    readme_sha1="4af2b29d7ec73d781377bfd1758ca957a807e941",
)
WHISPER_SMALL = _whisper(
    "ggml-small.bin",
    487601967,
    sha256="1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    readme_sha1="55356645c2b361a969dfd0ef2c5a50d530afd8d5",
)
KOKORO_WEIGHTS = _kokoro(
    "kokoro-v1_0.pth",
    327212226,
    sha256="496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4",
    published_checksum="sha256:496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4",
)
KOKORO_CONFIG = _kokoro(
    "config.json",
    2351,
    sha256="5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f",
    published_checksum="git-blob-sha1:14a726edd3718279eac426630879ff743955b16a",
)
VOICE_CATALOG_ROWS: tuple[tuple[str, str, int, str], ...] = (
    ("af_alloy", "C", 523425, "6d877149dd8b348fbad12e5845b7e43d975390e9f3b68a811d1d86168bef5aa3"),
    ("af_aoede", "C+", 523425, "c03bd1a4c3716c2d8eaa3d50022f62d5c31cfbd6e15933a00b17fefe13841cc4"),
    ("af_bella", "A-", 523425, "8cb64e02fcc8de0327a8e13817e49c76c945ecf0052ceac97d3081480e8e48d6"),
    ("af_heart", "A", 523425, "0ab5709b8ffab19bfd849cd11d98f75b60af7733253ad0d67b12382a102cb4ff"),
    ("af_jessica", "D", 523435, "cdfdccb8cc975aa34ee6b89642963b0064237675de0e41a30ae64cc958dd4e87"),
    ("af_kore", "C+", 523420, "8bfbc512321c3db49dff984ac675fa5ac7eaed5a96cc31104d3a9080e179d69d"),
    ("af_nicole", "B-", 523430, "c5561808bcf5250fe8c5f5de32caf2d94f27e57e95befdb098c5c85991d4c5da"),
    ("af_nova", "C", 523420, "e0233676ddc21908c37a1f102f6b88a59e4e5c1bd764983616eb9eda629dbcd2"),
    ("af_river", "D", 523425, "e149459bd9c084416b74756b9bd3418256a8b839088abb07d463730c369dab8f"),
    ("af_sarah", "C+", 523425, "49bd364ea3be9eb3e9685e8f9a15448c4883112a7c0ff7ab139fa4088b08cef9"),
    ("af_sky", "C-", 523351, "c799548aed06e0cb0d655a85a01b48e7f10484d71663f9a3045a5b9362e8512c"),
    ("am_adam", "F+", 523420, "ced7e284aba12472891be1da3ab34db84cc05cc02b5889535796dbf2d8b0cb34"),
    ("am_echo", "D", 523420, "8bcfdc852bc985fb45c396c561e571ffb9183930071f962f1b50df5c97b161e8"),
    ("am_eric", "D", 523420, "ada66f0eefff34ec921b1d7474d7ac8bec00cd863c170f1c534916e9b8212aae"),
    ("am_fenrir", "C+", 523430, "98e507eca1db08230ae3b6232d59c10aec9630022d19accac4f5d12fcec3c37a"),
    ("am_liam", "D", 523420, "c82550757ddb31308b97f30040dda8c2d609a9e2de6135848d0a948368138518"),
    (
        "am_michael",
        "C+",
        523435,
        "9a443b79a4b22489a5b0ab7c651a0bcd1a30bef675c28333f06971abbd47bd37",
    ),
    ("am_onyx", "D", 523420, "e8452be16cd0f6da7b4579eaf7b1e4506e92524882053d86d72b96b9a7fed584"),
    ("am_puck", "C+", 523420, "dd1d8973f4ce4b7d8ae407c77a435f485dabc052081b80ea75c4f30b84f36223"),
    ("am_santa", "D-", 523425, "7f2f7582fa2b1f160e90aafe6d0b442a685e773608b6667e545d743b073e97a7"),
    ("bf_alice", "D", 523425, "d292651b6af6c0d81705c2580dcb4463fccc0ff7b8d618a471dbb4e45655b3f3"),
    ("bf_emma", "B-", 523420, "d0a423deabf4a52b4f49318c51742c54e21bb89bbbe9a12141e7758ddb5da701"),
    (
        "bf_isabella",
        "C",
        523440,
        "cdd4c37003805104d1d08fb1e05855c8fb2c68de24ca6e71f264a30aaa59eefd",
    ),
    ("bf_lily", "D", 523420, "6e09c2e481e2d53004d7e5ae7d3a325369e130a6f45c35a6002de75084be9285"),
    ("bm_daniel", "D", 523430, "fc3fce4e9c12ed4dbc8fa9680cfe51ee190a96444ce7c3ad647549a30823fc5d"),
    ("bm_fable", "C", 523425, "d44935f3135257a9064df99f007fc1342ff1aa767552b4a4fa4c3b2e6e59079c"),
    ("bm_george", "C", 523430, "f1bc812213dc59774769e5c80004b13eeb79bd78130b11b2d7f934542dab811b"),
    ("bm_lewis", "D+", 523425, "b5204750dcba01029d2ac9cec17aec3b20a6d64073c579d694a23cb40effbd0e"),
    ("pf_dora", "", 523425, "07e4ff987c5d5a8c3995efd15cc4f0db7c4c15e881b198d8ab7f67ecf51f5eb7"),
    ("pm_alex", "", 523425, "cf0ba8c573c2480fc54123683a35cf1e2ae130428e441eb91f9149bdb188a526"),
    ("pm_santa", "", 523430, "d42103169c5c872abbafb9129133af7e942bb9d272c3cc3b95c203e7d7198c29"),
)
KOKORO_VOICES = {
    name: _kokoro(
        f"voices/{name}.pt", size_bytes, sha256=sha256, published_checksum=f"sha256:{sha256}"
    )
    for name, _grade, size_bytes, sha256 in VOICE_CATALOG_ROWS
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

ENGINE_MODEL_FILES: tuple[ModelFile, ...] = (
    WHISPER_LARGE,
    WHISPER_SMALL,
    KOKORO_CONFIG,
    KOKORO_WEIGHTS,
    OPEN_WAKE_WORD_MELSPECTROGRAM,
    OPEN_WAKE_WORD_EMBEDDING,
    OPEN_WAKE_WORD_STOCK_MODEL,
    SILERO_VAD,
)
