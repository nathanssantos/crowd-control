import importlib.util
import json
import os

ADAPTER = os.path.join(".claude", "projeto.json")
OVERLAY = os.path.join(".claude", "projeto.local.json")


class ConfigMissing(Exception):
    pass


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def load(start=None):
    root = os.path.abspath(start or os.getcwd())
    if not os.path.isfile(os.path.join(root, ADAPTER)):
        raise ConfigMissing("no adapter")
    cfg = read_json(os.path.join(root, ADAPTER))
    if os.path.isfile(os.path.join(root, OVERLAY)):
        cfg.update(read_json(os.path.join(root, OVERLAY)))
    cfg["root"] = root
    return cfg


def source(cfg, name):
    block = cfg.get(name)
    return block if block and block.get("provider") else None


def secret(cfg, spec):
    if not spec:
        return None
    if spec.get("env") and os.environ.get(spec["env"]):
        return os.environ[spec["env"]]
    path = os.path.join(cfg["root"], spec.get("file") or "")
    if not spec.get("key") or not os.path.isfile(path):
        return None
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            name, _, value = line.strip().partition("=")
            if name == spec["key"]:
                return value.strip() or None
    return None


def load_provider(family, name):
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "providers", "%s.py" % name)
    spec = importlib.util.spec_from_file_location("provider_%s" % name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
