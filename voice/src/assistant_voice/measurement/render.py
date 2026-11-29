import argparse
import json
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

from assistant_voice.audio import (
    SPEECH_SAMPLE_RATE,
    Pcm,
    concatenate,
    read_wav,
    resample,
    write_wav,
)
from assistant_voice.defaults import DEFAULT_ASSISTANT_NAME, DEFAULT_WAKE_PHRASE_TEMPLATES
from assistant_voice.measurement.corpus import (
    COMMAND_SENTENCES,
    NON_WAKE_SENTENCES,
    TIMING_UTTERANCES,
)
from assistant_voice.paths import work_dir
from assistant_voice.phrases import NAME_PLACEHOLDER

MACOS_PORTUGUESE_VOICES = (
    "Eddy",
    "Flo",
    "Luciana",
    "Reed",
    "Rocko",
    "Sandy",
    "Shelley",
    "Grandma",
    "Grandpa",
)
MACOS_ENGLISH_VOICES = ("Samantha", "Eddy", "Flo")
KOKORO_PORTUGUESE_VOICES = ("pm_alex", "pm_santa", "pf_dora")
ACCURACY_VOICES = ("macos:Eddy", "macos:Flo", "kokoro:pm_alex", "kokoro:pm_santa")
STOCK_DETECTOR_PHRASE = "Hey Jarvis."
TRIM_THRESHOLD = 300
KOKORO_INTERJECTION_RESPELLINGS = {"Ô": "Oh", "ô": "oh", "Ei": "Êi", "ei": "êi"}


@dataclass(frozen=True)
class Clip:
    clip_id: str
    kind: str
    voice: str
    text: str
    path: str
    phrase: str = ""

    @property
    def wav_path(self) -> Path:
        return Path(self.path)


def corpus_dir() -> Path:
    return work_dir() / "corpus"


def index_path() -> Path:
    return corpus_dir() / "index.json"


def macos_voice_name(voice: str, locale: str) -> str:
    if voice == "Samantha" or locale == "en":
        return f"{voice} (Inglês (EUA))"
    return f"{voice} (Português (Brasil))"


def render_macos(text: str, voice: str, locale: str, *, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "/usr/bin/say",
            "-v",
            macos_voice_name(voice, locale),
            "--file-format=WAVE",
            f"--data-format=LEI16@{SPEECH_SAMPLE_RATE}",
            "-o",
            str(path),
            text,
        ],
        check=True,
    )


def trim_silence(pcm: Pcm, threshold: int = TRIM_THRESHOLD) -> Pcm:
    loud = np.flatnonzero(np.abs(pcm.samples.astype(np.int32)) > threshold)
    if len(loud) == 0:
        return pcm
    return Pcm(pcm.samples[loud[0] : loud[-1] + 1], pcm.sample_rate)


def spoken_phrase(template: str, spoken_name: str) -> str:
    sentence = template.replace(f" {NAME_PLACEHOLDER}", f", {NAME_PLACEHOLDER}").replace(
        NAME_PLACEHOLDER, spoken_name
    )
    return sentence[0].upper() + sentence[1:]


def respell_for_kokoro(text: str) -> str:
    words = text.split(" ")
    return " ".join(
        KOKORO_INTERJECTION_RESPELLINGS.get(word.rstrip(","), word.rstrip(","))
        + ("," if word.endswith(",") else "")
        for word in words
    )


def build_corpus(name: str, spoken_name: str, templates: tuple[str, ...]) -> list[Clip]:
    from assistant_voice.speech import KokoroSpeaker

    speaker = KokoroSpeaker()
    clips: list[Clip] = []

    def render(clip_id: str, kind: str, voice: str, *, text: str, phrase: str = "") -> None:
        engine, _, voice_name = voice.partition(":")
        path = corpus_dir() / voice.replace(":", "-") / f"{clip_id}.wav"
        if engine == "kokoro":
            spoken_text = respell_for_kokoro(text) if phrase else text
            pieces = [spoken.pcm for spoken in speaker.speak(spoken_text, voice=voice_name)]
            write_wav(path, resample(concatenate(pieces), SPEECH_SAMPLE_RATE))
        else:
            locale = "en" if kind == "stock-phrase" else "pt"
            render_macos(text, voice_name, locale, path=path)
        write_wav(path, trim_silence(read_wav(path)))
        clips.append(Clip(clip_id, kind, voice, text, str(path), phrase))

    for voice in ACCURACY_VOICES:
        for index, sentence in enumerate(COMMAND_SENTENCES):
            render(f"command-{index:02d}", "command", voice, text=sentence)
        for index, sentence in enumerate(NON_WAKE_SENTENCES):
            render(f"non-wake-{index:02d}", "non-wake", voice, text=sentence)
    for label, text in TIMING_UTTERANCES.items():
        render(f"timing-{label}", "timing", "macos:Eddy", text=text)
    wake_voices = [f"macos:{voice}" for voice in MACOS_PORTUGUESE_VOICES] + [
        f"kokoro:{voice}" for voice in KOKORO_PORTUGUESE_VOICES
    ]
    for voice in wake_voices:
        for template_index, template in enumerate(templates):
            phrase = template.replace(NAME_PLACEHOLDER, name)
            spoken = spoken_phrase(template, spoken_name)
            render(f"wake-{template_index}", "wake", voice, text=spoken + ".", phrase=phrase)
            render(
                f"wake-command-{template_index}",
                "wake-command",
                voice,
                text=f"{spoken}, {COMMAND_SENTENCES[template_index]}.",
                phrase=phrase,
            )
    for voice in MACOS_ENGLISH_VOICES:
        render("stock-phrase", "stock-phrase", f"macos:{voice}", text=STOCK_DETECTOR_PHRASE)
    index_path().write_text(
        json.dumps([asdict(clip) for clip in clips], indent=2, ensure_ascii=False)
    )
    return clips


def load_corpus() -> list[Clip]:
    return [Clip(**entry) for entry in json.loads(index_path().read_text())]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", default=DEFAULT_ASSISTANT_NAME)
    parser.add_argument("--spoken-name", default=None)
    parser.add_argument("--phrase", action="append", dest="phrases")
    arguments = parser.parse_args()
    spoken_name = arguments.spoken_name or arguments.name.capitalize()
    clips = build_corpus(
        arguments.name, spoken_name, tuple(arguments.phrases or DEFAULT_WAKE_PHRASE_TEMPLATES)
    )
    print(f"{len(clips)} clips in {corpus_dir()}")


if __name__ == "__main__":
    main()
