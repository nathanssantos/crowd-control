export class VoiceCommandError extends Error {
  override readonly name = 'VoiceCommandError';

  constructor(
    readonly command: string,
    readonly code: string,
    message: string,
  ) {
    super(`${command}: ${code}: ${message}`);
  }
}
