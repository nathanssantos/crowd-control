import { ASSISTANT_TOOL_DESCRIPTIONS, type RunAssistantTool } from '@crowd-control/assistant-brain';
import {
  ASSISTANT_TOOL_SERVER,
  ASSISTANT_TOOLS_PATH,
  type AssistantToolName,
  assistantToolId,
  assistantToolInputSchemas,
  TOKEN_SCHEME,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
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

type RequestId = string | number;

function failure(id: RequestId | null, error: { code: number; message: string }) {
  return { jsonrpc: '2.0', id, error };
}

function success(id: RequestId, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

async function answerCall(
  { options, id }: { options: ToolHttpOptions; id: RequestId },
  params: unknown,
) {
  const call = callParamsSchema.safeParse(params);
  if (!call.success || !isAssistantTool(call.data.name)) {
    return failure(id, { code: INVALID_PARAMS, message: 'Unknown tool.' });
  }
  const answer = await options.run(call.data.name, call.data.arguments);
  return success(id, {
    content: [{ type: 'text', text: answer.text }],
    isError: answer.isError,
  });
}

async function answerRequest(
  options: ToolHttpOptions,
  { id, method, params }: z.infer<typeof requestSchema> & { id: RequestId },
) {
  switch (method) {
    case 'initialize':
      return success(id, {
        protocolVersion:
          typeof params?.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: ASSISTANT_TOOL_SERVER, version: '0.0.0' },
      });
    case 'ping':
      return success(id, {});
    case 'tools/list':
      return success(id, { tools: toolList(new Set(options.availableTools())) });
    case 'tools/call':
      return answerCall({ options, id }, params);
    default:
      return failure(id, { code: METHOD_NOT_FOUND, message: `Method not found: ${method}` });
  }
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
    if (!parsed.success) {
      return reply.send(
        failure(null, { code: INVALID_REQUEST, message: 'Not a JSON-RPC request.' }),
      );
    }
    const { id } = parsed.data;
    if (id === undefined) return reply.code(202).send();
    return reply.send(await answerRequest(options, { ...parsed.data, id }));
  });
}
