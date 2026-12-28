import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { triangleVertices, type Triangle } from './domain/triangle';
import { fit, home, origin, position, row, step, zoomAt, type Camera, type Point } from './viewport';

type Node = Pick<Triangle, 'q' | 'r'>;
type Geometry = Node & Pick<Triangle, 'side'>;
type Pan = { pointer: number; start: Point; camera: Camera; clear: boolean };
type Gesture = { pointer: number; start: Point } & (
  | { kind: 'create'; node: Node; contourId?: string; fromRight?: boolean }
  | { kind: 'move'; triangle: Triangle }
  | { kind: 'resize'; triangle: Triangle; vertex: number }
);
type CanvasEvent = PointerEvent<SVGSVGElement>;

function points(geometry: Geometry) {
  return triangleVertices(geometry).map(vertex => {
    const { x, y } = position(vertex);
    return `${x},${y}`;
  }).join(' ');
}

// The SVG may have margins when the viewport and viewBox proportions differ.
function localPoint(event: CanvasEvent) {
  return new DOMPoint(event.clientX, event.clientY)
    .matrixTransform(event.currentTarget.getScreenCTM()!.inverse());
}

function offset(dx: number, dy: number) {
  const r = Math.round(dy / row);
  return { q: Math.round(dx / step - r / 2), r };
}

function hit(p: Point, zoom: number) {
  const node = offset(p.x - origin.x, p.y - origin.y);
  const { x, y } = position(node);
  return Math.hypot(p.x - x, p.y - y) <= Math.min(12, 10 / zoom) ? node : null;
}

function shapeForDrag(gesture: Extract<Gesture, { kind: 'create' }>, p: Point): Geometry | null {
  const anchor = position(gesture.node);
  const dx = p.x - anchor.x;
  const dy = p.y - anchor.y;
  const side = Math.min(100, Math.round(Math.hypot(dx, dy) / step));
  if (!side) return null;

  // Три сектора по 120° соответствуют трём возможным начальным вершинам.
  const { q, r } = gesture.node;
  if (dy > Math.abs(dx) / Math.sqrt(3)) return { q, r, side };

  // При движении почти вертикально вверх не меняем угол из-за дрожания мыши.
  if (gesture.fromRight === undefined || Math.abs(dx) > 5) gesture.fromRight = dx < 0;
  return { q: gesture.fromRight ? q : q + side, r: r - side, side };
}

function preview(g: Gesture, p: Point): Geometry | null {
  if (g.kind === 'create') return shapeForDrag(g, p);
  const dx = p.x - g.start.x;
  const dy = p.y - g.start.y;
  const { q, r, side } = g.triangle;
  if (g.kind === 'move') {
    const delta = offset(dx, dy);
    return { q: q + delta.q, r: r + delta.r, side };
  }

  // Нижние углы скользят вдоль сторон, верхний — по высоте.
  const change = g.vertex === 0 ? -dy / row
    : ((g.vertex === 1 ? -dx : dx) / 2 + dy * Math.sqrt(3) / 2) / step;
  const next = Math.max(1, Math.min(100, side + Math.round(change)));
  if (g.vertex !== 0) return { q, r, side: next };

  // Сохраняем ряд основания. На нечётном шаге соседний ряд смещён на полшага.
  const shift = Math.floor(next / 2) - Math.floor(side / 2);
  return { q: q + shift, r: r + side - next, side: next };
}

interface Props {
  triangles: Triangle[];
  selectedId: string | null;
  resizable: boolean;
  onSelect(id: string | null): void;
  onCreate(shape: Geometry): void;
  onChange(id: string, shape: Geometry): void;
}

