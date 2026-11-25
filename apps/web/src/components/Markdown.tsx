import { memo } from 'react';
import { markdownRenderer } from './markdownLoader.ts';

export interface MarkdownProps {
  text: string;
  preview?: boolean;
}

export const Markdown = memo(function Markdown({ text, preview = false }: MarkdownProps) {
  const render = markdownRenderer.useValue();
  if (render !== null) return render({ text, preview });
  return (
    <p
      className={
        preview
          ? 'line-clamp-4 min-w-0 text-xs wrap-break-word whitespace-pre-wrap text-ink-muted'
          : 'max-w-reading min-w-0 text-prose wrap-break-word whitespace-pre-wrap'
      }
    >
      {text}
    </p>
  );
});
