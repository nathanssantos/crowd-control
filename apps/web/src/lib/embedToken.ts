const TOKEN_PARAMETER = 'token';

export function tokenInFragment(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/u, '')).get(TOKEN_PARAMETER);
  return token === null || token === '' ? null : token;
}

export function takeEmbedToken(page: Pick<Window, 'location' | 'history'>): string | null {
  const token = tokenInFragment(page.location.hash);
  if (token === null) return null;
  page.history.replaceState(
    page.history.state,
    '',
    `${page.location.pathname}${page.location.search}`,
  );
  return token;
}
