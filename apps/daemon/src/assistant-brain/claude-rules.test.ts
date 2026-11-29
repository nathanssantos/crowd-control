import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  claudeMemoryFolder,
  claudeMemoryIndex,
  claudeMemoryNote,
  claudeProjectSlug,
  ownerRules,
  projectWritingRules,
  WRITING_RULES_CHARS,
  writingRulesIn,
} from './claude-rules.ts';

const OWNER = [
  '# Regras de ouro',
  '',
  '1. **NÃO ESCREVA COMENTÁRIO.**',
  '2. **Tudo que sai daqui para outra pessoa se escreve simples.** Frase curta.',
  '   Voz ativa.',
  '3. **Nunca citar pessoa** em commit ou descrição.',
  '',
  '# Código',
  '',
  '- Nome sem abreviação.',
  '',
  '## Descrição de revisão',
  '',
  'Diz o que foi feito.',
].join('\n');

describe('the Claude rules and memory of a project and of the owner', () => {
  it('the memory folder follows the slug Claude Code uses: every other character becomes a hyphen', () => {
    expect(claudeProjectSlug('/Users/me/Documents/dev/web-port')).toBe(
      '-Users-me-Documents-dev-web-port',
    );
    expect(claudeProjectSlug('/var/folders/_d/v_32/T/x.y')).toBe('-var-folders--d-v-32-T-x-y');
  });

  it('reads the memory index and a note of a project, by file name only', () => {
    const config = mkdtempSync(join(tmpdir(), 'crowd-control-claude-'));
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-project-'));
    const folder = claudeMemoryFolder(config, project);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'MEMORY.md'), '- [Base](base.md)\n');
    writeFileSync(join(folder, 'base.md'), 'A base é develop.\n');
    expect(claudeMemoryIndex(config, project)).toBe('- [Base](base.md)\n');
    expect(claudeMemoryNote({ configDirectory: config, projectPath: project }, 'base.md')).toBe(
      'A base é develop.\n',
    );
    expect(() =>
      claudeMemoryNote({ configDirectory: config, projectPath: project }, '../../CLAUDE.md'),
    ).toThrow('nome do arquivo');
    expect(() =>
      claudeMemoryNote({ configDirectory: config, projectPath: project }, 'nope.md'),
    ).toThrow('não tem nope.md');
    expect(claudeMemoryIndex(config, '/no/such/project')).toBeNull();
  });

  it('the owner rules come from the CLAUDE.md of the config folder in use', () => {
    const config = mkdtempSync(join(tmpdir(), 'crowd-control-claude-'));
    expect(ownerRules(config)).toBeNull();
    writeFileSync(join(config, 'CLAUDE.md'), OWNER);
    expect(ownerRules(config)).toBe(OWNER);
  });

  it('the writing rules are the sections themselves: a writing heading whole, and the writing items of the rest', () => {
    const rules = writingRulesIn(OWNER, 'CLAUDE.md da pessoa');
    expect(rules).toBe(
      [
        'De CLAUDE.md da pessoa:',
        '2. **Tudo que sai daqui para outra pessoa se escreve simples.** Frase curta.\n   Voz ativa.',
        '',
        '3. **Nunca citar pessoa** em commit ou descrição.',
        '',
        '## Descrição de revisão\n\nDiz o que foi feito.',
      ].join('\n'),
    );
    expect(rules).not.toContain('COMENTÁRIO');
    expect(writingRulesIn('# Código\n- Nome curto.\n', 'x')).toBeNull();
  });

  it('the writing rules are cut at their budget', () => {
    const long = `## Mensagens\n${'x'.repeat(WRITING_RULES_CHARS + 100)}`;
    expect(writingRulesIn(long, 'x')?.endsWith('[cortado]')).toBe(true);
  });

  it('a project brings the writing rules of its CLAUDE.md and CLAUDE.local.md', () => {
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-project-'));
    writeFileSync(join(project, 'CLAUDE.md'), '## Descrição de PR\nSem assinatura.\n');
    expect(projectWritingRules(project)).toHaveLength(1);
    expect(projectWritingRules(project)[0]).toContain('Sem assinatura.');
  });
});
