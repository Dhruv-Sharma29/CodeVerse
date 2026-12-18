// Orbit game simulation: plain mutable state stepped once per frame, outside React.
// The game plays on the x/z plane; the renderer adds height and effects.
import { planetStyle, seedFor } from "../github/planetStyle.ts";
import { creditBot, damageBot, liveBot, type Bot } from "./bots.ts";
import { HOLD, STORM, stormMeteors, stormPhase, type Meteor, type StormPhase } from "./events.ts";
import { ISSUE, STAR, isFresh, issueRockCount, planetTrait, type Trait } from "./traits.ts";
import type { GitCommit, Repository } from "../github/api";

export interface Universe { room: string; title: string; subtitle: string; owner: string | null; repos: Repository[] }

export const SUN_R = 8;
export const SPAWN = { x: 0, z: 31 };
export const PORTAL_R = 6;
/** The hyperjump gate jumps to a new random spot this often. */
export const GATE_PERIOD = 180_000;
/**
 * Gate spot: a random point on the outer rim, past the last planet. Seeded by universe + time
 * window, so every pilot in a universe sees it in the same place without the server.
 * ponytail: relies on roughly synced clocks; a pilot whose clock is off by minutes sees the old spot.
 */
export function gateSpot(room: string, edge: number, epoch: number) {
  const a = seedFor(`${room}:${epoch}`) * TAU, r = edge - 14 - seedFor(`${epoch}:${room}`) * 8;
  return { x: Math.cos(a) * r, z: Math.sin(a) * r, r: PORTAL_R, epoch };
}
export const gateEpoch = () => Math.floor(Date.now() / GATE_PERIOD);

/** The creator's comet crosses every universe once per period on a fresh random chord. */
export const COMET_PERIOD = 120_000;
export const COMET_CATCH = 6;
/**
 * Comet position at a moment: enters past the rim at a seeded angle and leaves on the far side,
 * on a seeded random chord. Same seed scheme as the gate, so all pilots see it in the same place.
 */
export function cometAt(room: string, edge: number, now: number) {
  const epoch = Math.floor(now / COMET_PERIOD), k = (now % COMET_PERIOD) / COMET_PERIOD;
  const a = seedFor(`comet:${room}:${epoch}`) * TAU, b = a + Math.PI + (seedFor(`${epoch}:comet:${room}`) - .5) * 1.8;
  const r = edge + 30, sx = Math.cos(a) * r, sz = Math.sin(a) * r, ex = Math.cos(b) * r, ez = Math.sin(b) * r, secs = COMET_PERIOD / 1000;
  return { x: sx + (ex - sx) * k, z: sz + (ez - sz) * k, vx: (ex - sx) / secs, vz: (ez - sz) / secs, epoch };
}
const TAU = Math.PI * 2;

export interface Sat { c: GitCommit; a: number; r: number; done: boolean }
export interface Planet {
  i: number; repo: Repository; R: number; orbit: number; ang: number; speed: number; glow: string;
  x: number; z: number; vx: number; vz: number; px: number; pz: number;
  mode: "orbit" | "held" | "flung" | "return" | "remote"; modeT: number;
  commits: GitCommit[] | null; loading: boolean; sats: Sat[];
  /** Real-data extras: language physics, open-issue asteroids, a star-shield pickup, activity glow. */
  trait: Trait; rocks: { a: number; r: number; alive: boolean }[]; star: { a: number; r: number; cool: number } | null; fresh: boolean;
}
export type AlienKind = "saucer" | "hunter" | "swarmer" | "mothership" | "bug";
export const DASH = { speed: 116, duration: .16, cooldown: 3 };
export const COMBO = { window: 3, step: 10, cap: 40 };
export type Phase = 0 | 1 | 2 | 3;
export const PATTERNS = [
  { name: "Bolt", angles: [0], speed: 48, warning: .52 },
  { name: "Ring", angles: Array.from({ length: 16 }, (_, i) => i * TAU / 16), speed: 30, warning: .9 },
  { name: "Fan", angles: [-.54, -.36, -.18, 0, .18, .36, .54], speed: 44, warning: .75 },
  { name: "Crossfire", angles: [...Array.from({ length: 12 }, (_, i) => i * TAU / 12), -.16, .16], speed: 40, warning: .65 },
] as const;
export const bossPhase = (a: Pick<Alien, "hp" | "max">) => a.hp * 3 > 2 * a.max ? 1 : a.hp * 3 > a.max ? 2 : 3;
interface Windup { phase: Phase; angle: number; left: number }
export interface Alien { windup?: Windup; id: number; kind: AlienKind; x: number; z: number; vx: number; vz: number; hp: number; max: number; cool: number; held: boolean; flung: number; spin: number; orbitDir: number; t: number; hitCool: number; shield?: number;
  /** Guests only: hp in the last host snapshot, to tell a heal from your own shots landing. */
  seenHp?: number }
/** Per-kind tuning: hit radius, score, charge reward, explosion colour/size. */
export const ALIENS: Record<AlienKind, { hp: number; r: number; pts: number; charge: number; color: string; boom: number }> = {
  saucer: { hp: 3, r: 2.6, pts: 100, charge: 6, color: "#7dffb4", boom: 10 },
  hunter: { hp: 1, r: 2, pts: 60, charge: 6, color: "#ff6f7f", boom: 7 },
  swarmer: { hp: 1, r: 1.4, pts: 40, charge: 3, color: "#ffd36e", boom: 5 },
  mothership: { hp: 40, r: 6.5, pts: 1500, charge: 60, color: "#d36bff", boom: 30 },
  bug: { hp: 4, r: 2, pts: 250, charge: 12, color: "#3dffd0", boom: 9 },
};
/**
 * Bugs: in a universe whose repos have at least `minIssues` open issues between them, every third wave
 * brings a bug (two from wave 9 with `manyIssues`). It never shoots: it keeps away from pilots and every
 * `every` seconds heals the most damaged alien within `range`, `heal` hit points (`bossHeal` for a mothership).
 */
export const BUG = { minIssues: 100, manyIssues: 2000, range: 28, every: 1.2, heal: 1, bossHeal: 3, shy: 30 };
const openIssues = (sim: Sim) => sim.planets.reduce((n, p) => n + (p.repo.open_issues_count ?? 0), 0);
/** The alien a bug is healing: the most damaged one in range (by share of hull lost), or null. */
export function bugTarget(sim: Sim, bug: Alien): Alien | null {
  let best: Alien | null = null, lost = 0;
  for (const a of sim.aliens) {
    if (a === bug || a.kind === "bug" || a.hp <= 0 || a.hp >= a.max || dist(a, bug) > BUG.range) continue;
    const l = 1 - a.hp / a.max; if (l > lost) { lost = l; best = a; }
  }
  return best;
}

export type HullId = "dart" | "wasp" | "titan" | "kestrel" | "echo";
export const HULLS: Record<HullId, { name: string; blurb: string; hp: number; acc: number; max: number; boost: number; fire: number; guns: 2 | 3; dmg: number; spread: number; trail: string }> = {
  dart: { name: "Dart", blurb: "Twin volley every third shot.", hp: 100, acc: 78, max: 46, boost: 74, fire: .13, guns: 2, dmg: 1, spread: 0, trail: "#74e2ff" },
  wasp: { name: "Wasp", blurb: "Light hull. Three-shot bursts.", hp: 70, acc: 102, max: 58, boost: 90, fire: .085, guns: 2, dmg: 1, spread: 0, trail: "#7dffb4" },
  titan: { name: "Titan", blurb: "Hold fire to focus the spread.", hp: 160, acc: 58, max: 38, boost: 60, fire: .3, guns: 3, dmg: 2, spread: .17, trail: "#ffb547" },
  kestrel: { name: "Kestrel", blurb: "Fast paired cannons. Light hull.", hp: 80, acc: 97, max: 55, boost: 86, fire: .18, guns: 2, dmg: 1, spread: 0, trail: "#fff5dd" },
  echo: { name: "Echo", blurb: "Wide pulse. Three light bolts.", hp: 125, acc: 68, max: 42, boost: 68, fire: .21, guns: 3, dmg: 1, spread: .28, trail: "#ff525e" },
};
export const isHull = (h: unknown): h is HullId => typeof h === "string" && Object.hasOwn(HULLS, h);

/** Upgrades offered after each cleared wave: pick one of three. Each stacks up to `max` levels. */
export const PERKS = {
  magnet: { name: "Commit magnet", blurb: "35% more commit pickup range", max: 2 },
  dash: { name: "Thruster reset", blurb: "Dash recharges 15% faster", max: 3 },
  rapid: { name: "Rapid fire", blurb: "15% less time between shots", max: 3 },
  beam: { name: "Tractor beam", blurb: "Grab from 25% farther, throw 20% harder", max: 3 },
  nova: { name: "Nova capacitor", blurb: "Supernova charges 30% faster", max: 3 },
  hull: { name: "Hull plating", blurb: "+20% hull, fully repaired", max: 3 },
  engine: { name: "Afterburner", blurb: "8% more thrust and top speed", max: 3 },
};
export type PerkId = keyof typeof PERKS;
/** Most hull plating can add; the relay's hull check allows for it. */
export const PLATING_MAX = 1 + .2 * PERKS.hull.max;
export const dashCooldown = (sim: Sim) => DASH.cooldown * .85 ** sim.perks.dash;
export const maxHp = (sim: Sim) => HULLS[sim.ship.hull].hp * (1 + .2 * sim.perks.hull);
const addCharge = (sim: Sim, n: number) => { sim.charge = Math.min(100, sim.charge + n * 1.3 ** sim.perks.nova); };
/** Three different perks that still have levels left (fewer once most are maxed). */
export function offerPerks(sim: Sim, rnd = Math.random): PerkId[] {
  const open = (Object.keys(PERKS) as PerkId[]).filter(k => sim.perks[k] < PERKS[k].max);
  for (let i = open.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [open[i], open[j]] = [open[j], open[i]]; }
  return open.slice(0, 3);
}
/**
 * Difficulty after wave 5: each later wave adds 15% alien hull, and 4% speed and saucer fire rate
 * (capped at +40%). From wave 6 every third saucer, from wave 11 every second, carries a shield
 * that soaks SHIELD_HP of bullet damage first.
 */
