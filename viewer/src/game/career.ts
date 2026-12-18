import type { HullId, Planet } from "./sim.ts";

export const LEVEL_XP = 150;
export const UNLOCKS = [
  { level: 2, name: "Pearl paint", color: "#fff5dd" },
  { level: 3, name: "Kestrel interceptor", hull: "kestrel" },
  { level: 4, name: "Solar paint", color: "#ff525e" },
  { level: 5, name: "Echo cruiser", hull: "echo" },
] as const;
export const level = (xp: number) => 1 + Math.floor(xp / LEVEL_XP);
export function hullLevel(hull: HullId) {
  return UNLOCKS.find(u => "hull" in u && u.hull === hull)?.level ?? 1;
}
export const XP = { discover: 15, dock: 25, commit: 30, issue: 30, kill: 5, wave: 25, boss: 80, squad: 100, daily: 100 };
const flags = { discover: 1, dock: 2, commit: 4, issue: 8 };
type Visit = keyof typeof flags;
export type Activity = { type: Visit; repo: number } | { type: Exclude<keyof typeof XP, Visit> };
export interface Career {
  xp: number;
  worlds: Record<number, number>;
  kills: number;
  waves: number;
  bosses: number;
  victories: number;
}
export function readCareer(data: unknown): Career {
  const saved = (data && typeof data === "object" ? data : {}) as Partial<Career>;
  const count = (n?: number) => n && Number.isSafeInteger(n) && n > 0 ? n : 0;
  const worlds: Career["worlds"] = {};
  for (const [k, v] of Object.entries(saved.worlds ?? {})) {
    // Trending uses negative hashes when GitHub omits the repository ID.
    if (/^-?[1-9]\d*$/.test(k) && Number.isSafeInteger(Number(k)) && count(v) && v <= 15) worlds[Number(k)] = v;
  }
  return { xp: count(saved.xp), worlds, kills: count(saved.kills), waves: count(saved.waves), bosses: count(saved.bosses), victories: count(saved.victories) };
}
export function visited(c: Career, id: number, goal: Visit) {
  return !!(c.worlds[id] & flags[goal]);
}
export function advance(c: Career, activity: Activity): Career {
  const { type } = activity;
  const next = { ...c, xp: c.xp + XP[type] };
  if ("repo" in activity) {
    if (visited(c, activity.repo, activity.type)) return c;
    next.worlds = { ...c.worlds, [activity.repo]: (c.worlds[activity.repo] ?? 0) | flags[activity.type] };
  } else if (type === "kill" || type === "boss") {
    next.kills++;
    if (type === "boss") next.bosses++;
  } else if (type === "wave") next.waves++;
  else if (type === "squad") next.victories++;
  return next;
}
export function mission(c: Career, p: Planet) {
  const id = p.repo.id;
  if (!visited(c, id, "discover")) return "Approach · +15 XP";
  if (!visited(c, id, "dock")) return "Dock · +25 XP";
  if (p.rocks.some(r => r.alive) && !visited(c, id, "issue")) return "Clear an issue rock · +30 XP";
  if (!visited(c, id, "commit") && (p.commits === null || p.sats.some(s => !s.done))) return "Collect a commit · +30 XP";
  return "Survey complete";
}
export function badges(c: Career) {
  const worlds = Object.values(c.worlds);
  return [
    { name: "First contact", goal: "Dock at a repository", done: worlds.some(v => v & flags.dock) },
    { name: "Cartographer", goal: "Discover 10 planets", done: worlds.filter(v => v & flags.discover).length >= 10 },
    { name: "Maintainer", goal: "Clear issues on 3 planets", done: worlds.filter(v => v & flags.issue).length >= 3 },
    { name: "Ace", goal: "Destroy 50 aliens", done: c.kills >= 50 },
    { name: "Giant slayer", goal: "Destroy a mothership", done: c.bosses >= 1 },
    { name: "Wingmates", goal: "Complete a squad hunt", done: c.victories >= 1 },
  ];
}
