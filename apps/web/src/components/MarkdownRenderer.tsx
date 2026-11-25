import { OutsideLinkIcon, TextLink } from '@crowd-control/ui';
import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { isExternalHref } from '../lib/links.ts';
import { messages } from '../messages.ts';

function OutsideLink({ href, children }: { href: unknown; children: ReactNode }) {
  if (typeof href !== 'string' || !isExternalHref(href)) return <span>{children}</span>;
  return (
    <TextLink href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <OutsideLinkIcon size="small" />
    </TextLink>
  );
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <OutsideLink href={href}>{children}</OutsideLink>,
  img: ({ src, alt }) => (
    <OutsideLink href={src}>{messages.markdown.imageLink(alt ?? '')}</OutsideLink>
  ),
  p: ({ children }) => <p className="text-pretty">{children}</p>,
  h1: ({ children }) => <h3 className="text-base font-semibold tracking-title">{children}</h3>,
  h2: ({ children }) => <h4 className="text-base font-semibold tracking-title">{children}</h4>,
  h3: ({ children }) => <h5 className="text-sm font-semibold">{children}</h5>,
  h4: ({ children }) => <h6 className="text-sm font-semibold">{children}</h6>,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-5">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-line-strong pl-3 text-ink-muted">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded-md bg-raised p-3 font-mono text-dense">{children}</pre>
  ),
  code: ({ children }) => (
    <code className="rounded-sm bg-raised px-1 py-0.5 font-mono text-dense">{children}</code>
  ),
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm tabular-nums">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-line-strong px-2 py-1 font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-line px-2 py-1 align-top">{children}</td>,
  hr: () => <hr className="border-line" />,
};

const PREVIEW_CELL_CLASSES = "after:content-['_·_'] last:after:content-none";

const PREVIEW_COMPONENTS: Components = {
  a: COMPONENTS.a,
  img: COMPONENTS.img,
  p: ({ children }) => <p>{children}</p>,
  h1: ({ children }) => <p className="font-semibold">{children}</p>,
  h2: ({ children }) => <p className="font-semibold">{children}</p>,
  h3: ({ children }) => <p className="font-semibold">{children}</p>,
  h4: ({ children }) => <p className="font-semibold">{children}</p>,
  ul: ({ children }) => <div>{children}</div>,
  ol: ({ children }) => <div>{children}</div>,
  li: ({ children }) => <div>• {children}</div>,
  blockquote: ({ children }) => <div>{children}</div>,
  pre: ({ children }) => <div className="font-mono">{children}</div>,
  code: ({ children }) => <code className="font-mono">{children}</code>,
  table: ({ children }) => <div>{children}</div>,
  thead: ({ children }) => <div className="font-semibold">{children}</div>,
  tbody: ({ children }) => <div>{children}</div>,
  tr: ({ children }) => <div>{children}</div>,
  th: ({ children }) => <span className={PREVIEW_CELL_CLASSES}>{children}</span>,
  td: ({ children }) => <span className={PREVIEW_CELL_CLASSES}>{children}</span>,
  hr: () => null,
};

const REMARK_PLUGINS = [remarkGfm];

export interface MarkdownRendererProps {
  text: string;
  preview?: boolean;
}

export function MarkdownRenderer({ text, preview = false }: MarkdownRendererProps) {
  return (
    <div
      className={
        preview
          ? 'line-clamp-4 min-w-0 text-xs wrap-break-word text-ink-muted'
          : 'flex max-w-reading min-w-0 flex-col gap-3 text-prose wrap-break-word'
      }
    >
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        components={preview ? PREVIEW_COMPONENTS : COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
