import { useRef, useState } from 'react';
import source from '../../../CHANGELOG.md?raw';
import { parseChangelog } from './changelog';
import './history.css';

declare const __APP_VERSION__: string;
const releases = parseChangelog(source);
const current = releases.find(item => item.version === __APP_VERSION__) ?? releases[0];
const formatDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

export function History({ disabled }: { disabled: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState(current);
  if (!selected) return null;
  return <>
    <button className="history-trigger" disabled={disabled} aria-haspopup="dialog"
      onClick={() => {
        dialog.current?.showModal();
        dialog.current?.querySelector('nav')?.scrollTo(0, 0);
        dialog.current?.querySelector('article')?.scrollTo(0, 0);
      }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 4v6h6M3.5 10a9 9 0 1 1 2 8M12 7v5l3 2" />
      </svg>
      Что нового <span>{__APP_VERSION__}</span>
    </button>
    <dialog ref={dialog} className="history" aria-labelledby="history-title"
      onClose={() => select(current)}>
      <header>
        <h2 id="history-title">История обновлений</h2>
        <button aria-label="Закрыть историю" onClick={() => dialog.current?.close()}>
          <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M3 3l12 12M15 3L3 15" />
          </svg>
        </button>
      </header>
      <div className="history-body">
        <nav aria-label="Выпуски">
          {releases.map(release => (
            <button key={release.version} aria-current={release === selected ? 'true' : undefined}
              onClick={() => select(release)}>
              <strong>{release.version}</strong>
              {release === current && <span>Текущая</span>}
              <time dateTime={release.date}>{release.date.split('-').reverse().join('.')}</time>
            </button>
          ))}
        </nav>
        <article key={selected.version} tabIndex={0} aria-label={`Версия ${selected.version}`}>
          <div className="history-meta" aria-live="polite">
            <strong>Версия {selected.version}</strong>
            <time dateTime={selected.date}>{formatDate.format(new Date(selected.date))}</time>
          </div>
          {selected.sections.map(({ heading, lines }, i) => (
            <section key={i}>
              {heading && <h3>{heading}</h3>}
              {lines.map((line, j) => line.startsWith('- ')
                ? <p key={j} className="history-item">{line.slice(2)}</p>
                : <p key={j}>{line}</p>)}
            </section>
          ))}
        </article>
      </div>
    </dialog>
  </>;
}
