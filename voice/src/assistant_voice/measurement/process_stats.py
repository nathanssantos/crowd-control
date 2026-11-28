import json
import re
from pathlib import Path

from assistant_voice.paths import work_dir

TIME_COMMAND = ("/usr/bin/time", "-l")
PEAK_FOOTPRINT = re.compile(r"^\s*(\d+)\s+peak memory footprint", re.MULTILINE)
MAXIMUM_RESIDENT = re.compile(r"^\s*(\d+)\s+maximum resident set size", re.MULTILINE)
USER_SECONDS = re.compile(r"([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys")


def results_dir() -> Path:
    path = work_dir() / "results"
    path.mkdir(parents=True, exist_ok=True)
    return path


def logs_dir() -> Path:
    path = work_dir() / "logs"
    path.mkdir(parents=True, exist_ok=True)
    return path


def parse_time_report(report: str) -> dict[str, float]:
    stats: dict[str, float] = {}
    if footprint := PEAK_FOOTPRINT.search(report):
        stats["peak_footprint_mb"] = round(int(footprint.group(1)) / 1e6, 1)
    if resident := MAXIMUM_RESIDENT.search(report):
        stats["max_resident_mb"] = round(int(resident.group(1)) / 1e6, 1)
    if seconds := USER_SECONDS.search(report):
        stats["real_seconds"] = float(seconds.group(1))
        stats["user_seconds"] = float(seconds.group(2))
        stats["system_seconds"] = float(seconds.group(3))
    return stats


def save_result(name: str, result: object) -> Path:
    path = results_dir() / f"{name}.json"
    path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    return path
