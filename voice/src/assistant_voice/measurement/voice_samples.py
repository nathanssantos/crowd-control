import argparse
from dataclasses import dataclass
from pathlib import Path

from assistant_voice.audio import concatenate, write_wav
from assistant_voice.voices import voice_info

SHORT_ENGLISH = "Good evening. Everything is under control."
LONG_ENGLISH = (
    "I have checked the three projects: the build on web-port passed at 14:30, the review of PR #480 is waiting "
    "for you, and the loop in crowd-control is paused until you say otherwise."
)
PORTUGUESE_SENTENCE = "Boa noite. O build do web-port passou às 14:30, e o PR #480 espera a sua revisão."
PROJECT_TERMS = ("web-port", "crowd-control", "build", "loop", "review")


@dataclass(frozen=True)
class Candidate:
    character: str
    voice: str
    speed: float


CANDIDATES = (
    Candidate("butler", "bm_george", 0.95),
    Candidate("butler", "bm_fable", 0.95),
    Candidate("butler", "bm_lewis", 0.92),
    Candidate("butler", "bm_daniel", 0.95),
    Candidate("calm", "am_michael", 0.88),
    Candidate("calm", "am_puck", 0.88),
    Candidate("calm", "am_fenrir", 0.88),
    Candidate("calm", "am_onyx", 0.85),
    Candidate("calm", "bm_lewis", 0.85),
    Candidate("other", "af_heart", 1.0),
    Candidate("other", "af_bella", 1.0),
    Candidate("other", "bf_emma", 1.0),
    Candidate("portuguese", "pm_alex", 1.0),
    Candidate("portuguese", "pm_santa", 1.0),
    Candidate("portuguese", "pf_dora", 1.0),
)


def render(directory: Path) -> list[str]:
    from assistant_voice.speech import KokoroSpeaker

    speaker = KokoroSpeaker()
    rows = ["| File | Voice | Accent | Gender | Grade | Speed | Character |", "|---|---|---|---|---|---|---|"]
    missing = []
    for candidate in CANDIDATES:
        info = voice_info(candidate.voice)
        if not info.installed:
            missing.append(candidate.voice)
            continue
        sentences = (
            (("pt", PORTUGUESE_SENTENCE),)
            if candidate.character == "portuguese"
            else (("short", SHORT_ENGLISH), ("long", LONG_ENGLISH))
        )
        for label, text in sentences:
            name = f"{candidate.character}-{candidate.voice}-{candidate.speed:g}-{label}.wav"
            terms = PROJECT_TERMS if candidate.character == "portuguese" else ()
            spoken = speaker.speak(text, voice=candidate.voice, speed=candidate.speed, foreign_terms=terms)
            write_wav(directory / name, concatenate([item.pcm for item in spoken]))
            rows.append(
                f"| `{name}` | {candidate.voice} | {info.accent} | {info.gender} | {info.grade or '-'} | "
                f"{candidate.speed:g} | {candidate.character} |"
            )
    readme = [
        "# Voice samples",
        "",
        "Kokoro voices (Apache-2.0), rendered on this Mac. English candidates say the same two sentences; Portuguese",
        "voices say one sentence. Grades are the ones the Kokoro model card gives each voice.",
        "",
        f"- Short: \"{SHORT_ENGLISH}\"",
        f"- Long: \"{LONG_ENGLISH}\"",
        f"- Portuguese: \"{PORTUGUESE_SENTENCE}\"",
        "",
        *rows,
        "",
    ]
    if missing:
        unique = sorted(set(missing))
        readme += [
            "Not rendered yet, because the voice file is not on disk: " + ", ".join(unique) + ".",
            "Install them, then render again:",
            "",
            "```",
            "voice/scripts/uv.sh run python -m assistant_voice.setup --voice " + " ".join(unique),
            "voice/scripts/uv.sh run python -m assistant_voice.measurement.voice_samples --out <this folder>",
            "```",
            "",
        ]
    (directory / "README.md").write_text("\n".join(readme))
    return missing


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    arguments = parser.parse_args()
    arguments.out.mkdir(parents=True, exist_ok=True)
    missing = render(arguments.out)
    print(f"written to {arguments.out}; missing voices: {sorted(set(missing)) or 'none'}")


if __name__ == "__main__":
    main()
