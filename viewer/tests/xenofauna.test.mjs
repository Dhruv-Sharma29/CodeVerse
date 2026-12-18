import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALIENS } from '../src/game/sim.ts';
import { alienBody } from '../src/game/xenofauna.ts';

test('each alien has a distinct silhouette, luminous tissue and movable limbs within its gameplay scale', () => {
  const shapes = new Set();
  for (const [kind, alien] of Object.entries(ALIENS)) {
    const g = alienBody(kind, alien.color);
    const { position, color, normal, flex, radiance } = g.attributes;
    assert.ok(g.index.count > 0 && g.index.count % 3 === 0);
    assert.ok(g.index.array.every(i => i < position.count));
    for (const attr of [position, color, normal, flex, radiance]) {
      assert.equal(attr.count, position.count);
      assert.ok(attr.array.every(Number.isFinite));
    }
    assert.ok(flex.array.some(n => n > .4) && radiance.array.some(n => n >= 1));
    g.computeBoundingSphere();
    assert.ok(g.boundingSphere.radius > .8 && g.boundingSphere.radius < 1.6, kind);
    g.computeBoundingBox();
    shapes.add(JSON.stringify(g.boundingBox));
    g.dispose();
  }
  assert.equal(shapes.size, Object.keys(ALIENS).length);
});
