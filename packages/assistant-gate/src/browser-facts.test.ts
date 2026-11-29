import { describe, expect, it } from 'vitest';
import {
  batchSegments,
  createBrowserFacts,
  parseChromeFind,
  parseChromeRefs,
  parseNavigated,
  parsePlaywrightRefs,
  parsePlaywrightUrl,
  parseTabsContext,
  resultText,
} from './browser-facts.ts';
import {
  CHROME_FIND,
  CHROME_NAVIGATE,
  CHROME_READ_PAGE,
  CHROME_TAB,
  CHROME_TABS_CONTEXT,
  LOGIN_PAGE,
  PLAYWRIGHT_NAVIGATE,
  PLAYWRIGHT_SNAPSHOT,
} from './testing/browser-results.ts';

const USERNAME = { role: 'textbox', name: 'Username', type: 'text' };
const PASSWORD = { role: 'textbox', name: 'Password', type: 'password' };

function chrome(tool: string, input: Record<string, unknown> = {}) {
  return { toolName: `mcp__claude-in-chrome__${tool}`, input: { tabId: CHROME_TAB, ...input } };
}

function playwright(tool: string, input: Record<string, unknown> = {}) {
  return { toolName: `mcp__playwright__${tool}`, input };
}

function readLoginPage() {
  const facts = createBrowserFacts();
  facts.observe(chrome('navigate', { url: LOGIN_PAGE }), CHROME_NAVIGATE);
  facts.observe(chrome('read_page', { filter: 'interactive' }), CHROME_READ_PAGE);
  return facts;
}

describe('the result text of a tool', () => {
  it('is read from a string, a list of blocks or an object with content', () => {
    expect(resultText('a')).toBe('a');
    expect(
      resultText([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]),
    ).toBe('a\nb');
    expect(resultText({ content: [{ type: 'text', text: 'c' }] })).toBe('c');
    expect(resultText({ other: 1 })).toBe('');
    expect(resultText(null)).toBe('');
  });
});

describe('the parsers of Claude in Chrome', () => {
  it('navigate gives the address', () => {
    expect(parseNavigated(CHROME_NAVIGATE)).toBe(LOGIN_PAGE);
    expect(parseNavigated('Could not navigate')).toBeNull();
  });

  it('read_page gives each ref with its role, name and type', () => {
    const refs = parseChromeRefs(CHROME_READ_PAGE);
    expect(refs.get('ref_2')).toEqual(USERNAME);
    expect(refs.get('ref_3')).toEqual(PASSWORD);
    expect(refs.get('ref_4')).toEqual({ role: 'button', name: '', type: 'submit' });
    expect(refs.get('ref_1')).toEqual({ role: 'link', name: 'The Internet: home', type: null });
    expect(refs.size).toBe(6);
  });

  it('find gives role and name, never a type', () => {
    expect(parseChromeFind(CHROME_FIND)).toEqual(
      new Map([
        ['ref_3', { role: 'textbox', name: 'Password', type: null }],
        ['ref_4', { role: 'button', name: 'Login', type: null }],
        ['ref_19', { role: 'label', name: 'Password', type: null }],
      ]),
    );
  });

  it('tabs_context_mcp gives the address of each tab', () => {
    expect(parseTabsContext(CHROME_TABS_CONTEXT)).toEqual(
      new Map([[String(CHROME_TAB), LOGIN_PAGE]]),
    );
  });

  it.each([
    'textbox "x" [ref_a] type="password"',
    '"x" [ref_2] type="password"',
    'textbox "x" ref_2 type="password"',
    '{not json',
    '{"availableTabs":[{"tabId":{},"url":"x"},{"url":"y"},{"tabId":3}]}',
  ])('a line that does not match is ignored: %s', (line) => {
    expect(parseChromeRefs(line).size).toBe(0);
    expect(parseTabsContext(line).size).toBe(0);
  });

  it('a batch result splits by member, with the prefix on its own line or before the text', () => {
    expect(
      batchSegments(`[navigate] ${CHROME_NAVIGATE}\n[read_page]\n${CHROME_READ_PAGE}`),
    ).toEqual([
      { name: 'navigate', text: ` ${CHROME_NAVIGATE}`.trim() },
      { name: 'read_page', text: `\n${CHROME_READ_PAGE}` },
    ]);
  });
});

describe('the parsers of Playwright', () => {
  it('every result gives the address', () => {
    expect(parsePlaywrightUrl(PLAYWRIGHT_NAVIGATE)).toBe(LOGIN_PAGE);
    expect(parsePlaywrightUrl(PLAYWRIGHT_SNAPSHOT)).toBe(LOGIN_PAGE);
  });

  it('navigate gives no refs: the snapshot goes to a file', () => {
    expect(parsePlaywrightRefs(PLAYWRIGHT_NAVIGATE).size).toBe(0);
  });

  it('the snapshot gives role and name, never the type of a field', () => {
    const refs = parsePlaywrightRefs(PLAYWRIGHT_SNAPSHOT);
    expect(refs.get('e17')).toEqual({ role: 'textbox', name: 'Username', type: null });
    expect(refs.get('e21')).toEqual({ role: 'textbox', name: 'Password', type: null });
    expect(refs.get('e3')).toEqual({ role: 'link', name: 'The Internet: home', type: null });
    expect(refs.get('e22')?.role).toBe('button');
  });
});

