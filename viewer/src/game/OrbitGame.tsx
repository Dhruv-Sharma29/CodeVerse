import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { commitUrl, errorMessage, fetchCommits, fetchContributors, fetchReadme, repoUrl, type Contributor, type GitCommit } from "../github/api";
import { readmeExcerpt } from "./readme";
import { readPad, type PadState } from "./gamepad";
import { startMusic } from "./music";
import { BOUNTY, DAILY_REWARD, STORM, bountyHolder, dailyChallenge } from "./events";
import { GameScene, type Control, type Peer } from "./GameScene";
import { BOT_KILL, clearBots, spawnBots, stepBots } from "./bots";
import { boardUrl, connectNet, type Leader, type NetMessage, type NetStatus } from "./net";
import { COMBO, dashCooldown, squadmate, PATTERNS, bossPhase, EMOTES, HULLS, PERKS, PING, PVP, SPAWN, addPing, applyHits, choosePerk, queueSnap, topCause, type Cause, hosting, isGuest, setHost, takeSnap, type AlienSnap, maxHp, type PerkId, createSim, isHull, type HullId, emptyInput, explode, leavePortal, remoteGrab, step, type Planet, type Sim, type SimEvent, type Universe } from "./sim";
import { loadUniverse, ownerOf } from "./universe";
import { invitePath, inviteTarget, squadFromHash } from "./invite";
import { screenTilt, tiltToMove, type Tilt } from "./tilt";
import { KeySheet, LESSONS, SettingsPanel, Tutorial, type LessonId } from "./Tutorial";
import { PALETTES, QUALITY, actionFor, keyLabel, loadKeys, resolveQuality, type KeyMap, type Palette, type PaletteId, type QualitySetting } from "./settings";
import "./game.css";
import { Hangar, HangarDialog } from "./Hangar";
import { advance, badges, hullLevel, level, mission, readCareer, UNLOCKS, type Activity } from "./career";
import { GalaxyMap, SquadInvite } from "./FlightDeck";
import { PAINTS } from "./airframe";

/** The creator's GitHub profile, shown by the comet. */
const CREATOR = { name: "Dhruv Sharma", login: "Dhruv-Sharma29", url: "https://github.com/Dhruv-Sharma29" };
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem("orbit:" + k); return v == null ? d : JSON.parse(v) as T; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem("orbit:" + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
const firstLine = (m: string) => m.split("\n")[0];
const clip = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + "…" : s;
const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
/** Time in the hyperjump tunnel, from choosing a destination to landing. */
const HYPERJUMP_MS = 2000;
const roomLabel = (room: string) => room === "trending" ? "Trending hub" : room.slice(2);

/* ---- sound: tiny synth, starts after the first interaction ---- */
let ac: AudioContext | null = null, master: AudioNode | null = null;
/** Create the audio context (needs a user gesture) with a master compressor so effects stay full and never clip. */
function ensureAudio() {
  if (ac) return;
  try {
    ac = new AudioContext();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = .004; comp.release.value = .2;
    comp.connect(ac.destination); master = comp;
  } catch { /* no audio */ }
}
function tone(freq: number, dur = .08, type: OscillatorType = "sine", vol = .05, slide = 1) {
  if (!ac || store.get("muted", false)) return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(master ?? ac.destination); o.start(t); o.stop(t + dur);
}
/** A burst of filtered noise: the crack in a shield breaking. */
function noise(dur: number, vol: number, freq: number, q = 1) {
  if (!ac || store.get("muted", false)) return;
  const t = ac.currentTime, buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  src.connect(f).connect(g).connect(master ?? ac.destination); src.start(t); src.stop(t + dur);
}
const sfx = {
  /** Glass cracking: a bright noise burst over two falling glassy tones. */
  shieldDown: () => { noise(.22, .09, 4200, .8); tone(2600, .16, "triangle", .035, .45); setTimeout(() => tone(1950, .2, "triangle", .03, .5), 40); },
  /** A bug mending an alien: a soft rising two-note chime. */
  heal: () => { tone(523, .18, "sine", .028, 1.5); setTimeout(() => tone(784, .22, "sine", .022, 1.25), 80); },
  /** Wave cleared: a bright rising arpeggio (the wave start is a falling one). */
  cleared: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, i === 3 ? .32 : .13, "triangle", .035), i * 90)),
  /** Hull under 30%: a two-tone alarm when it drops, then a soft beep every few seconds while it stays low. */
  low: () => { tone(880, .12, "square", .025); setTimeout(() => tone(660, .16, "square", .025), 150); },
  lowPulse: () => tone(660, .1, "sine", .03),
  ping: () => { tone(1320, .09, "sine", .045); setTimeout(() => tone(1760, .12, "sine", .035), 90); },
  shot: () => tone(1400, .05, "square", .012, .5), kill: () => tone(160, .35, "sawtooth", .05, .3),
  hurt: () => tone(110, .2, "square", .04, .6), commit: () => { tone(880, .08, "triangle"); setTimeout(() => tone(1320, .1, "triangle"), 70); },
  grab: () => tone(220, .4, "sine", .05, 2.5), fling: () => tone(600, .3, "sawtooth", .04, .25),
  nova: () => { tone(60, 1.2, "sawtooth", .09, .5); tone(900, .8, "sine", .05, .2); }, warp: () => tone(120, 1.4, "sawtooth", .05, 8),
  wave: () => [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, .18, "square", .03), i * 140)),
};

interface Toast { id: number; text: string; kind: "" | "good" | "bad" | "commit" }
interface Hud { dash: number; combo: number; comboLeft: number; offer: PerkId[] | null; owed: number[]; perks: Record<PerkId, number>; score: number; hp: number; charge: number; wave: number; aliens: number; kills: number; dead: boolean; near: Planet | null; grabbing: boolean; comet: boolean; gate: { a: number; d: number }; boss: { hp: number; max: number; phase: number; charging: boolean } | null; board: BoardRow[]; holding: null | "holding" | "contested"; bounty: number | null; storm: string; meteors: number; daily: { done: number; n: number; text: string; complete: boolean } | null }
interface BoardRow { id: number; name: string; color: string; hull: HullId; score: number; kills: number; me: boolean }

