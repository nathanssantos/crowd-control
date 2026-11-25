import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { HAND_OVER_TOOL_NAME, PANEL_TOOL_SERVER } from '@crowd-control/protocol';
import { z } from 'zod';

const DESCRIPTION = [
  'Hand something you produced over to the person: a file, a page, a document or a review they will open.',
  'The panel shows it as a card in the conversation, with a link, and lists it with the deliverables of the session.',
  'Call it once per thing, when it is ready, with a short title. Give a path for a file on this machine, or a url for anything that lives at an address.',
  'It is not for source files you edited, and not needed for a page published with the Artifact tool or a review opened with gh or glab: the panel already picks those up.',
].join(' ');

export interface HandOverInput {
  title: string;
  path?: string | undefined;
  url?: string | undefined;
}

export type HandOverCheck = { ok: true } | { ok: false; message: string };

export function checkHandOver(cwd: string, input: HandOverInput): HandOverCheck {
  const path = input.path?.trim() ?? '';
  const url = input.url?.trim() ?? '';
  if ((path === '') === (url === '')) {
    return { ok: false, message: 'Give either a path or a url, never both and never neither.' };
  }
  if (url !== '') {
    return URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)
      ? { ok: true }
      : { ok: false, message: `This is not an http or https address: ${url}` };
  }
  const file = statSync(resolve(cwd, path), { throwIfNoEntry: false });
  if (!file) return { ok: false, message: `There is no file at ${path}.` };
  if (!file.isFile())
    return { ok: false, message: `${path} is not a file. Hand over one file at a time.` };
  return { ok: true };
}

export function createPanelTools(cwd: string) {
  return createSdkMcpServer({
    name: PANEL_TOOL_SERVER,
    tools: [
      tool(
        HAND_OVER_TOOL_NAME,
        DESCRIPTION,
        {
          title: z.string().min(1).max(120).describe('A short name the person will recognise.'),
          path: z
            .string()
            .optional()
            .describe('A file on this machine, absolute or relative to the project.'),
          url: z.string().optional().describe('The address of a page, a document or a review.'),
          kind: z
            .enum(['page', 'document', 'review'])
            .optional()
            .describe('What the url is. A path is always a file.'),
          note: z
            .string()
            .max(300)
            .optional()
            .describe('One line about what it is, if the title is not enough.'),
        },
        (input) => {
          const check = checkHandOver(cwd, input);
          return Promise.resolve(
            check.ok
              ? { content: [{ type: 'text' as const, text: `Handed over: ${input.title}` }] }
              : { content: [{ type: 'text' as const, text: check.message }], isError: true },
          );
        },
      ),
    ],
  });
}