export function Canvas({ triangles, selectedId, resizable, onSelect, onCreate, onChange }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const initial = useRef(triangles);
  const [size, setSize] = useState({ width: 1000, height: 700 });
  const [camera, setCamera] = useState(home);
  const [hand, setHand] = useState(false);
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  const pan = useRef<Pan | null>(null);
  const drag = useRef<Gesture | null>(null);
  const [hover, setHover] = useState<Node | null>(null);
  const [draft, setDraft] = useState<Geometry | null>(null);
  const selected = resizable ? triangles.find(t => t.id === selectedId) : undefined;
  function vertexAt(node: Node | null) {
    return selected && node ? triangleVertices(selected).findIndex(v => v.q === node.q && v.r === node.r) : -1;
  }

  function cancel() {
    if (pan.current) setCamera(pan.current.camera);
    pan.current = null;
    setPanning(false);
    drag.current = null;
    setDraft(null);
    setHover(null);
  }

  useLayoutEffect(() => {
    const el = svg.current!;
    const measure = () => ({ width: el.clientWidth, height: el.clientHeight });
    setSize(measure());
    setCamera(fit(initial.current, measure()));
    const observer = new ResizeObserver(() => setSize(measure()));
    observer.observe(el);
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (drag.current || pan.current || !event.deltaY) return;
      const rect = el.getBoundingClientRect();
      const cursor = { x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2 };
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
      setHover(null);
      setCamera(c => zoomAt(c, c.zoom * Math.exp(-delta * 0.002), cursor));
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
      if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey ||
          (event.target as HTMLElement).closest?.('input,textarea,select,button,[contenteditable]')) return;
      event.preventDefault();
      setSpace(true);
      setHover(null);
    };
    const keyUp = (event: KeyboardEvent) => { if (event.code === 'Space') setSpace(false); };
    const blur = () => { setSpace(false); cancel(); };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', blur);
    };
  }, []);

  function start(event: CanvasEvent) {
    if (![0, 1, 2].includes(event.button) || !event.isPrimary || drag.current || pan.current) return;
    const start = localPoint(event);
    const node = hit(start, camera.zoom);
    const { id } = (event.target as SVGElement).dataset;
    const vertex = vertexAt(node);
    const base = { pointer: event.pointerId, start };
    setHover(null);
    const explicitPan = event.button === 1 || event.button === 2 || hand || space;
    if (explicitPan || (!node && !id)) {
      event.preventDefault();
      pan.current = { pointer: event.pointerId, camera, clear: !explicitPan,
        start: { x: event.clientX, y: event.clientY } };
      setPanning(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (selected && vertex >= 0) {
      drag.current = { ...base, kind: 'resize', triangle: selected, vertex };
    } else if (node) {
      setHover(node);
      drag.current = { ...base, kind: 'create', node, contourId: id };
    } else {
      const triangle = triangles.find(t => t.id === id);
      onSelect(triangle?.id ?? null);
      if (!triangle) return;
      drag.current = { ...base, kind: 'move', triangle };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function panTo(event: CanvasEvent, gesture: Pan) {
    const { camera: c, start } = gesture;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) < 3 && gesture.clear) return;
    gesture.clear = false;
    setCamera({ x: c.x - dx / c.zoom, y: c.y - dy / c.zoom, zoom: c.zoom });
  }

  function move(event: CanvasEvent) {
    if (!event.isPrimary) return;
    if (pan.current) {
      if (pan.current.pointer === event.pointerId) panTo(event, pan.current);
      return;
    }
    const p = localPoint(event);
    const g = drag.current;
    if (!g) {
      const node = hand || space ? null : hit(p, camera.zoom);
      if (!event.buttons) setHover(vertexAt(node) < 0 ? node : null);
      return;
    }
    if (g.pointer !== event.pointerId) return;
    setDraft(preview(g, p));
  }

  function finish(event: CanvasEvent) {
    if (pan.current?.pointer === event.pointerId) {
      panTo(event, pan.current);
      if (pan.current.clear) onSelect(null);
      pan.current = null;
      setPanning(false);
      return;
    }
    const g = drag.current;
    if (!g || g.pointer !== event.pointerId) return;
    const shape = preview(g, localPoint(event));
    if (g.kind === 'create') {
      if (shape) onCreate(shape);
      else onSelect(g.contourId ?? null);
    } else if (shape && (shape.q !== g.triangle.q || shape.r !== g.triangle.r || shape.side !== g.triangle.side)) {
      onChange(g.triangle.id, shape);
    }
    cancel();
  }

  const marker = hover && position(hover);
  const editing = drag.current && drag.current.kind !== 'create' ? drag.current.triangle : null;
  const visible = (t: Triangle) => editing === t && draft ? draft : t;
  const { zoom } = camera;
  const w = size.width / zoom, h = size.height / zoom;
  const x = camera.x - w / 2, y = camera.y - h / 2;
  const unit = Math.min(1.3, 1 / zoom);
  function changeView(next: Camera) {
    if (drag.current || pan.current) return;
    setCamera(next);
    setHover(null);
  }
  function interrupted(e: CanvasEvent) {
    if (drag.current?.pointer === e.pointerId || pan.current?.pointer === e.pointerId) cancel();
  }
  return (
    <>
    <div className="view-tools" role="group" aria-label="Управление холстом"
      onClick={event => {
        // После щелчка мышью пробел должен двигать холст. При управлении клавиатурой оставляем фокус на кнопке.
        if (event.detail > 0) svg.current?.focus({ preventScroll: true });
      }}>
      <button aria-pressed={hand} onClick={() => { setHand(!hand); setHover(null); }}
        title="Перемещать холст даже поверх фигур">Рука</button>
      <span>Колесо — масштаб · Правая кнопка — сдвиг</span>
      <div className="zoom-tools">
        <button aria-label="Отдалить" disabled={zoom <= 0.1} onClick={() => changeView(zoomAt(camera, zoom / 1.25))}>−</button>
        <button className="zoom-value" title="Вернуть 100%" onClick={() => changeView(zoomAt(camera, 1))}>
          {zoom < 0.01 ? '<1' : Math.round(zoom * 100)}%
        </button>
        <button aria-label="Приблизить" disabled={zoom >= 8} onClick={() => changeView(zoomAt(camera, zoom * 1.25))}>+</button>
      </div>
      <button onClick={() => changeView(fit(triangles, size, 4))}>Показать всё</button>
    </div>
    <svg ref={svg} tabIndex={-1} className={`canvas ${panning ? 'panning' : hand || space ? 'hand' : hover ? 'snapped' : ''}`}
      viewBox={`${x} ${y} ${w} ${h}`}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish}
      onContextMenu={event => event.preventDefault()}
      onPointerLeave={() => { if (!drag.current) setHover(null); }}
      onPointerCancel={interrupted} onLostPointerCapture={interrupted}
      role="img" aria-label="Холст диаграммы">
      <defs>
        <pattern id="triangle-grid" x={origin.x} y={origin.y} width={step} height={2 * row}
          patternUnits="userSpaceOnUse">
          <path d={`M0 0 H${step} M0 ${row} H${step} M0 ${2*row} H${step}
            M0 0 L${step} ${2*row} M${step} 0 L0 ${2*row}`}
            fill="none" stroke="#e1e6ee" strokeWidth={1 / zoom} />
        </pattern>
      </defs>
      <rect x={x} y={y} width={w} height={h} fill={zoom < 0.2 ? 'white' : 'url(#triangle-grid)'} />
      {triangles.map(t => (
        <g key={t.id} className="triangle" fill="none">
          <title>{t.label}</title>
          <polygon points={points(visible(t))} stroke={t.color} strokeWidth={selectedId === t.id ? 3.5 : 2.2}
            pointerEvents="none" />
          <polygon data-id={t.id} points={points(visible(t))} stroke="transparent" strokeWidth="10" />
        </g>
      ))}
      {draft && !editing && <polygon points={points(draft)} pointerEvents="none" stroke="#315f9d"
        fill="#315f9d" fillOpacity=".08" strokeWidth="2.5" strokeDasharray="7 4" />}
      {marker && <g pointerEvents="none" transform={`translate(${marker.x} ${marker.y}) scale(${unit})`}>
        <circle r="10" fill="#397bce" opacity=".16" />
        <circle r="4.5" fill="#315f9d" stroke="white" strokeWidth="1.5" />
      </g>}
      {selected && triangleVertices(visible(selected)).map((node, i) => {
        const { x, y } = position(node);
        return <circle key={i} data-vertex={i} cx={x} cy={y} r={7 * unit}
          fill="white" stroke={selected.color} strokeWidth={3 * unit}
          style={{ cursor: ['ns-resize', 'nesw-resize', 'nwse-resize'][i] }}>
          <title>Потяните, чтобы изменить размер</title>
        </circle>;
      })}
    </svg>
    </>
  );
}