export default function OrbitGame({ onExit }: { onExit: () => void }) {
  const [phase, setPhase] = useState<"lobby" | "play">("lobby");
  const [name, setName] = useState(() => store.get("name", `Pilot-${Math.floor(Math.random() * 9000 + 1000)}`));
  const [career, setCareer] = useState(() => readCareer(store.get("career", null)));
  const careerRef = useRef(career), initialXP = useRef(career.xp);
  const [saved, setSaved] = useState(() => {
    try { return !!localStorage; } catch { return false; }
  });
  const [squad, setSquad] = useState(() => squadFromHash(location.hash));
  const [mapOpen, setMapOpen] = useState(false);
  const [route, setRoute] = useState<number | null>(null);
  const [color, setColor] = useState(() => {
    const paint = store.get<string>("color", PAINTS.Ice);
    return UNLOCKS.some(u => "color" in u && u.color === paint && u.level > level(career.xp)) ? PAINTS.Ice : paint;
  });
  const [hull, setHull] = useState<HullId>(() => { const h = store.get("hull", "dart"); return isHull(h) && hullLevel(h) <= level(career.xp) ? h : "dart"; });
  const [universe, setUniverse] = useState<Universe | null>(null);
  const [busy, setBusy] = useState(false);
  const [lobbyError, setLobbyError] = useState("");
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpTarget, setJumpTarget] = useState("");
  const [warping, setWarping] = useState(false);
  const [peers, setPeers] = useState<Peer[]>([]);
  /** Bot pilots shown while no real pilot is here (simulated locally; see bots.ts). */
  const [bots, setBots] = useState<Peer[]>([]);
  const [rooms, setRooms] = useState<{ room: string; count: number }[]>([]);
  const [status, setStatus] = useState<NetStatus>("connecting");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [banner, setBanner] = useState<{ id: number; n: number; boss: boolean; bug: boolean } | null>(null);
  const bugSeen = useRef(false), lastHeal = useRef(0), lowHull = useRef<{ on: boolean; at: number }>({ on: false, at: 0 });
  const [log, setLog] = useState<{ planet: Planet; commit: GitCommit }[]>([]);
  const [hud, setHud] = useState<Hud | null>(null);
  const [muted, setMuted] = useState(() => store.get("muted", false));
  const [music, setMusic] = useState(() => store.get("music", true));
  const [flash, setFlash] = useState<"" | "hurt" | "nova">("");
  const [touch] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
  const [qualitySetting, setQualitySetting] = useState<QualitySetting>(() => { const q = store.get<string>("quality", "auto"); return q === "high" || q === "low" ? q : "auto"; });
  const [paletteId, setPaletteId] = useState<PaletteId>(() => store.get<string>("palette", "standard") === "colorblind" ? "colorblind" : "standard");
  const [keys, setKeys] = useState<KeyMap>(() => loadKeys(store.get("keys", null)));
  const [settings, setSettings] = useState(false);
  const quality = resolveQuality(qualitySetting, { touch, cores: navigator.hardwareConcurrency, memory: (navigator as { deviceMemory?: number }).deviceMemory });
  const palette = PALETTES[paletteId];
  const keysRef = useRef(keys); keysRef.current = keys;
  const paletteRef = useRef(palette); paletteRef.current = palette;
  useEffect(() => { store.set("quality", qualitySetting); store.set("palette", paletteId); store.set("keys", keys); }, [qualitySetting, paletteId, keys]);
  const paletteVars = { "--o-good": palette.good, "--o-bad": palette.bad } as React.CSSProperties;
  const ctl = useRef<Control | null>(null);
  const [control, setControl] = useState<Control | null>(null);
  const adoptControl = (c: Control) => {
    ctl.current = c; setControl(c);
    if (import.meta.env.DEV) Object.assign(window, { __orbit: c }); // dev-only handle for debugging
  };
  const net = useRef<ReturnType<typeof connectNet> | null>(null);
  const radar = useRef<HTMLCanvasElement>(null);
  const toastId = useRef(0);
  const jumpAbort = useRef<AbortController | null>(null);
  const warpTween = useRef(0);
  const [lessons, setLessons] = useState<LessonId[]>(() => store.get<LessonId[]>("tutorial", []).filter(id => LESSONS.some(l => l.id === id)));
  const lessonsRef = useRef(lessons);
  const [sheet, setSheet] = useState(false);
  const [board, setBoard] = useState(false);
  const myId = useRef(-1);
  const today = useMemo(() => dailyChallenge(new Date()), []);
  const dailyClaimed = useRef(false);
  const dailyBase = useRef<{ room: string; commits: number; kills: number } | null>(null);
  const [leaders, setLeaders] = useState<{ all: Leader[]; daily: Leader[] } | null>(null);
  const [dock, setDock] = useState<{ planet: Planet; readme: string | null; contributors: Contributor[] | null; error: string } | null>(null);

  const toast = useCallback((text: string, kind: Toast["kind"] = "") => {
    const id = ++toastId.current;
    setToasts(t => [{ id, text, kind }, ...t].slice(0, 4));
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3800);
  }, []);
  const earn = useCallback((activity: Activity) => {
    const old = careerRef.current, next = advance(old, activity);
    if (old === next) return;
    careerRef.current = next; setCareer(next);
    try { localStorage.setItem("orbit:career", JSON.stringify(next)); }
    catch { setSaved(false); }
    const rank = level(next.xp);
    if (rank > level(old.xp)) {
      const unlock = UNLOCKS.find(u => u.level === rank);
      toast(`Level ${rank}${unlock ? " · " + unlock.name + " unlocked" : ""}`, "good");
    }
    if ("repo" in activity || next.kills === 50 || activity.type === "boss" || activity.type === "squad") {
      const before = badges(old);
      for (const [i, badge] of badges(next).entries()) if (badge.done && !before[i].done) toast("Achievement · " + badge.name, "good");
    }
    if ("repo" in activity && activity.type !== "commit") toast(`${activity.type === "discover" ? "Discovered" : activity.type === "dock" ? "Docked" : "Issue cleared"} · +${next.xp - old.xp} XP`, "good");
  }, [toast]);
  const saveLessons = useCallback((next: LessonId[]) => { lessonsRef.current = next; store.set("tutorial", next); setLessons(next); }, []);
  const learn = useCallback((id: LessonId) => {
    if (lessonsRef.current.includes(id)) return;
    saveLessons([...lessonsRef.current, id]);
    toast(`✓ ${LESSONS.find(l => l.id === id)!.title}`, "good");
  }, [saveLessons, toast]);
  const pulse = useCallback((kind: "hurt" | "nova") => { setFlash(kind); setTimeout(() => setFlash(""), kind === "nova" ? 500 : 180); }, []);

  /* ---- simulation events → UI, sound and network ---- */
  const handleEvents = useCallback((sim: Sim, events: SimEvent[]) => {
    for (const e of events) {
      if (e.type === "load") earn({ type: "discover", repo: e.planet.repo.id });
      if (e.type === "commit" || e.type === "issue") earn({ type: e.type, repo: e.planet.repo.id });
      if (e.type === "kill") earn({ type: e.kind === "mothership" ? "boss" : "kill" });
      if (e.type === "cleared") earn({ type: "wave" });
      if (e.type === "squadVictory") { earn({ type: "squad" }); toast("Squad hunt complete · +100 XP", "good"); }
      if (e.type === "shot" || e.type === "fling" || e.type === "commit" || e.type === "nova" || e.type === "portal") learn(e.type);
      if (e.type === "shot") { sfx.shot(); net.current?.send({ t: "shot", x: e.x, z: e.z, a: e.a, d: HULLS[sim.ship.hull].dmg }); }
      else if (e.type === "dash") tone(220, .16, "triangle", .065, 4);
      else if (e.type === "botDown") { sfx.kill(); toast(`You shot down ${e.name} (bot) +${BOT_KILL}`, "good"); }
      else if (e.type === "pvpHit") { tone(1900, .05, "square", .03, .6); tone(2600, .03, "sine", .02); }
      else if (e.type === "kill") { sfx.kill(); if (e.kind === "mothership") toast(`Mothership destroyed! +${e.points}`, "good"); }
      else if (e.type === "storm") {
        if (e.phase === "warning") { sfx.wave(); toast("Meteor storm in 10 seconds. Shoot or dodge the meteors!", "bad"); }
        else if (e.phase === "active") toast(`Meteor storm! +${STORM.points} per meteor shot, ${STORM.damage} hull per hit`, "bad");
        else toast("The meteor storm has passed.", "good");
      } else if (e.type === "meteor") tone(520, .12, "triangle", .04, .5);
      else if (e.type === "issue") { tone(990, .07, "triangle", .035); toast(`Closed an issue on ${e.planet.repo.name} +30`, "good"); }
      else if (e.type === "star") { sfx.commit(); toast(`Star shield from ${e.planet.repo.name}: shielded and repaired`, "good"); }
      else if (e.type === "hurt") { sfx.hurt(); pulse("hurt"); }
      else if (e.type === "dead") {
        if (e.lost) toast(`Lost a level of ${PERKS[e.lost].name} (now ${sim.perks[e.lost]})`, "bad");
        net.current?.send({ t: "boom", x: sim.ship.x, z: sim.ship.z });
        const bot = e.by != null && e.by < 0 ? sim.bots.find(b => b.id === e.by) : undefined;
        if (bot) toast(`${bot.name} (bot) shot you down`, "bad"); // bots are local: nothing for the relay
        else if (e.by != null) net.current?.send({ t: "killed", by: e.by }); // the kill feed comes back from the relay
        else toast("Ship destroyed. Respawning near the sun.", "bad");
      }
      else if (e.type === "perks") { if (!events.some(x => x.type === "cleared")) { tone(660, .09, "triangle", .04); setTimeout(() => tone(880, .12, "triangle", .04), 90); } } // the cleared fanfare covers it
      else if (e.type === "cleared") sfx.cleared();
      else if (e.type === "shieldDown") sfx.shieldDown();
      else if (e.type === "heal") {
        // Only heals near you, and at most a few a second, so a buggy wave doesn't chime nonstop.
        const now = performance.now();
        if (Math.hypot(e.x - sim.ship.x, e.z - sim.ship.z) < 90 && now - lastHeal.current > 400) { lastHeal.current = now; sfx.heal(); }
      }
      else if (e.type === "wave") {
        sfx.wave();
        const bug = sim.aliens.some(a => a.kind === "bug");
        const id = performance.now(); setBanner({ id, n: e.n, boss: e.boss, bug });
        if (bug && !bugSeen.current) { bugSeen.current = true; setTimeout(() => toast("A bug is healing the aliens. Shoot the teal one first: it runs, it doesn't shoot, and it's worth 250"), 2700); }
        setTimeout(() => setBanner(b => b?.id === id ? null : b), 2600);
      }
      else if (e.type === "grab") sfx.grab();
      else if (e.type === "fling") sfx.fling();
      else if (e.type === "gate") toast("The hyperjump gate moved. Follow the violet arrow.");
      else if (e.type === "comet") { sfx.commit(); setTimeout(sfx.commit, 140); toast(`You caught ${CREATOR.login}'s comet! +250 and nova charge`, "good"); }
      else if (e.type === "boom") net.current?.send({ t: "boom", x: e.x, z: e.z });
      else if (e.type === "nova") { sfx.nova(); pulse("nova"); net.current?.send({ t: "nova", x: e.x, z: e.z }); }
      else if (e.type === "portal") { setMapOpen(false); setJumpTarget(""); setJumpOpen(true); net.current?.send({ t: "rooms" }); }
      else if (e.type === "commit") {
        sfx.commit();
        toast(`${e.commit.sha.slice(0, 7)} · ${clip(firstLine(e.commit.commit.message), 70)}`, "commit"); // hidden where the commit log shows
        setLog(l => [{ planet: e.planet, commit: e.commit }, ...l].slice(0, 30));
      } else if (e.type === "load") {
        const p = e.planet;
        fetchCommits(p.repo).then(commits => {
          p.commits = commits.slice(0, 14);
          p.sats = p.commits.map((c, i) => ({ c, a: i / p.commits!.length * Math.PI * 2, r: p.R + 4 + (i % 3) * 1.6, done: false }));
        }).catch(err => { p.commits = []; toast(errorMessage(err), "bad"); });
      }
    }
  }, [earn, learn, pulse, toast]);

  const makeControl = useCallback((u: Universe, carry?: Sim): Control => {
    const sim = createSim(u);
    sim.ship.hull = hull; sim.ship.hp = HULLS[hull].hp;
    if (carry) Object.assign(sim, { bestCombo: carry.bestCombo, score: carry.score, kills: carry.kills, charge: carry.charge, commits: carry.commits, deaths: carry.deaths, perks: { ...carry.perks }, offer: carry.offer, owed: [...carry.owed], downs: { ...carry.downs }, bestWave: carry.bestWave });
    const events: SimEvent[] = [];
    const c: Control = {
      sim, input: emptyInput(), zoom: ctl.current?.zoom ?? 1, warp: 0, color, reduceMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      pointer: { x: 0, y: 0, mouse: false },
      onStep: dt => {
        if (c.jumping) { c.input.dash = c.input.nova = false; return; } // frozen while riding the hyperjump tunnel
        if (c.docked || c.resting) { c.input.fire = c.input.grab = c.input.boost = c.input.dash = c.input.nova = false; c.input.move = { x: 0, z: 0 }; } // docked or reading the run card: no bullets, no nova
        if (c.resting) c.sim.ship.inv = Math.max(c.sim.ship.inv, .4);
        events.length = 0;
        step(c.sim, c.input, dt, events);
        stepBots(c.sim, dt);
        if (c.docked) {
          // Glide in over 0.9 s (ease-out), then circle the planet slowly (3 units/s, about 20-40 s a lap), nose along the orbit.
          const p = c.docked, s = c.sim.ship, from = c.dockFrom ?? { x: s.x, z: s.z, a: s.a };
          c.dockT = Math.min(1, (c.dockT ?? 0) + dt / .9);
          const e = 1 - (1 - c.dockT) ** 3, r = p.R + 6;
          c.dockSpin = (c.dockSpin ?? 0) + dt * 3 / r * e; // speeds up as the glide ends
          const a = (Math.atan2(from.z - p.z, from.x - p.x) || 0) + c.dockSpin, head = a + Math.PI / 2;
          const turn = Math.atan2(Math.sin(head - from.a), Math.cos(head - from.a)); // shortest way round
          Object.assign(s, { x: from.x + (p.x + Math.cos(a) * r - from.x) * e, z: from.z + (p.z + Math.sin(a) * r - from.z) * e, vx: 0, vz: 0, inv: Math.max(s.inv, .4), a: from.a + turn * e });
        }
        if (events.length) handleEvents(c.sim, events);
        c.input.dash = c.input.nova = false;
      },
    };
    if (touch) c.input.autoAim = true;
    return c;
  }, [color, hull, handleEvents, touch]);

  /* ---- network ---- */
  useEffect(() => {
    const n = connectNet((m: NetMessage) => {
      if (m.t === "rooms") { setRooms(m.rooms as { room: string; count: number }[]); return; }
      if (m.t === "replaced") { toast("You're flying in another tab now. Reload this one to fly here instead.", "bad"); return; }
      const sim = ctl.current?.sim; if (!sim) return;
      const id = Number(m.id);
      if (m.t === "welcome") {
        sim.remotes.clear(); sim.squad = String(m.squad ?? ""); myId.current = Number(m.id); sim.myId = myId.current;
        setHost(sim, m.host == null ? null : Number(m.host)); // null on an older relay: everyone keeps their own aliens
        if (document.hidden) net.current?.send({ t: "away", on: true }); // (re)joined from a hidden tab
        const list = (m.peers as (Peer & { state?: { x: number; z: number; a: number; s?: number; k?: number; w?: number } | null })[]);
        sim.waveFloor = Math.max(sim.waveFloor, ...list.map(p => Number(p.state?.w) || 0));
        for (const p of list) sim.remotes.set(p.id, { ...p, hull: isHull(p.hull) ? p.hull : "dart", x: p.state?.x ?? SPAWN.x, z: p.state?.z ?? SPAWN.z, a: p.state?.a ?? 0, vx: 0, vz: 0, hp: 100, tx: p.state?.x ?? SPAWN.x, tz: p.state?.z ?? SPAWN.z, seen: sim.t, score: p.state?.s ?? 0, kills: p.state?.k ?? 0 });
        setPeers(list.map(({ id, name, color, hull }) => ({ id, name, color, hull: isHull(hull) ? hull : "dart" })));
      } else if (m.t === "joined") {
        const p = { id, name: String(m.name), squad: String(m.squad ?? ""), color: String(m.color), hull: isHull(m.hull) ? m.hull : "dart" as HullId };
        sim.remotes.set(id, { ...p, x: SPAWN.x, z: SPAWN.z, a: 0, vx: 0, vz: 0, hp: 100, tx: SPAWN.x, tz: SPAWN.z, seen: sim.t });
        setPeers(ps => [...ps.filter(x => x.id !== id), p]);
        toast(`${p.name} jumped into this universe`);
      } else if (m.t === "left") {
        const r = sim.remotes.get(id); sim.remotes.delete(id);
        setPeers(ps => ps.filter(x => x.id !== id));
        if (r) toast(`${r.name} left`);
      } else if (m.t === "state") {
        const r = sim.remotes.get(id); if (!r) return;
        Object.assign(r, { tx: m.x, tz: m.z, vx: m.vx, vz: m.vz, a: m.a, hp: m.hp, seen: sim.t, score: Number(m.s) || 0, kills: Number(m.k) || 0 });
        sim.waveFloor = Math.max(sim.waveFloor, Number(m.w) || 0); // everyone here plays the highest wave
      } else if (m.t === "host") setHost(sim, id);
      else if (m.t === "aliens") { if (isGuest(sim)) queueSnap(sim, m as unknown as AlienSnap); }
      else if (m.t === "ahit" && Array.isArray(m.h)) handleEvents(sim, applyHits(sim, id, m.h.map(Number)));
      else if (m.t === "shot") {
        const a = Number(m.a);
        const d = Number(m.d) === 2 ? 2 : 1;
        sim.bullets.push({ x: Number(m.x), z: Number(m.z), vx: Math.cos(a) * 115, vz: Math.sin(a) * 115, life: .85, from: "ally", owner: id, dmg: d, big: d > 1 });
      } else if (m.t === "grab") remoteGrab(sim, m as unknown as { planet: number; x: number; z: number; vx: number; vz: number });
      else if (m.t === "nova") {
        sim.novas.push({ x: Number(m.x), z: Number(m.z), t: 0, mine: false, hit: new Set(), owner: id });
        toast(`${sim.remotes.get(id)?.name ?? "Someone"} triggered a supernova`, "good");
      } else if (m.t === "boom") explode(sim, Number(m.x), Number(m.z), "#ffb547", 50, 12);
      else if (m.t === "killed") {
        // Kill feed for everyone; the winner's client credits itself.
        const by = Number(m.by), who = (pid: number) => sim.remotes.get(pid)?.name ?? "A pilot";
        const bounty = sim.bountyId === id, extra = bounty ? " and claimed the bounty" : "";
        if (by === myId.current) {
          const pts = PVP.killScore + (bounty ? BOUNTY.bonus : 0);
          sim.pvpKills++; sim.score += pts; sfx.kill(); toast(`You shot down ${who(id)}${extra}! +${pts}`, "good");
        } else if (id === myId.current) toast(`${who(by)} shot you down${bounty ? " and took your bounty" : ""}`, "bad");
        else toast(`${who(by)} shot down ${who(id)}${extra}`);
      } else if (m.t === "ping") {
        const r = sim.remotes.get(id);
        addPing(sim, Number(m.x), Number(m.z), { owner: id, name: r?.name ?? "A pilot", color: r?.color ?? "#ffffff" }); sfx.ping();
      } else if (m.t === "emote") {
        const r = sim.remotes.get(id), e = EMOTES[Number(m.e)];
        if (r && e) { r.emote = e; r.emoteUntil = performance.now() + 3500; }
      }
      else if (m.t === "error") toast(String(m.message), "bad");
    }, st => { setStatus(st); const sim = ctl.current?.sim; if (st === "offline" && sim) {
        setHost(sim, null); sim.remotes.clear(); sim.squad = ""; setPeers([]);
      } }); // alone again: run your own aliens
    net.current = n;
    const tick = setInterval(() => {
      const c = ctl.current; if (!c) return;
      const s = c.sim.ship;
      n.send({ t: "state", x: s.x, z: s.z, a: s.a, vx: s.vx, vz: s.vz, hp: s.dead > 0 ? 0 : s.hp, s: c.sim.score, k: c.sim.pvpKills, w: c.sim.wave });
      for (const p of c.sim.planets) if (p.mode === "held" || p.mode === "flung") n.send({ t: "grab", planet: p.i, x: p.x, z: p.z, vx: p.vx, vz: p.vz, held: p.mode === "held" });
      if (hosting(c.sim)) n.send({ t: "aliens", ...takeSnap(c.sim) });
      else if (c.sim.outHits.length) n.send({ t: "ahit", h: c.sim.outHits.splice(0, 80) });
    }, 100);
    return () => { clearInterval(tick); n.close(); net.current = null; };
  }, [handleEvents, toast]);
  // A hidden tab can't step the aliens: tell the relay, so the host role moves to a pilot who is watching.
  useEffect(() => {
    const tell = () => net.current?.send({ t: "away", on: document.hidden });
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, []);
  // Lobby "live now" feed.
  useEffect(() => {
    if (phase !== "lobby" || status !== "online") return;
    const ask = () => net.current?.send({ t: "rooms" });
    ask(); const id = setInterval(ask, 4000);
    return () => clearInterval(id);
  }, [phase, status]);
  // Preload data, but start the simulation and its WebGL renderer only on launch.
  const [target, setTarget] = useState(() => inviteTarget(location.search));
  const preload = useRef<{ target: string; data: Promise<Universe> } | null>(null);
  useEffect(() => {
    if (phase !== "lobby") return;
    const abort = new AbortController();
    const data = loadUniverse(target, abort.signal);
    preload.current = { target, data };
    // A failed prefetch can be retried when the pilot presses Launch.
    data.catch(() => { if (preload.current?.data === data) preload.current = null; });
    return () => abort.abort();
  }, [target, phase]);

  useEffect(() => { if (universe && phase === "play") net.current?.send({ t: "join", room: universe.room, name, color, hull, squad }); }, [universe, phase, name, color, hull, squad]);

  /* ---- HUD + radar at 10 Hz ---- */
  useEffect(() => {
    if (phase !== "play") return;
    const id = setInterval(() => {
      const c = ctl.current; if (!c) return;
      const s = c.sim;
      if (Math.hypot(s.ship.vx, s.ship.vz) > 14) learn("move");
      const boss = s.aliens.find(a => a.kind === "mothership" && a.hp > 0);
      const rows: BoardRow[] = [{ id: myId.current, name, color, hull: s.ship.hull, score: s.score, kills: s.pvpKills, me: true },
        ...[...s.remotes.values()].map(r => ({ id: r.id, name: r.name, color: r.color, hull: r.hull ?? "dart", score: r.score ?? 0, kills: r.kills ?? 0, me: false })),
        ...s.bots.map(b => ({ id: b.id, name: `${b.name} (bot)`, color: b.color, hull: b.hull, score: b.score, kills: b.kills, me: false }))]; // negative ids: never the bounty
      rows.sort((a, b) => b.score - a.score);
      // Racing the bots: say when the lead changes hands between you and a bot.
      const lead = rows[0], was = leader.current; leader.current = lead.id;
      if (s.bots.length && was != null && was !== lead.id && lead.score > 0) {
        if (lead.me) toast("You took the lead back", "good");
        else if (lead.id < 0 && was === myId.current) toast(`${lead.name} took the lead`, "bad");
      }
      s.bountyId = bountyHolder(rows.filter(r => r.id >= 0 || r.me));
      // Daily challenge progress, counted from when you arrived in today's universe.
      let daily: Hud["daily"] = null;
      if (s.universe.room === today.room) {
        if (!dailyBase.current || dailyBase.current.room !== s.universe.room) dailyBase.current = { room: s.universe.room, commits: s.commits, kills: s.kills };
        const doneToday = dailyClaimed.current || store.get(`daily:${today.day}`, false);
        const got = today.goal.kind === "commits" ? s.commits - dailyBase.current.commits : s.kills - dailyBase.current.kills;
        if (!doneToday && got >= today.goal.n) { dailyClaimed.current = true; store.set(`daily:${today.day}`, true); s.score += DAILY_REWARD; earn({ type: "daily" }); sfx.wave(); toast(`Daily challenge complete! +${DAILY_REWARD}`, "good"); }
        daily = { done: Math.min(today.goal.n, got), n: today.goal.n, text: today.goal.text, complete: doneToday || got >= today.goal.n };
      }
      else dailyBase.current = null;
      // Low-hull warning: an alarm as the hull drops under 30%, then a soft beep every 2.5 s until repaired.
      const pct = s.ship.hp / maxHp(s) * 100, low = s.ship.dead <= 0 && pct < 30, now = performance.now();
      if (low && !lowHull.current.on) { lowHull.current = { on: true, at: now }; sfx.low(); }
      else if (low && now - lowHull.current.at > 2500) { lowHull.current.at = now; sfx.lowPulse(); }
      else if (!low) lowHull.current.on = false;
      setHud({ dash: s.ship.dashCool, combo: s.combo, comboLeft: Math.max(0, s.comboUntil - s.t),
        board: rows, holding: s.holding, bounty: s.bountyId, storm: s.stormPhase, meteors: s.meteors.length, daily, boss: boss ? { hp: boss.hp, max: boss.max, phase: boss.windup?.phase ?? bossPhase(boss), charging: !!boss.windup } : null, offer: s.offer, owed: [...s.owed], perks: { ...s.perks }, score: s.score, hp: s.ship.hp / maxHp(s) * 100, charge: s.charge, wave: s.wave, aliens: s.aliens.length, kills: s.kills, dead: s.ship.dead > 0, near: s.near, grabbing: !!s.grab, comet: s.nearComet, gate: { a: Math.atan2(s.portal.z - s.ship.z, s.portal.x - s.ship.x), d: Math.hypot(s.portal.x - s.ship.x, s.portal.z - s.ship.z) } });
      drawRadar(radar.current, s, paletteRef.current);
    }, 100);
    return () => clearInterval(id);
  }, [phase, learn, name, color, earn, toast, today]);

  /* ---- keyboard + mouse (one held-key set feeds the sim input) ---- */
  const held = useRef(new Set<string>());
  const syncInput = useCallback(() => {
    const c = ctl.current, keys = held.current; if (!c || touch) return;
    const b = keysRef.current, k = (a: string, alt: string) => keys.has(a) || keys.has(alt);
    c.input.move = { x: (k(b.right, "arrowright") ? 1 : 0) - (k(b.left, "arrowleft") ? 1 : 0), z: (k(b.down, "arrowdown") ? 1 : 0) - (k(b.up, "arrowup") ? 1 : 0) };
    c.input.relative = true;
    c.input.boost = keys.has(b.boost);
    c.input.grab = k(b.grab, "mouse2");
    c.input.fire = k(b.fire, "mouse0");
  }, [touch]);
  useEffect(() => {
    if (phase !== "play") return;
    const keys = held.current;
    const down = (e: KeyboardEvent) => {
      ensureAudio();
      if (e.target instanceof HTMLInputElement || jumpOpen) return;
      if (e.key.toLowerCase() === "g" && !e.repeat && !actionFor(keysRef.current, "g") && !ctl.current?.resting && !ctl.current?.jumping) {
        setMapOpen(v => !v); return;
      }
      if (mapOpen) return;
      const k = e.key.toLowerCase(), b = keysRef.current, act = actionFor(b, k);
      if (act === "dash" && ctl.current) {
        e.preventDefault();
        if (!e.repeat) ctl.current.input.dash = true;
        return;
      }
      if (act === "nova" && ctl.current) ctl.current.input.nova = true;
      if (act === "ping" && !e.repeat) { ping(); return; }
      if (act === "fullscreen" && !e.repeat && canFullscreen) { void toggleFullscreen(); return; }
      if (act === "music" && !e.repeat) { setMusic(v => !v); return; }
      if (act === "dock" && !e.repeat) { if (ctl.current?.docked) undock(); else if (ctl.current?.sim.near) dockAt(ctl.current.sim.near); return; }
      if (k === "escape" && ctl.current?.docked) { undock(); return; }
      if (ctl.current?.docked && (["up", "down", "left", "right"].includes(act ?? "") || k.startsWith("arrow"))) undock(); // flying off undocks
      if (act === "controls" && !e.repeat) setSheet(v => !v);
      if (act === "board") { e.preventDefault(); if (!e.repeat) setBoard(v => !v); return; }
      if (/^[1-6]$/.test(k) && !e.repeat) { sendEmote(Number(k) - 1); return; }
      if (/^[7-9]$/.test(k) && !e.repeat) { pickPerk(Number(k) - 7); return; }
      if (act === "fire" || act === "dock" || k.startsWith("arrow") || k === " ") e.preventDefault();
      keys.add(k); syncInput();
    };
    const up = (e: KeyboardEvent) => { keys.delete(e.key.toLowerCase()); syncInput(); };
    const blur = () => { keys.clear(); syncInput(); };
    if (jumpOpen || mapOpen) blur();
    addEventListener("keydown", down); addEventListener("keyup", up); addEventListener("blur", blur);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); removeEventListener("blur", blur); };
  }, [phase, jumpOpen, mapOpen, syncInput]);
  const mouseButton = (button: number, on: boolean) => { if (on) held.current.add("mouse" + button); else held.current.delete("mouse" + button); syncInput(); };

  /* ---- multiplayer extras ---- */
  function sendEmote(i: number) {
    const sim = ctl.current?.sim, e = EMOTES[i]; if (!sim || !e) return;
    sim.emote = e; sim.emoteUntil = performance.now() + 3500;
    net.current?.send({ t: "emote", e: i });
  }

  /* ---- music: generated in the browser, only while flying, respects Sound off ---- */
  useEffect(() => {
    if (phase !== "play" || !music || muted || !ac || !master) return;
    if (ac.state === "suspended") void ac.resume();
    return startMusic(ac, master);
  }, [phase, music, muted]);
  useEffect(() => { store.set("music", music); }, [music]);

  /* ---- gamepad (standard mapping) ---- */
  useEffect(() => {
    if (phase !== "play" || !("getGamepads" in navigator)) return;
    let raf = 0, prev: PadState | null = null, inUse = false;
    const onConnect = (e: GamepadEvent) => toast(`${e.gamepad.id.split("(")[0].trim() || "Gamepad"} connected: left stick flies, right stick aims, RT fires`, "good");
    addEventListener("gamepadconnected", onConnect);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const pad = [...navigator.getGamepads()].find(p => p && p.mapping === "standard") ?? [...navigator.getGamepads()].find(Boolean);
      const c = ctl.current; if (!pad || !c) return;
      const st = readPad(pad);
      if (st.active) inUse = true;
      if (!inUse) return;
      const s = c.sim.ship, edge = (k: "dash" | "nova" | "ping" | "dock" | "board") => st[k] && !prev?.[k];
      c.input.move = st.move; c.input.relative = false; c.input.boost = st.boost; c.input.fire = st.fire; c.input.grab = st.grab;
      if (st.aim) { c.pointer.mouse = false; c.input.autoAim = false; c.input.aim = { x: s.x + st.aim.x * 30, z: s.z + st.aim.z * 30 }; }
      else { c.input.aim = null; c.input.autoAim = true; } // centred right stick: aim assist picks targets
      if (edge("dash")) c.input.dash = true;
      if (edge("nova")) c.input.nova = true;
      if (edge("ping")) ping();
      if (edge("dock")) { if (c.docked) undock(); else if (c.sim.near) dockAt(c.sim.near); }
      if (edge("board")) setBoard(v => !v);
      if (!st.active && prev?.active) { c.input.fire = c.input.grab = c.input.boost = false; c.input.move = { x: 0, z: 0 }; }
      prev = st;
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); removeEventListener("gamepadconnected", onConnect); };
  }, [phase, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- docking: read a repository and jump along its contributors ---- */
  const dockAbort = useRef<AbortController | null>(null);
  function dockAt(planet: Planet) {
    const c = ctl.current; if (!c) return;
    dockAbort.current?.abort(); const abort = dockAbort.current = new AbortController();
    const s = c.sim.ship;
    setSheet(false); setSettings(false); // one panel on the right at a time
    earn({ type: "dock", repo: planet.repo.id });
    c.docked = planet; c.dockT = c.dockSpin = 0; c.dockFrom = { x: s.x, z: s.z, a: s.a }; sfx.grab();
    setDock({ planet, readme: null, contributors: null, error: "" });
    Promise.allSettled([fetchReadme(planet.repo, abort.signal), fetchContributors(planet.repo, abort.signal)]).then(([readme, people]) => {
      if (abort.signal.aborted) return;
      setDock(d => d && d.planet === planet ? {
        ...d, readme: readme.status === "fulfilled" ? readmeExcerpt(readme.value) : "",
        contributors: people.status === "fulfilled" ? people.value.filter(p => p.login && !p.login.endsWith("[bot]")).slice(0, 8) : [],
        error: readme.status === "rejected" ? errorMessage(readme.reason) : people.status === "rejected" ? errorMessage(people.reason) : "",
      } : d);
    });
  }
  function undock() {
    dockAbort.current?.abort();
    const c = ctl.current, p = c?.docked;
    if (c && p) { // push off, nose out
      const s = c.sim.ship, a = Math.atan2(s.z - p.z, s.x - p.x);
      Object.assign(s, { vx: Math.cos(a) * 24, vz: Math.sin(a) * 24, a });
      c.docked = null;
    }
    setDock(null);
  }

  /* ---- bot pilots: company while nobody else is here, gone as soon as someone joins ---- */
  const botsSeen = useRef(false), leader = useRef<number | null>(null);
  const learning = lessons.length < LESSONS.length; // first flight: no rivals until it is done or skipped
  useEffect(() => {
    const c = ctl.current; if (phase !== "play" || !c) return;
    const asPeers = () => c.sim.bots.map(b => ({ id: b.id, name: b.name, color: b.color, hull: b.hull, bot: true }));
    if (peers.length || learning) {
      if (c.sim.bots.length) { clearBots(c.sim); if (peers.length) toast("Bots left: a real pilot is here"); }
      setBots([]); return;
    }
    setBots(asPeers()); // in step with this universe's sim (empty right after a hyperjump)
    if (c.sim.bots.length) return;
    const t = setTimeout(() => {
      if (ctl.current !== c || c.sim.remotes.size) return;
      spawnBots(c.sim, 2); setBots(asPeers());
      if (!botsSeen.current) { botsSeen.current = true; toast("Two rival bots are racing you for commits until other pilots arrive"); }
    }, 4000);
    return () => clearTimeout(t);
  }, [phase, peers.length, universe, toast, learning]);

  /* ---- perks ---- */
  function pickPerk(i: number) {
    const sim = ctl.current?.sim, id = sim?.offer?.[i];
    if (!sim || !id || !choosePerk(sim, id)) return;
    tone(990, .1, "triangle", .045); toast(`${PERKS[id].name} ${sim.perks[id]}/${PERKS[id].max}`, "good");
  }

  /* ---- pings ---- */
  const lastPing = useRef(-9);
  function ping() {
    const c = ctl.current; if (!c || c.sim.t - lastPing.current < PING.cooldown) return;
    lastPing.current = c.sim.t;
    const s = c.sim.ship, at = c.input.aim ?? { x: s.x + Math.cos(s.a) * 24, z: s.z + Math.sin(s.a) * 24 };
    addPing(c.sim, at.x, at.z, { owner: myId.current, name, color }); sfx.ping();
    net.current?.send({ t: "ping", x: at.x, z: at.z });
  }

  /* ---- full screen ---- */
  type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
  type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  const root = document.documentElement as FsEl, doc = document as FsDoc;
  const canFullscreen = !!(root.requestFullscreen || root.webkitRequestFullscreen);
  const [fullscreen, setFullscreen] = useState(() => !!(doc.fullscreenElement ?? doc.webkitFullscreenElement));
  useEffect(() => {
    const sync = () => setFullscreen(!!(doc.fullscreenElement ?? doc.webkitFullscreenElement));
    document.addEventListener("fullscreenchange", sync); document.addEventListener("webkitfullscreenchange", sync);
    return () => { document.removeEventListener("fullscreenchange", sync); document.removeEventListener("webkitfullscreenchange", sync); };
  }, [doc]);
  async function toggleFullscreen(on = !fullscreen) {
    try {
      if (on) await (root.requestFullscreen?.({ navigationUI: "hide" }) ?? root.webkitRequestFullscreen?.());
      else await (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
    } catch { /* refused (no user gesture, or not allowed): stay windowed */ }
  }
  // iPhone Safari has no full-screen API for pages; a home-screen install opens full screen instead.
  const iosBrowser = /iPhone|iPod/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone;

  /* ---- end of run: a summary card with an invite link, before leaving ---- */
  const runStart = useRef(0);
  const [run, setRun] = useState<RunSummary | null>(null);
  function openRunCard() {
    const c = ctl.current, u = universe; if (!c || !u) { onExit(); return; }
    const s = c.sim, key = `best:${u.room}`, best = store.get(key, 0), newBest = s.score > best && s.score > 0;
    if (newBest) store.set(key, s.score);
    c.resting = true; undock(); setSheet(false); setSettings(false);
    setRun({ xp: careerRef.current.xp - initialXP.current, squad, bestCombo: s.bestCombo, room: u.room, where: u.title, score: s.score, best: Math.max(best, s.score), newBest, wave: s.bestWave, kills: s.kills, commits: s.commits,
      wins: s.pvpKills, downs: s.deaths, cause: topCause(s), seconds: Math.round((performance.now() - runStart.current) / 1000) });
  }
  function keepFlying() { const c = ctl.current; if (c) c.resting = false; setRun(null); }

  /* ---- universes ---- */
  async function launch(destination: string) {
    if (busy || level(career.xp) < hullLevel(hull)) return;
    ensureAudio();
    const callsign = name.replace(/[^\w .-]/g, "").trim().slice(0, 18) || "Pilot";
    setName(callsign); store.set("name", callsign); store.set("color", color); store.set("hull", hull);
    if (touch && canFullscreen && !fullscreen) void toggleFullscreen(true);
    setBusy(true); setLobbyError("");
    try {
      const u = await (preload.current?.target === destination ? preload.current.data : loadUniverse(destination));
      const c = makeControl(u);
      c.sim.ship.inv = 2.5;
      runStart.current = performance.now();
      history.replaceState(null, "", invitePath(u.room, squad));
      adoptControl(c); setUniverse(u); setPhase("play");
    } catch (e) {
      const fallback = destination === target && target !== "trending";
      if (fallback) { setTarget("trending"); history.replaceState(null, "", invitePath("trending", squad)); }
      setLobbyError(errorMessage(e) + (fallback ? " Switched to the trending hub." : ""));
    }
    finally { setBusy(false); }
  }
  async function jump(target: string) {
    const t = target.trim(); if (!t) return;
    const room = t.toLowerCase() === "trending" ? "trending" : t;
    undock(); setJumpOpen(false); setWarping(true); sfx.warp();
    jumpAbort.current?.abort(); const abort = jumpAbort.current = new AbortController();
    const c = ctl.current!;
    // One warp tween at a time: starting a new one stops the old. (A failed load used to start the
    // wind-down while the wind-up still ran; the wind-up finished last and left the view stretched.)
    const ramp = (to: number, ms: number, target: Control = c) => new Promise<void>(res => {
      const id = ++warpTween.current, from = target.warp, start = performance.now();
      const f = (now: number) => {
        if (id !== warpTween.current) return res();
        const k = Math.min(1, (now - start) / ms); target.warp = from + (to - from) * (to > from ? k * k : k * (2 - k));
        if (k < 1) requestAnimationFrame(f); else res();
      };
      requestAnimationFrame(f);
    });
    c.jumping = true; c.input.fire = c.input.grab = c.input.boost = false;
    const started = performance.now();
    try {
      // Into the tunnel quickly, ride it for HYPERJUMP_MS (longer only if the universe is slow to load), then land.
      const [u] = await Promise.all([loadUniverse(room, abort.signal), ramp(1, 450)]);
      const left = HYPERJUMP_MS - (performance.now() - started);
      if (left > 0) await new Promise(r => setTimeout(r, left));
      if (abort.signal.aborted) return;
      const next = makeControl(u, c.sim); next.warp = 1; next.zoom = c.zoom;
      const ship = next.sim.ship; Object.assign(ship, { vx: Math.cos(ship.a) * 60, vz: Math.sin(ship.a) * 60 }); // glide out of the tunnel
      setRoute(null); setMapOpen(false); adoptControl(next); setPeers([]); setLog([]); setUniverse(u);
      const recent = [u.room, ...store.get<string[]>("recent", []).filter(r => r !== u.room)].slice(0, 6);
      store.set("recent", recent);
      history.replaceState(null, "", invitePath(u.room, squad)); // the address bar is always a working invite
      void ramp(0, 850, next);
      toast(`Arrived in ${u.title}`, "good");
    } catch (e) {
      if (abort.signal.aborted) return;
      c.jumping = false; leavePortal(c.sim); toast(errorMessage(e), "bad");
      await ramp(0, 400);
    } finally { setWarping(false); }
  }
  function closeJump() { setJumpOpen(false); if (ctl.current) leavePortal(ctl.current.sim); }

  // Leaderboards: fetched each time the lobby shows, once the relay is up.
  useEffect(() => {
    if (phase !== "lobby" || status !== "online") return;
    const abort = new AbortController();
    fetch(boardUrl(today.room), { signal: abort.signal }).then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setLeaders({ all: d.all ?? [], daily: d.daily ?? [] }); }).catch(() => {});
    return () => abort.abort();
  }, [phase, status, today.room]);
  const panels = <>
    {settings && <SettingsPanel touch={touch} quality={qualitySetting} resolved={quality} onQuality={setQualitySetting} palette={paletteId} onPalette={setPaletteId} keys={keys} onKeys={setKeys} onControls={() => { setSettings(false); setSheet(true); }} onClose={() => setSettings(false)} />}
    {sheet && <KeySheet touch={touch} keys={keys} music={music} onMusic={() => setMusic(v => !v)} onClose={() => setSheet(false)} onReplay={() => { saveLessons([]); setSheet(false); }} />}
    {sheet && phase === "lobby" && iosBrowser && <p className="hangar-ios">For full screen, use Share → Add to Home Screen, then open Orbit there.</p>}
  </>;
  const lobby = phase === "lobby" && <Hangar career={career} saved={saved} squad={squad} changeSquad={code => {
    setSquad(code); history.replaceState(null, "", invitePath(target === "trending" ? target : "u:" + target, code));
  }} name={name} hull={hull} color={color} target={target}
    setName={setName} setHull={setHull} setColor={setColor}
    select={next => { setTarget(next); setLobbyError(""); history.replaceState(null, "", invitePath(next === "trending" ? next : "u:" + next, squad)); }}
    launch={launch} busy={busy} error={lobbyError} status={status} rooms={rooms}
    today={today} complete={store.get(`daily:${today.day}`, false)} leaders={leaders}
    settings={() => setSettings(true)} controls={() => setSheet(true)} />;

  const c = control;
  const models = useMemo(() => bots.length ? [...peers, ...bots] : peers, [peers, bots]);
  const squadSize = squad && c ? peers.filter(p => squadmate(c.sim, p.id)).length + 1 : 0;
  const waypoint = c?.sim.planets.find(p => p.repo.id === route);
  const bearing = waypoint && c ? Math.atan2(waypoint.z - c.sim.ship.z, waypoint.x - c.sim.ship.x) : 0;
  const near = hud?.near;
  const killerName = hud?.dead && c?.sim.killedBy != null ? c.sim.remotes.get(c.sim.killedBy)?.name ?? c.sim.bots.find(b => b.id === c.sim.killedBy)?.name : undefined;
  const nearOwner = near ? ownerOf(near.repo) : "";
  const showOwnerJump = near && nearOwner.toLowerCase() !== (universe?.owner ?? "").toLowerCase();
  const occupied = rooms.filter(r => r.room !== universe?.room);
  const recent = store.get<string[]>("recent", []).filter(r => r !== universe?.room && !occupied.some(o => o.room === r));

  return <div className={`orbit-game ${phase} ${flash ? "flash-" + flash : ""} ${warping ? "warping" : ""}`} style={paletteVars}>
    {c && <div className="orbit-canvas" onContextMenu={e => e.preventDefault()}
      onPointerMove={e => { if (e.pointerType === "mouse") { c.pointer.x = e.nativeEvent.offsetX; c.pointer.y = e.nativeEvent.offsetY; c.pointer.mouse = true; } }}
      onPointerDown={e => { if (e.pointerType === "mouse") { ensureAudio(); mouseButton(e.button, true); } }}
      onPointerUp={e => { if (e.pointerType === "mouse") mouseButton(e.button, false); }}
      onPointerLeave={() => { held.current.delete("mouse0"); held.current.delete("mouse2"); syncInput(); }}
      onWheel={e => { c.zoom = Math.max(.55, Math.min(1.9, c.zoom * (1 + Math.sign(e.deltaY) * .08))); }}>
      <Canvas key={`${universe?.room}:${quality}`} camera={{ fov: 50, near: .5, far: 5000, position: [0, 70, 70] }} gl={{ antialias: QUALITY[quality].antialias }} dpr={QUALITY[quality].dpr}>
        <GameScene ctl={c} peers={models} color={color} hull={hull} palette={palette} quality={quality} />
      </Canvas>
    </div>}
    {phase === "lobby" && (settings || sheet)
      ? <HangarDialog title={settings ? "Settings" : "Controls"} sheet close={() => { setSheet(false); setSettings(false); }}>{panels}</HangarDialog>
      : panels}
    {phase === "lobby" ? lobby : <>

    {mapOpen && c && <HangarDialog title="Galaxy map" close={() => setMapOpen(false)}>
      <GalaxyMap sim={c.sim} career={career} route={route} setRoute={id => { setRoute(id); setMapOpen(false); }} />
    </HangarDialog>}
    <header className="orbit-top">
      <div className="orbit-where">
        <span className="orbit-eyebrow">WAVE {hud?.wave || 1} · LV {level(career.xp)}</span>
        <strong>{universe?.title}</strong>
        <span className="orbit-sub">{universe?.subtitle}</span>
        {squad && <span className="orbit-squad">{c?.sim.squad ? `Squad · ${squadSize} pilot${squadSize === 1 ? "" : "s"}` : "Squad pending"}</span>}
        <span className={`orbit-net ${status}`}>{status === "online" ? `${peers.length + 1} pilot${peers.length ? "s" : ""} here` : status === "waking" ? "Waking multiplayer server (up to a minute)…" : status === "connecting" ? "Connecting…" : "Solo: multiplayer server offline"}{bots.length ? ` · ${bots.length} bots` : ""}</span>
      </div>
      {/* In the bar itself, so pop-ups only ever use the gap between the card and the buttons. */}
      <div className={`orbit-toasts ${hud?.boss ? "below-boss" : ""}`} aria-live="polite">{toasts.map(t => <div key={t.id} className={`orbit-toast ${t.kind}`}>{t.text}</div>)}</div>
      <div className="orbit-actions">
        {canFullscreen && <button className="orbit-ghost" onClick={() => void toggleFullscreen()} aria-pressed={fullscreen} title="Full screen (F)">{fullscreen ? "⤡ Exit full screen" : "⛶ Full screen"}</button>}
        <button className="orbit-ghost" onClick={() => { const m = !muted; setMuted(m); store.set("muted", m); }} aria-pressed={!muted}>{muted ? "Sound off" : "Sound on"}</button>
        <button className="orbit-ghost" onClick={() => setMapOpen(true)}>Map{!touch && !actionFor(keys, "g") && " · G"}</button>
        {(touch || squad) && <button className="orbit-ghost" onClick={() => setBoard(v => !v)} aria-pressed={board}>Pilots</button>}
        <button className="orbit-ghost" onClick={() => setSettings(v => !v)} aria-pressed={settings}>Settings</button>
        <button className="orbit-ghost" onClick={openRunCard}>Leave</button>
      </div>
    </header>

    {hud?.offer && !hud.dead && <section className="orbit-perks" aria-label="Pick an upgrade">
      <div className="orbit-perks-head"><span className="orbit-eyebrow">WAVE {hud.owed[0] ?? hud.wave} CLEARED · PICK ONE</span>{hud.owed.length > 1 && <em key={hud.owed.length} title="More cleared waves have an upgrade waiting">{hud.owed.length - 1} MORE</em>}</div>
      {hud.offer.map((id, i) => <button type="button" key={id} onClick={() => pickPerk(i)}>
        {!touch && <kbd>{7 + i}</kbd>}
        <span><strong>{PERKS[id].name}</strong><small>{PERKS[id].blurb}</small></span>
        <i aria-label={`Level ${hud.perks[id] + 1} of ${PERKS[id].max}`}>{Array.from({ length: PERKS[id].max }, (_, l) => <b key={l} className={l < hud.perks[id] ? "have" : l === hud.perks[id] ? "next" : ""} />)}</i>
      </button>)}
    </section>}

    {hud && c && <section className="orbit-hud" aria-label="Ship status">
      <div className="orbit-readout">
        <div className="orbit-score" key={hud.score}>{hud.score.toLocaleString()}</div>
        {!touch && <div className={`orbit-dash ${hud.dash ? "" : "ready"}`}>
          <span>{keyLabel(keys.dash)} · DASH {hud.dash > 0 && `${hud.dash.toFixed(1)}s`}</span>
          <i style={{ width: (1 - hud.dash / dashCooldown(c.sim)) * 100 + "%" }} />
        </div>}
      </div>
      {hud.combo >= 2 && <div className="orbit-combo" aria-label={`${hud.combo} kill combo`}>
        <strong>{hud.combo} KILL COMBO</strong> +{Math.min(COMBO.cap, (hud.combo - 1) * COMBO.step)}
        <i style={{ width: hud.comboLeft / COMBO.window * 100 + "%" }} />
      </div>}
      <div className={`orbit-bar hull ${hud.hp < 30 ? "low" : ""}`} aria-label={`Hull ${Math.round(hud.hp)} percent`}>
        <span>HULL</span><b>{Math.max(0, Math.round(hud.hp))}%</b>
        <div><i className="lag" style={{ width: `${hud.hp}%` }} /><i style={{ width: `${hud.hp}%` }} /></div>
      </div>
      <div className={`orbit-bar nova ${hud.charge >= 100 ? "ready" : ""}`} aria-label={`Supernova charge ${Math.round(hud.charge)} percent`}>
        <span>{hud.charge >= 100 ? `NOVA READY${touch ? "" : ` · ${keyLabel(keys.nova)}`}` : "NOVA"}</span><b>{Math.round(hud.charge)}%</b>
        <div><i style={{ width: `${hud.charge}%` }} /></div>
      </div>
      <div className="orbit-meta">{hud.aliens} alien{hud.aliens === 1 ? "" : "s"} · {hud.kills} down</div>
      {(Object.keys(PERKS) as PerkId[]).some(k => hud.perks[k]) && <div className="orbit-meta">{(Object.keys(PERKS) as PerkId[]).filter(k => hud.perks[k]).map(k => `${PERKS[k].name} ${hud.perks[k]}`).join(" · ")}</div>}
      {hud.grabbing && <div className="orbit-meta beam">Gravity beam locked. Release to fling.</div>}
    </section>}

    <canvas ref={radar} className="orbit-radar" width={160} height={160} aria-hidden="true" />

    {hud && (hud.holding || hud.bounty != null || hud.storm !== "calm" || hud.daily) && <div className="orbit-status" role="status">
      {hud.storm === "warning" && <span className="warn">Meteor storm incoming</span>}
      {hud.storm === "active" && <span className="warn">Meteor storm · {hud.meteors} in flight</span>}
      {hud.holding === "holding" && <span className="good">Holding the gate · +15/s</span>}
      {hud.holding === "contested" && <span className="warn">Gate contested</span>}
      {hud.bounty != null && <span>{hud.bounty === myId.current ? "You carry the bounty" : `Bounty: ${hud.board.find(r => r.id === hud.bounty)?.name ?? "a pilot"}`}</span>}
      {hud.daily && <span className={hud.daily.complete ? "good" : ""}>{hud.daily.text}: {hud.daily.done}/{hud.daily.n}{hud.daily.complete ? " ✓" : ""}</span>}
    </div>}
    {hud?.boss && <div className="orbit-boss" role="status" aria-label={`Mothership ${Math.round(hud.boss.hp / hud.boss.max * 100)} percent`}>
      <span>MOTHERSHIP · P{hud.boss.phase} · {PATTERNS[hud.boss.phase].name.toUpperCase()}{hud.boss.charging && " !"}</span><div><i style={{ width: `${hud.boss.hp / hud.boss.max * 100}%` }} /></div>
    </div>}

    {log.length > 0 && <details className="orbit-log">
      <summary className="orbit-eyebrow">COMMIT LOG · {log.length}</summary>
      {log.map(({ planet, commit }) => <a key={planet.repo.full_name + commit.sha} href={commitUrl(planet.repo, commit.sha)} target="_blank" rel="noreferrer">
        <b>{planet.repo.name}</b> <code>{commit.sha.slice(0, 7)}</code> {clip(firstLine(commit.commit.message), 54)}
      </a>)}
    </details>}

    {hud?.comet && !jumpOpen && <section className="orbit-card comet" aria-label={`${CREATOR.name}'s comet`}>
      <div className="orbit-card-head"><strong>{CREATOR.name}'s comet</strong><span>@{CREATOR.login}</span></div>
      <p>Made by {CREATOR.name}. This comet crosses every universe on a new random path every two minutes. Fly through it for a bonus.</p>
      <div className="orbit-card-actions">
        <a className="orbit-primary small" href={CREATOR.url} target="_blank" rel="noreferrer">Visit @{CREATOR.login} on GitHub</a>
      </div>
    </section>}
    {dock && !jumpOpen && !sheet && !settings && <aside className="orbit-dock" aria-label={`Docked at ${dock.planet.repo.full_name}`}>
      <div className="orbit-tut-head"><span className="orbit-eyebrow">DOCKED · {dock.planet.repo.language ?? "MIXED"}</span><button type="button" className="orbit-link" onClick={undock}>Undock{touch ? "" : " · Esc"}</button></div>
      <strong>{dock.planet.repo.full_name}</strong>
      <span className="mission-next">{mission(career, dock.planet)}</span>
      <div className="orbit-facts"><span>★ {compact(dock.planet.repo.stargazers_count)}</span><span>forks {compact(dock.planet.repo.forks_count)}</span>{dock.planet.commits && <span>{dock.planet.commits.length} recent commits</span>}</div>
      {dock.planet.repo.description && <p className="orbit-dock-desc">{dock.planet.repo.description}</p>}
      <p className="orbit-dock-readme">{dock.readme === null ? "Reading the README…" : dock.readme || "No README excerpt to show."}</p>
      <span className="orbit-label-text">Top contributors · jump into their universe</span>
      {dock.contributors === null ? <p className="orbit-dock-readme">Loading contributors…</p>
        : dock.contributors.length === 0 ? <p className="orbit-dock-readme">{dock.error || "No contributors listed."}</p>
        : <div className="orbit-crew">{dock.contributors.map(p => <button type="button" key={p.login} disabled={warping} onClick={() => void jump(p.login)} title={`${p.contributions.toLocaleString()} contributions`}>
            <img src={`${p.avatar_url}${p.avatar_url.includes("?") ? "&" : "?"}s=64`} alt="" width={28} height={28} loading="lazy" /><span>{p.login}</span><i>→</i>
          </button>)}</div>}
      <div className="orbit-card-actions"><a className="orbit-ghost" href={repoUrl(dock.planet.repo)} target="_blank" rel="noreferrer">Open on GitHub</a></div>
    </aside>}
    {near && !dock && !hud?.comet && !jumpOpen && <section className="orbit-card" aria-label="Nearby planet">
      <div className="orbit-card-head"><strong>{near.repo.name}</strong><span>{near.repo.language ?? "Mixed"}</span></div>
      <span className="mission-next">{mission(career, near)}</span>
      {near.repo.description && <p>{clip(near.repo.description, 150)}</p>}
      <div className="orbit-facts"><span>{near.trait.label}</span>{near.rocks.length > 0 && <span>{near.rocks.filter(r => r.alive).length}/{near.rocks.length} issue rocks</span>}{near.star && <span>{near.star.cool > 0 ? `★ shield in ${Math.ceil(near.star.cool)}s` : "★ shield ready"}</span>}{near.fresh && <span>Active</span>}</div>
      <div className="orbit-facts"><span>★ {compact(near.repo.stargazers_count)}</span><span>forks {compact(near.repo.forks_count)}</span>
        <span>{near.commits === null ? "scanning commits…" : `${near.sats.filter(s => !s.done).length}/${near.commits.length} commits left`}</span></div>
      <div className="orbit-card-actions">
        <button className="orbit-primary small" onClick={() => dockAt(near)}>Dock{touch ? "" : " · Enter"}</button>
        <a className="orbit-ghost" href={repoUrl(near.repo)} target="_blank" rel="noreferrer">Open on GitHub</a>
        {showOwnerJump && <button className="orbit-primary small" disabled={warping} onClick={() => void jump(nearOwner)}>Hyperjump to {nearOwner}</button>}
      </div>
    </section>}

    {waypoint && c && !jumpOpen && !dock && near !== waypoint && <div className="orbit-gate-arrow waypoint"
      style={{ left: `${50 + Math.cos(bearing) * 30}%`, top: `${50 + Math.sin(bearing) * 28}%` }}>
      <i style={{ transform: `rotate(${bearing}rad)` }}>➤</i>
      <span>{waypoint.repo.name} · {Math.round(Math.hypot(waypoint.x - c.sim.ship.x, waypoint.z - c.sim.ship.z))}</span>
    </div>}
    {!waypoint && hud && hud.gate.d > 55 && !jumpOpen && <div className="orbit-gate-arrow" aria-hidden="true"
      style={{ left: `${50 + Math.cos(hud.gate.a) * 42}%`, top: `${50 + Math.sin(hud.gate.a) * 38}%` }}>
      <i style={{ transform: `rotate(${hud.gate.a}rad)` }}>➤</i><span>HYPERJUMP · {Math.round(hud.gate.d)}</span>
    </div>}
    {banner && <div key={banner.id} className={`orbit-banner ${banner.boss ? "boss" : ""}`} aria-hidden="true">
      <span>{banner.boss ? "Boss wave" : "Incoming"}</span><strong>WAVE {banner.n}</strong><i /><span>{banner.boss ? "A mothership is coming" : "Alien ships inbound"}{banner.bug ? " · with a bug" : ""}</span>
    </div>}
    {run && <RunCard run={run} onKeep={keepFlying} onLeave={onExit} toast={toast} />}
    {hud?.dead && <div className="orbit-dead">{killerName ? <>Shot down by {killerName}<small>Watching them until you respawn…</small></> : "Ship destroyed. Rebuilding near the sun…"}</div>}

    {jumpOpen && <div className="orbit-modal" role="dialog" aria-modal="true" aria-labelledby="jump-title">
      <form className="orbit-modal-card" onSubmit={e => { e.preventDefault(); void jump(jumpTarget); }}>
        <span className="orbit-eyebrow">HYPERJUMP PORTAL</span>
        <h2 id="jump-title">Whose universe next?</h2>
        <label htmlFor="jump-input">GitHub username or organization</label>
        <div className="orbit-jump-row">
          <span aria-hidden="true">@</span>
          <input id="jump-input" autoFocus value={jumpTarget} onChange={e => setJumpTarget(e.target.value)} placeholder="torvalds" maxLength={100} autoComplete="off" />
          <button className="orbit-primary small" type="submit" disabled={!jumpTarget.trim()}>Jump</button>
        </div>
        {occupied.length > 0 && <><span className="orbit-label-text">Where other pilots are</span>
          <div className="orbit-chips">{occupied.map(r => <button type="button" key={r.room} onClick={() => void jump(r.room === "trending" ? "trending" : r.room.slice(2))}>{roomLabel(r.room)} · {r.count}</button>)}</div></>}
        <span className="orbit-label-text">Quick jumps</span>
        <div className="orbit-chips">
          {universe?.room !== "trending" && <button type="button" onClick={() => void jump("trending")}>Trending hub</button>}
          {recent.map(r => <button type="button" key={r} onClick={() => void jump(r === "trending" ? "trending" : r.slice(2))}>{roomLabel(r)}</button>)}
          {["torvalds", "vercel", "facebook", "sindresorhus"].filter(h => `u:${h}` !== universe?.room && !recent.includes(`u:${h}`) && !occupied.some(o => o.room === `u:${h}`)).map(h => <button type="button" key={h} onClick={() => void jump(h)}>{h}</button>)}
        </div>
        <button type="button" className="orbit-ghost" onClick={closeJump}>Stay here</button>
      </form>
    </div>}

    {warping && <div className="orbit-warp" aria-hidden="true" />}

    {touch && c && <TouchControls onDash={() => { c.input.dash = true; }} dash={hud?.dash ?? 0} ctl={c} onPing={ping} toast={toast} />}

    {board && hud && <aside className="orbit-board" aria-label="Pilots in this universe">
      <div className="orbit-tut-head"><span className="orbit-eyebrow">PILOTS · {hud.board.length}</span><button type="button" className="orbit-link" onClick={() => setBoard(false)}>Close</button></div>
      {squad && universe && <SquadInvite code={squad} room={universe.room} />}
      <table>
        <thead><tr><th>Pilot</th><th>Ship</th><th>Score</th><th title="Dogfight wins">Wins</th></tr></thead>
        <tbody>{hud.board.map(r => <tr key={r.id} className={r.me ? "me" : ""}>
          <td><i style={{ background: r.color }} />{r.name}{r.me ? " (you)" : c && squadmate(c.sim, r.id) ? " · squad" : ""}{hud.bounty === r.id ? " · bounty" : ""}</td><td>{HULLS[r.hull].name}</td><td>{r.score.toLocaleString()}</td><td>{r.kills}</td>
        </tr>)}</tbody>
      </table>
      {hud.board.length === 1 && <p>Nobody else is here yet. Share this page, or check the hyperjump gate for busier universes.</p>}
      <div className="orbit-emotes" role="group" aria-label="Emotes">{EMOTES.map((e, i) => <button type="button" key={e} onClick={() => sendEmote(i)} title={`Key ${i + 1}`}>{e}</button>)}</div>
    </aside>}
    {!sheet && <Tutorial done={lessons} touch={touch} keys={keys} onSkip={() => saveLessons(LESSONS.map(l => l.id))} />}
    </>}
  </div>;
}

type OrientationCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

function TouchControls({ ctl, onPing, toast, dash, onDash }: { onDash: () => void; dash: number; ctl: Control; onPing: () => void; toast: (t: string, k?: Toast["kind"]) => void }) {
  const knob = useRef<HTMLSpanElement>(null), origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const [tilt, setTilt] = useState(() => store.get("tilt", false));
  const rest = useRef<Tilt | null>(null);
  const move = (x: number, y: number) => {
    const o = origin.current; if (!o) return;
    let dx = x - o.x, dy = y - o.y; const l = Math.hypot(dx, dy), max = 46;
    if (l > max) { dx *= max / l; dy *= max / l; }
    ctl.input.move = { x: dx / max, z: dy / max };
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const end = () => { origin.current = null; ctl.input.move = { x: 0, z: 0 }; if (knob.current) knob.current.style.transform = ""; };
  const hold = (key: "fire" | "grab" | "boost") => ({
    onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); ctl.input[key] = true; },
    onPointerUp: () => { ctl.input[key] = false; }, onPointerCancel: () => { ctl.input[key] = false; },
  });

  // Tilt-to-steer. The stick still works and wins while you are touching it.
  useEffect(() => {
    if (!tilt) return;
    rest.current = null; // recalibrate to however the phone is held right now
    const angle = () => screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0);
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      const t = screenTilt(e.beta, e.gamma, angle());
      if (!rest.current) rest.current = t;
      if (!origin.current) ctl.input.move = tiltToMove(t, rest.current);
    };
    const recalibrate = () => { rest.current = null; };
    addEventListener("deviceorientation", onTilt); addEventListener("orientationchange", recalibrate);
    screen.orientation?.addEventListener?.("change", recalibrate);
    return () => {
      removeEventListener("deviceorientation", onTilt); removeEventListener("orientationchange", recalibrate);
      screen.orientation?.removeEventListener?.("change", recalibrate);
      if (!origin.current) ctl.input.move = { x: 0, z: 0 };
    };
  }, [tilt, ctl]);
  useEffect(() => { store.set("tilt", tilt); }, [tilt]);

  async function toggleTilt() {
    if (tilt) { setTilt(false); return; }
    const DOE = window.DeviceOrientationEvent as OrientationCtor | undefined;
    if (!DOE) { toast("This device has no motion sensor. Use the stick.", "bad"); return; }
    try {
      // iPhone and iPad ask for permission, and only from a tap.
      if (DOE.requestPermission && (await DOE.requestPermission()) !== "granted") { toast("Motion access was declined. Use the stick, or allow it in Safari settings.", "bad"); return; }
    } catch { toast("Motion access isn't available here. Use the stick.", "bad"); return; }
    setTilt(true); toast("Tilt to steer: hold the phone the way you like and tilt from there. Tap TILT again to stop.", "good");
  }

  return <>
    <div className={`orbit-stick ${tilt ? "dim" : ""}`} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); origin.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: e.pointerId }; move(e.clientX, e.clientY); }}
      onPointerMove={e => move(e.clientX, e.clientY)} onPointerUp={end} onPointerCancel={end} aria-label="Movement stick">
      <span ref={knob} />
    </div>
    <button className={`orbit-tilt ${tilt ? "on" : ""}`} onClick={() => void toggleTilt()} aria-pressed={tilt}>{tilt ? "TILT ON" : "TILT"}</button>
    <div className="orbit-buttons">
      <button className="ping" onPointerDown={onPing}>PING</button>
      <button className="nova" onPointerDown={() => { ctl.input.nova = true; }}>NOVA</button>
      <button className="boost" {...hold("boost")}>BOOST</button>
      <button className="grab" {...hold("grab")}>GRAB</button>
      <button className="dash" aria-label="Dash" disabled={dash > 0} onPointerDown={onDash}>
        {dash > 0 ? `${dash.toFixed(1)}s` : "DASH"}
      </button>
      <button className="fire" {...hold("fire")}>FIRE</button>
    </div>
  </>;
}

