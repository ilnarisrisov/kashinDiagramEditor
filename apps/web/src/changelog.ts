type Section = { heading: string; lines: string[] };
type Release = { version: string; date: string; sections: Section[] };

// CHANGELOG.md хранит выпуски от новых к старым. Не загружаем и не исполняем HTML.
export function parseChangelog(source: string): Release[] {
  const releases: Release[] = [];
  let current: Release | undefined;
  let section: Section | undefined;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const header = /^## (\d+\.\d+\.\d+)\s+—\s+(\d{4}-\d{2}-\d{2})$/.exec(line);
    if (header) {
      current = { version: header[1], date: header[2], sections: [] };
      releases.push(current);
      section = undefined;
    } else if (current) {
      if (!section || line.startsWith('### ')) {
        section = { heading: line.startsWith('### ') ? line.slice(4) : '', lines: [] };
        current.sections.push(section);
        if (section.heading) continue;
      }
      section.lines.push(line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replaceAll('`', ''));
    }
  }
  return releases;
}
