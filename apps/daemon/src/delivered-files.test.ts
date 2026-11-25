import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deliveredFileAt, dispositionOf } from './delivered-files.ts';

function project(): string {
  const path = mkdtempSync(join(tmpdir(), 'delivered-'));
  mkdirSync(join(path, 'out'));
  for (const name of ['report.pdf', 'page.html', 'chart.svg', 'sheet.xlsx', 'notes.md']) {
    writeFileSync(join(path, 'out', name), name);
  }
  return path;
}

describe('a file the agent handed over, as the panel serves it', () => {
  it('a path relative to the project is found inside the project', () => {
    const path = project();
    expect(deliveredFileAt(path, 'out/report.pdf', [])).toMatchObject({
      path: join(path, 'out', 'report.pdf'),
      name: 'report.pdf',
      mediaType: 'application/pdf',
      inline: true,
      sandboxed: false,
      size: 10,
    });
  });

  it('a page or a drawing the agent wrote opens without the power to run scripts', () => {
    const path = project();
    expect(deliveredFileAt(path, 'out/page.html', [])).toMatchObject({
      inline: true,
      sandboxed: true,
    });
    expect(deliveredFileAt(path, 'out/chart.svg', [])).toMatchObject({ sandboxed: true });
  });

  it('text opens as text, never as a page', () => {
    expect(deliveredFileAt(project(), 'out/notes.md', [])?.mediaType).toBe(
      'text/plain; charset=utf-8',
    );
  });

  it('a type the browser does not show is downloaded with its name', () => {
    const file = deliveredFileAt(project(), 'out/sheet.xlsx', []);
    expect(file).toMatchObject({ inline: false, mediaType: 'application/octet-stream' });
    expect(file && dispositionOf(file)).toBe("attachment; filename*=UTF-8''sheet.xlsx");
  });

  it('a name with spaces and accents survives in the header', () => {
    const path = project();
    writeFileSync(join(path, 'out', 'relatório final.pdf'), 'x');
    const file = deliveredFileAt(path, 'out/relatório final.pdf', []);
    expect(file && dispositionOf(file)).toBe("inline; filename*=UTF-8''relat%C3%B3rio%20final.pdf");
  });

  it('a file that is gone, or a folder, is not served', () => {
    const path = project();
    expect(deliveredFileAt(path, 'out/missing.pdf', [])).toBeNull();
    expect(deliveredFileAt(path, 'out', [])).toBeNull();
  });

  it('nothing under a folder the panel protects is served, whatever the agent handed over', () => {
    const path = project();
    expect(deliveredFileAt(path, 'out/report.pdf', [join(path, 'out')])).toBeNull();
    expect(deliveredFileAt(path, join(homedir(), '.ssh', 'id_ed25519'), [])).toBeNull();
  });
});