function drawRadar(cv: HTMLCanvasElement | null, sim: Sim, pal: Palette) {
  const g = cv?.getContext("2d"); if (!cv || !g) return;
  const W = cv.width, R = W / 2, range = 170, k = R / range, s = sim.ship;
  g.clearRect(0, 0, W, W);
  g.fillStyle = "rgba(6,10,28,.72)"; g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(116,226,255,.25)"; g.lineWidth = 1;
  // Long ticks mark the four cardinal directions.
  g.save(); g.translate(R, R);
  for (let i = 0; i < 48; i++) {
    g.fillStyle = i % 12 === 0 ? "#c1f5ff" : "rgba(159,232,255,.5)";
    g.fillRect(-.75, 3 - R, 1.5, i % 12 === 0 ? 8 : 3);
    g.rotate(Math.PI / 24);
  }
  g.restore();
  for (const r of [.33, .66, 1]) { g.beginPath(); g.arc(R, R, (R - 2) * r, 0, Math.PI * 2); g.stroke(); }
  const dot = (x: number, z: number, color: string, size: number) => {
    const dx = (x - s.x) * k, dz = (z - s.z) * k; if (Math.hypot(dx, dz) > R - 3) return;
    g.fillStyle = color; g.beginPath(); g.arc(R + dx, R + dz, size, 0, Math.PI * 2); g.fill();
  };
  dot(0, 0, "#ffcf6e", 5);
  dot(sim.comet.x, sim.comet.z, "#e8fbff", 3.5);
  for (const m of sim.meteors) dot(m.x, m.z, "#ff9a3c", 1.6);
  // Pings: a ring on the radar (pinned to its edge when out of range) so they are findable.
  for (const p of sim.pings) {
    const dx = (p.x - s.x) * k, dz = (p.z - s.z) * k, l = Math.hypot(dx, dz), m = Math.min(1, (R - 7) / (l || 1));
    g.strokeStyle = p.color; g.lineWidth = 2; g.beginPath(); g.arc(R + dx * m, R + dz * m, 4.5, 0, Math.PI * 2); g.stroke();
  }
  for (const p of sim.planets) dot(p.x, p.z, p.glow, Math.max(2, p.R * k * 1.4));
  // Gate: drawn on the rim when out of range so it always shows the way.
  { const gate = sim.portal, dx = (gate.x - s.x) * k, dz = (gate.z - s.z) * k, l = Math.hypot(dx, dz), m = Math.min(1, (R - 6) / (l || 1));
    g.fillStyle = "#b18cff"; g.beginPath(); g.arc(R + dx * m, R + dz * m, l * m < R - 7 ? 5 : 4, 0, Math.PI * 2); g.fill(); }
  for (const a of sim.aliens) dot(a.x, a.z, pal[a.kind], a.kind === "mothership" ? 6 : a.kind === "swarmer" ? 1.5 : 2.2);
  for (const r of sim.remotes.values()) dot(r.x, r.z, squadmate(sim, r.id) ? pal.good : r.color, squadmate(sim, r.id) ? 4 : 3);
  for (const b of sim.bots) dot(b.x, b.z, b.color, 2);
  g.save(); g.translate(R, R); g.rotate(s.a); g.fillStyle = "#ffffff"; g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, -4); g.lineTo(-4, 4); g.fill(); g.restore();
}

