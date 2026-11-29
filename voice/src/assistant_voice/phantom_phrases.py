from assistant_voice.audio import SPEECH_SAMPLE_RATE
from assistant_voice.lone_phrase import syllables
from assistant_voice.text_folding import fold_text
from assistant_voice.vad import VAD_FRAME_SAMPLES

PHANTOM_PHRASE = "phantomPhrase"
PORTUGUESE_PHANTOM_PHRASES = (
    "Obrigado.",
    "Obrigada.",
    "Muito obrigado.",
    "Muito obrigada.",
    "Obrigado por assistir.",
    "Obrigada por assistir.",
    "Obrigado pela atenção.",
    "Obrigada pela atenção.",
    "Legendas pela comunidade Amara.org",
    "Transcrição e legendas pela comunidade Amara.org",
    "Legenda Adriana Zanotto",
    "Inscreva-se no canal.",
    "Até a próxima.",
    "Até mais.",
    "Tchau.",
    "Tchau, tchau.",
    "Valeu.",
)
ENGLISH_PHANTOM_PHRASES = (
    "Thank you.",
    "Thank you very much.",
    "Thanks for watching.",
    "Thank you for watching.",
    "Please subscribe.",
    "Subscribe to the channel.",
    "Bye.",
    "Bye-bye.",
)
PHANTOM_PHRASES = frozenset(
    fold_text(phrase) for phrase in (*PORTUGUESE_PHANTOM_PHRASES, *ENGLISH_PHANTOM_PHRASES)
)
VOICED_FRAME_SECONDS = VAD_FRAME_SAMPLES / SPEECH_SAMPLE_RATE
MINIMUM_VOICED_SECONDS_PER_SYLLABLE = 0.08
MINIMUM_PHANTOM_VOICED_FRAMES = 7


def is_phantom_phrase(text: str) -> bool:
    return fold_text(text) in PHANTOM_PHRASES


def voice_carries(transcript: str, voiced_frames: int) -> bool:
    needed = syllables(transcript) * MINIMUM_VOICED_SECONDS_PER_SYLLABLE
    return (
        voiced_frames >= MINIMUM_PHANTOM_VOICED_FRAMES
        and voiced_frames * VOICED_FRAME_SECONDS >= needed
    )


def screen_phantom(request: str, transcript: str, voiced_frames: int) -> str:
    if is_phantom_phrase(request) and not voice_carries(transcript, voiced_frames):
        return PHANTOM_PHRASE
    return ""
