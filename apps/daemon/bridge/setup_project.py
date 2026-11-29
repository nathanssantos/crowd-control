from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path
from typing import Any, Protocol, cast

SCHEMA_VERSION = 1
SOURCES = ("code", "tasks", "time_tracking", "design")
OVERLAY = Path(".claude") / "projeto.local.json"

SkillConfig = dict[str, Any]


class Doctor(Protocol):
    def env_keys(self, config: SkillConfig) -> tuple[str, object, list[str]]: ...


class Settings(Protocol):
    ConfigMissing: type[Exception]

    def load(self) -> SkillConfig: ...

    def source(self, config: SkillConfig, name: str) -> SkillConfig | None: ...

    def secret(self, config: SkillConfig, spec: SkillConfig) -> str | None: ...


def load_skill(setup_skill_directory: str) -> tuple[Doctor, Settings]:
    skills = Path(setup_skill_directory).absolute().parent
    for folder in (
        setup_skill_directory,
        str(skills / "queue"),
        str(skills / "workflow-loop"),
    ):
        sys.path.insert(0, folder)
    doctor = cast(Doctor, importlib.import_module("doctor"))
    return doctor, cast(Settings, importlib.import_module("config"))


def text_or_none(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


def block_of(config: SkillConfig, name: str) -> SkillConfig:
    block = config.get(name)
    return block if isinstance(block, dict) else {}


def keys_of(doctor: Doctor, config: SkillConfig) -> dict[str, object]:
    spec = block_of(config, "local_env")
    path, _present, missing = doctor.env_keys(config)
    defaults = spec.get("defaults") or {}
    return {
        "file": path,
        "list": [
            {
                "name": name,
                "description": text_or_none(description) or "",
                "present": name not in missing,
                "hasDefault": isinstance(defaults.get(name), str) and defaults[name] != "",
            }
            for name, description in (spec.get("required") or {}).items()
        ],
    }


def identity_of(config: SkillConfig) -> dict[str, object]:
    provider = text_or_none(block_of(config, "code").get("provider"))
    return {
        "provider": provider,
        "login": text_or_none(block_of(config, "me").get(provider)) if provider else None,
        "emails": [email for email in config.get("my_emails") or [] if text_or_none(email)],
        "file": str(Path(config["root"]) / OVERLAY),
    }


def source_of(settings: Settings, config: SkillConfig, name: str) -> dict[str, object]:
    block = settings.source(config, name)
    if not block:
        return {"source": name, "provider": None, "key": None, "hasCredential": False}
    spec = block.get("secret") or {}
    return {
        "source": name,
        "provider": block["provider"],
        "key": text_or_none(spec.get("key")) or text_or_none(spec.get("env")),
        "hasCredential": settings.secret(config, spec) is not None,
    }


def describe(doctor: Doctor, settings: Settings) -> dict[str, object]:
    try:
        config = settings.load()
    except settings.ConfigMissing:
        return {"schemaVersion": SCHEMA_VERSION, "configured": False}
    return {
        "schemaVersion": SCHEMA_VERSION,
        "configured": True,
        "root": config["root"],
        "keys": keys_of(doctor, config),
        "identity": identity_of(config),
        "sources": [source_of(settings, config, name) for name in SOURCES],
    }


def default_of(settings: Settings, name: str) -> dict[str, object]:
    defaults = block_of(settings.load(), "local_env").get("defaults") or {}
    return {"schemaVersion": SCHEMA_VERSION, "value": defaults.get(name)}


def main() -> None:
    setup_skill_directory, action = sys.argv[1], sys.argv[2]
    doctor, settings = load_skill(setup_skill_directory)
    if action == "default":
        result = default_of(settings, sys.argv[3])
    else:
        result = describe(doctor, settings)
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
