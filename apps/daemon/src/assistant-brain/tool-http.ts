import { ASSISTANT_TOOL_DESCRIPTIONS, type RunAssistantTool } from '@crowd-control/assistant-brain';
import {
  ASSISTANT_TOOL_SERVER,
  ASSISTANT_TOOLS_PATH,
  type AssistantToolName,
  assistantToolId,
  assistantToolInputSchemas,
  TOKEN_SCHEME,
} from '@crowd-control/protocol';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

const PROTOCOL_VERSION = '2025-06-18';
const METHOD_NOT_FOUND = -32601;
const INVALID_REQUEST = -32600;
const INVALID_PARAMS = -32602;

const requestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const callParamsSchema = z.object({
  name: z.string(),
  arguments: z.record(z.string(), z.unknown()).default({}),
});

export interface ToolHttpOptions {
  run: RunAssistantTool;
  holdsSecret: (candidate: string | undefined) => boolean;
  availableTools: () => string[];
}

function isAssistantTool(name: string): name is AssistantToolName {
  return Object.hasOwn(assistantToolInputSchemas, name);
}

function secretOf(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const prefix = `${TOKEN_SCHEME} `;
  return value?.startsWith(prefix) ? value.slice(prefix.length) : undefined;
}

function toolList(available: ReadonlySet<string>) {
  return Object.keys(assistantToolInputSchemas)
    .filter(isAssistantTool)
    .filter((name) => available.has(assistantToolId(name)))
    .map((name) => ({
      name,
      description: ASSISTANT_TOOL_DESCRIPTIONS[name],
      inputSchema: z.toJSONSchema(assistantToolInputSchemas[name]),
    }));
}

function failure(reply: FastifyReply, id: string | number | null, code: number, message: string) {
  return reply.send({ jsonrpc: '2.0', id, error: { code, message } });
}

export function registerToolHttp(server: FastifyInstance, options: ToolHttpOptions): void {
  server.get(ASSISTANT_TOOLS_PATH, (_request, reply) => reply.code(405).send());

  server.post(ASSISTANT_TOOLS_PATH, async (request, reply) => {
    if (request.headers.origin !== undefined) {
      return reply.code(403).send({ error: 'from_a_browser' });
    }
    if (!options.holdsSecret(secretOf(request.headers.authorization))) {
      return reply.code(401).send({ error: 'not_signed_in' });
    }
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) return failure(reply, null, INVALID_REQUEST, 'Not a JSON-RPC request.');
    const { id, method, params } = parsed.data;
    if (id === undefined) return reply.code(202).send();
    switch (method) {
      case 'initialize':
        return reply.send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion:
              typeof params?.protocolVersion === 'string'
                ? params.protocolVersion
                : PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: ASSISTANT_TOOL_SERVER, version: '0.0.0' },
          },
        });
      case 'ping':
        return reply.send({ jsonrpc: '2.0', id, result: {} });
      case 'tools/list':
        return reply.send({
          jsonrpc: '2.0',
          id,
          result: { tools: toolList(new Set(options.availableTools())) },
        });
      case 'tools/call': {
        const call = callParamsSchema.safeParse(params);
        if (!call.success || !isAssistantTool(call.data.name)) {
          return failure(reply, id, INVALID_PARAMS, 'Unknown tool.');
        }
        const answer = await options.run(call.data.name, call.data.arguments);
        return reply.send({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: answer.text }], isError: answer.isError },
        });
      }
      default:
        return failure(reply, id, METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  });
}
