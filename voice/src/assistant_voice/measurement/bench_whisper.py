import argparse
import statistics
from collections import defaultdict

from assistant_voice.audio import read_wav
from assistant_voice.glossary import build_initial_prompt
from assistant_voice.measurement.corpus import GLOSSARY_EXTRA_TERMS, PROJECT_NAMES, SESSION_TITLES
from assistant_voice.measurement.process_stats import (
    TIME_COMMAND,
    logs_dir,
    parse_time_report,
    save_result,
)
from assistant_voice.measurement.render import load_corpus
from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.text_metrics import total_word_error_rate, word_errors
from assistant_voice.transcription import WhisperServer

TIMING_REPETITIONS = 3
MODELS = {"large": WHISPER_LARGE, "small": WHISPER_SMALL}


def glossary_prompt(name: str) -> str:
    return build_initial_prompt(
        project_names=PROJECT_NAMES,
        session_titles=SESSION_TITLES,
        extra_terms=(*GLOSSARY_EXTRA_TERMS, name),
    )


def run(model_key: str, name: str) -> dict[str, object]:
    clips = load_corpus()
    prompt = glossary_prompt(name)
    log_path = logs_dir() / f"whisper-server-{model_key}.log"
    server = WhisperServer(
        MODELS[model_key], command_prefix=TIME_COMMAND, log_path=log_path
    ).start()
    result: dict[str, object] = {
        "model": MODELS[model_key].relative_path,
        "load_seconds": round(server.load_seconds, 2),
    }
    try:
        warmup_clip = read_wav(next(clip for clip in clips if clip.kind == "timing").wav_path)
        result["first_request_seconds"] = round(server.transcribe(warmup_clip).seconds, 3)

        timing = {}
        for clip in (clip for clip in clips if clip.kind == "timing"):
            pcm = read_wav(clip.wav_path)
            runs = [server.transcribe(pcm, prompt=prompt) for _ in range(TIMING_REPETITIONS)]
            timing[clip.clip_id] = {
                "audio_seconds": round(pcm.seconds, 2),
                "median_seconds": round(statistics.median(run.seconds for run in runs), 3),
                "text": runs[0].text,
            }
        result["timing"] = timing

        accuracy: dict[str, dict[str, object]] = {}
        for label, used_prompt in (("without_glossary", ""), ("with_glossary", prompt)):
            pairs_by_voice: dict[str, list[tuple[str, str]]] = defaultdict(list)
            mistakes = []
            for clip in (clip for clip in clips if clip.kind == "command"):
                text = server.transcribe(read_wav(clip.wav_path), prompt=used_prompt).text
                pairs_by_voice[clip.voice].append((clip.text, text))
                if word_errors(clip.text, text).errors:
                    mistakes.append({"voice": clip.voice, "reference": clip.text, "heard": text})
            all_pairs = [pair for pairs in pairs_by_voice.values() for pair in pairs]
            accuracy[label] = {
                "word_error_rate": round(total_word_error_rate(all_pairs), 4),
                "by_voice": {
                    voice: round(total_word_error_rate(pairs), 4)
                    for voice, pairs in pairs_by_voice.items()
                },
                "sentences_with_errors": len(mistakes),
                "sentences": len(all_pairs),
                "mistakes": mistakes,
            }
        result["accuracy"] = accuracy
        if prompt:
            result["glossary_prompt"] = prompt

        spellings = []
        for clip in (clip for clip in clips if clip.kind in ("wake", "wake-command")):
            pcm = read_wav(clip.wav_path)
            spellings.append(
                {
                    "voice": clip.voice,
                    "kind": clip.kind,
                    "said": clip.text,
                    "without_glossary": server.transcribe(pcm).text,
                    "with_glossary": server.transcribe(pcm, prompt=prompt).text,
                }
            )
        result["wake_spellings"] = spellings
    finally:
        server.stop()
    result["server_process"] = parse_time_report(log_path.read_text(errors="replace"))
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("model", choices=sorted(MODELS))
    parser.add_argument("--name", required=True)
    arguments = parser.parse_args()
    path = save_result(f"whisper-{arguments.model}", run(arguments.model, arguments.name))
    print(path)


if __name__ == "__main__":
    main()
