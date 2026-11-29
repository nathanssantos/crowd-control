import io
import re
import sys
import tokenize
from pathlib import Path

ALLOWED_COMMENTS = (
    re.compile(r"^#\s*noqa\b.*--\s*\S"),
    re.compile(r"^#\s*type:\s*ignore\b.*--\s*\S"),
    re.compile(r"^#\s*MOCK:"),
    re.compile(r"^#\s*TODO\([A-Z][A-Z0-9]*-\d+\)"),
)
QUANTITY = re.compile(r"^#\s*[\d.,]+(?: ?[A-Za-zµ%]+)?$")
ARITHMETIC = re.compile(r"\d\s*[*+\-/]\s*\d")
FIRST_LINE = 1


def _is_allowed(token: tokenize.TokenInfo) -> bool:
    text = token.string
    if token.start[0] == FIRST_LINE and text.startswith("#!"):
        return True
    if any(pattern.match(text) for pattern in ALLOWED_COMMENTS):
        return True
    code_before = token.line[: token.start[1]]
    return bool(QUANTITY.match(text)) and bool(ARITHMETIC.search(code_before))


def comment_lines(source: str) -> list[int]:
    tokens = tokenize.generate_tokens(io.StringIO(source).readline)
    return [
        token.start[0]
        for token in tokens
        if token.type == tokenize.COMMENT and not _is_allowed(token)
    ]


def main(folders: list[str]) -> int:
    found = [
        f"{path}:{line}"
        for folder in folders
        for path in sorted(Path(folder).rglob("*.py"))
        for line in comment_lines(path.read_text(encoding="utf-8"))
    ]
    for location in found:
        print(f"{location}: no comments: put the meaning in a name, a test name or docs/.")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
