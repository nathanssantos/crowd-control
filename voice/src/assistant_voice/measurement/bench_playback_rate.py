import time

import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, pcm16_to_float, read_wav, resample, write_wav
from assistant_voice.defaults import DEFAULT_VOICES
from assistant_voice.measurement.corpus import ANSWERS
from assistant_voice.measurement.process_stats import save_result
from assistant_voice.paths import samples_dir

SPEECH_BAND_LIMIT_HZ = SPEECH_SAMPLE_RATE // 2


def energy_share_above(samples: np.ndarray, sample_rate: int, cutoff_hz: int) -> float:
    spectrum = np.abs(np.fft.rfft(pcm16_to_float(samples))) ** 2
    frequencies = np.fft.rfftfreq(len(samples), 1 / sample_rate)
    return float(spectrum[frequencies > cutoff_hz].sum() / spectrum.sum())


def main() -> None:
    rows = {}
    for voice in DEFAULT_VOICES:
        for label in ANSWERS:
            source = samples_dir() / f"{voice}-{label}.wav"
            pcm = read_wav(source)
            started = time.perf_counter()
            narrowed = resample(pcm, SPEECH_SAMPLE_RATE)
            elapsed = time.perf_counter() - started
            target = samples_dir() / "16khz" / f"{voice}-{label}.wav"
            write_wav(target, narrowed)
            rows[f"{voice}-{label}"] = {
                "audio_seconds": round(pcm.seconds, 2),
                "energy_share_above_8_khz": round(
                    energy_share_above(pcm.samples, pcm.sample_rate, SPEECH_BAND_LIMIT_HZ), 5
                ),
                "resample_milliseconds": round(elapsed * 1000, 2),
                "narrowed_copy": str(target),
            }
    print(save_result("playback-rate", rows))


if __name__ == "__main__":
    main()
