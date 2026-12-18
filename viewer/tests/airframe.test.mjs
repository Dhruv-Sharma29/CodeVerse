import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HULLS } from '../src/game/sim.ts';
import { airframe } from '../src/game/airframe.ts';

test('all playable hulls have centred, non-degenerate shell and paint geometry', () => {
  for (const id of Object.keys(HULLS)) {
    const { shell, stripes, engine } = airframe(id);
    assert.equal(shell.attributes.color.count, shell.attributes.position.count);
    for (const mesh of [shell, stripes]) {
      const { position, normal } = mesh.attributes;
      assert.ok(position.count > 0 && position.count % 3 === 0);
      assert.equal(normal.count, position.count);
      for (let i = 0; i < normal.count; i++) {
        assert.ok(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > .99, id);
      }
      mesh.computeBoundingBox();
      const { min, max } = mesh.boundingBox;
      assert.equal(min.z, -max.z, id);
      assert.ok(engine > 0 && engine < max.z, id);
      assert.ok(min.x < 0 && max.x > 0, id);
    }
  }
});

test('pilots sharing a hull reuse buffers while each ship class has its own shape', () => {
  const models = Object.keys(HULLS).map(id => {
    const model = airframe(id);
    assert.equal(airframe(id), model);
    return model.shell;
  });
  assert.equal(new Set(models).size, models.length);
});
