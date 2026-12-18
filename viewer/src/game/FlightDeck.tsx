import { useRef, useState } from "react";
import { badges, level, LEVEL_XP, mission, UNLOCKS, visited, type Career } from "./career";
import { createSquad, invitePath } from "./invite";
import { squadmate, type Sim } from "./sim";
import "./flightDeck.css";

export function PilotRecord({ career, saved }: { career: Career; saved: boolean }) {
  const rank = level(career.xp);
  return <section className="record">
    <div className="record-level"><strong>Level {rank}</strong><span>{career.xp.toLocaleString()} XP</span></div>
    <progress value={career.xp % LEVEL_XP} max={LEVEL_XP} aria-label="Level progress" />
    <p>{LEVEL_XP - career.xp % LEVEL_XP} XP to level {rank + 1} · {saved ? "Saved on this device" : "Storage unavailable · this session only"}</p>
    <div className="record-stats">
      <span><b>{Object.keys(career.worlds).length}</b> Worlds</span>
      <span><b>{career.kills}</b> Aliens</span>
      <span><b>{career.waves}</b> Waves</span>
      <span><b>{career.victories}</b> Squad hunts</span>
    </div>
    <h3>Hangar unlocks</h3>
    <div className="record-unlocks">{UNLOCKS.map(u => <div key={u.name} className={rank >= u.level ? "earned" : ""}>
      <small>{rank >= u.level ? "✓" : "Lv " + u.level}</small>{u.name}</div>)}</div>
    <h3>Achievements</h3>
    {badges(career).map(b => <div className={b.done ? "badge earned" : "badge"} key={b.name}>
      <b>{b.done ? "✓ " : ""}{b.name}</b><span>{b.goal}</span>
    </div>)}
  </section>;
}

export function SquadInvite({ room, code, change }: { room: string; code: string; change?: (code: string) => void }) {
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const url = location.origin + invitePath(room, code);
  return <section className="squad-invite">
    <p>Fly together in a public universe. Squad pilots can’t damage each other. Other pilots can still attack.</p>
    <strong>Squad hunt · +100 XP</strong>
    <p>Finish a mothership with at least two squad pilots alive. Every surviving squadmate earns XP.</p>
    {code ? <>
      <label htmlFor="squad-url">Invite to {room === "trending" ? "Trending hub" : room.slice(2)} · {code}</label>
      <div><input id="squad-url" ref={input} readOnly value={url} onFocus={e => e.target.select()} />
        <button onClick={async () => {
          try { await navigator.clipboard.writeText(url); setCopied(true); }
          catch { input.current?.focus(); input.current?.select(); }
        }}>{copied ? "Copied" : "Copy link"}</button></div>
      {change && <button onClick={() => { change(""); setCopied(false); }}>Leave squad</button>}
    </> : change && <button className="deck-primary" onClick={() => change(createSquad())}>Create squad</button>}
  </section>;
}

interface MapProps {
  sim: Sim; career: Career; route: number | null; setRoute: (id: number | null) => void;
}
export function GalaxyMap({ sim, career, route, setRoute }: MapProps) {
  const [selected, setSelected] = useState(route ?? sim.near?.repo.id ?? sim.planets[0]?.repo.id);
  const [filter, setFilter] = useState("");
  const [zoom, setZoom] = useState(1);
  const planet = sim.planets.find(p => p.repo.id === selected);
  const range = sim.edge / zoom;
  const cx = zoom > 1 ? planet?.x ?? 0 : 0, cz = zoom > 1 ? planet?.z ?? 0 : 0;
  const x = (n: number) => 180 + (n - cx) * 165 / range;
  const y = (n: number) => 180 + (n - cz) * 165 / range;
  const filtered = sim.planets.filter(p => [p.repo.full_name, p.repo.language].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="galaxy">
    <div className="galaxy-chart">
      <svg viewBox="0 0 360 360" aria-label="Orbital map">
        {sim.planets.map(p => <circle key={p.i} cx={x(0)} cy={y(0)} r={p.orbit * 165 / range} fill="none" stroke="#abcfff29" strokeWidth=".7" />)}
        <circle cx={x(0)} cy={y(0)} r="6" fill="#ffd06e" />
        {planet && <line x1={x(sim.ship.x)} y1={y(sim.ship.z)} x2={x(planet.x)} y2={y(planet.z)} stroke="#8deaff" strokeDasharray="4 4" />}
        {sim.planets.map(p => <g key={p.i} transform={`translate(${x(p.x)} ${y(p.z)})`} onClick={() => setSelected(p.repo.id)} className="map-planet">
          <title>{p.repo.full_name}</title>
          <circle r="11" fill="transparent"/>
          <circle r={Math.min(7, p.R * .65 + 1.8)} fill={p.glow}/>
          {selected === p.repo.id && <circle r="10" fill="none" stroke="#fff" strokeWidth="1.5" />}
        </g>)}
        <circle cx={x(sim.portal.x)} cy={y(sim.portal.z)} r="6" fill="none" stroke="#bc80ff" strokeWidth="2.5"/>
        {Array.from(sim.remotes.values()).filter(r => squadmate(sim, r.id)).map(r =>
          <circle key={r.id} cx={x(r.x)} cy={y(r.z)} r="4" fill="#7dffb4" />)}
        <path d="M7 0 -5 -5 -3 0 -5 5Z" fill="white" transform={`translate(${x(sim.ship.x)} ${y(sim.ship.z)}) rotate(${sim.ship.a * 180 / Math.PI})`} />
      </svg>
      <button className="map-zoom" onClick={() => setZoom(zoom === 1 ? 2 : 1)}>{zoom === 1 ? "Zoom in" : "Full view"}</button>
      <small>▸ You　<span>◯ Gate</span>　<b>● Squad</b></small>
    </div>
    <div className="map-browser">
      <input type="search" placeholder="Find a repo or language" aria-label="Find a repo or language" value={filter} onChange={e => setFilter(e.target.value)} />
      <div className="map-list">
        {filtered.map(p => <button key={p.i} aria-pressed={selected === p.repo.id} onClick={() => setSelected(p.repo.id)}>
          <i style={{ background: p.glow }} /><span>{p.repo.name}</span>
          <small>{visited(career, p.repo.id, "dock") ? "✓ " : ""}{p.repo.language || "Mixed"}</small>
        </button>)}
        {!filtered.length && <p>No matching planets</p>}
      </div>
    </div>
    {planet && <div className="map-detail">
      <div><strong>{planet.repo.full_name}</strong>
        <p>{planet.repo.language || "Mixed"} · {planet.trait.label} · {Math.round(Math.hypot(planet.x - sim.ship.x, planet.z - sim.ship.z))} units</p>
        <b>{mission(career, planet)}</b></div>
      <button className="deck-primary" onClick={() => setRoute(route === selected ? null : planet.repo.id)}>
        {route === selected ? "Clear route" : "Set route"}</button>
    </div>}
    <small>Flight continues while the map is open. Dock before browsing for protection.</small>
  </section>;
}
