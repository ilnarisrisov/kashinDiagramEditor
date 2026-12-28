import { useLayoutEffect, useRef, useState } from 'react';
import { createEmptyDiagram, type DiagramDocument, type Triangle } from './domain/triangle';
import { Canvas } from './Canvas';
import { History } from './History';
import { parseDiagram } from './localFile';
import { useFiles } from './useFiles';
import { Updates } from './Updates';

declare const __WINDOWS_INSTALLER__: string | null;
const desktop = import.meta.env.MODE === 'desktop';
const restored = desktop && window.kashinResume
  ? parseDiagram(new TextDecoder().decode(Uint8Array.from(atob(window.kashinResume), c => c.charCodeAt(0))))
  : null;
function App() {
  const [diagram, setDiagram] = useState<DiagramDocument>(restored?.data ?? createEmptyDiagram);
  const [documentKey, setDocumentKey] = useState(0);
  const [selection, setSelection] = useState<{ id: string | null; contour: boolean; focusName?: boolean }>({ id: null, contour: false });
  const nameInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!selection.focusName) return;
    nameInput.current?.focus({ preventScroll: true });
    nameInput.current?.select();
  }, [selection]);
  const selectedId = selection.id;
  const setSelectedId = (id: string | null) => setSelection({ id, contour: false });
  const [status, setStatus] = useState(restored ? 'Обновление завершено · диаграмма восстановлена, сохраните файл' : 'Новая диаграмма');
  const [title, setTitle] = useState(restored?.title ?? 'Новая диаграмма');
  const selected = diagram.triangles.find((item) => item.id === selectedId) ?? null;

  const addTriangle = (geometry: Pick<Triangle, 'q' | 'r' | 'side'>) => {
    const triangle: Triangle = {
      id: crypto.randomUUID(),
      ...geometry,
      color: '#315f9d',
      label: `Элемент ${diagram.triangles.length + 1}`,
    };
    setDiagram((current) => ({ ...current, triangles: [...current.triangles, triangle] }));
    setSelection({ id: triangle.id, contour: false, focusName: true });
    setStatus('Редактирование');
  };

  const updateTriangle = (id: string, patch: Partial<Triangle>) => {
    setDiagram((current) => ({
      ...current,
      triangles: current.triangles.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
    setStatus('Редактирование');
  };

  const files = useFiles({
    file: { title, data: diagram }, restored: !!restored, status, setStatus, setTitle,
    replace: doc => {
      setTitle(doc.title);
      setDiagram(doc.data);
      setDocumentKey(key => key + 1);
      setSelectedId(null);
    },
  });

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">{import.meta.env.DEV ? 'DEV · ТЕСТОВАЯ БАЗА' : 'ПРОЕКТ · ДИАГРАММНАЯ ТЕХНИКА'}</div>
          <input className="title-input" disabled={files.busy} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="toolbar">
          {files.controls}
          {desktop && <Updates disabled={files.busy} file={{ title, data: diagram }} />}
          {__WINDOWS_INSTALLER__ && (
            <a className="download" href={__WINDOWS_INSTALLER__} download title="Установщик для Windows x64 · MSI">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
              </svg>
              Скачать для Windows
            </a>
          )}
        </div>
      </header>

      <section className="workspace" ref={element => { if (element) element.inert = files.busy; }}>
        <div className="canvas-wrap">
          <Canvas key={documentKey} triangles={diagram.triangles} selectedId={selectedId} resizable={selection.contour}
            onSelect={id => setSelection({ id, contour: id !== null })}
            onCreate={addTriangle} onChange={updateTriangle} />
          <div className="canvas-footer">
            <span>{selection.contour
              ? 'Тяните за вершину для изменения размера · Esc отменяет жест · Щелчок по фону снимает выделение'
              : 'Тяните от узла для создания · Нажмите на сторону для изменения размера · Тяните за сторону для переноса'}</span>
            <span>{diagram.triangles.length} элементов</span>
          </div>
        </div>

        <aside className="properties">
          <div className="panel-heading">СВОЙСТВА ЭЛЕМЕНТА</div>
          {selected ? (
            <>
              <label>
                Название
                <input ref={nameInput} className="triangle-name" value={selected.label}
                  onChange={e => updateTriangle(selected.id, { label: e.target.value })}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }} />
              </label>
              <label>
                Цвет
                <input className="color-input" type="color" value={selected.color} onChange={(e) => updateTriangle(selected.id, { color: e.target.value })} />
              </label>
              <div className="coordinates">
                <span>Координаты верхней вершины</span>
                <strong>q = {selected.q}, r = {selected.r}</strong>
              </div>
              <button className="danger" onClick={() => {
                setDiagram((current) => ({ ...current, triangles: current.triangles.filter((item) => item.id !== selected.id) }));
                setSelectedId(null);
              }}>Удалить элемент</button>
            </>
          ) : (
            <p className="empty-state">Наведите курсор на узел сетки. Зажмите левую кнопку мыши и потяните от точки. Отпустите, когда размер подойдёт.</p>
          )}
          <div className="legend">
            <div className="panel-heading">ЛЕГЕНДА</div>
            {diagram.triangles.map((item) => (
              <button className={`legend-item ${selectedId === item.id ? 'active' : ''}`} key={item.id} onClick={() => setSelectedId(item.id)}>
                <span className="legend-color" style={{ background: item.color }} />
                <span>{item.label}</span>
              </button>
            ))}
            {diagram.triangles.length === 0 && <span className="muted">Пока нет элементов</span>}
          </div>
        </aside>
      </section>
      <footer className="statusbar"><History disabled={files.busy} />{files.footer}</footer>
    </main>
  );
}

export default App;
