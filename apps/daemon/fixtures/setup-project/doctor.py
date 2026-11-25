import json
import os
import sys

BROKEN_MARK = os.path.join(".claude", "doctor-broken")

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


def main():
    if os.path.exists(BROKEN_MARK):
        sys.stdout.write("Traceback")
        return
    json.dump(REPORT, sys.stdout)


if __name__ == "__main__":
    main()
