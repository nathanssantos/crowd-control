from collections.abc import Sequence

import numpy as np
import pytest

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm
from assistant_voice.process.engine import (
    EngineParts,
    PushToTalkError,
    PushToTalkRequest,
    VoiceEngine,
)
from assistant_voice.process.settings import VoiceSettings
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.transcription import Transcript
from assistant_voice.vad import VAD_FRAME_SAMPLES, SegmenterSettings

SPEECH_LEVEL = 1000
START = 1000.0
CONVERSATION_SILENCE_MS = 480


class ScriptedTranscriber:
    def __init__(self, name: str, texts: list[str]) -> None:
        self.name = name
        self.texts = texts
        self.prompts: list[str] = []
        self.seconds: list[float] = []

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript:
        self.prompts.append(prompt)
        self.seconds.append(pcm.seconds)
        if not self.texts:
            raise RuntimeError("no scripted transcript left")
        return Transcript(self.texts.pop(0), 0.1)


class Rig:
    def __init__(
        self, small: Sequence[str] = (), large: Sequence[str] = (), padding_ms: int = 0
    ) -> None:
        self.events: list[tuple[str, dict[str, object]]] = []
        self.small = ScriptedTranscriber("whisperSmall", list(small))
        self.large = ScriptedTranscriber("whisperLarge", list(large))
        self.preloads = 0
        self.now = START
        self.timeline = PlaybackTimeline()
        self.received = 0
        self.engine = VoiceEngine(
            EngineParts(
                vad_probability=lambda frame: 0.9 if np.abs(frame).max() >= SPEECH_LEVEL else 0.0,
                vad_reset=lambda: None,
                small=self.small,
                large=self.large,
                preload_large=self._preload,
                emit=lambda name, data: self.events.append((name, data)),
                timeline=self.timeline,
            ),
            settings=VoiceSettings(
                name="Vega",
                wake_phrases=("ei {nome}", "ô {nome}"),
                end_of_speech_ms=CONVERSATION_SILENCE_MS,
            ),
            segmenter_settings=SegmenterSettings(
                minimum_silence_ms=256, minimum_speech_ms=64, padding_ms=padding_ms
            ),
            clock=lambda: self.now,
        )
        self.engine.wake_listening = True

    def _preload(self) -> None:
        self.preloads += 1

    def feed(self, speech_seconds: float, silence_seconds: float = 0.5) -> None:
        for seconds, level in ((speech_seconds, SPEECH_LEVEL), (silence_seconds, 0)):
            frames = round(seconds * SPEECH_SAMPLE_RATE / VAD_FRAME_SAMPLES)
            for _ in range(frames):
                self.received += VAD_FRAME_SAMPLES
                self.engine.on_audio(
                    np.full(VAD_FRAME_SAMPLES, level, dtype=np.int16),
                    START + self.received / SPEECH_SAMPLE_RATE,
                )

    def names(self) -> list[str]:
        return [name for name, _ in self.events]

    def data(self, name: str) -> dict[str, object]:
        return next(data for event, data in self.events if event == name)


def without_evidence(data: dict[str, object]) -> dict[str, object]:
    return {key: value for key, value in data.items() if key != "evidence"}


def test_phrase_and_request_in_one_breath_give_one_wake_and_one_stripped_utterance():
    rig = Rig(small=["Ei, Vega, abre o lobby da loja."], large=["Ei, Vega, abre o loop da loja."])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "utterance"]
    assert rig.data("wake")["phrase"] == "ei Vega"
    assert rig.data("wake")["utteranceId"] == rig.data("utterance")["id"]
    assert rig.data("utterance")["text"] == "abre o loop da loja."
    assert rig.data("utterance")["source"] == "wake"


def test_request_falls_back_to_the_small_transcript_when_the_large_lost_the_phrase():
    rig = Rig(small=["Ei, Vega, pausa o loop."], large=["Pausa o loop."])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "pausa o loop."


def test_speech_without_the_phrase_gives_no_event():
    rig = Rig(small=["O build passou."])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.events == []


def test_nothing_is_transcribed_while_wake_listening_is_off():
    rig = Rig()
    rig.engine.wake_listening = False
    rig.feed(1.0)
    assert rig.engine.jobs.empty()


