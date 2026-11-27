import type { SetupResponse } from '@crowd-control/protocol';

export function missingInSetup(response: SetupResponse): number {
  if (!response.available || response.report === null) return 0;
  return response.report.missingRequired.length + response.report.missingKeys.length;
}
