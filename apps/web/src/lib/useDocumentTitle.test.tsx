import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDocumentTitle } from './useDocumentTitle.ts';

function Titled({ title }: { title: string }) {
  useDocumentTitle(title);
  return null;
}

describe('title of the tab', () => {
  it('names the screen and the product, and follows the screen', () => {
    const { rerender } = render(<Titled title="Contas" />);
    expect(document.title).toBe('Contas · Crowd Control');
    rerender(<Titled title="Ajustes" />);
    expect(document.title).toBe('Ajustes · Crowd Control');
  });
});
