import { useMemo, useRef, useState } from 'react';
import {
  createEmptyDiagram,
  latticeToSvg,
  triangleVertices,
  type DiagramDocument,
  type Triangle,
} from './domain/triangle';

import { fileDialog, parseDiagram } from './localFile';
import { Updates } from './Updates';

declare const __WINDOWS_INSTALLER__: string | null;
const desktop = import.meta.env.MODE === 'desktop';
const restored = desktop && window.kashinResume
  ? parseDiagram(new TextDecoder().decode(Uint8Array.from(atob(window.kashinResume), c => c.charCodeAt(0))))
  : null;
const SCALE = 38;
const OFFSET_X = 500;
const OFFSET_Y = 90;

function makeId(): string {
  return crypto.randomUUID();
}

function toSvgPoint(q: number, r: number) {
  const point = latticeToSvg(q, r);
  return {
    x: OFFSET_X + point.x * SCALE,
    y: OFFSET_Y + point.y * SCALE,
  };
}

function App() {
  const [diagram, setDiagram] = useState<DiagramDocument>(restored?.data ?? createEmptyDiagram);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState(restored ? 'Обновление завершено · диаграмма восстановлена, сохраните файл' : 'Новая диаграмма');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [title, setTitle] = useState(restored?.title ?? 'Новая диаграмма');
  const dragRef = useRef<{ id: string; startX: number; startY: number; q: number; r: number } | null>(null);

  const selected = diagram.triangles.find((item) => item.id === selectedId) ?? null;

  const addTriangle = () => {
    const triangle: Triangle = {
      id: makeId(),
      q: 0 + diagram.triangles.length * 2,
      r: 0,
      side: 4,
      color: '#315f9d',
      label: `Элемент ${diagram.triangles.length + 1}`,
    };
    setDiagram((current) => ({ ...current, triangles: [...current.triangles, triangle] }));
    setSelectedId(triangle.id);
    setStatus('Есть несохранённые изменения');
  };

  const updateTriangle = (id: string, patch: Partial<Triangle>) => {
    setDiagram((current) => ({
      ...current,
      triangles: current.triangles.map((item) => item.id === id ? { ...item, ...patch } : item),
    }));
    setStatus('Есть несохранённые изменения');
  };

  const save = async () => {
    if (desktop) {
      try {
        const name = await fileDialog({ title, data: diagram });
        if (name) setStatus(`Сохранено · ${name}`);
      } catch (error) {
        setStatus(`Не удалось сохранить файл · ${String(error)}`);
      }
      return;
    }
    setStatus('Сохранение…');
    try {
      const response = await fetch(savedId ? `/api/diagrams/${savedId}` : '/api/diagrams', {
        method: savedId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, data: diagram }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      setSavedId(result.id);
      setStatus(`Сохранено · ${result.id}`);
    } catch (error) {
      setStatus(`Не удалось сохранить: ${error instanceof Error ? error.message : 'ошибка'}`);
    }
  };

  const load = async () => {
    if (desktop) {
      try {
        const text = await fileDialog();
        if (text === null) return;
        const file = parseDiagram(text);
        setDiagram(file.data);
        setTitle(file.title);
        setSelectedId(null);
        setStatus('Файл открыт');
      } catch (error) {
        setStatus(`Не удалось открыть файл · ${String(error)}`);
      }
      return;
    }
    const id = window.prompt('Введите ID сохранённой диаграммы', savedId ?? '');
    if (!id) return;
    setStatus('Загрузка…');
    try {
      const response = await fetch(`/api/diagrams/${id}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      setTitle(result.title);
      setDiagram(result.data as DiagramDocument);
      setSavedId(result.id);
      setSelectedId(null);
      setStatus(`Загружено · ${result.id}`);
    } catch (error) {
      setStatus(`Не удалось загрузить: ${error instanceof Error ? error.message : 'ошибка'}`);
    }
  };

  const handlePointerDown = (event: React.PointerEvent<SVGPolygonElement>, triangle: Triangle) => {
    event.stopPropagation();
    setSelectedId(triangle.id);
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const viewX = ((event.clientX - rect.left) / rect.width) * 1000;
    const viewY = ((event.clientY - rect.top) / rect.height) * 700;
    dragRef.current = { id: triangle.id, startX: viewX, startY: viewY, q: triangle.q, r: triangle.r };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current || event.buttons !== 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const viewX = ((event.clientX - rect.left) / rect.width) * 1000;
    const viewY = ((event.clientY - rect.top) / rect.height) * 700;
    const dx = (viewX - dragRef.current.startX) / SCALE;
    const dy = (viewY - dragRef.current.startY) / SCALE;
    // Обратное преобразование из SVG в косоугольные координаты решётки.
    const deltaR = Math.round((2 / Math.sqrt(3)) * dy);
    const deltaQ = Math.round(dx - deltaR / 2);
    updateTriangle(dragRef.current.id, {
      q: dragRef.current.q + deltaQ,
      r: dragRef.current.r + deltaR,
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const polygons = useMemo(() => diagram.triangles.map((triangle) => {
    const points = triangleVertices(triangle).map(({ q, r }) => {
      const point = toSvgPoint(q, r);
      return `${point.x},${point.y}`;
    }).join(' ');
    return { triangle, points };
  }), [diagram]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">{import.meta.env.DEV ? 'DEV · ТЕСТОВАЯ БАЗА' : 'ПРОЕКТ · ДИАГРАММНАЯ ТЕХНИКА'}</div>
          <input className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="toolbar">
          <button onClick={addTriangle}>＋ Треугольник</button>
          <button className="secondary" onClick={load}>{desktop ? 'Открыть файл' : 'Открыть по ID'}</button>
          <button className="primary" onClick={save}>{desktop ? 'Сохранить как…' : 'Сохранить'}</button>
          {desktop && <Updates file={{ title, data: diagram }} />}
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

      <section className="workspace">
        <div className="canvas-wrap">
          <div className="canvas-caption">ХОЛСТ · SVG · ТРЕУГОЛЬНАЯ РЕШЁТКА</div>
          <svg
            className="canvas"
            viewBox="0 0 1000 700"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerDown={() => setSelectedId(null)}
            role="img"
            aria-label="Холст диаграммы"
          >
            <defs>
              <pattern  id="triangle-grid"
    x={OFFSET_X}
    y={OFFSET_Y}
    width="76"
    height="65.817"
    patternUnits="userSpaceOnUse">
                <path
      d="
        M 0 0 H 76
        M 0 32.909 H 76
        M 0 65.817 H 76

        M -38 0 L 0 65.817
        M 0 0 L 38 65.817
        M 38 0 L 76 65.817
        M 76 0 L 114 65.817

        M -38 65.817 L 0 0
        M 0 65.817 L 38 0
        M 38 65.817 L 76 0
        M 76 65.817 L 114 0
      "
      fill="none"
      stroke="#e1e6ee"
      strokeWidth="1"/>
              </pattern>
            </defs>
            <rect width="1000" height="700" fill="url(#triangle-grid)" />
            {polygons.map(({ triangle, points }) => (
              <polygon
                key={triangle.id}
                points={points}
                fill="none"
                stroke={triangle.color}
                strokeWidth={selectedId === triangle.id ? 3.5 : 2.2}
                className="triangle"
                onPointerDown={(event) => handlePointerDown(event, triangle)}
              >
                <title>{triangle.label}</title>
              </polygon>
            ))}
          </svg>
          <div className="canvas-footer">
            <span>Перетаскивайте треугольники мышью · Вращение не предусмотрено</span>
            <span>{diagram.triangles.length} элементов</span>
          </div>
        </div>

        <aside className="properties">
          <div className="panel-heading">СВОЙСТВА ЭЛЕМЕНТА</div>
          {selected ? (
            <>
              <label>
                Название
                <input value={selected.label} onChange={(e) => updateTriangle(selected.id, { label: e.target.value })} />
              </label>
              <label>
                Цвет
                <input className="color-input" type="color" value={selected.color} onChange={(e) => updateTriangle(selected.id, { color: e.target.value })} />
              </label>
              <label>
                Размер стороны (узлы решётки)
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={selected.side}
                  onChange={(e) => updateTriangle(selected.id, { side: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })}
                />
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
            <p className="empty-state">Выберите треугольник на холсте или добавьте новый.</p>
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
      <footer className="statusbar">
        <span className="status-dot" />
        {status}
        <span className="status-right">{desktop ? 'Автономный режим · файлы на компьютере' : import.meta.env.DEV ? 'DEV · данные только в тестовой базе' : 'Веб-версия · данные на сервере'}</span>
      </footer>
    </main>
  );
}

export default App;
