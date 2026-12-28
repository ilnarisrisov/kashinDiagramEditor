import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseChangelog } from './src/changelog.ts';

test('the history includes every release and starts with the running version', () => {
  const source = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const entries = parseChangelog(source);
  assert.equal(entries[0].version, version);
  assert.equal(entries.length, source.match(/^## /gm).length);
  assert.equal(new Set(entries.map(e => e.version)).size, entries.length);
  for (const entry of entries) {
    assert.equal(new Date(entry.date).toISOString().slice(0, 10), entry.date);
    assert.ok(entry.sections.some(s => s.lines.length > 0));
  }
});

test('keeps introductory paragraphs, multiple sections and readable local references', () => {
  const source = '## 1.0.0 — 2026-12-29\r\nВведение\r\n### Обновление\r\n- См. [описание](README.md)\r\n### Файлы\r\nФормат `JSON`';
  assert.deepEqual(parseChangelog(source)[0].sections, [
    { heading: '', lines: ['Введение'] },
    { heading: 'Обновление', lines: ['- См. описание'] },
    { heading: 'Файлы', lines: ['Формат JSON'] },
  ]);
});
