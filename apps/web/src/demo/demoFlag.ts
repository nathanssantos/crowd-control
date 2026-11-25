const DEMO_PARAMETER = 'demo';
const DEMO_PACE_PARAMETER = 'pace';
const DEMO_ON = '1';
const DEMO_STORAGE_KEY = 'crowd-control:demo';

function rememberedInThisTab(): string | null {
  try {
    return window.sessionStorage.getItem(DEMO_STORAGE_KEY);
  } catch {
    return null;
  }
}

function rememberInThisTab(flag: string): void {
  try {
    window.sessionStorage.setItem(DEMO_STORAGE_KEY, flag);
  } catch {
    return;
  }
}

export function demoRequested(search: string): boolean {
  const asked = new URLSearchParams(search).get(DEMO_PARAMETER);
  if (asked === null) return rememberedInThisTab() === DEMO_ON;
  rememberInThisTab(asked);
  return asked === DEMO_ON;
}

export function demoPaceMs(search: string): number | null {
  const pace = Number(new URLSearchParams(search).get(DEMO_PACE_PARAMETER) ?? Number.NaN);
  return Number.isFinite(pace) && pace >= 0 ? pace : null;
}
