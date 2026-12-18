import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMBO, DASH, HULLS, PATTERNS, createSim, emptyInput, queueSnap, setHost, step, takeSnap } from '../src/game/sim.ts';
import { DEFAULT_KEYS, loadKeys } from '../src/game/settings.ts';
import { readPad } from '../src/game/gamepad.ts';

const tick = (sim, input = {}, dt = 1 / 60) => {
  const events = [];
  step(sim, { ...emptyInput(), ...input }, dt, events);
  return events;
};
function arena() {
  const sim = createSim({ room: 'trending', title: 'Test', subtitle: '', owner: null, repos: [] });
  sim.waveTimer = 90;
  Object.assign(sim.ship, { x: 100, z: 100, vx: 0, vz: 0, a: 0, inv: 99 });
  return sim;
}
function spawn(sim, fields = {}) {
  const a = { id: sim.nextAlien++, kind: 'saucer', x: 125, z: 100, vx: 0, vz: 0, hp: 1, max: 1, cool: 99,
    held: false, flung: 0, spin: 0, orbitDir: 1, t: 0, hitCool: 0, ...fields };
  sim.aliens.push(a);
  return a;
}
function killOne(sim) {
  const a = spawn(sim);
  sim.bullets.push({ x: a.x, z: a.z, vx: 0, vz: 0, life: 1, from: 'me' });
  return tick(sim).find(e => e.type === 'kill').points;
}

test('dash follows movement, protects briefly and cannot repeat during cooldown', () => {
  const sim = arena(), s = sim.ship;
  s.inv = 0;
  const dodge = { dash: true, move: { x: 0, z: 1 } };
  sim.bullets.push({ x: 100, z: 102, vx: 0, vz: 0, life: 1, from: 'alien' });
  assert.ok(tick(sim, dodge).some(e => e.type === 'dash'));
  assert.equal(s.hp, 100);
  assert.equal(s.vz, DASH.speed);
  assert.equal(s.vx, 0);
  assert.equal(s.dashCool, DASH.cooldown);
  for (let i = 0; i < 20; i++) tick(sim);
  assert.equal(s.inv, 0);
  assert.equal(s.dashLeft, 0);
  assert.ok(!tick(sim, dodge).some(e => e.type === 'dash'));
  for (let i = 0; i < 180; i++) tick(sim);
  tick(sim, { dash: true, aim: { x: 200, z: s.z } });
  assert.equal(s.vx, DASH.speed);
});

test('dash preserves a longer shield and cannot be triggered while down', () => {
  const sim = arena();
  tick(sim, { dash: true });
  assert.ok(sim.ship.inv > 90);
  sim.ship.dead = 1; sim.ship.dashCool = 0;
  assert.ok(!tick(sim, { dash: true }).some(e => e.type === 'dash'));
});

test('dash uses LB and loads legacy bindings without stealing a remapped X', () => {
  const { dash, ...old } = DEFAULT_KEYS;
  assert.equal(dash, 'x');
  const keys = loadKeys({ ...old, ping: 'x', fire: 'j' });
  assert.equal(keys.ping, 'x'); assert.equal(keys.fire, 'j'); assert.notEqual(keys.dash, 'x');
  assert.ok(readPad({ axes: [], buttons: Array.from({ length: 5 }, (_, i) => ({ pressed: i === 4 })) }).dash);
});

