export interface VoiceCommandFailure {
  command: string;
  code: string;
  message: string;
}

export class VoiceCommandError extends Error {
  override readonly name = 'VoiceCommandError';
  readonly command: string;
  readonly code: string;

  constructor({ command, code, message }: VoiceCommandFailure) {
    super(`${command}: ${code}: ${message}`);
    this.command = command;
    this.code = code;
  }
}
