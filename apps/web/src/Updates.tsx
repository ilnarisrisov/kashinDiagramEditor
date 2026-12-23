import { useEffect, useRef, useState } from 'react';
import { latestUrl, newerRelease } from './releases';
import { parseDiagram } from './localFile';

declare const __APP_VERSION__: string;
const messages: Record<string, string> = {
  verify: 'Проверяем подпись обновления…',
  restart: 'Восстанавливаем диаграмму в новой версии…',
  invalid: 'Проверка пакета не прошла. Обновление не применено.',
  stopped: 'Загрузка отменена или истекло время ожидания.',
  failed: 'Обновление не выполнено. Проверьте сеть и доступ к папке установки.',
  document: 'Не удалось подготовить диаграмму. Сохраните её в файл.',
};

export function Updates({ file, disabled }: { disabled: boolean; file: ReturnType<typeof parseDiagram> }) {
  const [version, setVersion] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const demo = window.kashinDemo;
  const current = __APP_VERSION__;
  const active = step !== '';

  useEffect(() => {
    const bridge = window.chrome.webview;
    function receive(event: Event) {
      const data = (event as MessageEvent).data;
      if (typeof data === 'string' && data.startsWith('update:')) setStep(data.slice(7));
    }
    bridge.addEventListener('message', receive);
    if (window.kashinResume) bridge.postMessage('ready');
    return () => bridge.removeEventListener('message', receive);
  }, []);

  useEffect(() => {
    if (active) return;
    let live = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    async function check() {
      setChecking(true);
      try {
        const response = demo ? null : await fetch(latestUrl, {
          signal: controller.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        });
        if (response && !response.ok) throw new Error();
        const release = response ? await response.json() : {
          tag_name: 'v' + demo, draft: false, prerelease: false,
          assets: ['Kashin-x64.msi', 'Kashin-update.txt'].map(name => ({ name, state: 'uploaded', size: 1 })),
        };
        const next = newerRelease(current, release);
        if (next && !release.assets.some((a: {name: string; state: string; size: number}) =>
          a.name === 'Kashin-update.txt' && a.state === 'uploaded' && a.size > 0)) throw new Error();
        if (live) { setFailed(false); setVersion(next); }
      } catch {
        if (live) { setFailed(true); setVersion(null); }
      } finally {
        clearTimeout(timeout);
        if (live) setChecking(false);
      }
    }
    void check();
    const interval = setInterval(() => setAttempt(n => n + 1), 21600000);
    return () => { live = false; controller.abort(); clearTimeout(timeout); clearInterval(interval); };
  }, [attempt, active, demo, current]);

  function install() {
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const snapshot = JSON.stringify(file);
      parseDiagram(snapshot);
      setStep('verify');
      window.chrome.webview.postMessage('update:' + version + '\n' + snapshot);
    } catch { setStep('document'); }
  }

  const progress = /^\d+$/.test(step);
  const error = ['failed', 'invalid', 'stopped', 'document'].includes(step);
  return (
    <div className="updates" aria-live="polite">
      <span>{demo && 'DEV · '}Версия {current}</span>
      {version ? (
        <button className="download" disabled={disabled} onClick={install} title="Скачать обновление и перезапустить редактор с текущей диаграммой">
          ↑ Обновить до {version}
        </button>
      ) : (
        <button className="secondary" disabled={checking} onClick={() => setAttempt(n => n + 1)}>
          {checking ? 'Проверяем обновления…' : failed ? 'Проверка не удалась · Повторить' : 'Обновлений нет · Проверить'}
        </button>
      )}
      <dialog ref={dialog} className="update-dialog" aria-labelledby="update-heading" onCancel={e => e.preventDefault()}>
        <div className="eyebrow">KASHIN DIAGRAM EDITOR · {current} → {version}</div>
        <h2 id="update-heading">{error ? 'Редактор остался открыт' : 'Обновление редактора'}</h2>
        <div role="status">{progress ? 'Загрузка изменений · ' + step + '%' : messages[step]}</div>
        {!error && <progress aria-label="Обновление" max="100" value={progress ? Number(step) : undefined} />}
        <p>{error ? 'Диаграмма сохранена в открытом окне.' : 'Редактор перезапустится автоматически. Открытая диаграмма будет восстановлена.'}</p>
        <div className="toolbar">
          {error ? <>
            <button onClick={() => { dialog.current?.close(); setStep(''); }}>К диаграмме</button>
            {step !== 'document' && <button className="primary" onClick={install}>Повторить</button>}
          </> : step !== 'restart' && <button onClick={() => window.chrome.webview.postMessage('cancel-update')}>Отмена</button>}
        </div>
      </dialog>
    </div>
  );
}