export const HARDER_FROM = 5, SHIELD_HP = 4;
/**
 * Company: the host's waves grow with the pilots sharing them. Each extra pilot adds half a wave of
 * aliens (and a quarter more mothership hull), up to three times the solo wave; a shared wave never
 * starts with more than MAX_WAVE aliens, so it fits in one snapshot.
 */
export const MAX_WAVE = 56;
export const crowd = (sim: Sim) => hosting(sim) ? Math.min(3, 1 + .5 * sim.remotes.size) : 1;
export const waveHeat = (wave: number) => Math.max(0, wave - HARDER_FROM);
export const alienHp = (kind: AlienKind, wave: number) => Math.max(ALIENS[kind].hp, Math.round(ALIENS[kind].hp * (1 + .15 * waveHeat(wave))));
const pace = (sim: Sim) => Math.min(1.4, 1 + .04 * waveHeat(sim.wave));

/** Take a perk from the current offer. Returns false if it was not on offer. The next unclaimed wave's offer then shows. */
export function choosePerk(sim: Sim, id: PerkId) {
  if (!sim.offer?.includes(id) || sim.perks[id] >= PERKS[id].max) return false;
  sim.perks[id]++; sim.owed.shift();
  if (id === "hull") sim.ship.hp = maxHp(sim);
  const next = sim.owed.length ? offerPerks(sim) : [];
  sim.offer = next.length ? next : null;
  if (!sim.offer) sim.owed = [];
  return true;
}
export interface Bullet { x: number; z: number; vx: number; vz: number; life: number; from: "me" | "ally" | "alien"; dmg?: number; big?: boolean; owner?: number }
export interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; r: number; g: number; b: number }
export interface Flash { x: number; z: number; t: number; max: number; size: number; color: string }
export interface Nova { x: number; z: number; t: number; mine: boolean; hit: Set<object>; owner?: number }
export interface Remote { squad?: string; id: number; name: string; color: string; x: number; z: number; a: number; vx: number; vz: number; hp: number; tx: number; tz: number; seen: number; score?: number; kills?: number; emote?: string; emoteUntil?: number; hull?: HullId }
/** Dogfight damage: per bullet (x the shot's dmg), and for a supernova that reaches you. */
export const PVP = { bullet: 8, nova: 45, killScore: 300 };
/** Quick emotes (keys 1-6). Preset only, so there is no free text to moderate. */
export const EMOTES = ["Hi", "GG", "Nice!", "Help!", "Fight me", "Truce"];
/** Pings: map markers every pilot in the universe sees. */
export interface Ping { x: number; z: number; label: string; name: string; color: string; owner: number; until: number }
export const PING = { life: 6, cooldown: 1.2, perPilot: 3 };
export interface Input { move: { x: number; z: number }; aim: { x: number; z: number } | null; fire: boolean; grab: boolean; boost: boolean; dash: boolean; nova: boolean; autoAim: boolean; relative?: boolean }
export type SimEvent =
  | { type: "dash" } | { type: "squadVictory" }
  | { type: "commit"; planet: Planet; commit: GitCommit }
  | { type: "kill"; kind: Alien["kind"]; points: number }
  | { type: "hurt" } | { type: "dead"; by?: number; lost?: PerkId } | { type: "storm"; phase: StormPhase } | { type: "meteor" } | { type: "issue"; planet: Planet } | { type: "star"; planet: Planet } | { type: "pvpHit"; id: number } | { type: "portal" } | { type: "gate" } | { type: "comet" } | { type: "wave"; n: number; boss: boolean } | { type: "perks" } | { type: "botDown"; name: string }
  | { type: "shieldDown"; x: number; z: number } | { type: "heal"; x: number; z: number } | { type: "cleared"; n: number }
  | { type: "load"; planet: Planet } | { type: "shot"; x: number; z: number; a: number }
  | { type: "nova"; x: number; z: number } | { type: "grab" } | { type: "fling" } | { type: "boom"; x: number; z: number };

export const emptyInput = (): Input => ({ move: { x: 0, z: 0 }, aim: null, fire: false, grab: false, boost: false, dash: false, nova: false, autoAim: false });

export function createSim(universe: Universe) {
  const planets: Planet[] = universe.repos.map((repo, i) => {
    const st = planetStyle(repo);
    const orbit = 46 + i * 24 + st.seed * 8; // wide lanes: room to dogfight between planets
    return {
      i, repo, R: 1.4 + st.radius * 2.4, orbit, ang: st.seed * TAU, glow: st.glow,
      speed: .55 * Math.pow(46 / orbit, 1.5) * (i % 3 === 2 ? -1 : 1),
      x: 0, z: 0, vx: 0, vz: 0, px: 0, pz: 0, mode: "orbit", modeT: 0, commits: null, loading: false, sats: [],
      trait: planetTrait(repo.language),
      rocks: Array.from({ length: issueRockCount(repo.open_issues_count) }, (_, k) => ({ a: k / 10 * TAU + st.seed * 3, r: 1.4 + st.radius * 2.4 + 6 + (k % 3) * 1.4, alive: true })),
      star: repo.stargazers_count >= STAR.minStars ? { a: st.seed * 7, r: 1.4 + st.radius * 2.4 + 12, cool: 0 } : null,
      fresh: isFresh(repo, Date.now()),
    };
  });
  for (const p of planets) placeOnOrbit(p);
  const edge = Math.max(320, (planets.at(-1)?.orbit ?? 60) + 90); // outer band past the last planet holds the gate
  return {
    universe, planets, t: 0, edge,
    portal: gateSpot(universe.room, edge, gateEpoch()),
    comet: cometAt(universe.room, edge, Date.now()), cometCaught: -1, nearComet: false,
    ship: { hull: "dart" as HullId, x: SPAWN.x, z: SPAWN.z, vx: 0, vz: 10, a: Math.PI / 2, hp: 100, inv: 2, dead: 0, fireCool: 0, gun: 1, volley: 0, dashLeft: 0, dashCool: 0, thrust: 0, lastHit: -9 },
    aliens: [] as Alien[], bullets: [] as Bullet[], particles: [] as Particle[], particleLimit: 1400, flashes: [] as Flash[], novas: [] as Nova[],
    remotes: new Map<number, Remote>(),
    /** Local bot pilots while nobody else is here (see bots.ts). */
    bots: [] as Bot[],
    squad: "",
    pvpKills: 0, emote: "", emoteUntil: 0,
    pings: [] as Ping[],
    /** This client's relay id (set by the UI), used for the bounty. */
    myId: -1,
    meteors: [] as Meteor[], meteorsGone: new Set<number>(), stormPhase: stormPhase(Date.now()),
    /** Hold the gate: "holding" alone in the ring, "contested" with company, or null. */
    holding: null as null | "holding" | "contested", holdAcc: 0,
    /** Pilot id carrying the bounty (set by the UI from everyone's scores), or null. */
    bountyId: null as number | null,
    /** Floating combat text (damage numbers, points) and who shot this pilot down (for the follow-cam). */
    floats: [] as { x: number; z: number; text: string; color: string; t: number }[],
    killedBy: null as number | null,
    grab: null as null | { planet?: Planet; alien?: Alien },
    /** Perk levels; the three on offer (null when none); cleared waves whose upgrade is still unclaimed, oldest first (owed[0] is the one on offer). */
    perks: { magnet: 0, dash: 0, rapid: 0, beam: 0, nova: 0, hull: 0, engine: 0 } as Record<PerkId, number>,
    offer: null as PerkId[] | null, owed: [] as number[], offeredWave: 0,
    /** Highest wave any pilot in this universe has reached; your next wave catches up to it. */
    waveFloor: 0,
    /** Shared aliens: the relay names one pilot per universe (the host) to run them; null offline or on an older relay. */
    hostId: null as number | null,
    /** Host: alien shots and deaths since the last snapshot. Guest: hits to report, aliens seen dying ahead of the host, the latest snapshot. */
    outShots: [] as number[], outDead: [] as number[], outHits: [] as number[], predicted: new Map<number, number>(), snap: null as AlienSnap | null,
    /** Run record for the end-of-run card (carried through hyperjumps): times downed by each cause, highest wave. */
    downs: {} as Partial<Record<Cause, number>>, bestWave: 0,
    combo: 0, comboUntil: 0, bestCombo: 0,
    score: 0, charge: 0, wave: 0, waveTimer: 4, kills: 0, deaths: 0, commits: 0, shake: 0, portalCool: 2.5, nextAlien: 1,
    near: null as Planet | null,
  };
}
export type Sim = ReturnType<typeof createSim>;

