import { vi } from 'vitest';

export function embedPage() {
  const postMessage = vi.fn<Window['postMessage']>();
  const embedder = { postMessage } as unknown as Window;
  vi.spyOn(window, 'parent', 'get').mockReturnValue(embedder);
  return { postMessage };
}
