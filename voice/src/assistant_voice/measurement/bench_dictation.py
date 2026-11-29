import argparse
import statistics
from pathlib import Path

from assistant_voice.audio import SPEECH_SAMPLE_RATE, concatenate, read_wav, resample, write_wav
from assistant_voice.glossary import build_initial_prompt
from assistant_voice.measurement.corpus import (
    DICTATION_PROMPTS,
    DICTATION_TERMS,
    GLOSSARY_EXTRA_TERMS,
    PROJECT_NAMES,
    SESSION_TITLES,
)
from assistant_voice.measurement.process_stats import save_result
from assistant_voice.measurement.render import (
    ACCURACY_VOICES,
    corpus_dir,
    render_macos,
    trim_silence,
)
from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.text_metrics import total_word_error_rate, word_errors
from assistant_voice.transcription import WhisperServer

MODELS = {"large": WHISPER_LARGE, "small": WHISPER_SMALL}
PROMPTS = {
    "without_glossary": "",
    "project_glossary": build_initial_prompt(
        project_names=PROJECT_NAMES, session_titles=SESSION_TITLES, extra_terms=GLOSSARY_EXTRA_TERMS
    ),
    "coding_glossary": build_initial_prompt(
        project_names=PROJECT_NAMES, extra_terms=(*GLOSSARY_EXTRA_TERMS, *DICTATION_TERMS)
    ),
}


def render_dictation() -> list[tuple[str, str, Path]]:
    from assistant_voice.speech import KokoroSpeaker

    speaker = None
    clips = []
    for voice in ACCURACY_VOICES:
        engine, _, voice_name = voice.partition(":")
        for index, text in enumerate(DICTATION_PROMPTS):
            path = corpus_dir() / voice.replace(":", "-") / f"dictation-{index:02d}.wav"
            if engine == "kokoro":
                speaker = speaker or KokoroSpeaker()
                pieces = [spoken.pcm for spoken in speaker.speak(text, voice=voice_name)]
                write_wav(path, resample(concatenate(pieces), SPEECH_SAMPLE_RATE))
            else:
                render_macos(text, voice_name, "pt", path=path)
            write_wav(path, trim_silence(read_wav(path)))
            clips.append((voice, text, path))
    return clips


def run(clips: list[tuple[str, str, Path]]) -> dict[str, object]:
    result: dict[str, object] = {"prompts": PROMPTS, "audio_seconds": {}}
    durations = [read_wav(path).seconds for _, _, path in clips]
    result["audio_seconds"] = {"min": round(min(durations), 1), "max": round(max(durations), 1)}
    for model_key, model in MODELS.items():
        per_model: dict[str, object] = {}
        with WhisperServer(model) as server:
            server.transcribe(read_wav(clips[0][2]))
            for label, prompt in PROMPTS.items():
                pairs_by_voice: dict[str, list[tuple[str, str]]] = {}
                seconds, mistakes = [], []
                for voice, text, path in clips:
                    transcript = server.transcribe(read_wav(path), prompt=prompt)
                    seconds.append(transcript.seconds)
                    pairs_by_voice.setdefault(voice, []).append((text, transcript.text))
                    if word_errors(text, transcript.text).errors:
                        mistakes.append(
                            {"voice": voice, "reference": text, "heard": transcript.text}
                        )
                all_pairs = [pair for pairs in pairs_by_voice.values() for pair in pairs]
                per_model[label] = {
                    "word_error_rate": round(total_word_error_rate(all_pairs), 4),
                    "by_voice": {
                        voice: round(total_word_error_rate(pairs), 4)
                        for voice, pairs in pairs_by_voice.items()
                    },
                    "median_seconds": round(statistics.median(seconds), 3),
                    "max_seconds": round(max(seconds), 3),
                    "mistakes": mistakes,
                }
        result[model_key] = per_model
    return result


def main() -> None:
    argparse.ArgumentParser().parse_args()
    print(save_result("dictation", run(render_dictation())))


if __name__ == "__main__":
    main()