const orbitPos = (p: Planet) => ({ x: Math.cos(p.ang) * p.orbit + p.px, z: Math.sin(p.ang) * p.orbit + p.pz });
function placeOnOrbit(p: Planet) { const o = orbitPos(p); p.x = o.x; p.z = o.z; }
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function hex(c: string) { const n = parseInt(c.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }

export function explode(sim: Sim, x: number, z: number, color: string, n = 36, size = 9) {
  const [r, g, b] = hex(color);
  for (let i = 0; i < n && sim.particles.length < sim.particleLimit; i++) {
    const a = Math.random() * TAU, v = 6 + Math.random() * 26, up = (Math.random() - .3) * 18;
    sim.particles.push({ x, y: 1, z, vx: Math.cos(a) * v, vy: up, vz: Math.sin(a) * v, life: .5 + Math.random() * .7, max: 1.2, r, g, b });
  }
  sim.flashes.push({ x, z, t: 0, max: .5, size, color });
}

/** What a ping points at, worked out from each pilot's own copy of the world. */
export function pingLabel(sim: Sim, x: number, z: number): string {
  const p0 = { x, z };
  if (sim.aliens.some(a => a.hp > 0 && dist(a, p0) < 18 + ALIENS[a.kind].r)) return "Danger";
  if (dist(sim.portal, p0) < sim.portal.r + 10) return "Hyperjump gate";
  if (dist(sim.comet, p0) < 14) return "Comet";
  let best: Planet | null = null;
  for (const p of sim.planets) if (dist(p, p0) < p.R + 9 && (!best || dist(p, p0) < dist(best, p0))) best = p;
  return best ? best.repo.name : "Here";
}
/** Add a ping; each pilot keeps at most PING.perPilot live markers (oldest dropped). */
export function addPing(sim: Sim, x: number, z: number, who: { owner: number; name: string; color: string }) {
  const mine = sim.pings.filter(p => p.owner === who.owner);
  if (mine.length >= PING.perPilot) sim.pings.splice(sim.pings.indexOf(mine[0]), 1);
  const ping: Ping = { x, z, label: pingLabel(sim, x, z), ...who, until: sim.t + PING.life };
  sim.pings.push(ping);
  return ping;
}

export const squadmate = (sim: Sim, id: number) => !!sim.squad && sim.remotes.get(id)?.squad === sim.squad;
/** A squad hunt requires a squad member to land the final hit with at least two members alive. */
function squadHunt(sim: Sim, by: number, ev: SimEvent[]) {
  if (!sim.squad || sim.ship.dead > 0 || by <= 0 || (by !== sim.myId && !squadmate(sim, by))) return;
  for (const r of sim.remotes.values()) if (r.hp > 0 && squadmate(sim, r.id)) {
    ev.push({ type: "squadVictory" }); return;
  }
}
export const pvpWith = (sim: Sim, id: number | undefined) => id != null && sim.remotes.has(id) && !squadmate(sim, id);

/** A short floating label at a world position: damage dealt, points earned. */
export function floatText(sim: Sim, x: number, z: number, text: string, color = "#ffffff") {
  if (sim.floats.length >= 24) sim.floats.shift();
  sim.floats.push({ x: x + (Math.random() - .5) * 1.5, z, text, color, t: 0 });
}

/** What took hull off you, for the end-of-run card ("most often downed by"). */
export type Cause = "alien fire" | "hunters" | "swarmers" | "collisions" | "the sun" | "meteors" | "other pilots" | "bots";
function hurt(sim: Sim, amount: number, ev: SimEvent[], cause: Cause, by?: number) {
  const s = sim.ship;
  if (s.inv > 0 || s.dead > 0) return;
  sim.combo = 0;
  s.hp -= amount; s.inv = .12; s.lastHit = sim.t; sim.shake = Math.min(1, sim.shake + .45); ev.push({ type: "hurt" });
  if (s.hp <= 0) {
    s.hp = 0; s.dead = 2.6; s.volley = 0; sim.deaths++; sim.downs[cause] = (sim.downs[cause] ?? 0) + 1; sim.grab = null; sim.shake = 1; sim.killedBy = by ?? null;
    explode(sim, s.x, s.z, "#74e2ff", 90, 16);
    // Dying costs one level of a random perk you have.
    const owned = (Object.keys(sim.perks) as PerkId[]).filter(k => sim.perks[k] > 0), lost = owned[Math.floor(Math.random() * owned.length)];
    if (lost) sim.perks[lost]--;
    ev.push({ type: "dead", ...(by == null ? {} : { by }), ...(lost ? { lost } : {}) });
  }
}

/** credit: true = points and nova charge; "score" = points only (supernova kills, so a nova can't refill itself); false = nothing. */
type Credit = boolean | "score";
/** A kill another pilot earned on the host's copy: who, and whether it also earns nova charge. */
interface RemoteCredit { id: number; charge: boolean }
// Shared by solo/host kills and confirmed guest kills. A nova can never
// start or extend a chain, even when it clears a whole wave at once.
function awardKill(sim: Sim, kind: AlienKind, charge: boolean, ev: SimEvent[], at?: Alien) {
  const k = ALIENS[kind];
  let bonus = 0;
  if (charge) {
    addCharge(sim, k.charge);
    if (sim.ship.dead <= 0) {
      sim.combo++;
      sim.bestCombo = Math.max(sim.bestCombo, sim.combo);
      sim.comboUntil = sim.t + COMBO.window;
      bonus = Math.min(COMBO.cap, (sim.combo - 1) * COMBO.step);
    }
  }
  const points = k.pts + bonus;
  sim.score += points; sim.kills++;
  if (at) floatText(sim, at.x, at.z, `+${points}`, "#ffd76e");
  ev.push({ type: "kill", kind, points });
}

function killAlien(sim: Sim, a: Alien, ev: SimEvent[], credit: Credit = true, remote?: RemoteCredit) {
  if (a.hp <= -99) return;
  a.hp = -99;
  if (hosting(sim)) sim.outDead.push(a.id, KINDS.indexOf(a.kind), credit ? sim.myId : remote?.id ?? 0, credit === true || remote?.charge ? 1 : 0);
  if (isGuest(sim)) sim.predicted.set(a.id, sim.t);
  const k = ALIENS[a.kind];
  explode(sim, a.x, a.z, k.color, a.kind === "mothership" ? 160 : 46, k.boom);
  if (a.kind === "mothership") { sim.shake = 1; for (let i = 0; i < 6; i++) explode(sim, a.x + (Math.random() - .5) * 14, a.z + (Math.random() - .5) * 14, "#ffb547", 30, 12); }
  if (a.kind === "mothership" && !isGuest(sim)) squadHunt(sim, credit ? sim.myId : remote?.id ?? 0, ev);
  if (credit) awardKill(sim, a.kind, credit === true, ev, a);
}
/** Bullets chip away; "instant kill" sources (planets, novas, blasts) pass a big number. The boss takes those as capped, spaced-out hits. */
function damageAlien(sim: Sim, a: Alien, dmg: number, ev: SimEvent[], credit: Credit = true, remote?: RemoteCredit) {
  if (a.hp <= 0) return;
  // A guest's own hits go to the host, which owns the aliens and the credit; locally they only show.
  if (isGuest(sim)) {
    if (credit === true && !(a.kind === "mothership" && dmg > 2 && a.hitCool > 0)) sim.outHits.push(a.id, dmg);
    credit = false;
  }
  // Shields soak bullets; planets, novas and blasts (big hits) go straight through.
  if (a.shield && dmg <= 2) {
    a.shield = Math.max(0, a.shield - dmg);
    if (!a.shield) { explode(sim, a.x, a.z, "#9fe8ff", 24, 6); floatText(sim, a.x, a.z, "Shield down", "#9fe8ff"); ev.push({ type: "shieldDown", x: a.x, z: a.z }); }
    return;
  }
  if (a.kind === "mothership" && dmg > 2) {
    if (a.hitCool > 0) return;
    a.hitCool = .6; dmg = 12; sim.shake = Math.min(1, sim.shake + .4); explode(sim, a.x, a.z, "#ffb547", 40, 14);
  }
  a.hp -= dmg;
  if (a.hp <= 0) killAlien(sim, a, ev, credit, remote);
}
function addAlien(sim: Sim, kind: AlienKind, x: number, z: number, hp = ALIENS[kind].hp) {
  const r = Math.hypot(x, z); if (r > sim.edge) { x *= sim.edge / r; z *= sim.edge / r; }
  const a: Alien = { id: sim.nextAlien++, kind, x, z, vx: 0, vz: 0, hp, max: hp, cool: 1.5 + Math.random() * 2, held: false, flung: 0, spin: Math.random() * TAU, orbitDir: Math.random() < .5 ? -1 : 1, t: Math.random() * 10, hitCool: 0 };
  sim.aliens.push(a);
  return a;
}

function spawnWave(sim: Sim, ev: SimEvent[]) {
  sim.wave = Math.max(sim.wave + 1, sim.waveFloor); sim.bestWave = Math.max(sim.bestWave, sim.wave);
  const around = (d: number) => { const a = Math.random() * TAU, r = d + Math.random() * 25; return [sim.ship.x + Math.cos(a) * r, sim.ship.z + Math.sin(a) * r] as const; };
  const boss = sim.wave % 5 === 0, more = crowd(sim);
  if (boss) {
    // Every fifth wave: a mothership that rings the area with fire and launches swarmers.
    const [x, z] = around(90); addAlien(sim, "mothership", x, z, Math.round((40 + sim.wave * 3) * (1 + (more - 1) / 2)));
    for (let i = 0; i < Math.round(2 * more); i++) addAlien(sim, "saucer", ...around(70));
  } else {
    const n = Math.min(Math.round(14 * more), Math.round((2 + Math.floor(sim.wave * 1.6)) * more));
    const hunters = Math.min(n - 1, Math.round(Math.floor(sim.wave / 2) * more));
    const shieldEvery = sim.wave > 10 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const kind = i < hunters ? "hunter" : "saucer", a = addAlien(sim, kind, ...around(70), alienHp(kind, sim.wave));
      if (kind === "saucer" && sim.wave > HARDER_FROM && (i - hunters) % shieldEvery === 0) a.shield = SHIELD_HP;
    }
    // From wave 3: packs of swarmer drones arriving together.
    const solo = sim.wave >= 3 ? 1 + Math.floor((sim.wave - 3) / 3) : 0;
    const packs = more > 1 ? Math.min(Math.round(solo * more), Math.floor((MAX_WAVE - n) / 6)) : solo; // shared waves must fit a snapshot
    for (let p = 0; p < packs; p++) { const [x, z] = around(85); for (let i = 0; i < 6; i++) addAlien(sim, "swarmer", x + (Math.random() - .5) * 8, z + (Math.random() - .5) * 8, alienHp("swarmer", sim.wave)); }
  }
  const issues = openIssues(sim);
  if (sim.wave % 3 === 0 && issues >= BUG.minIssues) {
    const n = sim.wave >= 9 && issues >= BUG.manyIssues ? 2 : 1;
    for (let i = 0; i < n; i++) addAlien(sim, "bug", ...around(95), alienHp("bug", sim.wave));
  }
  ev.push({ type: "wave", n: sim.wave, boss });
}

