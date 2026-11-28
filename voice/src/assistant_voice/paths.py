import os
from pathlib import Path

VOICE_PROJECT_DIR = Path(__file__).resolve().parents[2]
REPOSITORY_DIR = VOICE_PROJECT_DIR.parent


def local_dir() -> Path:
    configured = os.environ.get("ASSISTANT_VOICE_HOME")
    return Path(configured) if configured else REPOSITORY_DIR / ".local"


def models_dir() -> Path:
    configured = os.environ.get("ASSISTANT_VOICE_MODELS")
    return Path(configured) if configured else local_dir() / "assistant-models"


def samples_dir() -> Path:
    return local_dir() / "assistant-samples"


def work_dir() -> Path:
    return local_dir() / "assistant-work"


def whisper_source_dir() -> Path:
    return models_dir() / "whisper.cpp"


def whisper_build_dir() -> Path:
    return whisper_source_dir() / "build"


def whisper_server_binary() -> Path:
    return whisper_build_dir() / "bin" / "whisper-server"
