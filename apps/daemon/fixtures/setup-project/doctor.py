import json
import os
import sys

BROKEN_MARK = os.path.join(".claude", "doctor-broken")
ADAPTER = os.path.join(".claude", "projeto.json")

REPORT = {
    "missing_required": ["java 21"],
    "missing_optional": ["docker"],
    "env_missing": ["BOARD_API_TOKEN"],
    "fix": {
        "java 21": "install JDK 21 and point JAVA_HOME at it",
        "docker": "open Docker Desktop",
    },
    "env_present": ["GITHUB_TOKEN"],
    "env_file": "/repos/shop/.env.local",
    "gh_login": "someone",
}


def env_keys(config):
    spec = config.get("local_env", {})
    path = os.path.join(config["root"], spec.get("file", ".env.local"))
    present = set()
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as handle:
            for line in handle:
                name, _, value = line.partition("=")
                if value.strip():
                    present.add(name.strip())
    missing = [name for name in spec.get("required", {}) if name not in present]
    return path, present, missing


def adapter():
    if not os.path.isfile(ADAPTER):
        return {}
    with open(ADAPTER, encoding="utf-8") as handle:
        return json.load(handle)


def main():
    if os.path.exists(BROKEN_MARK):
        sys.stdout.write("Traceback")
        return
    config = adapter()
    report = dict(REPORT)
    if "local_env" in config:
        config["root"] = os.getcwd()
        path, present, missing = env_keys(config)
        report.update(
            env_file=path, env_present=sorted(present), env_missing=missing
        )
    if "fixture_fixes" in config:
        report["fix"] = {**REPORT["fix"], **config["fixture_fixes"]}
        report["missing_required"] = ["java 21", *config["fixture_fixes"]]
    json.dump(report, sys.stdout)
    sys.exit(1)


if __name__ == "__main__":
    main()
