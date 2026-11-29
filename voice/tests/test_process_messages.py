import json

import pytest

from assistant_voice.process.messages import CommandError, event, failure, parse_command, success


def test_command_line_is_parsed_with_its_id_and_params():
    command = parse_command(b'{"id": 7, "command": "speak", "params": {"text": "oi"}}')
    assert (command.request_id, command.name, command.params) == (7, "speak", {"text": "oi"})


@pytest.mark.parametrize(
    ("line", "code"),
    [
        (b"not json", "request.invalidJSON"),
        (b"[1]", "request.invalidJSON"),
        (b'{"id": 1}', "request.missingCommand"),
        (b'{"id": 1, "command": "speak", "params": []}', "request.invalidParams"),
    ],
)
def test_bad_lines_have_a_code(line, code):
    with pytest.raises(CommandError) as raised:
        parse_command(line)
    assert raised.value.code == code


def test_replies_and_events_are_one_json_line_each():
    assert json.loads(success("a", {"x": 1})) == {"id": "a", "ok": True, "result": {"x": 1}}
    error = json.loads(failure("a", CommandError("param.invalid", "bad", param="text")))
    assert error == {
        "id": "a",
        "ok": False,
        "error": {"code": "param.invalid", "message": "bad", "param": "text"},
    }
    line = event("wake", {"phrase": "ei Vega"}, moment=1.5)
    assert line.endswith(b"\n")
    assert line.count(b"\n") == 1
    assert json.loads(line) == {"event": "wake", "at": 1500, "data": {"phrase": "ei Vega"}}
