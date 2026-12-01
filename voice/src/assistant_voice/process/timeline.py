from dataclasses import dataclass, field

ECHO_TAIL_SECONDS = 0.3
KEPT_HISTORY_SECONDS = 60.0 * 5  # 5 min


@dataclass
class PlaybackInterval:
    speech_id: str
    start: float
    end: float


@dataclass
class PlaybackTimeline:
    intervals: list[PlaybackInterval] = field(default_factory=list)

    def extend(self, speech_id: str, now: float, seconds: float) -> None:
        last = self.intervals[-1] if self.intervals else None
        if last is not None and last.speech_id == speech_id and last.end >= now:
            last.end += seconds
            return
        start = max(now, last.end if last is not None else now)
        self.intervals.append(PlaybackInterval(speech_id, start, start + seconds))
        self.intervals = [
            interval for interval in self.intervals if interval.end >= now - KEPT_HISTORY_SECONDS
        ]

    def correct(self, speech_id: str, start: float | None, end: float | None) -> bool:
        for interval in self.intervals:
            if interval.speech_id == speech_id:
                interval.start = interval.start if start is None else start
                interval.end = interval.end if end is None else max(end, interval.start)
                return True
        return False

    def stop(self, now: float) -> None:
        for interval in self.intervals:
            if interval.end > now:
                interval.end = max(interval.start, now)

    def speech_at(self, moment: float, tail: float = ECHO_TAIL_SECONDS) -> str | None:
        for interval in reversed(self.intervals):
            if interval.start <= moment <= interval.end + tail:
                return interval.speech_id
        return None

    def overlaps(self, start: float, end: float, tail: float = ECHO_TAIL_SECONDS) -> bool:
        return any(
            interval.start <= end and start <= interval.end + tail for interval in self.intervals
        )

    def playing_until(self) -> float:
        return self.intervals[-1].end if self.intervals else 0.0
