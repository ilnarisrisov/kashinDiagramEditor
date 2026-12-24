import test from 'node:test';
import assert from 'node:assert/strict';
import { fit, home, zoomAt, position } from './src/viewport.ts';
import { triangleVertices } from './src/domain/triangle.ts';

test('zoom keeps the world point below the cursor, including at the limits', () => {
  const c = { x: -3400, y: 1200, zoom: 2 };
  const offset = { x: -270, y: 123 };
  for (const z of [0.01, 0.75, 4, 12]) {
    const next = zoomAt(c, z, offset);
    assert.equal(next.zoom, Math.min(8, Math.max(0.1, z)));
    for (const axis of ['x', 'y']) {
      const before = c[axis] + offset[axis] / c.zoom;
      assert.ok(Math.abs(next[axis] + offset[axis] / next.zoom - before) < 1e-8);
    }
  }
});

test('fit includes all corners beyond the former canvas, even below 10%', () => {
  const size = { width: 720, height: 500 };
  const triangles = [{ q: -700, r: 12, side: 5 }, { q: 800, r: -500, side: 100 }];
  const view = fit(triangles, size);
  assert.ok(view.zoom < 0.1 && view.zoom > 0);
  for (const p of triangles.flatMap(triangleVertices).map(position)) {
    assert.ok(Math.abs(p.x - view.x) * view.zoom <= size.width / 2 - 47);
    assert.ok(Math.abs(p.y - view.y) * view.zoom <= size.height / 2 - 47);
  }
  assert.deepEqual(fit([], size), home);
});
