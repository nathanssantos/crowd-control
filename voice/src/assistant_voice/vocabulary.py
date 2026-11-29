import importlib.resources
from collections.abc import Iterable
from dataclasses import dataclass
from functools import cache

from assistant_voice.glossary import build_initial_prompt

SKILL = "skill"
PROJECT = "project"
SESSION = "session"
DEVELOPMENT = "development"
EXTRA = "extra"
DEVELOPMENT_TERMS_FILE = "development_terms.txt"
VOCABULARY_PROMPT_BUDGET = 700


@dataclass(frozen=True)
class Term:
    canonical: str
    kind: str

    @property
    def spoken(self) -> str:
        return " ".join(self.canonical.replace("-", " ").replace("_", " ").split())


@cache
def development_terms() -> tuple[str, ...]:
    text = (
        importlib.resources.files("assistant_voice.data")
        .joinpath(DEVELOPMENT_TERMS_FILE)
        .read_text()
    )
    return tuple(line.strip() for line in text.splitlines() if line.strip())


def _clean(values: Iterable[str]) -> list[str]:
    return [" ".join(value.split()) for value in values if value.strip()]


@dataclass(frozen=True)
class Vocabulary:
    terms: tuple[Term, ...]

    @classmethod
    def build(
        cls,
        *,
        skills: Iterable[str] = (),
        projects: Iterable[str] = (),
        sessions: Iterable[str] = (),
        extra: Iterable[str] = (),
        focus_project: str = "",
    ) -> "Vocabulary":
        ordered_projects = sorted(
            _clean(projects), key=lambda project: project.casefold() != focus_project.casefold()
        )
        groups = (
            (EXTRA, _clean(extra)),
            (PROJECT, ordered_projects),
            (SKILL, _clean(skills)),
            (SESSION, _clean(sessions)),
            (DEVELOPMENT, list(development_terms())),
        )
        seen: set[str] = set()
        terms: list[Term] = []
        for kind, values in groups:
            for value in values:
                if value.casefold() not in seen:
                    seen.add(value.casefold())
                    terms.append(Term(value, kind))
        return cls(tuple(terms))

    def without_development(self) -> "Vocabulary":
        return Vocabulary(tuple(term for term in self.terms if term.kind != DEVELOPMENT))

    def canonical_terms(self) -> tuple[str, ...]:
        return tuple(term.canonical for term in self.terms)

    def spoken_english_terms(self) -> tuple[Term, ...]:
        return tuple(term for term in self.terms if term.kind != SESSION)

    def prompt(
        self, *, leading: Iterable[str] = (), character_budget: int = VOCABULARY_PROMPT_BUDGET
    ) -> str:
        return build_initial_prompt(
            extra_terms=(*leading, *self.canonical_terms()), character_budget=character_budget
        )
