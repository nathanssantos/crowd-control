export const words = {
  productName: 'Crowd Control',
  openPanel: 'Abrir o painel',
  startService: 'Iniciar o serviço',
  stopService: 'Parar o serviço',
  openAtLogin: 'Abrir ao entrar no sistema',
  quit: 'Sair',
  states: {
    stopped: 'Serviço parado',
    starting: 'Serviço iniciando…',
    running: 'Serviço rodando',
    adopted: 'Serviço aberto fora do aplicativo',
    port_taken: 'A porta está em uso por outro programa',
    failed: 'O serviço não iniciou',
  },
  stopTitle: 'Parar o serviço?',
  stopDetail: (working: number) =>
    working === 1
      ? 'Um agente está trabalhando. Ele para agora, e você pode retomar a conversa depois.'
      : `${String(working)} agentes estão trabalhando. Eles param agora, e você pode retomar as conversas depois.`,
  stopConfirm: 'Parar',
  quitConfirm: 'Parar e sair',
  cancel: 'Cancelar',
  failedTitle: 'O Crowd Control não iniciou',
  failedDetail: (log: string) => `O serviço não respondeu. O registro está em ${log}.`,
  portTakenDetail: (port: number) =>
    `A porta ${String(port)} está em uso por outro programa. Feche o programa e inicie o serviço de novo.`,
  close: 'Fechar',
} as const;
