import importlib.util
import json
import os


def load(start=None):
    root = os.path.abspath(start or os.getcwd())
    with open(os.path.join(root, ".claude", "projeto.json"), encoding="utf-8") as handle:
        cfg = json.load(handle)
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
                return value
    return None


def load_provider(family, name):
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "providers", "%s.py" % name)
    spec = importlib.util.spec_from_file_location("provider_%s" % name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
