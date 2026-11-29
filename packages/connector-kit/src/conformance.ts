import {
  type Connector,
  type ConnectorContext,
  manifestSchema,
  type SyncResult,
} from './contract.ts';
import { runSync } from './run.ts';

export const CONFORMANCE_RULES = [
  'manifest_is_complete',
  'result_follows_the_contract',
  'every_declared_source_has_a_state',
  'ids_are_unique',
  'ids_name_their_source',
  'ids_are_stable',
  'status_and_link_are_kept',
  'failure_is_a_state_not_an_empty_list',
  'failure_stays_in_its_source',
  'text_stays_text',
  'cursor_moves_on',
  'latest_needs_no_source',
] as const;
export type ConformanceRule = (typeof CONFORMANCE_RULES)[number];

export interface ConformanceScenarios {
  healthy: ConnectorContext;
  failing: ConnectorContext;
  partialFailure: { context: ConnectorContext; failingSource: string };
  markup: { context: ConnectorContext; itemId: string; title: string };
}

export interface ConformanceFailure {
  rule: ConformanceRule;
  detail: string;
}

export interface ConformanceReport {
  passed: ConformanceRule[];
  failed: ConformanceFailure[];
}

type Verdict = string | null;

function duplicatesOf(ids: string[]): string[] {
  const seen = new Set<string>();
  return ids.filter((id) => {
    if (seen.has(id)) return true;
    seen.add(id);
    return false;
  });
}

function sameIds(one: SyncResult, other: SyncResult): boolean {
  const first = one.items.map((item) => item.id).sort();
  const second = other.items.map((item) => item.id).sort();
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

interface Readings {
  connector: Connector;
  scenarios: ConformanceScenarios;
  declared: string[];
  healthy: SyncResult;
  again: SyncResult;
  continued: SyncResult;
  failing: SyncResult;
  partial: SyncResult;
  markup: SyncResult;
  latest: SyncResult | null;
}

type Verdicts<Rule extends ConformanceRule> = Record<Rule, () => Verdict>;

type ContractRule =
  | 'manifest_is_complete'
  | 'result_follows_the_contract'
  | 'every_declared_source_has_a_state'
  | 'ids_are_unique'
  | 'ids_name_their_source'
  | 'ids_are_stable'
  | 'status_and_link_are_kept';

type FailureRule = Exclude<ConformanceRule, ContractRule>;

async function readingsOf(
  connector: Connector,
  scenarios: ConformanceScenarios,
): Promise<Readings> {
  const read = (context: ConnectorContext, cursor: string | null = null) =>
    runSync({ connector, context, cursor });
  const healthy = await read(scenarios.healthy);
  return {
    connector,
    scenarios,
    declared: connector.manifest.sources.map((source) => source.id),
    healthy,
    again: await read(scenarios.healthy),
    continued: await read(scenarios.healthy, healthy.nextCursor),
    failing: await read(scenarios.failing),
    partial: await read(scenarios.partialFailure.context),
    markup: await read(scenarios.markup.context),
    latest: connector.latest(scenarios.healthy),
  };
}

function contractVerdicts({
  connector,
  declared,
  healthy,
  again,
}: Readings): Verdicts<ContractRule> {
  return {
    manifest_is_complete: () => {
      const parsed = manifestSchema.safeParse(connector.manifest);
      if (!parsed.success) return parsed.error.issues.map((issue) => issue.message).join('; ');
      const repeated = duplicatesOf(declared);
      return repeated.length > 0 ? `repeated sources: ${repeated.join(', ')}` : null;
    },
    result_follows_the_contract: () =>
      healthy.items.length > 0 &&
      Object.values(healthy.states).every((state) => state.state === 'ok')
        ? null
        : `the healthy scenario did not answer with items: ${JSON.stringify(healthy.states)}`,
    every_declared_source_has_a_state: () => {
      const missing = declared.filter((id) => !(id in healthy.states));
      return missing.length > 0 ? `no state for: ${missing.join(', ')}` : null;
    },
    ids_are_unique: () => {
      const repeated = duplicatesOf(healthy.items.map((item) => item.id));
      return repeated.length > 0 ? `repeated ids: ${repeated.join(', ')}` : null;
    },
    ids_name_their_source: () => {
      const wrong = healthy.items.filter(
        (item) => !declared.includes(item.source) || !item.id.startsWith(`${item.source}:`),
      );
      return wrong.length > 0
        ? `ids without their source: ${wrong.map((item) => item.id).join(', ')}`
        : null;
    },
    ids_are_stable: () =>
      sameIds(healthy, again) ? null : 'two reads of the same data gave different ids',
    status_and_link_are_kept: () => {
      const bare = healthy.items.filter((item) => item.status.raw === '' || item.url === null);
      return bare.length > 0
        ? `items without status or link: ${bare.map((item) => item.id).join(', ')}`
        : null;
    },
  };
}

function partialFailureVerdict({ scenarios, declared, partial }: Readings): Verdict {
  const { failingSource } = scenarios.partialFailure;
  if (partial.states[failingSource]?.state !== 'error') {
    return `${failingSource} did not report its failure`;
  }
  const others = declared.filter((id) => id !== failingSource);
  const brokenOthers = others.filter((id) => partial.states[id]?.state !== 'ok');
  const otherItems = partial.items.filter((item) => item.source !== failingSource);
  if (brokenOthers.length > 0) return `the failure reached: ${brokenOthers.join(', ')}`;
  return others.length > 0 && otherItems.length === 0 ? 'the other sources lost their items' : null;
}

function failureVerdicts(readings: Readings): Verdicts<FailureRule> {
  const { scenarios, declared, healthy, continued, failing, markup, latest } = readings;
  return {
    failure_is_a_state_not_an_empty_list: () => {
      const notFailed = declared.filter((id) => failing.states[id]?.state !== 'error');
      return notFailed.length > 0 || failing.items.length > 0
        ? `a failing source answered as if it worked: ${notFailed.join(', ')}`
        : null;
    },
    failure_stays_in_its_source: () => partialFailureVerdict(readings),
    text_stays_text: () => {
      const item = markup.items.find((candidate) => candidate.id === scenarios.markup.itemId);
      if (!item) return `${scenarios.markup.itemId} is missing`;
      return item.title === scenarios.markup.title
        ? null
        : `the title was changed to ${JSON.stringify(item.title)}`;
    },
    cursor_moves_on: () =>
      Object.values(continued.states).every((state) => state.state === 'ok')
        ? null
        : 'a read that continues from the cursor failed',
    latest_needs_no_source: () =>
      latest !== null && sameIds(latest, healthy)
        ? null
        : 'the last read is not available without asking the source',
  };
}

export async function checkConformance(
  connector: Connector,
  scenarios: ConformanceScenarios,
): Promise<ConformanceReport> {
  const readings = await readingsOf(connector, scenarios);
  const verdicts: Verdicts<ConformanceRule> = {
    ...contractVerdicts(readings),
    ...failureVerdicts(readings),
  };
  const report: ConformanceReport = { passed: [], failed: [] };
  for (const rule of CONFORMANCE_RULES) {
    const detail = verdicts[rule]();
    if (detail === null) report.passed.push(rule);
    else report.failed.push({ rule, detail });
  }
  return report;
}
