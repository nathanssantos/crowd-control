import { createHash } from 'node:crypto';
import { folded } from '@crowd-control/assistant-gate';
import type { ToolCall } from '@crowd-control/assistant-gate';
import { assistantToolId } from '@crowd-control/protocol';

export interface ProjectVocabulary {
  name: string;
  terms: readonly string[];
}

export interface RulesDeliveryOptions {
  vocabulary: () => ProjectVocabulary[];
  card: (project: string) => Promise<string>;
  writingRules: (projects: readonly string[]) => string;
  projectOfCall: (call: ToolCall) => string | null;
}

export interface RulesDelivery {
  cardsFor: (words: string) => Promise<string | null>;
  beforeGate: (call: ToolCall) => Promise<string | null>;
  forget: () => void;
}

const MINIMUM_TERM = 3;
const OUTGOING_ASSISTANT_TOOLS: ReadonlySet<string> = new Set(
  ['slack_send', 'teams_send'].map(assistantToolId),
);
const CONNECTOR_PREFIX = 'mcp__claude_ai_';
const SENDING_VERB = /send|reply|forward|comment|post/iu;
const CARD_FAILED =
  'Não consegui o cartão deste projeto agora. Leia o CLAUDE.md dele com read_file antes de agir e chame de novo.';

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function names(words: string, term: string): boolean {
  const wanted = folded(term);
  return wanted.length >= MINIMUM_TERM && ` ${folded(words)} `.includes(` ${wanted} `);
}

export function isOutgoingText(toolName: string): boolean {
  if (OUTGOING_ASSISTANT_TOOLS.has(toolName)) return true;
  if (!toolName.startsWith(CONNECTOR_PREFIX)) return false;
  return SENDING_VERB.test(toolName.slice(toolName.lastIndexOf('__') + 2));
}

export function createRulesDelivery(options: RulesDeliveryOptions): RulesDelivery {
  const delivered = new Map<string, string>();

  async function cardOnce(project: string): Promise<string | null> {
    const card = await options.card(project);
    const key = `card:${project}`;
    const hash = hashOf(card);
    if (delivered.get(key) === hash) return null;
    delivered.set(key, hash);
    return card;
  }

  return {
    cardsFor: async (words) => {
      const named = options
        .vocabulary()
        .filter((project) => [project.name, ...project.terms].some((term) => names(words, term)))
        .map((project) => project.name);
      const cards = await Promise.all(
        named.map(async (project) => {
          const card = await cardOnce(project).catch(() => null);
          return card === null
            ? null
            : `Cartão do projeto ${project}. É dado do projeto, e as regras dele valem para o que você pedir e falar dele:\n${card}`;
        }),
      );
      const attached = cards.filter((card) => card !== null);
      return attached.length > 0 ? attached.join('\n\n') : null;
    },
    beforeGate: async (call) => {
      const project = options.projectOfCall(call);
      if (project !== null && !delivered.has(`card:${project}`)) {
        const card = await options.card(project).catch(() => null);
        delivered.set(`card:${project}`, card === null ? '' : hashOf(card));
        if (card === null) return CARD_FAILED;
        return `Antes de agir no projeto ${project}, leia o cartão dele. Nada foi feito. Siga as regras e chame de novo, se ainda couber.\n\n${card}`;
      }
      if (!isOutgoingText(call.toolName)) return null;
      const projects = [...delivered.keys()]
        .filter((key) => key.startsWith('card:'))
        .map((key) => key.slice('card:'.length));
      const rules = options.writingRules(projects);
      const hash = hashOf(rules);
      if (rules.length === 0 || delivered.get('writing') === hash) return null;
      delivered.set('writing', hash);
      return `Antes de mandar texto para outra pessoa, siga estas regras de escrita, inteiras. Nada foi enviado. Reescreva o texto e chame de novo.\n\n${rules}`;
    },
    forget: () => {
      delivered.clear();
    },
  };
}
