import re
from pathlib import Path

from assistant_voice import defaults
from assistant_voice.defaults import DEFAULT_ASSISTANT_NAME

VOICE_PROJECT = Path(__file__).resolve().parents[1]
SCANNED_FOLDERS = ("src", "tests", "scripts")


def test_default_name_appears_only_in_the_defaults_module():
    name_pattern = re.compile(rf"\b{re.escape(DEFAULT_ASSISTANT_NAME)}\b", re.IGNORECASE)
    defaults_file = Path(defaults.__file__).resolve()
    offenders = [
        str(path.relative_to(VOICE_PROJECT))
        for folder in SCANNED_FOLDERS
        for path in (VOICE_PROJECT / folder).rglob("*")
        if path.is_file()
        and path.suffix in {".py", ".sh", ".toml"}
        and path.resolve() != defaults_file
        if name_pattern.search(path.read_text(errors="replace"))
    ]
    assert offenders == []
