import argparse
import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from assistant_voice.audio import SPEECH_SAMPLE_RATE, concatenate, read_wav, resample, write_wav
from assistant_voice.measurement.english_corpus import (
    PROJECTS,
    SENTENCES_WITH_TERMS,
    SENTENCES_WITHOUT_TERMS,
    SESSIONS,
    SKILLS,
)
from assistant_voice.measurement.process_stats import results_dir
from assistant_voice.measurement.render import render_macos, trim_silence
from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.paths import work_dir
from assistant_voice.speakable import speakable_text
from assistant_voice.term_correction import CorrectionRules, correct_terms
from assistant_voice.transcription import WhisperServer
from assistant_voice.vocabulary import Vocabulary

HEARING_VOICES = ("macos:Eddy", "macos:Flo", "kokoro:pm_alex", "kokoro:pm_santa")
MODELS = {"large": WHISPER_LARGE, "small": WHISPER_SMALL}
FILLER_TERMS = (
    "kubernetes",
    "docker",
    "terraform",
    "grafana",
    "sentry",
    "datadog",
    "jenkins",
    "gradle",
    "maven",
    "webpack",
    "vite",
    "eslint",
    "prettier",
    "storybook",
    "playwright",
    "cypress",
    "jest",
    "vitest",
    "pytest",
    "redis",
    "postgres",
    "kafka",
    "rabbitmq",
    "nginx",
    "graphql",
    "swagger",
    "openapi",
    "oauth",
    "jwt",
    "keycloak",
    "liquibase",
    "flyway",
    "sonarqube",
    "qodana",
    "renovate",
    "dependabot",
    "codeowners",
    "monorepo",
    "microservice",
    "serverless",
    "lambda",
    "cronjob",
    "healthcheck",
    "readiness",
    "liveness",
    "sidecar",
    "ingress",
    "helm",
    "argocd",
    "canary",
    "blue-green",
    "feature-flag",
    "throttling",
    "debounce",
    "memoization",
    "hydration",
    "middleware",
    "interceptor",
    "serializer",
    "refactor",
    "scaffold",
    "boilerplate",
    "onboarding",
    "offboarding",
    "retrospective",
    "roadmap",
    "milestone",
    "deadline",
    "kickoff",
    "handoff",
    "postmortem",
    "runbook",
    "playbook",
    "on-call",
    "pager",
    "incident",
    "escalation",
    "hotline",
    "triage",
    "grooming",
    "refinement",
    "spike",
    "chore",
    "epic",
    "story",
    "subtask",
)


def vocabulary() -> Vocabulary:
    return Vocabulary.build(
        skills=SKILLS, projects=PROJECTS, sessions=SESSIONS, focus_project="web-port"
    )


def english_terms() -> tuple[str, ...]:
    return tuple(term.canonical for term in vocabulary().spoken_english_terms())


@dataclass(frozen=True)
class CorpusItem:
    item_id: str
    text: str
    terms: tuple[str, ...]


@dataclass(frozen=True)
class TranscriptionRun:
    prompt: str
    language: str
    voices: tuple[str, ...]
    english_pronunciation: bool


def corpus() -> list[CorpusItem]:
    items = [
        CorpusItem(f"en-{index:02d}", text, tuple(terms))
        for index, (text, terms) in enumerate(SENTENCES_WITH_TERMS)
    ]
    items += [
        CorpusItem(f"pt-{index:02d}", text, ())
        for index, text in enumerate(SENTENCES_WITHOUT_TERMS)
    ]
    return items


def clip_path(voice: str, item_id: str, english_pronunciation: bool = False) -> Path:
    suffix = "-english" if english_pronunciation else ""
    return work_dir() / "english" / voice.replace(":", "-") / f"{item_id}{suffix}.wav"


def render_all(items: list[CorpusItem]) -> None:
    from assistant_voice.speech import KokoroSpeaker, SpeechWording

    speaker = KokoroSpeaker()
    terms = english_terms()
    for voice in HEARING_VOICES:
        engine, _, name = voice.partition(":")
        for item in items:
            path = clip_path(voice, item.item_id)
            if path.exists():
                continue
            text = item.text
            if engine == "kokoro":
                pieces = [
                    s.pcm
                    for s in speaker.speak(
                        text,
                        voice=name,
                        wording=SpeechWording(foreign_terms=terms, foreign_pronunciation=False),
                    )
                ]
                write_wav(path, resample(concatenate(pieces), SPEECH_SAMPLE_RATE))
            else:
                render_macos(speakable_text(text, terms), name, "pt", path=path)
            write_wav(path, trim_silence(read_wav(path)))
    for item in items:
        path = clip_path("kokoro:pm_alex", item.item_id, english_pronunciation=True)
        if not path.exists():
            pieces = [
                s.pcm
                for s in speaker.speak(
                    item.text, voice="pm_alex", wording=SpeechWording(foreign_terms=terms)
                )
            ]
            write_wav(path, trim_silence(resample(concatenate(pieces), SPEECH_SAMPLE_RATE)))


SAMPLE_SENTENCES = (
    "Roda o workflow-loop na ABC-123.",
    "Faz o deploy da release v1.0.0-rc.21 hoje às 14:30.",
    "Abre o pull request e pede review.",
    "Manda o standup e depois faz o rollback do hotfix.",
)


