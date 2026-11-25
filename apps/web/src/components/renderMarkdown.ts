import { createElement, type ReactNode } from 'react';
import { MarkdownRenderer, type MarkdownRendererProps } from './MarkdownRenderer.tsx';

export function renderMarkdown(props: MarkdownRendererProps): ReactNode {
  return createElement(MarkdownRenderer, props);
}
