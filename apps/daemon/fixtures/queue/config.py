import json
import os

ADAPTER = os.path.join(".claude", "projeto.json")
OVERLAY = os.path.join(".claude", "projeto.local.json")


class ConfigMissing(Exception):
    pass


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def load():
    root = os.getcwd()
    if not os.path.isfile(os.path.join(root, ADAPTER)):
        raise ConfigMissing("no adapter")
    config = read_json(os.path.join(root, ADAPTER))
    if os.path.isfile(os.path.join(root, OVERLAY)):
        config.update(read_json(os.path.join(root, OVERLAY)))
    config["root"] = root
    return config


def source(config, name):
    block = config.get(name)
    return block if block and block.get("provider") else None


def secret(config, spec):
    if not spec or "file" not in spec:
        return None
    path = os.path.join(config["root"], spec["file"])
    if not os.path.isfile(path):
        return None
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            name, _, value = line.partition("=")
            if name.strip() == spec["key"]:
                return value.strip() or None
    return None
