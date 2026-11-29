import {
  ASSISTANT_WAKE_DIAGNOSTICS_ROUTE,
  type ErrorResponse,
  wakeDiagnosticsBodySchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import type { WakeDiagnosticsControl, WakeDiagnosticsView } from './wake-diagnostics.ts';

export const NO_WAKE_DIAGNOSTICS: ErrorResponse = {
  error: 'unavailable',
  message: 'The voice is not running in this service, so there is no wake listening to diagnose.',
};
export const WAKE_DIAGNOSTICS_NOT_TURNED_ON: ErrorResponse = {
  error: 'not_turned_on',
  message: 'The voice process did not turn wake diagnostics on.',
};

export interface WakeDiagnosticsState extends WakeDiagnosticsView {
  on: boolean;
}

function stateOf(view: WakeDiagnosticsView): WakeDiagnosticsState {
  return { on: view.untilAt !== null, untilAt: view.untilAt, heard: view.heard };
}

export function registerWakeDiagnosticsRoutes(
  server: FastifyInstance,
  wakeDiagnostics: () => WakeDiagnosticsControl | null,
): void {
  server.get(ASSISTANT_WAKE_DIAGNOSTICS_ROUTE, async (_request, reply) => {
    const diagnostics = wakeDiagnostics();
    if (diagnostics === null) return reply.code(409).send(NO_WAKE_DIAGNOSTICS);
    return stateOf(diagnostics.view());
  });

  server.post(ASSISTANT_WAKE_DIAGNOSTICS_ROUTE, async (request, reply) => {
    const { on } = wakeDiagnosticsBodySchema.parse(request.body);
    const diagnostics = wakeDiagnostics();
    if (diagnostics === null) return reply.code(409).send(NO_WAKE_DIAGNOSTICS);
    if (!on) return stateOf(await diagnostics.turnOff());
    const view = await diagnostics.turnOn();
    if (view.untilAt === null) return reply.code(409).send(WAKE_DIAGNOSTICS_NOT_TURNED_ON);
    return stateOf(view);
  });
}