describe('what the store knows of a tab', () => {
  it('the address after navigate, and a ref typed into by form_input', () => {
    const facts = readLoginPage();
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_3', value: 'x' }))).toEqual({
      pageUrl: LOGIN_PAGE,
      seen: { targets: [PASSWORD] },
    });
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_99', value: 'x' }))?.seen).toEqual({
      targets: [null],
    });
  });

  it('typing goes to the field the last click by ref focused', () => {
    const facts = readLoginPage();
    facts.observe(chrome('computer', { action: 'left_click', ref: 'ref_2' }), 'Clicked');
    expect(facts.factsFor(chrome('computer', { action: 'type', text: 'hello' }))?.seen).toEqual({
      targets: [USERNAME],
    });
    expect(facts.factsFor(chrome('computer', { action: 'key', text: 'a' }))?.seen).toEqual({
      targets: [USERNAME],
    });
  });

  it.each([
    ['a click by coordinate', { action: 'left_click', coordinate: [10, 20] }],
    ['a control key', { action: 'key', text: 'Tab' }],
    ['a click on a button', { action: 'left_click', ref: 'ref_4' }],
    ['an action it does not know', { action: 'left_click_drag', coordinate: [1, 2] }],
  ])('%s after the click leaves the target unknown', (_case, input) => {
    const facts = readLoginPage();
    facts.observe(chrome('computer', { action: 'left_click', ref: 'ref_2' }), 'Clicked');
    facts.observe(chrome('computer', input), 'Done');
    expect(facts.factsFor(chrome('computer', { action: 'type', text: 'x' }))?.seen).toEqual({
      targets: [null],
    });
  });

  it('typing, a screenshot or a scroll keep the focused field', () => {
    const facts = readLoginPage();
    facts.observe(chrome('computer', { action: 'left_click', ref: 'ref_2' }), 'Clicked');
    facts.observe(chrome('computer', { action: 'type', text: 'he' }), 'Typed');
    facts.observe(chrome('computer', { action: 'screenshot' }), '');
    facts.observe(chrome('computer', { action: 'scroll', coordinate: [1, 2] }), '');
    expect(facts.factsFor(chrome('computer', { action: 'type', text: 'llo' }))?.seen).toEqual({
      targets: [USERNAME],
    });
  });

  it('a navigation forgets the refs of that tab only', () => {
    const facts = readLoginPage();
    facts.observe(
      { toolName: 'mcp__claude-in-chrome__read_page', input: { tabId: 7 } },
      CHROME_READ_PAGE,
    );
    facts.observe(
      chrome('navigate', { url: 'https://example.com' }),
      'Navigated to https://example.com/',
    );
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_3', value: 'x' }))).toEqual({
      pageUrl: 'https://example.com/',
      seen: { targets: [null] },
    });
    expect(
      facts.factsFor({
        toolName: 'mcp__claude-in-chrome__form_input',
        input: { tabId: 7, ref: 'ref_3', value: 'x' },
      })?.seen,
    ).toEqual({ targets: [PASSWORD] });
  });

  it('a navigation that failed leaves the address unknown', () => {
    const facts = readLoginPage();
    facts.observe(chrome('navigate', { url: 'https://example.com' }), 'Error: blocked');
    expect(facts.factsFor(chrome('computer', { action: 'screenshot' }))?.pageUrl).toBeNull();
  });

  it('tabs_context_mcp gives the address of a tab never seen before', () => {
    const facts = createBrowserFacts();
    facts.observe(chrome('tabs_context_mcp'), CHROME_TABS_CONTEXT);
    expect(facts.factsFor(chrome('computer', { action: 'screenshot' }))?.pageUrl).toBe(LOGIN_PAGE);
  });

  it('tabs_context_mcp gives the address, and a new address forgets the refs', () => {
    const facts = createBrowserFacts();
    facts.observe(chrome('read_page'), CHROME_READ_PAGE);
    facts.observe(chrome('tabs_context_mcp'), CHROME_TABS_CONTEXT);
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_3', value: 'x' }))).toEqual({
      pageUrl: LOGIN_PAGE,
      seen: { targets: [null] },
    });
    facts.observe(chrome('read_page'), CHROME_READ_PAGE);
    facts.observe(chrome('tabs_context_mcp'), CHROME_TABS_CONTEXT);
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_3', value: 'x' }))?.seen).toEqual({
      targets: [PASSWORD],
    });
  });

  it('find fills a name and keeps the type read_page gave', () => {
    const facts = readLoginPage();
    facts.observe(chrome('find', { query: 'password field' }), CHROME_FIND);
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_3', value: 'x' }))?.seen).toEqual({
      targets: [PASSWORD],
    });
    expect(
      facts.factsFor(chrome('computer', { action: 'left_click', ref: 'ref_4' }))?.seen,
    ).toEqual({
      targets: [{ role: 'button', name: 'Login', type: 'submit' }],
    });
  });

  it('a call with no tab and a call of another server have no tab facts', () => {
    const facts = readLoginPage();
    expect(
      facts.factsFor({ toolName: 'mcp__claude-in-chrome__computer', input: { action: 'type' } }),
    ).toEqual({ pageUrl: null, seen: { targets: [null] } });
    expect(facts.factsFor({ toolName: 'mcp__assistant__browser_type', input: {} })).toBeNull();
    expect(facts.factsFor({ toolName: 'ToolSearch', input: {} })).toBeNull();
  });
});

