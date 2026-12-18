import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCareer, advance, level, hullLevel, mission, badges } from '../src/game/career.ts';
import { invitePath, squadFromHash, createSquad } from '../src/game/invite.ts';

test('missions advance once per repository and skip unavailable activities', () => {
  const planet = { repo: { id: 17 }, rocks: [{ alive: true }], commits: null, sats: [] };
  let c = readCareer(null);
  for (const [type, prompt] of [['discover', /Approach/], ['dock', /Dock/], ['issue', /Clear/], ['commit', /Collect/]]) {
    assert.match(mission(c, planet), prompt);
    c = advance(c, { type, repo: 17 });
    assert.equal(advance(c, { type, repo: 17 }), c);
  }
  assert.equal(c.xp, 100);
  assert.equal(mission(c, planet), 'Survey complete');
  assert.match(mission(c, { ...planet, repo: { id: 18 } }), /Approach/);
  assert.equal(mission(readCareer({ worlds: { 17: 3 } }), { ...planet, rocks: [], commits: [] }), 'Survey complete');
});

test('career restore accepts negative Trending fallback IDs and rejects corrupt records', () => {
  const c = advance(readCareer({ xp: -3, worlds: { xyz: 1, 5: 16, 8: -4 }, kills: 1.2 }), { type: 'discover', repo: -129 });
  assert.deepEqual(c.worlds, { '-129': 1 });
  assert.equal(c.kills, 0);
  assert.equal(c.xp, 15);
  assert.deepEqual(readCareer(JSON.parse(JSON.stringify(c))), c);
});

test('XP unlocks hulls at level thresholds and all six badges are attainable', () => {
  assert.deepEqual([0, 149, 150, 300, 600].map(level), [1, 1, 2, 3, 5]);
  assert.deepEqual(['dart', 'wasp', 'titan', 'kestrel', 'echo'].map(hullLevel), [1, 1, 1, 3, 5]);
  let c = readCareer({});
  assert.ok(badges(c).every(b => !b.done));
  for (let repo = 1; repo <= 10; repo++) {
    c = advance(c, { type: 'discover', repo });
    if (repo <= 3) c = advance(c, { type: 'issue', repo });
  }
  c = advance(c, { type: 'dock', repo: 1 });
  for (let i = 0; i < 49; i++) c = advance(c, { type: 'kill' });
  for (const type of ['boss', 'wave', 'daily', 'squad']) c = advance(c, { type });
  assert.equal(c.xp, 815);
  assert.equal(c.kills, 50);
  assert.ok(badges(c).every(b => b.done));
});

test('squad links round-trip for the hub and user universes and ignore invalid codes', () => {
  const code = createSquad();
  assert.match(code, /^[a-f0-9]{8}$/);
  for (const room of ['trending', 'u:cosmos']) {
    const url = new URL(invitePath(room, code), 'http://localhost');
    assert.equal(squadFromHash(url.hash), code);
    assert.equal(url.pathname + url.search, invitePath(room));
  }
  for (const hash of ['', '#squad=abc', '#squad=abcd123!', '#squad=000000000']) assert.equal(squadFromHash(hash), '');
});
