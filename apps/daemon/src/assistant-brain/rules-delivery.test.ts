import { assistantToolId } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createRulesDelivery, isOutgoingText } from './rules-delivery.ts';

function setup() {
  const cards: Record<string, string> = { shop: '# shop\nRegras do shop.', hub: '# hub' };
  const asked: string[] = [];
  const delivery = createRulesDelivery({
    vocabulary: () => [
      { name: 'shop', terms: ['Loja online', 'deliver'] },
      { name: 'hub', terms: [] },
    ],
    card: (project) => {
      asked.push(project);
      const card = cards[project];
      return card === undefined ? Promise.reject(new Error('no card')) : Promise.resolve(card);
    },
    writingRules: (projects) =>
      ['Regras de escrita da pessoa.', ...projects.map((name) => ` E do ${name}.`)].join(''),
    projectOfCall: (call) =>
      (call.input as { projectId?: string }).projectId === 'p-shop' ? 'shop' : null,
  });
  return { delivery, cards, asked };
}

const LOOP_PAUSE = {
  toolName: assistantToolId('loop_pause'),
  input: { projectId: 'p-shop', scope: 'epic-9' },
};
const SLACK = {
  toolName: assistantToolId('slack_send'),
  input: { recipients: ['#x'], text: 'oi' },
};

describe('the rules of a project, at the right moment', () => {
  it('words that name a project bring its card once, and again after the card changed', async () => {
    const { delivery, cards } = setup();
    expect(await delivery.cardsFor('como está o shop?')).toContain('Cartão do projeto shop');
    expect(await delivery.cardsFor('e o shop agora?')).toBeNull();
    cards.shop = '# shop\nRegras novas.';
    expect(await delivery.cardsFor('e o shop?')).toContain('Regras novas.');
  });

  it('a session title or a skill of the project names it too; a word inside another does not', async () => {
    const { delivery } = setup();
    expect(await delivery.cardsFor('o que fez a loja online?')).toContain('Cartão do projeto shop');
    const again = setup();
    expect(await again.delivery.cardsFor('roda o deliver')).toContain('Cartão do projeto shop');
    expect(await setup().delivery.cardsFor('workshop amanhã')).toBeNull();
  });

  it('a tool that acts on a project with no card in the conversation gets the card and acts later', async () => {
    const { delivery } = setup();
    const held = await delivery.beforeGate(LOOP_PAUSE);
    expect(held).toContain('Antes de agir no projeto shop, leia o cartão dele. Nada foi feito.');
    expect(held).toContain('Regras do shop.');
    expect(await delivery.beforeGate(LOOP_PAUSE)).toBeNull();
  });

  it('a card that cannot be written still holds the first call, with a way out', async () => {
    const { delivery } = setup();
    const call = {
      toolName: assistantToolId('loop_pause'),
      input: { projectId: 'p-shop', scope: 'x' },
    };
    const broken = createRulesDelivery({
      vocabulary: () => [],
      card: () => Promise.reject(new Error('no model')),
      writingRules: () => '',
      projectOfCall: () => 'shop',
    });
    expect(await broken.beforeGate(call)).toContain('Leia o CLAUDE.md dele');
    expect(await broken.beforeGate(call)).toBeNull();
    expect(delivery).toBeDefined();
  });

  it('text for another person first carries the whole writing rules, of the owner and of the projects in play', async () => {
    const { delivery } = setup();
    await delivery.cardsFor('o shop');
    expect(await delivery.beforeGate(SLACK)).toContain('Regras de escrita da pessoa. E do shop.');
    expect(await delivery.beforeGate(SLACK)).toBeNull();
    expect(
      await delivery.beforeGate({ toolName: assistantToolId('read_situation'), input: {} }),
    ).toBeNull();
  });

  it('after a compaction, the cards and the writing rules go again', async () => {
    const { delivery } = setup();
    await delivery.cardsFor('o shop');
    await delivery.beforeGate(SLACK);
    delivery.forget();
    expect(await delivery.cardsFor('o shop')).not.toBeNull();
    expect(await delivery.beforeGate(SLACK)).not.toBeNull();
  });

  it('a project whose card fails to come is left out of the attachment', async () => {
    const { delivery, cards } = setup();
    delete cards.hub;
    expect(await delivery.cardsFor('o hub')).toBeNull();
  });

  it('sending tools of the assistant and of connectors count as text for another person', () => {
    expect(isOutgoingText(assistantToolId('teams_send'))).toBe(true);
    expect(isOutgoingText('mcp__claude_ai_Gmail__send_message')).toBe(true);
    expect(isOutgoingText('mcp__claude_ai_Gmail__search_threads')).toBe(false);
    expect(isOutgoingText(assistantToolId('merge'))).toBe(false);
  });
});