/** Push the ship back out of the portal after the hyperjump dialog closes. */
export function leavePortal(sim: Sim) {
  const s = sim.ship, g = sim.portal, d = Math.hypot(g.x, g.z) || 1, nx = -g.x / d, nz = -g.z / d; // back toward the sun
  s.x = g.x + nx * (g.r + 6); s.z = g.z + nz * (g.r + 6); s.vx = nx * 14; s.vz = nz * 14; sim.portalCool = 1.5;
}

export function step(sim: Sim, input: Input, dt: number, ev: SimEvent[]) {
  sim.t += dt;
  const epoch = gateEpoch();
  if (epoch !== sim.portal.epoch && sim.portalCool < 1e8) { sim.portal = gateSpot(sim.universe.room, sim.edge, epoch); ev.push({ type: "gate" }); }
  sim.comet = cometAt(sim.universe.room, sim.edge, Date.now());
  if (sim.pings.length) sim.pings = sim.pings.filter(p => p.until > sim.t);
  if (sim.floats.length) { for (const f of sim.floats) f.t += dt; sim.floats = sim.floats.filter(f => f.t < .9); }
  const now = Date.now(), phase = stormPhase(now);
  if (phase !== sim.stormPhase) { sim.stormPhase = phase; ev.push({ type: "storm", phase }); if (phase === "calm") sim.meteorsGone.clear(); }
  sim.meteors = stormMeteors(sim.universe.room, sim.edge, now).filter(m => !sim.meteorsGone.has(m.id));
  if (Math.random() < .6 && sim.particles.length < sim.particleLimit - 100) { // sparkle trail
    const c = sim.comet;
    sim.particles.push({ x: c.x + (Math.random() - .5) * 2, y: 1.5, z: c.z + (Math.random() - .5) * 2, vx: -c.vx * .4 + (Math.random() - .5) * 2, vy: (Math.random() - .5) * 2, vz: -c.vz * .4 + (Math.random() - .5) * 2, life: 1.4, max: 1.4, r: .75, g: .95, b: 1 });
  }
  sim.shake = Math.max(0, sim.shake - dt * 2.2);
  sim.portalCool -= dt;
  const s = sim.ship, alive = s.dead <= 0, guest = isGuest(sim);
  if (sim.t >= sim.comboUntil) sim.combo = 0;
  s.dashCool = Math.max(0, s.dashCool - dt);
  if (sim.snap) applySnap(sim, ev);

  // ---- planets
  for (const p of sim.planets) {
    p.ang += p.speed * dt;
    const decay = Math.exp(-1.6 * dt); p.px *= decay; p.pz *= decay;
    if (p.mode === "orbit") placeOnOrbit(p);
    else if (p.mode === "flung" || p.mode === "remote") {
      p.x += p.vx * dt; p.z += p.vz * dt;
      const drag = Math.exp(-(p.mode === "flung" ? .45 : 0) * dt); p.vx *= drag; p.vz *= drag;
      p.modeT += dt;
      if (p.mode === "flung" && p.modeT > p.trait.flight) { p.mode = "return"; p.modeT = 0; }
      if (p.mode === "remote" && p.modeT > .8) { p.mode = "return"; p.modeT = 0; }
      if (p.mode === "flung") {
        for (const a of sim.aliens) if (a.hp > -99 && dist(p, a) < p.R + ALIENS[a.kind].r + p.trait.reach) damageAlien(sim, a, 99, ev);
        for (const q of sim.planets) {
          if (q === p) continue;
          const d = dist(p, q);
          if (d < p.R + q.R) {
            const nx = (q.x - p.x) / (d || 1), nz = (q.z - p.z) / (d || 1);
            q.px += nx * 6 * p.trait.knock; q.pz += nz * 6 * p.trait.knock;
            if (p.trait.bounce) {
              // Bouncy planets ricochet: reflect off the one they hit and step clear of it.
              const vn = p.vx * nx + p.vz * nz;
              if (vn > 0) { p.vx = (p.vx - 2 * vn * nx) * p.trait.bounce; p.vz = (p.vz - 2 * vn * nz) * p.trait.bounce; }
              p.x = q.x - nx * (p.R + q.R + .1); p.z = q.z - nz * (p.R + q.R + .1);
            } else { p.vx -= nx * 30; p.vz -= nz * 30; }
            explode(sim, (p.x + q.x) / 2, (p.z + q.z) / 2, q.glow, 30, 10); sim.shake = Math.min(1, sim.shake + .4);
            ev.push({ type: "boom", x: p.x, z: p.z });
          }
        }
      }
      if (Math.hypot(p.x, p.z) < SUN_R + p.R) {
        const d = Math.hypot(p.x, p.z) || 1, nx = p.x / d, nz = p.z / d, vn = p.vx * nx + p.vz * nz;
        if (p.mode === "flung" && p.trait.bounce && vn < 0) { p.vx = (p.vx - 2 * vn * nx) * p.trait.bounce; p.vz = (p.vz - 2 * vn * nz) * p.trait.bounce; }
        else { p.vx = nx * 30; p.vz = nz * 30; }
        p.x = nx * (SUN_R + p.R + .1); p.z = nz * (SUN_R + p.R + .1);
      }
    } else if (p.mode === "return") {
      const o = orbitPos(p), k = Math.min(1, dt * 2.6);
      p.x += (o.x - p.x) * k; p.z += (o.z - p.z) * k;
      if (dist(p, o) < .4) p.mode = "orbit";
    }
    for (const sat of p.sats) sat.a += dt * (1.1 + 4 / sat.r);
    for (const rock of p.rocks) rock.a -= dt * (.6 + 2 / rock.r);
    if (p.star) { p.star.a += dt * .5; p.star.cool = Math.max(0, p.star.cool - dt); }
  }

  // ---- ship
  if (!alive) {
    s.dead -= dt;
    if (s.dead <= 0) { Object.assign(s, { x: SPAWN.x, z: SPAWN.z, vx: 0, vz: 12, hp: maxHp(sim), inv: 2.5, dead: 0 }); sim.killedBy = null; }
  } else {
    s.inv = Math.max(0, s.inv - dt);
    const hull = HULLS[s.hull];
    // Repairs only between waves (8% a second once no alien is left), so damage taken in a fight sticks.
    if (sim.t - s.lastHit > 4 && !sim.aliens.some(a => a.hp > 0)) s.hp = Math.min(maxHp(sim), s.hp + hull.hp * .08 * dt);
    // Facing first, so ship-relative thrust uses this frame's nose direction.
    const sp0 = Math.hypot(s.vx, s.vz);
    if (input.aim) s.a = Math.atan2(input.aim.z - s.z, input.aim.x - s.x);
    else if (input.autoAim) {
      let best: Alien | null = null;
      for (const a of sim.aliens) if (a.hp > 0 && !a.held && dist(s, a) < 65 && (!best || dist(s, a) < dist(s, best))) best = a;
      if (best) { const lead = dist(s, best) / 110; s.a = Math.atan2(best.z + best.vz * lead - s.z, best.x + best.vx * lead - s.x); }
      else if (sp0 > 3) s.a = Math.atan2(s.vz, s.vx);
    } else if (input.relative) s.a += input.move.x * 3.2 * dt; // keyboard only: A/D turn the ship
    else if (sp0 > 3) s.a = Math.atan2(s.vz, s.vx);

    let ix = input.move.x, iz = input.move.z;
    if (input.relative) {
      // W/S thrust along the nose; A/D strafe when the mouse aims, otherwise they only turn.
      const fwd = -iz, side = input.aim ? ix : 0, fx = Math.cos(s.a), fz = Math.sin(s.a);
      ix = fx * fwd - fz * side; iz = fz * fwd + fx * side;
    }
    const ml = Math.hypot(ix, iz);
    const mx = ml > 1 ? ix / ml : ix, mz = ml > 1 ? iz / ml : iz;
    const engine = 1.08 ** sim.perks.engine, acc = hull.acc * engine * (input.boost ? 1.9 : 1);
    if (input.dash && !s.dashCool) {
      // Impulse, not a teleport. Obstacles can still deflect the ship.
      s.vx = DASH.speed * (ml > .1 ? ix / ml : Math.cos(s.a));
      s.vz = DASH.speed * (ml > .1 ? iz / ml : Math.sin(s.a));
      s.dashCool = dashCooldown(sim); s.dashLeft = DASH.duration;
      s.inv = Math.max(s.inv, DASH.duration);
      ev.push({ type: "dash" });
    }
    const burst = Math.min(dt, s.dashLeft), cruise = dt - burst;
    s.dashLeft -= burst;
    s.x += s.vx * burst; s.z += s.vz * burst;
    if (cruise > 0) {
      s.vx += mx * acc * cruise; s.vz += mz * acc * cruise;
      const drag = Math.exp(-1.4 * cruise); s.vx *= drag; s.vz *= drag;
      const max = (input.boost ? hull.boost : hull.max) * engine, sp = Math.hypot(s.vx, s.vz);
      if (sp > max) { s.vx *= max / sp; s.vz *= max / sp; }
    }
    s.thrust = s.dashLeft ? 2 : Math.min(1, ml) * (input.boost ? 1.6 : 1);
    s.x += s.vx * cruise; s.z += s.vz * cruise;
    // Engine trail in the hull's colour.
    if (s.thrust > .15 && sim.particles.length < sim.particleLimit - 100) {
      const [r, g, b] = hex(hull.trail), bx = s.x - Math.cos(s.a) * 2.8, bz = s.z - Math.sin(s.a) * 2.8;
      sim.particles.push({ x: bx, y: 1.2, z: bz, vx: -Math.cos(s.a) * 8 + (Math.random() - .5) * 3, vy: 0, vz: -Math.sin(s.a) * 8 + (Math.random() - .5) * 3, life: .3 + s.thrust * .2, max: .5, r, g, b });
    }


    const d0 = Math.hypot(s.x, s.z);
    if (d0 < SUN_R + 1.6) { s.x *= (SUN_R + 1.6) / d0; s.z *= (SUN_R + 1.6) / d0; s.vx = s.x / d0 * 30; s.vz = s.z / d0 * 30; hurt(sim, 12, ev, "the sun"); }
    if (d0 > sim.edge) { s.vx -= s.x / d0 * 90 * dt; s.vz -= s.z / d0 * 90 * dt; }
    for (const p of sim.planets) {
      if (p.mode === "held" || p.mode === "flung") continue;
      const d = dist(s, p), min = p.R + 1.5;
      if (d < min) {
        const nx = (s.x - p.x) / (d || 1), nz = (s.z - p.z) / (d || 1);
        s.x = p.x + nx * min; s.z = p.z + nz * min;
        const vn = s.vx * nx + s.vz * nz; if (vn < 0) { s.vx -= 1.5 * vn * nx; s.vz -= 1.5 * vn * nz; }
      }
    }

    s.fireCool -= dt;
    if (!input.fire || sim.grab) s.volley = 0;
    if (input.fire && s.fireCool <= 0 && !sim.grab) {
      s.gun = -s.gun; s.volley++;
      // Wasp fires three close pulses and then recovers. Keep its average rate.
      const timing = s.hull === "wasp" ? (s.volley % 3 ? .65 : 1.7) : 1;
      s.fireCool = hull.fire * timing * .85 ** sim.perks.rapid;
      // Light aim assist: snap to an alien's lead point when the shot is already within ~8°.
      let fa = s.a;
      for (const a of sim.aliens) {
        const d = dist(s, a); if (a.hp <= 0 || a.held || d > 80) continue;
        const t = d / 115, lead = Math.atan2(a.z + a.vz * t - s.z, a.x + a.vx * t - s.x);
        if (angleDiff(lead, s.a) < .14) { fa = lead; break; }
      }
      const spread = hull.spread * (s.hull === "titan" ? Math.max(.4, 1 - .2 * (s.volley - 1)) : 1);
      const paired = s.hull === "kestrel" || (s.hull === "dart" && s.volley % 3 === 0);
      const shots = hull.guns === 3 ? [-spread, 0, spread] : paired ? [0, 0] : [0];
      for (const [i, off] of shots.entries()) {
        const sa = fa + off, cx = Math.cos(sa), sz = Math.sin(sa);
        const side = hull.guns === 3 ? 0 : .8 * (paired ? (i ? 1 : -1) : s.gun);
        const x = s.x + cx * 2.4 - sz * side, z = s.z + sz * 2.4 + cx * side;
        sim.bullets.push({ x, z, vx: cx * 115 + s.vx * .5, vz: sz * 115 + s.vz * .5, life: .85, from: "me", dmg: hull.dmg, big: hull.dmg > 1 });
        ev.push({ type: "shot", x, z, a: sa });
      }
    }
    if (input.nova && sim.charge >= 100) {
      sim.charge = 0; sim.novas.push({ x: s.x, z: s.z, t: 0, mine: true, hit: new Set() }); sim.shake = 1;
      ev.push({ type: "nova", x: s.x, z: s.z });
    }

    sim.near = null;
    for (const p of sim.planets) {
      const d = dist(s, p);
      if (d < p.R + 20 && (!sim.near || d - p.R < dist(s, sim.near) - sim.near.R)) sim.near = p;
      for (const sat of p.sats) {
        if (sat.done) continue;
        const sx = p.x + Math.cos(sat.a) * sat.r, sz2 = p.z + Math.sin(sat.a) * sat.r;
        if (Math.hypot(s.x - sx, s.z - sz2) < 2.6 * 1.35 ** sim.perks.magnet) {
          sat.done = true; sim.score += 25; sim.commits++; addCharge(sim, 12);
          explode(sim, sx, sz2, "#ffcf6e", 18, 5); ev.push({ type: "commit", planet: p, commit: sat.c });
        }
      }
    }
    if (sim.near && sim.near.commits === null && !sim.near.loading) { sim.near.loading = true; ev.push({ type: "load", planet: sim.near }); }
    const dc = dist(s, sim.comet);
    sim.nearComet = dc < 28;
    if (dc < COMET_CATCH && sim.cometCaught !== sim.comet.epoch) {
      // Catching the comet: once per crossing, a burst of score and supernova charge.
      sim.cometCaught = sim.comet.epoch; sim.score += 250; addCharge(sim, 25);
      explode(sim, sim.comet.x, sim.comet.z, "#e8fbff", 60, 14); ev.push({ type: "comet" });
    }
    if (dist(s, sim.portal) < sim.portal.r && sim.portalCool <= 0) { sim.portalCool = 1e9; s.vx = s.vz = 0; ev.push({ type: "portal" }); }
    // Star shields: fly through a planet's star for a short shield and some hull.
    for (const p of sim.planets) {
      const st = p.star; if (!st || st.cool > 0) continue;
      if (Math.hypot(s.x - (p.x + Math.cos(st.a) * st.r), s.z - (p.z + Math.sin(st.a) * st.r)) < STAR.catch) {
        st.cool = STAR.respawn; s.inv = Math.max(s.inv, STAR.shield); s.hp = Math.min(maxHp(sim), s.hp + STAR.heal);
        explode(sim, s.x, s.z, "#ffd76e", 30, 9); ev.push({ type: "star", planet: p });
      }
    }
    // Hold the gate: score while alone in the ring around it; any other live pilot inside contests it.
    const dg = dist(s, sim.portal);
    if (dg < HOLD.r && dg > sim.portal.r) {
      const contested = [...sim.remotes.values()].some(r => r.hp > 0 && dist(r, sim.portal) < HOLD.r);
      sim.holding = contested ? "contested" : "holding";
      if (!contested) { sim.holdAcc += HOLD.rate * dt; const whole = Math.floor(sim.holdAcc); sim.holdAcc -= whole; sim.score += whole; }
    } else sim.holding = null;
    // Meteors: a hit costs hull and destroys the meteor (for this pilot).
    for (const m of sim.meteors) if (dist(s, m) < STORM.r + 1.4) {
      sim.meteorsGone.add(m.id); explode(sim, m.x, m.z, "#ff9a3c", 30, 9); hurt(sim, STORM.damage, ev, "meteors");
    }
  }
  if (!alive) sim.holding = null;

  // ---- gravity grab
  if (sim.grab && (!input.grab || !alive)) {
    const dx = Math.cos(s.a), dz = Math.sin(s.a), g = sim.grab;
    const target = g.planet ?? g.alien!;
    const throwSpeed = 85 * (g.planet?.trait.fling ?? 1) * 1.2 ** sim.perks.beam;
    target.vx = s.vx + dx * throwSpeed; target.vz = s.vz + dz * throwSpeed;
    if (g.planet) { g.planet.mode = "flung"; g.planet.modeT = 0; }
    if (g.alien) { g.alien.held = false; g.alien.flung = 2.4; }
    sim.grab = null; sim.shake = Math.min(1, sim.shake + .3); ev.push({ type: "fling" });
  } else if (!sim.grab && input.grab && alive) {
    let best: { planet?: Planet; alien?: Alien; d: number } | null = null;
    const reach = 1.25 ** sim.perks.beam;
    const consider = (o: { x: number; z: number }, d: number) => d < 18 * reach || (d < 55 * reach && angleDiff(Math.atan2(o.z - s.z, o.x - s.x), s.a) < .55);
    for (const p of sim.planets) { const d = dist(s, p) - p.R; if ((p.mode === "orbit" || p.mode === "return") && consider(p, d) && (!best || d < best.d)) best = { planet: p, d }; }
    if (!guest) for (const a of sim.aliens) { const d = dist(s, a); if (a.hp > 0 && a.kind !== "mothership" && a.flung <= 0 && consider(a, d) && (!best || d < best.d)) best = { alien: a, d }; }
    if (best) {
      sim.grab = best.planet ? { planet: best.planet } : { alien: best.alien };
      if (best.planet) { best.planet.mode = "held"; best.planet.vx = best.planet.vz = 0; }
      if (best.alien) { best.alien.held = true; best.alien.windup = undefined; }
      ev.push({ type: "grab" });
    }
  }
  if (sim.grab) {
    const o = sim.grab.planet ?? sim.grab.alien!, R = sim.grab.planet?.R ?? 2;
    const hx = s.x + Math.cos(s.a) * (7 + R * 1.4), hz = s.z + Math.sin(s.a) * (7 + R * 1.4);
    o.vx += (hx - o.x) * 34 * dt; o.vz += (hz - o.z) * 34 * dt;
    // Damp relative to the ship, so the held body travels with you instead of trailing into your path.
    const damp = Math.exp(-7 * dt); o.vx = s.vx + (o.vx - s.vx) * damp; o.vz = s.vz + (o.vz - s.vz) * damp;
    o.x += o.vx * dt; o.z += o.vz * dt;
    // Never let the held body overlap the ship: shove it out along the line between them.
    const gap = dist(o, s) || .001, min = R + 2.2;
    if (alive && gap < min) { o.x = s.x + (o.x - s.x) / gap * min; o.z = s.z + (o.z - s.z) / gap * min; }
    if (sim.grab.planet) for (const a of sim.aliens) if (a.hp > 0 && dist(o, a) < R + ALIENS[a.kind].r) damageAlien(sim, a, 99, ev);
  }

  // ---- aliens
  if (!sim.aliens.length) {
    // Wave cleared: an upgrade is owed. Unclaimed ones stack up and are offered oldest first.
    if (sim.wave > 0 && sim.offeredWave < sim.wave) {
      sim.offeredWave = sim.wave; ev.push({ type: "cleared", n: sim.wave });
      if (sim.offer) { sim.owed.push(sim.wave); ev.push({ type: "perks" }); }
      else { const o = offerPerks(sim); if (o.length) { sim.offer = o; sim.owed = [sim.wave]; ev.push({ type: "perks" }); } }
    }
    if (sim.waveFloor > sim.wave) sim.waveTimer = Math.min(sim.waveTimer, 2); // someone here is ahead: catch up soon
    if (!guest) { sim.waveTimer -= dt; if (sim.waveTimer <= 0) { spawnWave(sim, ev); sim.waveTimer = 5; } }
  }
  // Aliens chase the nearest pilot: you, or (when you run the aliens for everyone) any other live pilot.
  const pilots: { x: number; z: number; vx: number; vz: number }[] = alive ? [s] : [];
  if (hosting(sim)) for (const r of sim.remotes.values()) if (r.hp > 0) pilots.push(r);
  // Saucers and the mothership are solid to your ship: bounce off (hunters and swarmers explode on contact instead).
  const bump = (a: Alien, ar: number) => {
    if ((a.kind !== "saucer" && a.kind !== "mothership") || !alive || a.held) return;
    const ds = dist(a, s) || .001, min = ar + 1.6;
    if (ds >= min) return;
    const ux = (s.x - a.x) / ds, uz = (s.z - a.z) / ds, mine = a.kind === "mothership" ? 1 : .6; // share of the push the ship takes
    s.x += ux * (min - ds) * mine; s.z += uz * (min - ds) * mine;
    a.x -= ux * (min - ds) * (1 - mine); a.z -= uz * (min - ds) * (1 - mine);
    const vn = (s.vx - a.vx) * ux + (s.vz - a.vz) * uz;
    if (vn < 0) {
      s.vx -= 1.5 * vn * ux * mine; s.vz -= 1.5 * vn * uz * mine;
      a.vx += 1.5 * vn * ux * (1 - mine); a.vz += 1.5 * vn * uz * (1 - mine);
      if (vn < -15) hurt(sim, a.kind === "mothership" ? 8 : 4, ev, "collisions"); // ramming at speed scrapes the hull
    }
  };
  for (const a of sim.aliens) {
    if (a.hp <= -99) continue;
    a.spin += dt * (a.kind === "saucer" ? 3 : a.kind === "mothership" ? .5 : 7); a.t += dt; a.hitCool -= dt;
    if (guest) {
      if (a.windup) a.windup.left = Math.max(0, a.windup.left - dt);
      // The host moves them; between its snapshots they glide on. Contact with your own ship is yours to detect.
      a.x += a.vx * dt; a.z += a.vz * dt;
      const pop = a.kind === "hunter" ? 2.8 : a.kind === "swarmer" ? 2.2 : 0;
      if (alive && pop && dist(a, s) < pop) { hurt(sim, a.kind === "hunter" ? 15 : 8, ev, a.kind === "hunter" ? "hunters" : "swarmers"); sim.outHits.push(a.id, -1); killAlien(sim, a, ev, false); continue; }
      bump(a, ALIENS[a.kind].r);
      continue;
    }
    if (a.held) continue;
    if (a.flung > 0) {
      a.x += a.vx * dt; a.z += a.vz * dt; a.flung -= dt;
      let hit = a.flung <= 0 || Math.hypot(a.x, a.z) < SUN_R + 2;
      for (const p of sim.planets) if (dist(a, p) < p.R + 2) hit = true;
      for (const b of sim.aliens) if (b !== a && b.hp > 0 && dist(a, b) < 2 + ALIENS[b.kind].r) hit = true;
      if (hit) {
        killAlien(sim, a, ev);
        for (const b of sim.aliens) if (b.hp > 0 && dist(a, b) < 9 + ALIENS[b.kind].r) damageAlien(sim, b, 99, ev);
        explode(sim, a.x, a.z, "#ffb547", 60, 18); sim.shake = Math.min(1, sim.shake + .5);
        ev.push({ type: "boom", x: a.x, z: a.z });
      }
      continue;
    }
    let target = pilots[0] ?? { ...SPAWN, vx: 0, vz: 0 };
    for (const p of pilots) if (dist(a, p) < dist(a, target)) target = p;
    const dx = target.x - a.x, dz = target.z - a.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
    if (a.kind === "saucer") {
      const radial = Math.max(-1, Math.min(1, (d - 24) / 10));
      a.vx += (nx * radial - nz * a.orbitDir * .9) * 34 * dt; a.vz += (nz * radial + nx * a.orbitDir * .9) * 34 * dt;
      const sp = Math.hypot(a.vx, a.vz), cap = 22 * pace(sim); if (sp > cap) { a.vx *= cap / sp; a.vz *= cap / sp; }
      aimVolley(sim, a, target, d, dt, pilots.length > 0);
    } else if (a.kind === "hunter") {
      a.vx += nx * 52 * dt; a.vz += nz * 52 * dt;
      const sp = Math.hypot(a.vx, a.vz), cap = 34 * pace(sim); if (sp > cap) { a.vx *= cap / sp; a.vz *= cap / sp; }
      if (alive && dist(a, s) < 2.8) { hurt(sim, 15, ev, "hunters"); killAlien(sim, a, ev, false); continue; }
    } else if (a.kind === "swarmer") {
      // Weaving dive: hard to hit head-on, pops on contact.
      const weave = Math.sin(a.t * 5 + a.spin) * .9;
      a.vx += (nx - nz * weave) * 70 * dt; a.vz += (nz + nx * weave) * 70 * dt;
      const sp = Math.hypot(a.vx, a.vz), cap = 40 * pace(sim); if (sp > cap) { a.vx *= cap / sp; a.vz *= cap / sp; }
      if (alive && dist(a, s) < 2.2) { hurt(sim, 8, ev, "swarmers"); killAlien(sim, a, ev, false); continue; }
    } else if (a.kind === "bug") {
      // Bug: no guns. Hang back by the alien it heals (or the pack), run from pilots, mend the most damaged.
      const mend = bugTarget(sim, a);
      let gx = a.x, gz = a.z;
      if (mend) { gx = mend.x; gz = mend.z; }
      else { const pack = sim.aliens.filter(b => b !== a && b.hp > 0 && b.kind !== "bug"); if (pack.length) { gx = pack.reduce((n, b) => n + b.x, 0) / pack.length; gz = pack.reduce((n, b) => n + b.z, 0) / pack.length; } }
      const gd = Math.hypot(gx - a.x, gz - a.z) || 1, pull = Math.max(-1, Math.min(1, (gd - 12) / 10));
      a.vx += (gx - a.x) / gd * pull * 30 * dt; a.vz += (gz - a.z) / gd * pull * 30 * dt;
      if (d < BUG.shy) { a.vx -= nx * 70 * dt; a.vz -= nz * 70 * dt; } // too close to a pilot: back off
      const drag = Math.exp(-1.2 * dt); a.vx *= drag; a.vz *= drag;
      const sp = Math.hypot(a.vx, a.vz), cap = 26 * pace(sim); if (sp > cap) { a.vx *= cap / sp; a.vz *= cap / sp; }
      a.cool -= dt;
      if (a.cool <= 0) {
        a.cool = BUG.every;
        if (mend) {
          mend.hp = Math.min(mend.max, mend.hp + (mend.kind === "mothership" ? BUG.bossHeal : BUG.heal));
          floatText(sim, mend.x, mend.z, `+${mend.kind === "mothership" ? BUG.bossHeal : BUG.heal}`, ALIENS.bug.color);
          explode(sim, mend.x, mend.z, ALIENS.bug.color, 8, 3); ev.push({ type: "heal", x: mend.x, z: mend.z });
        }
      }
    } else {
      // Mothership: slow orbit at range, rings of fire, launches swarmers.
      const radial = Math.max(-1, Math.min(1, (d - 46) / 20));
      a.vx += (nx * radial - nz * a.orbitDir * .5) * 10 * dt; a.vz += (nz * radial + nx * a.orbitDir * .5) * 10 * dt;
      const sp = Math.hypot(a.vx, a.vz); if (sp > 9) { a.vx *= 9 / sp; a.vz *= 9 / sp; }
      aimVolley(sim, a, target, d, dt, pilots.length > 0);
      if (a.t > 7 && sim.aliens.length < 30) { a.t = 0; for (let i = 0; i < 3; i++) addAlien(sim, "swarmer", a.x + (Math.random() - .5) * 10, a.z + (Math.random() - .5) * 10); }
    }
    const r = Math.hypot(a.x, a.z);
    if (r < SUN_R + 5) { a.vx += a.x / r * 60 * dt; a.vz += a.z / r * 60 * dt; }
    for (const b of sim.aliens) if (b !== a && b.hp > 0) { const db = dist(a, b); if (db < 5 && db > 0) { a.vx += (a.x - b.x) / db * 20 * dt; a.vz += (a.z - b.z) / db * 20 * dt; } }
    a.x += a.vx * dt; a.z += a.vz * dt;
    // Planets are solid: steer around them, and never end a step inside one.
    const ar = ALIENS[a.kind].r;
    for (const p of sim.planets) {
      if (p.mode === "held" || p.mode === "flung") continue; // those smash aliens instead
      const dp = dist(a, p) || .001, min = p.R + ar, px = (a.x - p.x) / dp, pz = (a.z - p.z) / dp;
      if (dp < min + 8) { const push = (1 - (dp - min) / 8) * 60 * dt; a.vx += px * push; a.vz += pz * push; }
      if (dp < min) {
        a.x = p.x + px * min; a.z = p.z + pz * min;
        const vn = a.vx * px + a.vz * pz; if (vn < 0) { a.vx -= 1.6 * vn * px; a.vz -= 1.6 * vn * pz; }
      }
    }
    bump(a, ar);
  }
  sim.aliens = sim.aliens.filter(a => a.hp > -99);

  // ---- bullets
  for (const b of sim.bullets) {
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    if (Math.hypot(b.x, b.z) < SUN_R) { b.life = 0; continue; }
    for (const p of sim.planets) if (p.mode !== "held" && dist(b, p) < p.R) { b.life = 0; explode(sim, b.x, b.z, p.glow, 4, 2); break; }
    if (b.life <= 0) continue;
    if (b.from === "alien") {
      if (alive && dist(b, s) < 1.8) { b.life = 0; hurt(sim, 6, ev, "alien fire"); }
      continue;
    }
    // Dogfights: the pilot who gets hit detects it and applies the damage (each client owns its ship).
    if (b.from === "ally" && alive && (pvpWith(sim, b.owner) || liveBot(sim, b.owner)) && dist(b, s) < 1.8) {
      b.life = 0; explode(sim, b.x, b.z, "#ff6f7f", 6, 3); hurt(sim, PVP.bullet * (b.dmg ?? 1), ev, (b.owner ?? 0) < 0 ? "bots" : "other pilots", b.owner); continue;
    }
    if (b.from === "me") {
      let closed = false;
      for (const p of sim.planets) {
        for (const rock of p.rocks) if (rock.alive && Math.hypot(b.x - (p.x + Math.cos(rock.a) * rock.r), b.z - (p.z + Math.sin(rock.a) * rock.r)) < ISSUE.r + .7) {
          rock.alive = false; b.life = 0; closed = true; sim.score += ISSUE.points; addCharge(sim, ISSUE.charge); floatText(sim, b.x, b.z, `+${ISSUE.points}`, "#7dffb4");
          explode(sim, b.x, b.z, "#ff6f7f", 16, 5); ev.push({ type: "issue", planet: p }); break;
        }
        if (closed) break;
      }
      if (closed) continue;
      const m = sim.meteors.find(m => !sim.meteorsGone.has(m.id) && dist(b, m) < STORM.r + .6);
      if (m) { b.life = 0; sim.meteorsGone.add(m.id); sim.score += STORM.points; floatText(sim, m.x, m.z, `+${STORM.points}`, "#ffb37a"); explode(sim, m.x, m.z, "#ff9a3c", 24, 7); ev.push({ type: "meteor" }); continue; }
      // My shots stop on other pilots' ships (the damage happens on their side).
      let hitShip = false;
      for (const r of sim.remotes.values()) if (r.hp > 0 && pvpWith(sim, r.id) && dist(b, r) < 1.8) {
        b.life = 0; explode(sim, b.x, b.z, "#ffffff", 6, 3); floatText(sim, r.x, r.z, `−${PVP.bullet * (b.dmg ?? 1)}`, "#ff8a9a"); ev.push({ type: "pvpHit", id: r.id }); hitShip = true; break;
      }
      if (hitShip) continue;
      const bot = sim.bots.find(x => x.hp > 0 && dist(b, x) < 1.8);
      if (bot) { b.life = 0; explode(sim, b.x, b.z, "#ffffff", 6, 3); damageBot(sim, bot, PVP.bullet * (b.dmg ?? 1), ev); continue; }
    }
    for (const a of sim.aliens) {
      if (a.hp > 0 && dist(b, a) < ALIENS[a.kind].r) {
        b.life = 0;
        if (b.from === "ally" && sim.hostId != null && b.owner != null && b.owner > 0) { explode(sim, b.x, b.z, "#ffffff", 5, 2); break; }
        if (a.kind !== "mothership") { a.vx += b.vx * .04; a.vz += b.vz * .04; }
        explode(sim, b.x, b.z, "#ffffff", 5, 2);
        if (b.from === "me" && (a.shield || a.hp > (b.dmg ?? 1))) floatText(sim, a.x, a.z, `−${b.dmg ?? 1}`);
        damageAlien(sim, a, b.dmg ?? 1, ev, b.from === "me");
        if (b.owner != null && b.owner < 0) creditBot(sim, b.owner, a);
        break;
      }
    }
  }
  sim.bullets = sim.bullets.filter(b => b.life > 0);
  sim.aliens = sim.aliens.filter(a => a.hp > -99);

  // ---- supernovas (local and from other players)
  for (const n of sim.novas) {
    n.t += dt;
    const radius = novaRadius(n.t);
    for (const a of sim.aliens) if (!n.hit.has(a) && a.hp > 0 && dist(n, a) < radius) { n.hit.add(a); damageAlien(sim, a, 99, ev, n.mine && "score", n.owner != null ? { id: n.owner, charge: false } : undefined); }
    if (!n.mine && alive && pvpWith(sim, n.owner) && !n.hit.has(s) && dist(n, s) < radius) { n.hit.add(s); hurt(sim, PVP.nova, ev, "other pilots", n.owner); }
    if (n.mine) for (const bot of sim.bots) if (bot.hp > 0 && !n.hit.has(bot) && dist(n, bot) < radius) { n.hit.add(bot); damageBot(sim, bot, PVP.nova, ev); }
    for (const p of sim.planets) if (!n.hit.has(p) && dist(n, p) < radius) {
      n.hit.add(p);
      const d = dist(n, p) || 1, k = 14 * (1 - d / 100);
      if (k > 0) { p.px += (p.x - n.x) / d * k; p.pz += (p.z - n.z) / d * k; }
    }
  }
  sim.novas = sim.novas.filter(n => n.t < 1.6);
  sim.aliens = sim.aliens.filter(a => a.hp > -99);

  // ---- effects and remote players
  for (const p of sim.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= 9 * dt; p.life -= dt; const k = Math.exp(-1.5 * dt); p.vx *= k; p.vz *= k; }
  sim.particles = sim.particles.filter(p => p.life > 0);
  for (const f of sim.flashes) f.t += dt;
  sim.flashes = sim.flashes.filter(f => f.t < f.max);
  for (const r of sim.remotes.values()) {
    r.tx += r.vx * dt; r.tz += r.vz * dt;
    const k = Math.min(1, dt * 10); r.x += (r.tx - r.x) * k; r.z += (r.tz - r.z) * k;
  }
}

