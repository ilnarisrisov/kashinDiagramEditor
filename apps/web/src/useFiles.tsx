import { useEffect, useRef, useState } from 'react';
import { createEmptyDiagram, type DiagramDocument } from './domain/triangle';
import { directWrite, native, readLocal, serverFile, titleFromName, writeLocal, type Target } from './localFile';

const desktop = import.meta.env.MODE === 'desktop';
type Doc = { title: string; data: DiagramDocument };
type Action = 'new' | 'open' | 'import' | 'close';
type Props = {
  file: Doc;
  setTitle: (value: string) => void;
  replace: (doc: Doc) => void;
  restored: boolean;
  status: string;
  setStatus: (value: string) => void;
};

export function useFiles({file, setTitle, replace, restored, status, setStatus}: Props) {
  const [clean, setClean] = useState<Doc | null>(restored ? null : file);
  const dirty = file.data !== clean?.data || file.title !== clean?.title;
  const [target, setTarget] = useState<Target>();
  const [menu, setMenu] = useState(false);
  const [copy, setCopy] = useState(false);
  const [copyState, setCopyState] = useState('');
  const [copyId, setCopyId] = useState('');
  const [pending, setPending] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const split = useRef<HTMLDivElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const backup = useRef({id:'', queue: Promise.resolve(), revision: 0});
  const test = desktop ? !!window.kashinDemo : import.meta.env.DEV;

  function resetCopy() {
    backup.current = {id:'', queue: Promise.resolve(), revision: 0};
    setCopyId('');
    setCopyState('');
  }

  function duplicate(snapshot: Doc) {
    const job = backup.current;
    const revision = ++job.revision;
    setCopyState('Отправка копии…');
    job.queue = job.queue.then(async () => {
      if (job !== backup.current) return;
      try {
        const response = await serverFile(desktop, job.id, snapshot);
        job.id = response.id;
        if (job === backup.current) {
          setCopyId(job.id);
          if (job.revision === revision) setCopyState('Копия на сервере');
        }
      } catch {
        if (job === backup.current && job.revision === revision) setCopyState('Копия не обновлена · повторите сохранение');
      }
    });
  }

  function failure(error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const message = error instanceof DOMException
      ? 'Нет доступа к файлу. Используйте «Сохранить как…»'
      : error instanceof SyntaxError ? 'Файл не содержит корректную диаграмму JSON'
      : error instanceof Error ? error.message : 'Ошибка работы с файлом';
    setProblem(message);
    setStatus(message);
  }

  async function save(as = false) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setMenu(false);
    setProblem('');
    try {
      const result = await writeLocal(desktop, file, target, as, file.title !== clean?.title);
      if (!result) {
        setStatus('Загрузка запрошена · проверьте папку загрузок');
        setProblem('Проверьте загрузку файла перед продолжением.');
        return false;
      }
      const saved = {...file, title: titleFromName(result.name)};
      setTitle(saved.title);
      setTarget(result);
      setClean(saved);
      setStatus('Сохранено · ' + result.name);
      if (as || (target && target.name !== result.name)) resetCopy();
      if (copy) duplicate(saved);
      return true;
    } catch (e) { failure(e); return false; }
    finally { lock.current = false; setBusy(false); }
  }

  async function perform(action: Action) {
    if (lock.current) return;
    if (action === 'close') {
      window.chrome.webview.postMessage('close-approved');
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      let doc: Doc = {title:'Новая диаграмма', data:createEmptyDiagram()};
      let next: Target | undefined;
      if (action === 'open') {
        const opened = await readLocal(desktop);
        doc = opened.file;
        next = opened.target;
      } else if (action === 'import') {
        const id = window.prompt('Идентификатор диаграммы на сервере')?.trim();
        if (!id) return;
        const remote = await serverFile(desktop, id);
        doc = {title:remote.title, data:remote.data};
      }
      replace(doc);
      setClean(action === 'import' ? null : doc);
      setTarget(next);
      setCopy(false);
      resetCopy();
      setStatus(next ? 'Открыт · ' + next.name : action === 'import' ? 'Сохраните копию на компьютере' : 'Новая диаграмма');
    } catch (e) { failure(e); }
    finally { lock.current = false; setBusy(false); }
  }

  function request(action: Action) {
    if (lock.current || confirm.current?.open) return;
    setMenu(false);
    setProblem('');
    if (!dirty) return void perform(action);
    setPending(action);
    confirm.current?.showModal();
  }


  useEffect(() => {
    if (desktop) window.chrome.webview.postMessage(dirty || busy ? 'dirty' : 'clean');
    function unload(e: BeforeUnloadEvent) {
      if (!desktop && (dirty || busy)) { e.preventDefault(); e.returnValue = true; }
    }
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, [dirty, busy]);

  useEffect(() => {
    function close(e: Event) {
      if ((e as MessageEvent).data === 'confirm-close') request('close');
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenu(false);
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !['KeyS','KeyO','KeyN'].includes(e.code)) return;
      e.preventDefault();
      if (e.repeat || document.querySelector('dialog[open]')) return;
      if (e.code === 'KeyS') void save(e.shiftKey);
      else request(e.code === 'KeyO' ? 'open' : 'new');
    }
    function outside(e: Event) { if (!split.current?.contains(e.target as Node)) setMenu(false); }
    window.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside);
    if (desktop) window.chrome.webview.addEventListener('message', close);
    return () => {
      window.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside);
      if (desktop) window.chrome.webview.removeEventListener('message', close);
    };
  });

  async function proceed(write: boolean) {
    if (!pending || lock.current) return;
    if (write && !await save()) return;
    confirm.current?.close();
    // Opening a browser picker after asynchronous writing needs a fresh click.
    if (write && pending === 'open' && !desktop && !navigator.userActivation.isActive) {
      setStatus('Сохранено · нажмите «Открыть файл» ещё раз');
      return;
    }
    void perform(pending);
  }

  return {busy, controls: <>
    <button className="secondary" disabled={busy} onClick={() => request('open')} title="Ctrl+O">Открыть файл</button>
    <div className="split-save" ref={split}>
      <button className="primary" disabled={busy} onClick={() => save()} title="Ctrl+S">{busy ? 'Подождите…' : 'Сохранить'}</button>
      <button className="primary" aria-label="Варианты сохранения" aria-expanded={menu} disabled={busy}
        onClick={() => setMenu(!menu)}>&gt;</button>
      {menu && <div className="file-menu">
        <button onClick={() => save(true)}>Сохранить как… <kbd>Ctrl+Shift+S</kbd></button>
        {desktop && target && <button onClick={() => {
          setMenu(false);
          void native('show-folder').catch(failure);
        }}>Открыть папку с файлом</button>}
        <button onClick={() => request('new')}>Новая диаграмма <kbd>Ctrl+N</kbd></button>
        <button onClick={() => request('import')}>Открыть с сервера по ID…</button>
        <label><input type="checkbox" checked={copy} disabled={!desktop && !directWrite}
          onChange={e => { setCopy(e.target.checked); if (!e.target.checked) resetCopy(); }}/>
          Копировать на сервер</label>
        <p>{!desktop && !directWrite ? 'Браузер поддерживает только загрузку копии. Для прямой записи откройте редактор в Edge или Chrome по HTTPS.' :
          'При сохранении этой диаграммы её название и содержимое получит ' +
          (test ? 'тестовый сервер DEV' : desktop ? 'ilnar.taila388b6.ts.net' : location.host) +
          '. Владелец сервера и любой, кто знает ID, смогут читать и менять копию.'}</p>
        {copyId && <input readOnly aria-label="ID серверной копии" value={copyId} onFocus={e => e.target.select()} />}
      </div>}
    </div>
    <dialog ref={confirm} className="update-dialog" onCancel={e => { if (busy) e.preventDefault(); }}>
      <h2>Сохранить изменения?</h2>
      <p>В диаграмме «{file.title}» есть несохранённые изменения.</p>
      {problem && <p role="alert">{problem}</p>}
      <div className="toolbar">
        <button disabled={busy} onClick={() => confirm.current?.close()}>Отмена</button>
        <button disabled={busy} onClick={() => proceed(false)}>Не сохранять</button>
        <button disabled={busy} className="primary" onClick={() => proceed(true)}>Сохранить</button>
      </div>
    </dialog>
    </>, footer: <>
      <span className={'status-dot' + (dirty ? ' dirty' : '')} />
      <span role="status">{status}{dirty ? ' · Изменения не сохранены' : ''}</span>
      {copy && <span>{copyState || 'Копирование включено'}</span>}
      <span className="status-right">{test ? 'DEV · ' : ''}{desktop || directWrite ? 'Локальные файлы' : 'Скачивание копии'}</span>
    </> };
}
