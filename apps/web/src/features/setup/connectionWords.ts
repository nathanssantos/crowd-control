import type { Connection } from '@crowd-control/protocol';
import { messages } from '../../messages.ts';

const words = messages.connections;

export function connectionSentence(connection: Connection): string | null {
  if (connection.state === 'not_configured') return words.notConfigured;
  if (connection.fix === null) return connection.message;
  switch (connection.fix.kind) {
    case 'missing_key':
      return words.missingKey(connection.fix.key);
    case 'refused_key':
      return words.refusedKey(connection.fix.key);
    case 'certificate':
      return words.certificate;
  }
}