export const novaRadius = (t: number) => 100 * (1 - Math.pow(1 - Math.min(1, t / .9), 3));

/** Apply another player's planet manipulation. */
export function remoteGrab(sim: Sim, m: { planet: number; x: number; z: number; vx: number; vz: number }) {
  const p = sim.planets[m.planet];
  if (!p || p === sim.grab?.planet) return;
  p.mode = "remote"; p.modeT = 0; p.x = m.x; p.z = m.z; p.vx = m.vx; p.vz = m.vz;
}

/* ---- shared aliens: one pilot (the host) runs them for the whole universe ---- */
const KINDS: AlienKind[] = ["saucer", "hunter", "swarmer", "mothership", "bug"];
/** A host's snapshot, flat for size: a = [id, kind, x, z, vx, vz, hp, max, shield] per alien, b = [x, z, vx, vz, life] per new alien shot, d = [id, kind, by, charge] per death. */
export interface AlienSnap { wind?: number[]; w: number; a: number[]; b: number[]; d: number[] }
export const isGuest = (sim: Sim) => sim.hostId != null && sim.hostId !== sim.myId;
/** Running the aliens for other pilots (not just for yourself). */
export const hosting = (sim: Sim) => sim.hostId != null && sim.hostId === sim.myId && sim.remotes.size > 0;

