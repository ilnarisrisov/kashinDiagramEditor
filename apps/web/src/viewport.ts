import { latticeToSvg, triangleVertices, type Triangle } from './domain/triangle.ts';

export type Point = { x: number; y: number };
export type Camera = Point & { zoom: number };
export type Size = { width: number; height: number };
export const home = { x: 500, y: 350, zoom: 1 };
export const step = 38;
export const row = step * Math.sqrt(3) / 2;
export const origin = { x: 500, y: 90 };

export function position({ q, r }: Pick<Triangle, 'q' | 'r'>) {
  const p = latticeToSvg(q, r);
  return { x: origin.x + step * p.x, y: origin.y + step * p.y };
}

// Центр хранится в координатах диаграммы, смещение курсора от центра — в пикселях.
export function zoomAt(camera: Camera, requested: number, offset = { x: 0, y: 0 }): Camera {
  const zoom = Math.min(8, Math.max(Math.min(camera.zoom, 0.1), requested));
  const delta = 1 / camera.zoom - 1 / zoom;
  return { x: camera.x + offset.x * delta, y: camera.y + offset.y * delta, zoom };
}

export function fit(triangles: Triangle[], size: Size, maxZoom = 1): Camera {
  if (!triangles.length) return home;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const triangle of triangles) {
    for (const vertex of triangleVertices(triangle)) {
      const { x, y } = position(vertex);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    zoom: Math.min(maxZoom, Math.max(1, size.width - 96) / (right - left),
      Math.max(1, size.height - 96) / (bottom - top)),
  };
}
