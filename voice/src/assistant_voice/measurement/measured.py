import argparse
import subprocess
import sys

from assistant_voice.measurement.process_stats import (
    TIME_COMMAND,
    logs_dir,
    parse_time_report,
    save_result,
)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("label")
    parser.add_argument("module")
    parser.add_argument("arguments", nargs=argparse.REMAINDER)
    arguments = parser.parse_args()
    log_path = logs_dir() / f"{arguments.label}.log"
    with log_path.open("w") as log:
        completed = subprocess.run(
            [*TIME_COMMAND, sys.executable, "-m", arguments.module, *arguments.arguments],
            stderr=log,
            check=False,
        )
    stats = parse_time_report(log_path.read_text(errors="replace"))
    print(save_result(f"{arguments.label}-process", stats))
    sys.exit(completed.returncode)


if __name__ == "__main__":
    main()