def test_phrase_alone_waits_for_the_request_and_preloads_the_large_model():
    rig = Rig(small=["Ô, Vega."], large=["Abre o loop da loja."])
    rig.feed(0.5)
    rig.engine.process_pending()
    assert rig.data("wake")["awaitingRequestUntil"] is not None
    assert rig.preloads == 1
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "speech.started", "speech.ended", "utterance"]
    assert rig.data("utterance")["source"] == "followUp"
    assert rig.data("utterance")["text"] == "Abre o loop da loja."


def test_after_the_follow_up_window_speech_goes_back_to_wake_listening():
    rig = Rig(small=["Ô, Vega.", "Abre o loop."])
    rig.engine.configure({"followUpSeconds": 0.2})
    rig.feed(0.5, silence_seconds=1.0)
    rig.engine.process_pending()
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake"]


def test_push_to_talk_transcribes_everything_between_open_and_close_with_its_terms():
    rig = Rig(large=["Refatora o useEffect."])
    rig.engine.open_push_to_talk(PushToTalkRequest("ptt-1", ("useEffect",)))
    rig.feed(1.0)
    assert rig.engine.close_push_to_talk() == "ptt-1"
    rig.engine.process_pending()
    assert rig.names() == ["speech.started", "speech.ended", "utterance"]
    assert without_evidence(rig.data("utterance")) | {"audioStartAt": 0, "audioEndAt": 0} == {
        "id": "ptt-1",
        "text": "Refatora o useEffect.",
        "rawText": "Refatora o useEffect.",
        "corrections": [],
        "source": "pushToTalk",
        "audioStartAt": 0,
        "audioEndAt": 0,
        "overlappedOwnSpeech": False,
        "model": "whisperLarge",
        "strippedTailCharacters": 0,
    }
    assert "useEffect" in rig.large.prompts[0]
    assert rig.preloads == 1


def test_push_to_talk_cannot_open_twice():
    rig = Rig()
    rig.engine.open_push_to_talk(PushToTalkRequest("a", ()))
    with pytest.raises(PushToTalkError):
        rig.engine.open_push_to_talk(PushToTalkRequest("b", ()))


def test_speech_over_the_assistant_is_signalled_before_any_transcription():
    rig = Rig(small=["Ei, Vega, para."], large=["para."])
    rig.timeline.extend("say-1", now=START, seconds=10.0)
    rig.feed(0.2, silence_seconds=0.0)
    assert rig.names() == ["speech.overAssistant", "speech.started"]
    assert rig.data("speech.overAssistant")["speechId"] == "say-1"
    assert rig.engine.jobs.empty()
    rig.feed(0.0, silence_seconds=0.5)
    rig.engine.process_pending()
    assert rig.data("utterance")["overlappedOwnSpeech"] is True


def test_speech_is_not_announced_while_only_wake_listening():
    rig = Rig(small=["O build passou."])
    rig.feed(1.0)
    assert "speech.started" not in rig.names()


def test_a_new_name_wakes_at_once_and_the_old_one_stops():
    rig = Rig(
        small=["Ei, Vega, abre o loop.", "Ei, Nina, abre o loop."], large=["Ei, Nina, abre o loop."]
    )
    rig.engine.configure({"name": "Nina"})
    rig.feed(1.0)
    rig.feed(1.0)
    rig.engine.process_pending()
    assert [data["phrase"] for name, data in rig.events if name == "wake"] == ["ei Nina"]


def test_a_failed_transcription_becomes_an_error_event():
    rig = Rig()
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["error"]
    assert rig.data("error")["code"] == "transcription.failed"


