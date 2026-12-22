import { useEffect, useState } from 'react';
import { latestUrl, newerRelease } from './releases';

declare const __APP_VERSION__: string;
type Status = 'checking' | 'current' | 'failed' | 'available';

export function Updates() {
  const [status, setStatus] = useState<Status>('checking');
  const [version, setVersion] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    let active = true;
    setStatus('checking');
    async function check() {
      try {
        const response = await fetch(latestUrl, {
          signal: controller.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        });
        if (!response.ok) throw new Error('GitHub unavailable');
        const update = newerRelease(__APP_VERSION__, await response.json());
        if (active) {
          setVersion(update);
          setStatus(update ? 'available' : 'current');
        }
      } catch {
        if (active) setStatus('failed');
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void check();
    const interval = window.setInterval(() => setAttempt(n => n + 1), 6 * 60 * 60 * 1000);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, [attempt]);

  return (
    <div className="updates" aria-live="polite">
      <span>Версия {__APP_VERSION__}</span>
      {status === 'available' && version ? (
        <a className="download" target="_blank" rel="noopener noreferrer"
          href={`https://github.com/ilnarisrisov/kashinDiagramEditor/releases/download/v${version}/Kashin-x64.msi`}
          title="Скачать MSI в браузере. Перед установкой сохраните диаграмму и закройте редактор.">
          ↓ Скачать обновление {version}
        </a>
      ) : (
        <button className="secondary" disabled={status === 'checking'}
          title="Проверить обновления на GitHub" onClick={() => setAttempt(n => n + 1)}>
          {status === 'checking' ? 'Проверяем обновления…' :
           status === 'failed' ? 'Проверка не удалась · Повторить' : 'Обновлений нет · Проверить'}
        </button>
      )}
    </div>
  );
}
