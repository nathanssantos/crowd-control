const HOST_OF_URL = /^[a-z][\w+.-]*:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i;

export function hostOf(url: string): string | null {
  return HOST_OF_URL.exec(url)?.[1]?.toLowerCase() ?? null;
}
