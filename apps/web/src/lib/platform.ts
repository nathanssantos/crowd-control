const APPLE_PLATFORM = /Mac|iPhone|iPad/;

export function commandKeyLabel(): string {
  return APPLE_PLATFORM.test(navigator.userAgent) ? '⌘' : 'Ctrl';
}

export function isCommandKey(event: { metaKey: boolean; ctrlKey: boolean }): boolean {
  return event.metaKey || event.ctrlKey;
}
