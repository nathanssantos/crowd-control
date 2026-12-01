from assistant_voice.lone_phrase import syllables
from assistant_voice.speech_evidence import SpeechEvidence

FAINT_SPEECH = "faintSpeech"
MOST_SYLLABLES_OF_A_SHORT_TRANSCRIPT = 6
LEAST_SNR_DB_OF_A_SHORT_TRANSCRIPT = 7.0
LEAST_SNR_DB_OF_ANY_TRANSCRIPT = 4.0


def least_snr_db_for(transcript: str) -> float:
    if syllables(transcript) <= MOST_SYLLABLES_OF_A_SHORT_TRANSCRIPT:
        return LEAST_SNR_DB_OF_A_SHORT_TRANSCRIPT
    return LEAST_SNR_DB_OF_ANY_TRANSCRIPT


def screen_faint(transcript: str, evidence: SpeechEvidence) -> str:
    snr = evidence.snr_db
    if snr is not None and snr < least_snr_db_for(transcript):
        return FAINT_SPEECH
    return ""
