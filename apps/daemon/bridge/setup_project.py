import importlib
import json
import os
import sys

SCHEMA_VERSION = 1
SOURCES = ("code", "tasks", "time_tracking", "design")
OVERLAY = os.path.join(".claude", "projeto.local.json")


def load_skill(setup_skill_directory):
    skills = os.path.dirname(os.path.abspath(setup_skill_directory))
    for folder in (setup_skill_directory, os.path.join(skills, "queue"),
                   os.path.join(skills, "workflow-loop")):
        sys.path.insert(0, folder)
    return importlib.import_module("doctor"), importlib.import_module("config")


def text_or_none(value):
    return value if isinstance(value, str) and value.strip() else None


def block_of(config, name):
    block = config.get(name)
    return block if isinstance(block, dict) else {}


def keys_of(doctor, config):
    spec = block_of(config, "local_env")
    path, present, missing = doctor.env_keys(config)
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


def identity_of(config):
    provider = text_or_none(block_of(config, "code").get("provider"))
    return {
        "provider": provider,
        "login": text_or_none(block_of(config, "me").get(provider)) if provider else None,
        "emails": [email for email in config.get("my_emails") or [] if text_or_none(email)],
        "file": os.path.join(config["root"], OVERLAY),
    }


def source_of(settings, config, name):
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


def describe(doctor, settings):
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


def default_of(settings, name):
    defaults = block_of(settings.load(), "local_env").get("defaults") or {}
    return {"schemaVersion": SCHEMA_VERSION, "value": defaults.get(name)}


def main():
    setup_skill_directory, action = sys.argv[1], sys.argv[2]
    doctor, settings = load_skill(setup_skill_directory)
    if action == "default":
        result = default_of(settings, sys.argv[3])
    else:
        result = describe(doctor, settings)
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