/** Lock the firing angle before release. A pilot can dodge after seeing
 * the warning. A phase change never rewrites an attack already winding up. */
function aimVolley(sim: Sim, a: Alien, target: { x: number; z: number; vx: number; vz: number }, distance: number, dt: number, hasPilot: boolean) {
  const boss = a.kind === "mothership";
  if (!a.windup) {
    a.cool -= dt;
    const phase = boss ? bossPhase(a) : 0;
    const pattern = PATTERNS[phase];
    if (!hasPilot || distance >= (boss ? 110 : 62) || a.cool > pattern.warning) return;
    const lead = distance / pattern.speed * .7;
    const angle = Math.atan2(target.z + target.vz * lead - a.z, target.x + target.vx * lead - a.x);
    a.windup = { phase, angle: phase === 1 ? a.spin % TAU : angle, left: pattern.warning };
  }
  a.vx = a.vz = 0;
  const lock = a.windup;
  lock.left -= dt;
  if (lock.left > 0) return;
  const pattern = PATTERNS[lock.phase], offset = boss ? 6 : 0;
  for (const delta of pattern.angles) {
    const x = Math.cos(lock.angle + delta), z = Math.sin(lock.angle + delta);
    alienFire(sim, a.x + x * offset, a.z + z * offset, x * pattern.speed, z * pattern.speed, boss ? 3.2 : 2.4);
  }
  a.cool = boss ? [0, 3, 2.2, 1.8][lock.phase] : (1.3 + Math.random() * 1.3) / pace(sim);
  a.windup = undefined;
}

