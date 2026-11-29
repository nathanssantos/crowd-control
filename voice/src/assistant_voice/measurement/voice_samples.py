import argparse
from pathlib import Path

from assistant_voice.audio import concatenate, write_wav
from assistant_voice.voices import VOICE_CATALOG, engine_speed, speaks_english

SHORT_ENGLISH = "Good evening. Everything is under control."
LONG_ENGLISH = (
    "I have checked the three projects: the build on web-port passed at 14:30, "
    "the review of PR #480 is waiting "
    "for you, and the loop in crowd-control is paused until you say otherwise."
)
PORTUGUESE_SENTENCE = (
    "Boa noite. O build do web-port passou às 14:30, e o PR #480 espera a sua revisão."
)
PROJECT_TERMS = ("web-port", "crowd-control", "build", "loop", "review")
SAMPLE_RATE_SETTING = 1.0


def sample_sentences(voice_id: str) -> tuple[tuple[str, str], ...]:
    if speaks_english(voice_id):
        return (("short", SHORT_ENGLISH), ("long", LONG_ENGLISH))
    return (("pt", PORTUGUESE_SENTENCE),)


def render(directory: Path) -> list[str]:
    from assistant_voice.speech import KokoroSpeaker, SpeechWording

    speaker = KokoroSpeaker()
    rows = ["| File | Voice | Accent | Gender | Grade | Pace |", "|---|---|---|---|---|---|"]
    missing = []
    for info in VOICE_CATALOG.values():
        if not info.installed:
            missing.append(info.voice_id)
            continue
        speed = engine_speed(info.voice_id, SAMPLE_RATE_SETTING)
        terms = () if speaks_english(info.voice_id) else PROJECT_TERMS
        for label, text in sample_sentences(info.voice_id):
            name = f"{info.voice_id}-{info.pace:g}-{label}.wav"
            spoken = speaker.speak(
                text,
                voice=info.voice_id,
                speed=speed,
                wording=SpeechWording(foreign_terms=terms),
            )
            write_wav(directory / name, concatenate([item.pcm for item in spoken]))
            rows.append(
                f"| `{name}` | {info.voice_id} | {info.accent} | {info.gender} "
                f"| {info.grade or '-'} | {info.pace:g} |"
            )
    readme = [
        "# Voice samples",
        "",
        "The voices the product offers, from Kokoro (Apache-2.0), rendered on this Mac at their",
        "tuned pace, which is what the `rate` setting 1 sounds like. English voices say the same",
        "two sentences; Portuguese voices say one sentence. Grades are the ones the Kokoro model",
        "card gives each voice.",
        "",
        f'- Short: "{SHORT_ENGLISH}"',
        f'- Long: "{LONG_ENGLISH}"',
        f'- Portuguese: "{PORTUGUESE_SENTENCE}"',
        "",
        *rows,
        "",
    ]
    if missing:
        readme += [
            "Not rendered yet, because the voice file is not on disk: " + ", ".join(missing) + ".",
            "Run `pnpm voice:setup`, then render again with",
            (
                "`voice/scripts/uv.sh run python -m assistant_voice.measurement.voice_samples"
                " --out <this folder>`."
            ),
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
    print(f"written to {arguments.out}; missing voices: {missing or 'none'}")


if __name__ == "__main__":
    main()
