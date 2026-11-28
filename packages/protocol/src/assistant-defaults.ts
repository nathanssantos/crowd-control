export const DEFAULT_ASSISTANT_VALUES = {
  name: 'TARS',
  wakeByVoice: false,
  wakePhrases: ['ei {nome}', 'ô {nome}'],
  stopPhrases: ['para', 'chega', 'quieto', 'silêncio'],
  personaPath: null,
  model: 'sonnet',
  voice: 'pm_alex',
  speech: 'voice',
  listeningHours: { enabled: false, start: '08:00', end: '19:00', days: [1, 2, 3, 4, 5] },
};