function alienFire(sim: Sim, x: number, z: number, vx: number, vz: number, life: number) {
  sim.bullets.push({ x, z, vx, vz, life, from: "alien" });
  if (hosting(sim)) sim.outShots.push(x, z, vx, vz, life);
}

/** The relay named a host. Becoming a guest drops your own aliens for the host's; becoming the host keeps the ones you mirrored. */
export function setHost(sim: Sim, id: number | null) {
  const was = isGuest(sim);
  sim.hostId = id;
  if (isGuest(sim) && !was) {
    sim.aliens = []; sim.bullets = sim.bullets.filter(b => b.from !== "alien"); sim.predicted.clear();
    sim.offeredWave = Math.max(sim.offeredWave, sim.wave); // dropping your aliens is not clearing the wave: no free upgrade
  }
  if (!isGuest(sim) && was) { sim.nextAlien = Math.max(sim.nextAlien, ...sim.aliens.map(a => a.id + 1)); sim.snap = null; sim.outHits = []; }
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** Host: the snapshot to send (at most 60 aliens and 48 new shots), clearing what it reports. */
export function takeSnap(sim: Sim): AlienSnap {
  const a: number[] = [];
  for (const x of sim.aliens.slice(0, 60)) if (x.hp > 0) a.push(x.id, KINDS.indexOf(x.kind), r1(x.x), r1(x.z), r1(x.vx), r1(x.vz), x.hp, x.max, x.shield ?? 0);
  const wind: number[] = [];
  for (const x of sim.aliens.slice(0, 60)) if (x.hp > 0 && x.windup) {
    const { phase, angle, left } = x.windup;
    wind.push(x.id, phase, Math.round(angle * 1000), Math.ceil(left * 1000));
  }
  const snap = { w: sim.wave, a, wind, b: sim.outShots.slice(0, 48 * 5).map(r1), d: sim.outDead };
  sim.outShots = []; sim.outDead = [];
  return snap;
}

/** Guest: queue a snapshot. Several can arrive between two frames (a slow frame, a background tab): keep the
 * newest aliens and wave, but every death (kill credit) and every new alien shot. */
export function queueSnap(sim: Sim, m: AlienSnap) {
  const p = sim.snap;
  sim.snap = p ? { w: Math.max(p.w, m.w), a: m.a, wind: m.wind, b: [...p.b, ...m.b], d: [...p.d, ...m.d] } : m;
}

/** Host: hits another pilot reported, as [alienId, damage] pairs (damage -1: it rammed them, popped without credit). */
export function applyHits(sim: Sim, from: number, h: number[]): SimEvent[] {
  const ev: SimEvent[] = [];
  if (!hosting(sim)) return ev;
  for (let i = 0; i + 1 < h.length; i += 2) {
    const a = sim.aliens.find(x => x.id === h[i]); if (!a || a.hp <= 0) continue;
    if (h[i + 1] < 0) killAlien(sim, a, ev, false);
    else damageAlien(sim, a, Math.min(99, h[i + 1]), ev, false, { id: from, charge: true });
  }
  return ev;
}

/** Guest: take the host's snapshot. Deaths explode here and credit you when they were yours. */
function applySnap(sim: Sim, ev: SimEvent[]) {
  const m = sim.snap!; sim.snap = null;
  if (m.w > sim.wave) { sim.wave = m.w; sim.bestWave = Math.max(sim.bestWave, m.w); ev.push({ type: "wave", n: m.w, boss: m.w % 5 === 0 }); }
  for (let i = 0; i + 3 < m.d.length; i += 4) {
    const kind = KINDS[m.d[i + 1]]; if (!kind) continue;
    const a = sim.aliens.find(x => x.id === m.d[i]);
    if (a) killAlien(sim, a, ev, false);
    if (kind === "mothership") squadHunt(sim, m.d[i + 2], ev);
    if (m.d[i + 2] === sim.myId) {
      awardKill(sim, kind, !!m.d[i + 3], ev, a);
    }
  }
  const locks = new Map<number, Windup>(), wind = m.wind ?? [];
  for (let i = 0; i + 3 < wind.length; i += 4) {
    const phase = wind[i + 1] as Phase;
    if (!Number.isInteger(phase) || !PATTERNS[phase]) continue;
    locks.set(wind[i], { phase, angle: wind[i + 2] / 1000, left: Math.min(PATTERNS[phase].warning, Math.max(0, wind[i + 3] / 1000)) });
  }
  const seen = new Set<number>();
  for (let i = 0; i + 8 < m.a.length; i += 9) {
    const id = m.a[i], kind = KINDS[m.a[i + 1]]; if (!kind) continue;
    seen.add(id);
    if (sim.predicted.has(id)) continue; // you saw it die already; the host will catch up
    const a = sim.aliens.find(x => x.id === id) ?? addAlien(sim, kind, m.a[i + 2], m.a[i + 3]);
    if (a.seenHp != null && m.a[i + 6] > a.seenHp) ev.push({ type: "heal", x: m.a[i + 2], z: m.a[i + 3] }); // a bug mended it on the host
    a.seenHp = m.a[i + 6];
    const lock = locks.get(id);
    a.windup = lock && (lock.phase === 0 ? kind === "saucer" : kind === "mothership") ? lock : undefined;
    Object.assign(a, { id, kind, x: m.a[i + 2], z: m.a[i + 3], vx: m.a[i + 4], vz: m.a[i + 5], hp: m.a[i + 6], max: m.a[i + 7], shield: m.a[i + 8] || undefined, held: false, flung: 0 });
  }
  sim.aliens = sim.aliens.filter(a => seen.has(a.id) && !sim.predicted.has(a.id));
  for (const [id, t] of sim.predicted) if (!seen.has(id) || sim.t - t > 1) sim.predicted.delete(id); // wrong guesses reappear after a second
  for (let i = 0; i + 4 < m.b.length; i += 5) sim.bullets.push({ x: m.b[i], z: m.b[i + 1], vx: m.b[i + 2], vz: m.b[i + 3], life: m.b[i + 4], from: "alien" });
}

/** The cause that downed you most this run (on a tie, the one that happened first), or null if never downed. */
export const topCause = (sim: Sim): Cause | null => {
  let best: Cause | null = null;
  for (const [c, n] of Object.entries(sim.downs) as [Cause, number][]) if (!best || n > (sim.downs[best] ?? 0)) best = c;
  return best;
};