test('sustained fire gives Dart twin volleys, Wasp groups of three and Titan a tighter spread', () => {
  for (const hull of Object.keys(HULLS)) {
    const sim = arena(); sim.ship.hull = hull;
    const fire = () => {
      sim.ship.fireCool = 0;
      return tick(sim, { fire: true, aim: { x: 160, z: 100 } }).filter(e => e.type === 'shot');
    };
    const a = fire(), delay = sim.ship.fireCool, b = fire(), c = fire();
    if (hull === 'dart') {
      assert.deepEqual([a.length, b.length, c.length], [1, 1, 2]);
      assert.notEqual(c[0].z, c[1].z);
    } else if (hull === 'wasp') {
      assert.ok(sim.ship.fireCool > delay);
      assert.ok(Math.abs(delay * 2 + sim.ship.fireCool - 3 * HULLS.wasp.fire) < .00001);
    } else if (hull === 'kestrel') {
      assert.deepEqual([a.length, b.length, c.length], [2, 2, 2]);
    } else if (hull === 'echo') {
      assert.equal(a.length, 3); assert.equal(c[2].a, a[2].a);
    } else {
      assert.ok(a[2].a > b[2].a && b[2].a > c[2].a);
      tick(sim); assert.equal(fire()[2].a, a[2].a);
    }
  }
});

test('chain bonus caps, expires and resets on damage without losing the run record', () => {
  const sim = arena();
  assert.deepEqual(Array.from({ length: 6 }, () => killOne(sim)), [100, 110, 120, 130, 140, 140]);
  for (let i = 0; i < COMBO.window * 60 + 1; i++) tick(sim);
  assert.equal(sim.combo, 0);
  assert.equal(killOne(sim), 100);
  sim.ship.inv = 0;
  sim.bullets.push({ x: sim.ship.x, z: sim.ship.z, vx: 0, vz: 0, life: 1, from: 'alien' });
  tick(sim);
  assert.equal(sim.combo, 0); assert.equal(sim.bestCombo, 6);
});

test('only confirmed guest kills earn a chain and nova kills never extend it', () => {
  const sim = arena(); sim.myId = 2; setHost(sim, 1);
  queueSnap(sim, { w: 1, a: [], b: [], d: [1,0,2,1, 2,0,2,1, 3,0,2,0, 4,0,1,1] });
  tick(sim);
  assert.equal(sim.combo, 2); assert.equal(sim.score, 310); assert.equal(sim.kills, 3);
  assert.equal(sim.charge, 12);
});

test('the saucer commits to its warning line even when the target dodges', () => {
  const sim = arena(), a = spawn(sim, { cool: 0 });
  tick(sim);
  assert.equal(a.windup.phase, 0);
  assert.equal(sim.bullets.length, 0);
  sim.ship.z += 25;
  for (let i = 0; i < 34; i++) tick(sim);
  assert.equal(sim.bullets.length, 1);
  assert.ok(Math.abs(sim.bullets[0].vz) < .001);
  assert.ok(sim.bullets[0].vx < 0);
  assert.equal(a.windup, undefined);
});

test('boss phases telegraph distinct patterns and finish a locked volley across thresholds', () => {
  for (const [phase, hp, shots] of [[1, 90, 16], [2, 60, 7], [3, 30, 14]]) {
    const sim = arena(), a = spawn(sim, { kind: 'mothership', hp, max: 90, cool: 0 });
    tick(sim);
    assert.equal(a.windup.phase, phase);
    assert.equal(sim.bullets.length, 0);
    a.hp = 10;
    for (let i = 0; i < 60; i++) tick(sim);
    assert.equal(sim.bullets.length, shots);
    assert.equal(a.windup, undefined);
  }
});

test('host warning survives snapshot merge and host migration without guest firing early', () => {
  const host = arena(), guest = arena();
  host.myId = 1; guest.myId = 2; setHost(host, 1); setHost(guest, 1);
  const a = spawn(host, { kind: 'mothership', hp: 10, max: 90, cool: 0 });
  tick(host); queueSnap(guest, takeSnap(host));
  tick(host); queueSnap(guest, takeSnap(host)); tick(guest);
  const lock = guest.aliens[0].windup;
  assert.ok(Math.abs(lock.angle - a.windup.angle) < .001);
  assert.equal(lock.phase, 3);
  assert.ok(lock.left < PATTERNS[3].warning);
  assert.equal(guest.bullets.length, 0);
  setHost(guest, 2);
  for (let i = 0; i < 45; i++) tick(guest);
  assert.equal(guest.bullets.length, 14);
});
