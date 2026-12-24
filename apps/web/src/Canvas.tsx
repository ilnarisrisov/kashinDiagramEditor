import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { latticeToSvg, triangleVertices, type Triangle } from './domain/triangle';

type Node = Pick<Triangle, 'q' | 'r'>;
type Geometry = Node & Pick<Triangle, 'side'>;
type Point = { x: number; y: number };
type Gesture = { pointer: number; start: Point } & (
  | { kind: 'create'; node: Node; contourId?: string; fromRight?: boolean }
  | { kind: 'move'; triangle: Triangle }
  | { kind: 'resize'; triangle: Triangle; vertex: number }
);
type CanvasEvent = PointerEvent<SVGSVGElement>;

const step = 38;
const row = step * Math.sqrt(3) / 2;
const origin = { x: 500, y: 90 };

function position({ q, r }: Node) {
  const p = latticeToSvg(q, r);
  return { x: origin.x + step * p.x, y: origin.y + step * p.y };
}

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

function hit(p: Point) {
  const node = offset(p.x - origin.x, p.y - origin.y);
  const { x, y } = position(node);
  return x >= 0 && x <= 1000 && y >= 0 && y <= 700 &&
    Math.hypot(p.x - x, p.y - y) <= 10 ? node : null;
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
  const drag = useRef<Gesture | null>(null);
  const [hover, setHover] = useState<Node | null>(null);
  const [draft, setDraft] = useState<Geometry | null>(null);
  const selected = resizable ? triangles.find(t => t.id === selectedId) : undefined;
  function vertexAt(node: Node | null) {
    return selected && node ? triangleVertices(selected).findIndex(v => v.q === node.q && v.r === node.r) : -1;
  }

  function cancel() {
    drag.current = null;
    setDraft(null);
    setHover(null);
  }

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', cancel);
    };
  }, []);

  function start(event: CanvasEvent) {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    const start = localPoint(event);
    const node = hit(start);
    const { id } = (event.target as SVGElement).dataset;
    const vertex = vertexAt(node);
    const base = { pointer: event.pointerId, start };
    setHover(null);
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

  function move(event: CanvasEvent) {
    if (!event.isPrimary) return;
    const p = localPoint(event);
    const g = drag.current;
    if (!g) {
      const node = hit(p);
      if (!event.buttons) setHover(vertexAt(node) < 0 ? node : null);
      return;
    }
    if (g.pointer !== event.pointerId) return;
    setDraft(preview(g, p));
  }

  function finish(event: CanvasEvent) {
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
  return (
    <svg className={hover ? 'canvas snapped' : 'canvas'} viewBox="0 0 1000 700"
      onPointerDown={start} onPointerMove={move} onPointerUp={finish}
      onPointerLeave={() => { if (!drag.current) setHover(null); }}
      onPointerCancel={e => { if (drag.current?.pointer === e.pointerId) cancel(); }}
      onLostPointerCapture={e => { if (drag.current?.pointer === e.pointerId) cancel(); }}
      role="img" aria-label="Холст диаграммы">
      <defs>
        <pattern id="triangle-grid" x={origin.x} y={origin.y} width={step} height={2 * row}
          patternUnits="userSpaceOnUse">
          <path d={`M0 0 H${step} M0 ${row} H${step} M0 ${2*row} H${step}
            M0 0 L${step} ${2*row} M${step} 0 L0 ${2*row}`}
            fill="none" stroke="#e1e6ee" />
        </pattern>
      </defs>
      <rect width="1000" height="700" fill="url(#triangle-grid)" />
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
      {marker && <g pointerEvents="none" transform={`translate(${marker.x} ${marker.y})`}>
        <circle r="10" fill="#397bce" opacity=".16" />
        <circle r="4.5" fill="#315f9d" stroke="white" strokeWidth="1.5" />
      </g>}
      {selected && triangleVertices(visible(selected)).map((node, i) => {
        const { x, y } = position(node);
        return <circle key={i} data-vertex={i} cx={x} cy={y} r="7"
          fill="white" stroke={selected.color} strokeWidth="3"
          style={{ cursor: ['ns-resize', 'nesw-resize', 'nwse-resize'][i] }}>
          <title>Потяните, чтобы изменить размер</title>
        </circle>;
      })}
    </svg>
  );
}
