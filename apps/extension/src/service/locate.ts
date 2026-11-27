import { PROTOCOL_VERSION, type ServerInfo, type ServiceRecord } from '@crowd-control/protocol';
import { readServiceRecord, readToken } from './data-folder.ts';
import { askInfo, type Fetcher, type ServiceAddress } from './service-client.ts';

export type AbsentReason =
  | { kind: 'no_record' }
  | { kind: 'process_gone'; pid: number }
  | { kind: 'no_token' }
  | { kind: 'not_answering'; port: number; message: string }
  | { kind: 'refused'; port: number; status: number }
  | { kind: 'not_the_service'; port: number }
  | { kind: 'incompatible'; port: number; protocolVersion: number };

export interface FoundService {
  folder: string;
  record: ServiceRecord;
  address: ServiceAddress;
  info: ServerInfo;
}

export type Location =
  { kind: 'found'; service: FoundService } | { kind: 'absent'; reason: AbsentReason };

export interface LocateDependencies {
  isAlive: (pid: number) => boolean;
  fetcher: Fetcher;
}

export async function locateService(
  folder: string,
  dependencies: LocateDependencies,
): Promise<Location> {
  const record = readServiceRecord(folder);
  if (record === null) return absent({ kind: 'no_record' });
  if (!dependencies.isAlive(record.pid)) return absent({ kind: 'process_gone', pid: record.pid });
  const token = readToken(folder);
  if (token === null) return absent({ kind: 'no_token' });
  const address = { port: record.port, token };
  const answer = await askInfo(address, dependencies.fetcher);
  switch (answer.kind) {
    case 'unreachable':
      return absent({ kind: 'not_answering', port: record.port, message: answer.message });
    case 'refused':
      return absent({ kind: 'refused', port: record.port, status: answer.status });
    case 'not_the_service':
      return absent({ kind: 'not_the_service', port: record.port });
    case 'answered':
      if (answer.info.protocolVersion !== PROTOCOL_VERSION) {
        return absent({
          kind: 'incompatible',
          port: record.port,
          protocolVersion: answer.info.protocolVersion,
        });
      }
      return { kind: 'found', service: { folder, record, address, info: answer.info } };
  }
}

export function needsStarting(reason: AbsentReason): boolean {
  return reason.kind === 'no_record' || reason.kind === 'process_gone';
}

export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function absent(reason: AbsentReason): Location {
  return { kind: 'absent', reason };
}
