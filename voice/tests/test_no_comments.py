from pathlib import Path

from no_comments import comment_lines, main


def test_code_without_comments_passes():
    assert comment_lines('value = "a # inside a string"\n') == []


def test_a_comment_line_and_a_trailing_comment_are_refused():
    assert comment_lines("# why\nvalue = 1  # what\n") == [1, 2]


def test_the_shebang_passes_only_on_the_first_line():
    assert comment_lines("#!/usr/bin/env python3\nvalue = 1\n") == []
    assert comment_lines("value = 1\n#!/usr/bin/env python3\n") == [2]


def test_a_suppression_passes_only_with_its_reason():
    assert comment_lines("import os  # noqa: F401 -- re-exported for the CLI\n") == []
    assert comment_lines("import os  # noqa: F401\n") == [1]
    assert comment_lines("value = call()  # type: ignore[no-any-return] -- untyped library\n") == []
    assert comment_lines("value = call()  # type: ignore\n") == [1]


def test_mock_and_ticket_markers_pass():
    assert comment_lines("# MOCK: canned transcript\n# TODO(CC-12) wire the real one\n") == []
    assert comment_lines("# TODO wire the real one\n") == [1]


def test_the_result_of_arithmetic_passes_only_after_arithmetic():
    assert comment_lines("LIMIT = 100 * 1024 * 1024  # 100 MB\n") == []
    assert comment_lines("LIMIT = 104857600  # 100 MB\n") == [1]
    assert comment_lines("LIMIT = 60 * 15  # fifteen minutes\n") == [1]


def test_main_reports_each_location_and_fails(tmp_path: Path, capsys):
    (tmp_path / "clean.py").write_text("value = 1\n", encoding="utf-8")
    nested = tmp_path / "nested"
    nested.mkdir()
    (nested / "noisy.py").write_text("value = 1\n# why\n", encoding="utf-8")
    assert main([str(tmp_path)]) == 1
    assert capsys.readouterr().out == (
        f"{nested / 'noisy.py'}:2: no comments: put the meaning in a name, a test name or docs/.\n"
    )


def test_main_passes_on_folders_without_comments(tmp_path: Path):
    (tmp_path / "clean.py").write_text("value = 1\n", encoding="utf-8")
    assert main([str(tmp_path)]) == 0