def save_samples(directory: Path) -> list[Path]:
    from assistant_voice.speech import KokoroSpeaker, SpeechWording

    speaker = KokoroSpeaker()
    terms = english_terms()
    saved = []
    for index, text in enumerate(SAMPLE_SENTENCES, start=1):
        for label, english in (("antes", False), ("depois", True)):
            pieces = [
                s.pcm
                for s in speaker.speak(
                    text,
                    voice="pm_alex",
                    wording=SpeechWording(foreign_terms=terms, foreign_pronunciation=english),
                )
            ]
            path = directory / f"{index}-{label}.wav"
            write_wav(path, concatenate(pieces))
            saved.append(path)
    (directory / "frases.txt").write_text(
        "".join(f"{index}: {text}\n" for index, text in enumerate(SAMPLE_SENTENCES, start=1))
    )
    return saved


def term_pattern(term: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![\w-]){re.escape(term)}s?(?![\w-])", re.IGNORECASE)


def terms_right(text: str, terms: Sequence[str]) -> int:
    return sum(1 for term in terms if term_pattern(term).search(text))


def transcribe_all(
    items: list[CorpusItem], model_key: str, runs: dict[str, TranscriptionRun]
) -> dict[str, object]:
    output: dict[str, object] = {}
    with WhisperServer(MODELS[model_key]) as server:
        for label, run in runs.items():
            texts = {}
            for voice in run.voices:
                for item in items:
                    path = clip_path(
                        voice, item.item_id, english_pronunciation=run.english_pronunciation
                    )
                    texts[f"{voice}|{item.item_id}"] = server.transcribe(
                        read_wav(path), prompt=run.prompt, language=run.language
                    ).text
            output[label] = texts
    return output


def prompt_with(terms_count: int) -> str:
    real = list(vocabulary().canonical_terms())
    terms = (real + list(FILLER_TERMS))[:terms_count]
    return Vocabulary.build(extra=terms).without_development().prompt(character_budget=100_000)


def score(
    texts: dict[str, str], items: list[CorpusItem], rules: CorrectionRules | None
) -> dict[str, object]:
    by_id = {item.item_id: item for item in items}
    terms = vocabulary().canonical_terms()
    said = right = false_corrections = 0
    by_voice: dict[str, list[int]] = {}
    wrong: list[dict[str, str]] = []
    for key, text in texts.items():
        voice, item_id = key.split("|")
        item = by_id[item_id]
        expected = item.terms
        corrected = correct_terms(text, terms, rules) if rules is not None else None
        final = corrected.text if corrected else text
        hits = terms_right(final, expected)
        said += len(expected)
        right += hits
        counts = by_voice.setdefault(voice, [0, 0])
        counts[0] += hits
        counts[1] += len(expected)
        if corrected:
            for correction in corrected.corrections:
                if correction.term not in expected:
                    false_corrections += 1
                    wrong.append(
                        {
                            "voice": voice,
                            "heard": correction.heard,
                            "term": correction.term,
                            "text": text,
                        }
                    )
    return {
        "terms_right": right,
        "terms_said": said,
        "by_voice": {voice: f"{hit}/{total}" for voice, (hit, total) in by_voice.items()},
        "false_corrections": false_corrections,
        "false_correction_examples": wrong[:20],
    }


def misses(
    texts: dict[str, str], items: list[CorpusItem], rules: CorrectionRules | None
) -> list[str]:
    by_id = {item.item_id: item for item in items}
    terms = vocabulary().canonical_terms()
    found: list[str] = []
    for key, text in texts.items():
        item = by_id[key.split("|")[1]]
        final = correct_terms(text, terms, rules).text if rules is not None else text
        found.extend(
            f"{key} | {term} | {final}" for term in item.terms if not terms_right(final, [term])
        )
    return found


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("render", "hearing", "sweep", "speaking", "samples"))
    parser.add_argument("--samples-dir", type=Path)
    arguments = parser.parse_args()
    items = corpus()
    if arguments.step == "render":
        render_all(items)
        return
    if arguments.step == "samples":
        if arguments.samples_dir is None:
            parser.error("--samples-dir is required")
        for path in save_samples(arguments.samples_dir):
            print(path)
        return
    prompt = vocabulary().prompt()
    result: dict[str, object] = {}
    if arguments.step == "hearing":
        for model_key in MODELS:
            runs = {
                "no_glossary": TranscriptionRun("", "pt", HEARING_VOICES, False),
                "glossary": TranscriptionRun(prompt, "pt", HEARING_VOICES, False),
            }
            if model_key == "large":
                runs["glossary_auto_language"] = TranscriptionRun(
                    prompt, "auto", HEARING_VOICES, False
                )
            result[model_key] = transcribe_all(items, model_key, runs)
        result["prompt"] = prompt
    elif arguments.step == "speaking":
        kokoro_reader = ("kokoro:pm_alex",)
        runs = {
            "portuguese_reading_no_glossary": TranscriptionRun("", "pt", kokoro_reader, False),
            "english_reading_no_glossary": TranscriptionRun("", "pt", kokoro_reader, True),
            "portuguese_reading_glossary": TranscriptionRun(prompt, "pt", kokoro_reader, False),
            "english_reading_glossary": TranscriptionRun(prompt, "pt", kokoro_reader, True),
        }
        result["large"] = transcribe_all(items, "large", runs)
    else:
        subset = [item for item in items if item.item_id.startswith("en-")] + [
            item for item in items if item.item_id.startswith("pt-")
        ][:20]
        runs = {
            f"terms_{count}": TranscriptionRun(
                prompt_with(count), "pt", ("macos:Eddy", "kokoro:pm_alex"), False
            )
            for count in (0, 20, 40, 66, 100, 150)
        }
        result["large"] = transcribe_all(subset, "large", runs)
        result["prompt_lengths"] = {label: len(run.prompt) for label, run in runs.items()}
    path = results_dir() / f"english-{arguments.step}.json"
    path.write_text(json.dumps(result, indent=1, ensure_ascii=False))
    print(path)


if __name__ == "__main__":
    main()