def test_the_utterance_brings_the_corrected_text_the_raw_text_and_each_correction():
    rig = Rig(large=["Roda o work flow loop no web port."])
    rig.engine.configure({"skills": ["workflow-loop"], "projects": ["web-port"]})
    rig.engine.open_push_to_talk(PushToTalkRequest("ptt-2", ()))
    rig.feed(1.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    utterance = rig.data("utterance")
    assert utterance["text"] == "Roda o workflow-loop no web-port."
    assert utterance["rawText"] == "Roda o work flow loop no web port."
    assert utterance["corrections"] == [
        {"heard": "work flow loop", "term": "workflow-loop", "rule": "joinedSpelling"},
        {"heard": "web port", "term": "web-port", "rule": "joinedSpelling"},
    ]


def test_push_to_talk_terms_are_corrected_only_for_that_utterance():
    rig = Rig(large=["Chama o use effect.", "Chama o use effect."])
    rig.engine.open_push_to_talk(PushToTalkRequest("a", ("useEffect",)))
    rig.feed(1.0)
    rig.engine.close_push_to_talk()
    rig.engine.open_push_to_talk(PushToTalkRequest("b", ()))
    rig.feed(1.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    texts = [data["text"] for name, data in rig.events if name == "utterance"]
    assert texts == ["Chama o useEffect.", "Chama o use effect."]


def test_a_tap_closes_itself_when_the_person_stops_speaking():
    rig = Rig(large=["Pausa o loop."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-1", (), mode="tap"))
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["speech.started", "speech.ended", "ptt.closed", "utterance"]
    assert rig.data("ptt.closed") == {"id": "tap-1", "reason": "speechEnded"}
    assert rig.data("utterance")["id"] == "tap-1"
    with pytest.raises(PushToTalkError):
        rig.engine.close_push_to_talk()


def test_a_hold_stays_open_after_the_person_stops_speaking():
    rig = Rig(large=["Pausa o loop."])
    rig.engine.open_push_to_talk(PushToTalkRequest("hold-1", ()))
    rig.feed(1.0)
    rig.engine.process_pending()
    assert "ptt.closed" not in rig.names()
    assert rig.engine.close_push_to_talk() == "hold-1"


def test_a_tap_with_no_speech_times_out_without_an_utterance():
    rig = Rig()
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-2", (), mode="tap", timeout_seconds=3.0))
    rig.feed(0.0, silence_seconds=0.5)
    rig.now = START + 3.5
    rig.engine.expire_push_to_talk()
    rig.engine.process_pending()
    assert rig.names() == ["ptt.closed"]
    assert rig.data("ptt.closed") == {"id": "tap-2", "reason": "timeout"}


def test_a_tap_that_heard_speech_does_not_time_out_while_the_person_talks():
    rig = Rig()
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-3", (), mode="tap", timeout_seconds=0.1))
    rig.feed(1.0, silence_seconds=0.0)
    rig.now = START + 5.0
    rig.engine.expire_push_to_talk()
    assert "ptt.closed" not in rig.names()


def test_an_unknown_push_to_talk_mode_is_refused():
    with pytest.raises(PushToTalkError):
        Rig().engine.open_push_to_talk(PushToTalkRequest("x", (), mode="latch"))


def test_a_lone_phrase_whatever_its_spelling_wakes_and_brings_no_request():
    rig = Rig(small=["E aí, Vega."])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake"]
    assert rig.data("wake")["utteranceId"] is None
    assert rig.data("wake")["awaitingRequestUntil"] is not None
    assert rig.preloads == 1


def test_the_large_transcript_with_only_interjections_after_the_phrase_is_dropped():
    rig = Rig(small=["Ei, Vega, e aí tudo."], large=["Ei, Vega, e aí?"])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "utterance.dropped"]
    assert rig.data("utterance.dropped")["reason"] == "wakePhraseOnly"


def test_the_phrase_alone_in_a_push_to_talk_is_a_wake_and_a_dropped_utterance():
    rig = Rig(large=["E aí, Vega."])
    rig.engine.open_push_to_talk(PushToTalkRequest("ptt-9", ()))
    rig.feed(1.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert [name for name in rig.names() if name not in ("speech.started", "speech.ended")] == [
        "wake",
        "utterance.dropped",
    ]
    assert rig.data("wake")["source"] == "pushToTalk"
    assert without_evidence(rig.data("utterance.dropped")) == {
        "id": "ptt-9",
        "source": "pushToTalk",
        "reason": "wakePhraseOnly",
        "rawText": "E aí, Vega.",
    }


def test_a_push_to_talk_that_starts_with_the_phrase_has_it_stripped():
    rig = Rig(large=["Ei, Vega, pausa o loop."])
    rig.engine.open_push_to_talk(PushToTalkRequest("ptt-10", ()))
    rig.feed(1.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "pausa o loop."


def test_an_interjection_alone_in_a_follow_up_is_silent_and_the_window_stays_open():
    rig = Rig(small=["Ô, Vega."], large=["E aí?", "Abre o loop."])
    rig.feed(0.5)
    rig.engine.process_pending()
    rig.feed(0.5)
    rig.engine.process_pending()
    rig.feed(1.0)
    rig.engine.process_pending()
    utterances = [data["text"] for name, data in rig.events if name == "utterance"]
    assert utterances == ["Abre o loop."]
    assert "utterance.dropped" not in rig.names()


def test_a_real_short_sentence_in_a_follow_up_passes():
    rig = Rig(small=["Ô, Vega."], large=["E aí, tudo certo?"])
    rig.feed(0.5)
    rig.engine.process_pending()
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "E aí, tudo certo?"


def test_clicks_that_open_the_detector_are_not_speech_and_close_what_they_announced():
    rig = Rig()
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-n", (), mode="tap", timeout_seconds=30.0))
    for _ in range(3):
        rig.feed(0.032, silence_seconds=0.6)
    assert "ptt.closed" not in rig.names()
    assert rig.names().count("speech.started") == rig.names().count("speech.ended")
    assert all(data.get("voiced") is False for name, data in rig.events if name == "speech.ended")
    assert rig.engine.jobs.empty()


def test_a_tap_sends_only_the_speech_not_the_wait_before_it():
    rig = Rig(large=["Pausa o loop."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-cut", (), mode="tap"))
    rig.feed(0.0, silence_seconds=3.0)
    rig.feed(1.0)
    job = rig.engine.jobs.get_nowait()
    assert job.pcm.seconds < 2.0


def test_closing_a_tap_mid_speech_sends_only_that_speech_and_never_hears_it_again():
    rig = Rig(small=["e fecha a aba."], large=["Abre o painel."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-closed", (), mode="tap"))
    rig.feed(0.0, silence_seconds=3.0)
    rig.feed(1.0, silence_seconds=0.0)
    assert rig.engine.close_push_to_talk() == "tap-closed"
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["speech.started", "speech.ended", "utterance"]
    assert rig.data("speech.ended")["voiced"] is False
    assert rig.data("utterance")["text"] == "Abre o painel."
    assert rig.large.seconds == [pytest.approx(1.0, abs=0.05)]
    assert rig.small.seconds == [pytest.approx(1.0, abs=0.05)]


def test_closing_a_hold_mid_speech_still_sends_everything_since_the_press():
    rig = Rig(large=["Abre o painel."])
    rig.engine.open_push_to_talk(PushToTalkRequest("hold-closed", ()))
    rig.feed(0.0, silence_seconds=1.0)
    rig.feed(1.0, silence_seconds=0.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "Abre o painel."
    assert rig.large.seconds == [pytest.approx(2.0, abs=0.05)]


def test_a_hold_longer_than_two_minutes_is_transcribed_from_its_press():
    rig = Rig(large=["Abre o painel e revisa a fila inteira."])
    rig.engine.open_push_to_talk(PushToTalkRequest("long-hold", ()))
    rig.feed(150.0, silence_seconds=1.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "Abre o painel e revisa a fila inteira."
    assert rig.large.seconds == [pytest.approx(151.0, abs=0.05)]


def test_a_hold_with_almost_no_voice_is_dropped_before_the_whisper():
    rig = Rig()
    rig.engine.open_push_to_talk(PushToTalkRequest("hold-n", ()))
    rig.feed(0.064, silence_seconds=2.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert without_evidence(rig.data("utterance.dropped")) == {
        "id": "hold-n",
        "source": "pushToTalk",
        "reason": "littleVoice",
        "rawText": "",
    }
    assert rig.large.prompts == []


@pytest.mark.parametrize(
    ("heard", "reason"),
    [
        ('"Fortem, hvað er það?" ' * 14, "repetitionLoop"),
        ("Fortem, hvað er það?", "foreignLanguage"),
        ("*sad music*", "notSpeech"),
        ("ENDE", "notSpeech"),
    ],
)
def test_what_is_not_a_request_never_reaches_the_brain(heard, reason):
    rig = Rig(large=[heard])
    rig.engine.open_push_to_talk(PushToTalkRequest("ptt-x", ()))
    rig.feed(1.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert "utterance" not in rig.names()
    assert rig.data("utterance.dropped")["reason"] == reason


def test_a_screened_request_after_the_phrase_is_dropped_too():
    rig = Rig(small=["Ei, Vega, abre o loop."], large=["abre o loop " * 5])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "utterance.dropped"]
    assert rig.data("utterance.dropped")["reason"] == "repetitionLoop"


def test_a_speech_cut_by_the_end_of_a_capture_does_not_swallow_the_start_of_the_next_one():
    rig = Rig()
    rig.timeline.extend("long-2", START, 3600.0)
    rig.feed(0.5, silence_seconds=0.0)
    assert rig.names() == ["speech.overAssistant", "speech.started"]
    rig.engine.reset_stream()
    assert rig.names()[-1] == "speech.ended"
    assert rig.events[-1][1]["voiced"] is False
    rig.feed(0.0, silence_seconds=0.1)
    rig.feed(0.5, silence_seconds=0.0)
    assert rig.names().count("speech.overAssistant") == 2
    assert rig.names().count("speech.started") == 2


def test_without_the_reset_the_cut_speech_swallows_the_next_one():
    rig = Rig()
    rig.timeline.extend("long-2", START, 3600.0)
    rig.feed(0.5, silence_seconds=0.0)
    rig.feed(0.0, silence_seconds=0.1)
    rig.feed(0.5, silence_seconds=0.0)
    assert rig.names().count("speech.started") == 1


def test_a_pause_shorter_than_the_conversation_silence_keeps_the_tap_open():
    rig = Rig(large=["Abre o YouTube e procura os vídeos do GTA."])
    rig.engine.configure({"endOfSpeechMs": 1000})
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-pause", (), mode="tap"))
    rig.feed(1.0, silence_seconds=0.8)
    assert "ptt.closed" not in rig.names()
    rig.feed(1.0, silence_seconds=1.1)
    rig.engine.process_pending()
    assert rig.data("ptt.closed")["reason"] == "speechEnded"
    assert rig.data("utterance")["text"] == "Abre o YouTube e procura os vídeos do GTA."
    assert rig.engine.jobs.empty()


def test_a_tap_can_ask_for_a_short_silence_for_a_quick_answer():
    rig = Rig(large=["Pode."])
    rig.engine.configure({"endOfSpeechMs": 1000})
    rig.engine.open_push_to_talk(
        PushToTalkRequest("tap-answer", (), mode="tap", end_of_speech_ms=400)
    )
    rig.feed(0.4, silence_seconds=0.45)
    assert rig.data("ptt.closed")["reason"] == "speechEnded"


def test_wake_listening_keeps_its_quick_silence():
    rig = Rig(small=["Ei, Vega, abre o loop."], large=["abre o loop."])
    rig.engine.configure({"endOfSpeechMs": 3000})
    rig.feed(1.0, silence_seconds=0.3)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "utterance"]


def test_speech_over_the_assistant_closes_with_the_quick_silence():
    rig = Rig(large=["Para."])
    rig.engine.configure({"endOfSpeechMs": 3000})
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-stop", (), mode="tap"))
    rig.timeline.extend("say-9", now=START, seconds=10.0)
    rig.feed(0.4, silence_seconds=0.3)
    assert rig.data("ptt.closed")["reason"] == "speechEnded"


def test_speech_after_an_utterance_in_a_new_tap_is_announced_at_once_and_arrives_whole():
    rig = Rig(large=["Abre o YouTube.", "E procura os vídeos do GTA."])
    rig.engine.open_push_to_talk(PushToTalkRequest("first", (), mode="tap"))
    rig.feed(1.0, silence_seconds=0.6)
    rig.engine.open_push_to_talk(PushToTalkRequest("second", (), mode="tap"))
    events_before = len(rig.events)
    rig.feed(0.1, silence_seconds=0.0)
    assert rig.names()[events_before:] == ["speech.started"]
    rig.feed(1.4, silence_seconds=0.6)
    rig.engine.process_pending()
    second = next(
        data for name, data in rig.events if name == "utterance" and data["id"] == "second"
    )
    assert second["text"] == "E procura os vídeos do GTA."
    audio_start, audio_end = second["audioStartAt"], second["audioEndAt"]
    assert isinstance(audio_start, int)
    assert isinstance(audio_end, int)
    assert audio_end - audio_start >= 1400


def test_a_continuation_tap_drops_a_lone_filler_and_a_plain_tap_keeps_it():
    rig = Rig(large=["Um.", "Um."])
    rig.engine.open_push_to_talk(PushToTalkRequest("cont", (), mode="tap", continuation=True))
    rig.feed(0.5, silence_seconds=0.6)
    rig.engine.open_push_to_talk(PushToTalkRequest("plain", (), mode="tap"))
    rig.feed(0.5, silence_seconds=0.6)
    rig.engine.process_pending()
    assert without_evidence(rig.data("utterance.dropped")) == {
        "id": "cont",
        "source": "pushToTalk",
        "reason": "fillerOnly",
        "rawText": "Um.",
    }
    assert rig.data("utterance")["id"] == "plain"


def test_wake_diagnostics_are_off_by_default_and_say_nothing():
    rig = Rig(small=["O build passou."])
    rig.feed(1.0)
    rig.engine.process_pending()
    assert "wake.heard" not in rig.names()


def test_wake_diagnostics_say_what_was_heard_and_why_it_did_not_wake():
    rig = Rig(small=["E está.", "Ei, Vega."])
    rig.engine.set_wake_diagnostics(True)
    rig.feed(1.0)
    rig.engine.process_pending()
    rig.feed(1.0)
    rig.engine.process_pending()
    heard = [data for name, data in rig.events if name == "wake.heard"]
    assert [(item["outcome"], item["text"]) for item in heard] == [
        ("noWakePhrase", "E está."),
        ("woke", "Ei, Vega."),
    ]
    seconds = heard[0]["seconds"]
    assert isinstance(seconds, float)
    assert seconds > 0.9


def test_wake_diagnostics_report_speech_the_detector_threw_away():
    rig = Rig()
    rig.engine.set_wake_diagnostics(True)
    rig.feed(0.032)
    assert [data["outcome"] for name, data in rig.events if name == "wake.heard"] == [
        "tooLittleVoice"
    ]
    assert rig.data("wake.heard")["text"] is None


def test_wake_diagnostics_turn_themselves_off_after_five_minutes():
    rig = Rig(small=["O build passou.", "O build passou."])
    until = rig.engine.set_wake_diagnostics(True)
    assert until == START + 300
    rig.now = START + 301
    rig.feed(1.0)
    rig.engine.process_pending()
    assert ("wake.diagnostics", {"enabled": False, "reason": "expired"}) in rig.events
    assert "wake.heard" not in rig.names()
    assert rig.engine.wake_diagnostics_until is None


def test_wake_diagnostics_can_be_turned_off_by_hand():
    rig = Rig(small=["O build passou."])
    rig.engine.set_wake_diagnostics(True)
    assert rig.engine.set_wake_diagnostics(False) is None
    rig.feed(1.0)
    rig.engine.process_pending()
    assert "wake.heard" not in rig.names()


QUIET_EDGES_MS = 150


def test_a_short_lone_phrase_the_small_whisper_missed_is_heard_again_with_the_phrases_as_prompt():
    rig = Rig(small=["E está.", "Ei, Vega."], padding_ms=QUIET_EDGES_MS)
    rig.feed(0.0, 0.3)
    rig.feed(0.6)
    rig.engine.process_pending()
    assert rig.names() == ["wake"]
    assert rig.data("wake")["text"] == "Ei, Vega."
    assert rig.small.prompts == [rig.engine.settings.wake_prompt, "Ei, Vega. Ô, Vega."]


def test_the_phrase_prompt_echoed_twice_does_not_wake():
    rig = Rig(small=["E está.", "Ei, Vega. Ô, Vega."], padding_ms=QUIET_EDGES_MS)
    rig.feed(0.0, 0.3)
    rig.feed(0.6)
    rig.engine.process_pending()
    assert "wake" not in rig.names()


def test_speech_that_runs_on_past_its_edges_is_not_heard_again():
    rig = Rig(small=["E está."], padding_ms=0)
    rig.feed(0.6)
    rig.engine.process_pending()
    assert len(rig.small.prompts) == 1
    assert "wake" not in rig.names()


def test_a_long_utterance_without_the_phrase_is_not_heard_again():
    rig = Rig(small=["O build passou e o deploy também."], padding_ms=QUIET_EDGES_MS)
    rig.feed(0.0, 0.3)
    rig.feed(1.6)
    rig.engine.process_pending()
    assert len(rig.small.prompts) == 1


def test_a_lone_reply_word_is_not_heard_again_as_a_wake_phrase():
    rig = Rig(small=["Ok."], padding_ms=QUIET_EDGES_MS)
    rig.feed(0.0, 0.3)
    rig.feed(0.5)
    rig.engine.process_pending()
    assert len(rig.small.prompts) == 1
    assert "wake" not in rig.names()


def test_wake_diagnostics_show_the_second_hearing_of_a_lone_phrase():
    rig = Rig(small=["Opsar.", "Ô, Vega."], padding_ms=QUIET_EDGES_MS)
    rig.engine.set_wake_diagnostics(True)
    rig.feed(0.0, 0.3)
    rig.feed(0.6)
    rig.engine.process_pending()
    heard = rig.data("wake.heard")
    assert (heard["outcome"], heard["text"], heard["lonePhraseText"]) == (
        "woke",
        "Opsar.",
        "Ô, Vega.",
    )


def test_a_phantom_thanks_on_the_least_voice_the_detector_lets_through_never_reaches_the_brain():
    rig = Rig(large=["Obrigado."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-phantom", (), mode="tap"))
    rig.feed(0.2)
    rig.engine.process_pending()
    assert "utterance" not in rig.names()
    assert without_evidence(rig.data("utterance.dropped")) == {
        "id": "tap-phantom",
        "source": "pushToTalk",
        "reason": "phantomPhrase",
        "rawText": "Obrigado.",
    }


def test_a_thanks_said_with_a_full_voice_in_the_conversation_window_is_delivered():
    rig = Rig(large=["Obrigado."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-thanks", (), mode="tap"))
    rig.feed(0.8)
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "Obrigado."


def test_a_held_push_to_talk_counts_only_the_voice_not_the_silence_around_it():
    rig = Rig(large=["Obrigado."])
    rig.engine.open_push_to_talk(PushToTalkRequest("hold-phantom", ()))
    rig.feed(0.0, silence_seconds=2.0)
    rig.feed(0.2, silence_seconds=2.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    assert rig.data("utterance.dropped")["reason"] == "phantomPhrase"


def test_a_phantom_after_a_lone_wake_phrase_is_dropped_with_an_event():
    rig = Rig(small=["Ô, Vega."], large=["Tchau."])
    rig.feed(0.5)
    rig.engine.process_pending()
    rig.feed(0.2)
    rig.engine.process_pending()
    assert "utterance" not in rig.names()
    assert rig.data("utterance.dropped")["source"] == "followUp"
    assert rig.data("utterance.dropped")["reason"] == "phantomPhrase"


def test_a_phantom_glued_to_a_short_wake_phrase_is_dropped_after_the_wake():
    rig = Rig(small=["Ei, Vega, obrigado."], large=["Ei, Vega, obrigado."])
    rig.feed(0.3)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "utterance.dropped"]
    assert rig.data("utterance.dropped")["reason"] == "phantomPhrase"


def test_a_wake_phrase_and_a_thanks_said_in_full_deliver_the_thanks():
    rig = Rig(small=["Ei, Vega, obrigado."], large=["Ei, Vega, obrigado."])
    rig.feed(1.2)
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "obrigado."


OWNER_REQUEST = "Quando eu colo uma imagem, ela aparece no campo com um X do lado para remover."
OWNER_CREDIT_TAIL = " Legenda por Sônia Ruberti"


def test_a_subtitle_credit_whisper_added_after_a_real_request_is_cut_and_only_its_length_sent():
    rig = Rig(large=[OWNER_REQUEST + OWNER_CREDIT_TAIL])
    rig.engine.open_push_to_talk(PushToTalkRequest("ptt-credit", ()))
    rig.feed(3.0)
    rig.engine.close_push_to_talk()
    rig.engine.process_pending()
    utterance = rig.data("utterance")
    assert utterance["text"] == OWNER_REQUEST
    assert utterance["rawText"] == OWNER_REQUEST
    assert utterance["strippedTailCharacters"] == len(OWNER_CREDIT_TAIL)
    assert "Sônia" not in repr(rig.events)


def test_a_subtitle_credit_after_a_request_with_the_wake_phrase_is_cut_too():
    rig = Rig(
        small=["Ei, Vega, abre o loop da loja."],
        large=["Ei, Vega, abre o loop da loja. Legendas pela comunidade Amara.org"],
    )
    rig.feed(2.0)
    rig.engine.process_pending()
    assert rig.names() == ["wake", "utterance"]
    assert rig.data("utterance")["text"] == "abre o loop da loja."


@pytest.mark.parametrize(
    "credit", ["Legenda por Sônia Ruberti", "Legendas pela comunidade Amara.org."]
)
def test_a_subtitle_credit_alone_is_dropped_whatever_the_voice(credit):
    rig = Rig(large=[credit])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-credit", (), mode="tap"))
    rig.feed(2.0)
    rig.engine.process_pending()
    assert "utterance" not in rig.names()
    assert without_evidence(rig.data("utterance.dropped")) == {
        "id": "tap-credit",
        "source": "pushToTalk",
        "reason": "subtitleCredit",
        "rawText": credit,
    }


def test_a_request_that_only_mentions_a_caption_is_delivered_whole():
    rig = Rig(large=["Abre o loop. A legenda do botão está errada."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-caption", (), mode="tap"))
    rig.feed(2.0)
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "Abre o loop. A legenda do botão está errada."
    assert rig.data("utterance")["strippedTailCharacters"] == 0


def test_a_normal_request_on_the_least_voice_is_untouched_by_the_phantom_screen():
    rig = Rig(large=["Abre o loop."])
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-short", (), mode="tap"))
    rig.feed(0.2)
    rig.engine.process_pending()
    assert rig.data("utterance")["text"] == "Abre o loop."


def test_a_phantom_in_the_window_that_opens_right_after_the_assistant_spoke_is_dropped():
    rig = Rig(large=["Obrigado."])
    rig.timeline.extend("answer-1", START, 0.3)
    rig.feed(0.0, silence_seconds=0.7)
    rig.engine.open_push_to_talk(PushToTalkRequest("follow-up-tap", (), mode="tap"))
    rig.feed(0.2)
    rig.engine.process_pending()
    assert "utterance" not in rig.names()
    assert rig.data("utterance.dropped")["reason"] == "phantomPhrase"


def test_a_delivered_utterance_and_a_dropped_one_carry_the_evidence_of_their_own_audio():
    rig = Rig(large=["Abre o loop.", "Obrigado."])
    rig.feed(0.0, silence_seconds=1.0)
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-full", (), mode="tap"))
    rig.feed(0.5)
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-thin", (), mode="tap"))
    rig.feed(0.2)
    rig.engine.process_pending()
    delivered = rig.data("utterance")["evidence"]
    dropped = rig.data("utterance.dropped")["evidence"]
    assert delivered == {
        "voicedFrames": 16,
        "speechProbability": 0.9,
        "levelDb": pytest.approx(-30.3, abs=0.1),
        "floorDb": -120.0,
        "snrDb": pytest.approx(89.7, abs=0.1),
    }
    assert isinstance(dropped, dict)
    assert dropped["voicedFrames"] == 6


FAN_LEVEL = 600
FAINT_SPEECH_LEVEL = 1000
CLEAR_SPEECH_LEVEL = 3000


def feed_level(rig: Rig, seconds: float, level: int) -> None:
    for _ in range(round(seconds * SPEECH_SAMPLE_RATE / VAD_FRAME_SAMPLES)):
        rig.received += VAD_FRAME_SAMPLES
        rig.engine.on_audio(
            np.full(VAD_FRAME_SAMPLES, level, dtype=np.int16),
            START + rig.received / SPEECH_SAMPLE_RATE,
        )


def speak_over_the_fan(rig: Rig, level: int) -> None:
    feed_level(rig, 3.0, FAN_LEVEL)
    rig.engine.open_push_to_talk(PushToTalkRequest("tap-fan", (), mode="tap"))
    feed_level(rig, 0.8, level)
    feed_level(rig, 0.6, FAN_LEVEL)
    rig.engine.process_pending()


def test_a_thanks_that_barely_rises_above_the_fan_never_reaches_the_brain():
    rig = Rig(large=["Obrigado."])
    speak_over_the_fan(rig, FAINT_SPEECH_LEVEL)
    assert "utterance" not in rig.names()
    dropped = rig.data("utterance.dropped")
    assert (dropped["reason"], dropped["rawText"]) == ("faintSpeech", "Obrigado.")
    assert dropped["evidence"] == {
        "voicedFrames": 25,
        "speechProbability": 0.9,
        "levelDb": pytest.approx(-30.3, abs=0.1),
        "floorDb": pytest.approx(-34.7, abs=0.1),
        "snrDb": pytest.approx(4.4, abs=0.1),
    }


def test_a_thanks_said_clearly_over_the_same_fan_is_delivered():
    rig = Rig(large=["Obrigado."])
    speak_over_the_fan(rig, CLEAR_SPEECH_LEVEL)
    assert rig.data("utterance")["text"] == "Obrigado."


def test_a_long_mixed_request_at_the_same_faint_level_is_delivered():
    rig = Rig(large=["Faz o merge do PR e o deploy no Claude Code."])
    speak_over_the_fan(rig, FAINT_SPEECH_LEVEL)
    assert rig.data("utterance")["text"] == "Faz o merge do PR e o deploy no Claude Code."
