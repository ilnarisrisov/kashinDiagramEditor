/**
 * Геометрическая модель треугольника на треугольной решётке.
 *
 * q и r — целочисленные координаты верхней вершины в косоугольном базисе.
 * side — целочисленная длина стороны в единицах решётки.
 * Вращение не поддерживается: ориентация всегда вершиной вверх.
 */
export interface Triangle {
  id: string;
  q: number;
  r: number;
  side: number;
  color: string;
  label: string;
}

export interface DiagramDocument {
  schemaVersion: 1;
  triangles: Triangle[];
}

export function triangleVertices(
  triangle: Pick<Triangle, 'q' | 'r' | 'side'>,
): Array<{ q: number; r: number }> {
  return [
    { q: triangle.q, r: triangle.r },
    { q: triangle.q - triangle.side, r: triangle.r + triangle.side },
    { q: triangle.q, r: triangle.r + triangle.side },
  ];
}

/**
 * Перевод координат треугольной решётки в SVG:
 * x = q + r/2; y = sqrt(3)*r/2.
 */
export function latticeToSvg(q: number, r: number): { x: number; y: number } {
  return {
    x: q + r / 2,
    y: (Math.sqrt(3) / 2) * r,
  };
}

export function createEmptyDiagram(): DiagramDocument {
  return { schemaVersion: 1, triangles: [] };
}
