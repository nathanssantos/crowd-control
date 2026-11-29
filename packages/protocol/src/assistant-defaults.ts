export const ROOT_ASSISTANT_ID = 'root';

export const DEFAULT_ASSISTANT_VALUES = {
  name: 'TARS',
  wakeByVoice: false,
  wakePhrases: ['ei {nome}', 'oi {nome}', 'ô {nome}'],
  stopPhrases: ['para', 'chega', 'quieto', 'silêncio'],
  closingPhrases: ['valeu', 'tchau', 'pode dormir', 'era isso'],
  conversationIdleSeconds: 30,
  home: null,
  personaPath: null,
  model: 'sonnet',
  voice: 'pm_alex',
  voiceOn: true,
  speechVolume: 0.8,
  listeningHours: { enabled: false, start: '08:00', end: '19:00', days: [1, 2, 3, 4, 5] },
  teamsSending: false,
  allowedConnectors: null,
  allowedMcpServers: null,
  claudeInChrome: true,
  secretFiles: {},
  color: null,
  autonomy: 'manual',
};