interface RunSummary { xp: number; squad: string; bestCombo: number; room: string; where: string; score: number; best: number; newBest: boolean; wave: number; kills: number; commits: number; wins: number; downs: number; cause: Cause | null; seconds: number }
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** End of run: what you did, and a link to bring a friend into the same universe. */
function RunCard({ run, onKeep, onLeave, toast }: { run: RunSummary; onKeep: () => void; onLeave: () => void; toast: (t: string, k?: Toast["kind"]) => void }) {
  const url = `${location.origin}${invitePath(run.room, run.squad)}`;
  const text = `I reached wave ${run.wave} and scored ${run.score.toLocaleString()} in ${run.where} on CodeVerse Orbit. Fly with me:`;
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onKeep(); } };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onKeep]);
  async function copy() {
    const done = () => { setCopied(true); setTimeout(() => setCopied(false), 2000); };
    try { await navigator.clipboard.writeText(url); done(); }
    catch {
      // No clipboard access (an embedded browser, an http page): select the link and try the older copy command.
      field.current?.select();
      if (document.execCommand?.("copy")) done(); else toast("Select the link and copy it", "bad");
    }
  }
  const share = typeof navigator.share === "function"
    ? () => navigator.share({ title: "CodeVerse Orbit", text, url }).catch(() => { /* closed the share sheet */ }) : null;
  const stats: [string, string][] = [
    ["Best wave", String(run.wave || "–")], ["Aliens down", run.kills.toLocaleString()], ["Commits", String(run.commits)],
    ["XP earned", "+" + run.xp], ["Best combo", String(run.bestCombo)], ["Dogfight wins", String(run.wins)], ["Times downed", String(run.downs)], ["Flown", clock(run.seconds)],
  ];
  return <div className="orbit-modal orbit-run" role="dialog" aria-modal="true" aria-labelledby="orbit-run-title">
    <div className="orbit-modal-card">
      <span className="orbit-eyebrow">RUN COMPLETE · {run.where.toUpperCase()}</span>
      <h2 id="orbit-run-title" className="orbit-run-score">{run.score.toLocaleString()}{run.newBest && <em>New best</em>}</h2>
      {!run.newBest && run.best > 0 && <p className="orbit-run-best">Your best here: {run.best.toLocaleString()}</p>}
      <dl className="orbit-run-stats">{stats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="orbit-run-cause">{run.cause ? <>Most often downed by <b>{run.cause}</b></> : run.seconds > 30 ? "Never shot down. Clean run." : "Short flight. Come back for more."}</p>
      <label className="orbit-label-text" htmlFor="orbit-run-link">Invite a friend to this universe</label>
      <div className="orbit-jump-row">
        <input id="orbit-run-link" ref={field} readOnly value={url} onFocus={e => e.currentTarget.select()} />
        <button type="button" className="orbit-primary small" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
      </div>
      <div className="orbit-card-actions">
        {share && <button type="button" className="orbit-ghost" onClick={share}>Share…</button>}
        <button type="button" className="orbit-ghost" onClick={onKeep} autoFocus>Keep flying</button>
        <button type="button" className="orbit-ghost orbit-run-leave" onClick={onLeave}>Leave</button>
      </div>
    </div>
  </div>;
}