describe('a batch of Claude in Chrome', () => {
  it('is observed member by member, from the prefixed result', () => {
    const facts = createBrowserFacts();
    facts.observe(
      chrome('browser_batch', {
        actions: [
          { name: 'navigate', input: { url: LOGIN_PAGE, tabId: CHROME_TAB } },
          { name: 'read_page', input: { tabId: CHROME_TAB, filter: 'interactive' } },
        ],
      }),
      `[navigate]\n${CHROME_NAVIGATE}\n[read_page]\n${CHROME_READ_PAGE}`,
    );
    expect(facts.factsFor(chrome('form_input', { ref: 'ref_3', value: 'x' }))).toEqual({
      pageUrl: LOGIN_PAGE,
      seen: { targets: [PASSWORD] },
    });
  });

  it('a member with no result did not run and changes nothing', () => {
    const facts = readLoginPage();
    facts.observe(
      chrome('browser_batch', {
        actions: [
          { name: 'computer', input: { action: 'screenshot', tabId: CHROME_TAB } },
          { name: 'navigate', input: { url: 'https://example.com', tabId: CHROME_TAB } },
        ],
      }),
      '[computer]\nshot',
    );
    expect(facts.factsFor(chrome('computer', { action: 'screenshot' }))?.pageUrl).toBe(LOGIN_PAGE);
  });

  it('gives each member the facts the members before it leave', () => {
    const facts = readLoginPage();
    const batch = chrome('browser_batch', {
      actions: [
        { name: 'computer', input: { action: 'left_click', ref: 'ref_3', tabId: CHROME_TAB } },
        { name: 'computer', input: { action: 'type', text: 'x', tabId: CHROME_TAB } },
        { name: 'navigate', input: { url: 'https://example.com', tabId: CHROME_TAB } },
        { name: 'form_input', input: { ref: 'ref_2', value: 'y', tabId: CHROME_TAB } },
      ],
    });
    expect(facts.factsFor(batch)?.members?.map((member) => member.seen?.targets)).toEqual([
      [PASSWORD],
      [PASSWORD],
      [],
      [null],
    ]);
    expect(facts.factsFor(chrome('computer', { action: 'type', text: 'x' }))?.seen).toEqual({
      targets: [null],
    });
  });
});

describe('what the store knows of Playwright', () => {
  it('the address of every result, and the refs of a snapshot, with no type', () => {
    const facts = createBrowserFacts();
    facts.observe(playwright('browser_navigate', { url: LOGIN_PAGE }), PLAYWRIGHT_NAVIGATE);
    expect(facts.factsFor(playwright('browser_type', { ref: 'e21', text: 'x' }))).toEqual({
      pageUrl: LOGIN_PAGE,
      seen: { targets: [null] },
    });
    facts.observe(playwright('browser_snapshot'), PLAYWRIGHT_SNAPSHOT);
    expect(facts.factsFor(playwright('browser_type', { ref: 'e21', text: 'x' }))?.seen).toEqual({
      targets: [{ role: 'textbox', name: 'Password', type: null }],
    });
    expect(
      facts.factsFor(
        playwright('browser_fill_form', { fields: [{ ref: 'e17', value: 'a' }, { ref: 'e99' }] }),
      )?.seen,
    ).toEqual({ targets: [{ role: 'textbox', name: 'Username', type: null }, null] });
  });

  it('a printable key goes to the field the last click focused, and a new address forgets', () => {
    const facts = createBrowserFacts();
    facts.observe(playwright('browser_snapshot'), PLAYWRIGHT_SNAPSHOT);
    facts.observe(playwright('browser_click', { ref: 'e17' }), PLAYWRIGHT_SNAPSHOT);
    expect(facts.factsFor(playwright('browser_press_key', { key: 'h' }))?.seen).toEqual({
      targets: [{ role: 'textbox', name: 'Username', type: null }],
    });
    facts.observe(
      playwright('browser_click', { ref: 'e27' }),
      '- Page URL: https://elementalselenium.com/',
    );
    expect(facts.factsFor(playwright('browser_type', { ref: 'e21', text: 'x' }))).toEqual({
      pageUrl: 'https://elementalselenium.com/',
      seen: { targets: [null] },
    });
  });
});
