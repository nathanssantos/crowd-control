import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from './Markdown.tsx';

describe('markdown written by an agent', () => {
  it('a link opens in a new tab without leaking the opener', () => {
    render(<Markdown text="See [the review](https://example.test/pull/12)." />);
    const link = screen.getByRole('link', { name: /the review/ });
    expect(link).toHaveAttribute('href', 'https://example.test/pull/12');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('a link that is not a web address is shown as plain text', () => {
    render(<Markdown text="Open [this](javascript:alert(1)) or [that](/api/info)." />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('this')).toBeInTheDocument();
    expect(screen.getByText('that')).toBeInTheDocument();
  });

  it('raw html is shown as text instead of becoming elements', () => {
    const { container } = render(
      <Markdown text={'before <img src="https://example.test/x.png" onerror="alert(1)"> after'} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('<img src="https://example.test/x.png"');
  });

  it('an image becomes a link instead of loading from outside', () => {
    const { container } = render(<Markdown text="![diagram](https://example.test/diagram.png)" />);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('link', { name: /Imagem: diagram/ })).toHaveAttribute(
      'href',
      'https://example.test/diagram.png',
    );
  });

  it('a table written in markdown becomes a table', () => {
    render(<Markdown text={'| Step | State |\n|---|---|\n| Merge | waiting |'} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'waiting' })).toBeInTheDocument();
  });

  it('lists, quotes, rules and headings keep their structure', () => {
    render(
      <Markdown
        text={[
          '# Summary',
          '',
          '- first',
          '- second',
          '',
          '1. one',
          '',
          '> quoted',
          '',
          '---',
        ].join('\n')}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Summary' })).toBeInTheDocument();
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'first',
      'second',
      'one',
    ]);
    expect(screen.getByRole('blockquote')).toHaveTextContent('quoted');
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });

  it('every heading level of the agent stays below the headings of the page', () => {
    render(<Markdown text={'# one\n\n## two\n\n### three\n\n#### four'} />);
    expect(screen.getAllByRole('heading').map((heading) => heading.tagName)).toEqual([
      'H3',
      'H4',
      'H5',
      'H6',
    ]);
  });

  it('code keeps its text exactly, inline and in a block', () => {
    const { container } = render(
      <Markdown text={'Run `gh pr view 12`.\n\n```\nconst a = <b>;\n  indented\n```'} />,
    );
    expect(screen.getByText('gh pr view 12').tagName).toBe('CODE');
    expect(container.querySelector('pre')?.textContent).toBe('const a = <b>;\n  indented\n');
  });
});
