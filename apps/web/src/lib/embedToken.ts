const TOKEN_PARAMETER = 'token';
const KEPT_TOKEN_KEY = 'crowd-control:embed-token';

type EmbeddedPage = Pick<Window, 'location' | 'history' | 'sessionStorage'>;

export function tokenInFragment(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/u, '')).get(TOKEN_PARAMETER);
  return token === null || token === '' ? null : token;
}

function keptToken(page: EmbeddedPage): string | null {
  try {
    return page.sessionStorage.getItem(KEPT_TOKEN_KEY);
  } catch {
    return null;
  }
}

function keepToken(page: EmbeddedPage, token: string): void {
  try {
    page.sessionStorage.setItem(KEPT_TOKEN_KEY, token);
  } catch {
    return;
  }
}

export function takeEmbedToken(page: EmbeddedPage): string | null {
  const token = tokenInFragment(page.location.hash);
  if (token === null) return keptToken(page);
  keepToken(page, token);
  page.history.replaceState(
    page.history.state,
    '',
    `${page.location.pathname}${page.location.search}`,
  );
  return token;
}
