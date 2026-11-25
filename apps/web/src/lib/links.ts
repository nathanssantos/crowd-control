const EXTERNAL_PROTOCOLS: readonly string[] = ['http:', 'https:'];

export function isExternalHref(href: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}
