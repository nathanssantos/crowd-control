import { type RefObject, useEffect, useRef } from 'react';

export const CARD_MENU_ATTRIBUTE = 'data-card-menu';

export function useFocusAfterMove(
  container: RefObject<HTMLElement | null>,
  cards: unknown,
): (key: string) => void {
  const movedKey = useRef<string | null>(null);

  useEffect(() => {
    const key = movedKey.current;
    if (key === null || document.activeElement !== document.body) return;
    movedKey.current = null;
    const menus = container.current?.querySelectorAll<HTMLElement>(`[${CARD_MENU_ATTRIBUTE}]`);
    [...(menus ?? [])].find((menu) => menu.getAttribute(CARD_MENU_ATTRIBUTE) === key)?.focus();
  }, [cards, container]);

  return (key) => {
    movedKey.current = key;
  };
}
