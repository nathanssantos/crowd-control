import {
  type AgentNode,
  agentLabel,
  type EngineInForce,
  engineInForce,
  type MainAgent,
  modelTakesEffort,
  type SessionSummary,
} from '@crowd-control/core';
import type {
  AgentIdentity,
  EngineProfileName,
  EngineProfiles,
  ModelOption,
} from '@crowd-control/protocol';
import { messages } from '../messages.ts';
import { profileMatching } from './engine.ts';

export interface AgentIdentityView {
  name: string;
  model: string | null;
  effort: string | null;
  modelAssumed: boolean;
  effortAssumed: boolean;
  effortNote?: string;
  level?: EngineProfileName;
}

type SessionLead = Pick<
  SessionSummary,
  'main' | 'model' | 'effort' | 'chosenModel' | 'chosenEffort'
>;

function leadName(session: Pick<SessionSummary, 'main'> | undefined): string {
  return session?.main === false ? messages.agent.sessionAgent : messages.agent.projectAgent;
}

export function identityOfAgent(agent: AgentNode, profiles?: EngineProfiles): AgentIdentityView {
  const level = profiles === undefined ? null : profileMatching(profiles, agent);
  return {
    ...(level === null ? {} : { level }),
    name: agentLabel(agent) ?? messages.agent.numbered(agent.ordinal),
    model: agent.model,
    effort: agent.effort,
    modelAssumed: agent.model !== null && !agent.modelObserved,
    effortAssumed: agent.effort !== null && !agent.effortObserved,
  };
}

function noteOfALoweredEffort(requested: string | null, engine: EngineInForce): string | null {
  if (!engine.effortObserved || requested === null || engine.effort === null) return null;
  return requested === engine.effort
    ? null
    : messages.engine.requestedVersusObserved(requested, engine.effort);
}

export function identityOfSession(
  session: SessionLead,
  observed: MainAgent | null = null,
): AgentIdentityView {
  const engine = engineInForce(session, observed);
  const effortNote = noteOfALoweredEffort(session.chosenEffort, engine);
  return {
    ...(effortNote === null ? {} : { effortNote }),
    name: leadName(session),
    model: engine.model,
    effort: engine.effort,
    modelAssumed: false,
    effortAssumed: engine.effort !== null && !engine.effortObserved,
  };
}

export function identityOfAsker(
  asker: AgentIdentity,
  session: SessionLead | undefined,
): AgentIdentityView {
  if (asker.agentId === null && session !== undefined) return identityOfSession(session, asker);
  return {
    name:
      asker.agentId === null
        ? leadName(session)
        : (asker.name ?? asker.agentType ?? messages.agent.unnamedSubagent),
    model: asker.model,
    effort: asker.effort,
    modelAssumed: false,
    effortAssumed: false,
  };
}

export type EngineOfAnAgent = Pick<AgentIdentityView, 'model' | 'effort' | 'effortAssumed'>;

export function takesNoEffortLevel(identity: EngineOfAnAgent, models: ModelOption[]): boolean {
  const confirmed = identity.effort !== null && !identity.effortAssumed;
  return !confirmed && modelTakesEffort(models, identity.model) === false;
}

export interface IdentityLineContext {
  nameAlreadyShown?: string;
  agentType?: string | null;
  models?: ModelOption[];
}

function effortInWords(identity: AgentIdentityView, models: ModelOption[]): string[] {
  if (takesNoEffortLevel(identity, models)) return [messages.agent.noEffortLevel];
  return identity.effort === null ? [] : [`${messages.agent.effort} ${identity.effort}`];
}

export function identityInOneLine(
  identity: AgentIdentityView,
  { nameAlreadyShown, agentType = null, models = [] }: IdentityLineContext = {},
): string {
  const typeWorthSaying =
    agentType !== null && agentType !== identity.name && agentType !== nameAlreadyShown;
  return [
    ...(identity.name === nameAlreadyShown ? [] : [identity.name]),
    ...(typeWorthSaying ? [agentType] : []),
    ...(identity.model === null ? [] : [identity.model]),
    ...effortInWords(identity, models),
  ].join(' · ');
}
