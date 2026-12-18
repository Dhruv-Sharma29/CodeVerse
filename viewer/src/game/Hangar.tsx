import { useEffect, useRef, useState, type ReactNode } from "react";
import { normalizeHandle } from "../github/api";
import { PAINTS } from "./airframe";
import { ShipPreview } from "./GameScene";
import { HULLS, type HullId } from "./sim";
import type { Leader, NetStatus } from "./net";
import type { dailyChallenge } from "./events";
import { hullLevel, level, UNLOCKS, type Career } from "./career";
import { PilotRecord, SquadInvite } from "./FlightDeck";
import "./hangar.css";

const ships = Object.keys(HULLS) as HullId[];
const icons = {
  squad: "M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20v-1a7 5 0 0 1 14 0v1m0-16a4 4 0 0 1 0 8m2 3q4 1 4 5",
  trophy: "M7 3h10v7a5 5 0 0 1-10 0z M7 5H3v2q0 5 5 5m9-7h4v2q0 5-5 5m-4 3v5m-4 1h8",
  settings: "M4 6h6m4 0h6M4 12h11m4 0h1M4 18h2m4 0h10M10 4v4m5 2v4M7 16v4",
  pilot: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2",
  edit: "m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4",
  planet: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM6 7C-6 15 5 20 19 12c5-3 4-6-1-6",
  left: "m15 5-7 7 7 7", right: "m9 5 7 7-7 7", down: "m5 9 7 7 7-7",
  launch: "M3 12h17m-7-7 7 7-7 7", external: "M5 19 19 5M5 5h14v14",
  target: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 1v5m0 12v5M1 12h5m12 0h5M11 12h2",
  keys: "M2 5h20v14H2zM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8",
  close: "m5 5 14 14M5 19 19 5",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

function Wordmark() {
  return <h1 aria-label="Orbit"><svg viewBox="0 0 408 80" fill="currentColor" aria-hidden="true">
    <g transform="translate(13 2) skewX(-10)" fillRule="evenodd">
      <path d="M28 0h34Q90 0 90 27v22q0 27-28 27H28Q0 76 0 49V27Q0 0 28 0Zm3 17q-10 0-10 11v20q0 11 10 11h28q10 0 10-11V28q0-11-10-11Z"/>
      <path d="M100 0h61q25 0 25 24 0 19-16 23l21 29h-25l-19-26h-26v26h-21Zm21 17v17h35q9 0 9-9t-9-8Z"/>
      <path d="M198 0h62q22 0 22 20 0 12-11 17 14 3 14 18 0 21-24 21h-63Zm21 16v14h34q8 0 8-7t-8-7Zm0 29v15h36q9 0 9-8 0-7-9-7Z"/>
      <path d="M295 0h21v76h-21ZM326 0h68v18h-24v58h-21V18h-23Z"/>
    </g>
  </svg></h1>;
}

export function HangarDialog({ title, close, children, sheet }: { title: string; close: () => void; children: ReactNode; sheet?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={sheet ? "hangar-sheet" : "hangar-dialog"} aria-label={title} onCancel={close}>
    {!sheet && <header><h2>{title}</h2><button aria-label="Close" onClick={close}><Icon name="close" /></button></header>}
    {children}
  </dialog>;
}

interface HangarProps {
  name: string; color: string; hull: HullId; target: string;
  setName: (name: string) => void; setColor: (color: string) => void; setHull: (id: HullId) => void;
  select: (target: string) => void; launch: (target: string) => void;
  busy: boolean; error: string; status: NetStatus; rooms: { room: string; count: number }[];
  today: ReturnType<typeof dailyChallenge>; complete: boolean;
  leaders: { all: Leader[]; daily: Leader[] } | null;
  career: Career; saved: boolean; squad: string; changeSquad: (code: string) => void;
  settings: () => void; controls: () => void;
}

export function Hangar({ name, color, hull, target, setName, setColor, setHull, select, launch, busy, error,
  status, rooms, today, complete, leaders, settings, controls, career, saved, squad, changeSquad }: HangarProps) {
  const [panel, setPanel] = useState<"Leaderboard" | "Destination" | "Pilot record" | "Squad" | null>(null);
  const [handle, setHandle] = useState("");
  const [invalid, setInvalid] = useState("");
  const pilots = rooms.reduce((n, r) => n + r.count, 0);
  const ship = HULLS[hull];
  const rank = level(career.xp), locked = hullLevel(hull) > rank;
  const paints = Object.entries(PAINTS);
  for (const u of UNLOCKS) if ("color" in u && rank >= u.level) paints.push([u.name, u.color]);
  const cycle = (by: number) => setHull(ships[(ships.indexOf(hull) + ships.length + by) % ships.length]);
  const choose = (next: string) => { select(next); setPanel(null); setInvalid(""); setHandle(""); };
  const list = (rows: Leader[]) => rows.length
    ? <ol>{rows.slice(0, 5).map(r => <li key={r.name} className={r.name === name ? "me" : ""}><span>{r.name}</span><b>{r.score.toLocaleString()}</b></li>)}</ol>
    : <p>No scores yet</p>;
  // Dart fires four bolts per three volleys, Wasp one per pulse, Titan all three guns.
  const bolts = hull === "dart" ? 4 / 3 : hull === "wasp" ? 1 : ship.guns;
  const stats = { Speed: ship.max / 58, Armour: ship.hp / 160, Firepower: bolts * ship.dmg / ship.fire / 20 };
  return <main className="orbit-lobby">
    <div className="hangar-layout">
      <header className="hangar-nav">
        <div className="hangar-brand">
          <svg width="40" height="36" viewBox="0 0 44 36" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3">
            <circle cx="22" cy="18" r="13" /><ellipse cx="22" cy="18" rx="22" ry="5" transform="rotate(-32 22 18)" stroke="var(--o-cyan)" />
          </svg>CodeVerse
        </div>
        <span className={'hangar-net ' + status} role="status">{status === "online" ? pilots ? `${pilots} pilot${pilots === 1 ? "" : "s"} flying` : "Online"
          : status === "offline" ? "Solo mode" : status === "waking" ? "Waking server" : "Connecting"}</span>
        <button className="hangar-rank" disabled={busy} onClick={() => setPanel("Pilot record")} aria-label="Pilot record" title="Pilot record"><Icon name="pilot" />Lv {rank}</button>
        <button disabled={busy} onClick={() => setPanel("Leaderboard")} aria-label="Leaderboard"><Icon name="trophy" /><span>Leaderboard</span></button>
        <button disabled={busy} onClick={settings} aria-label="Settings"><Icon name="settings" /><span>Settings</span></button>
      </header>

      <section className="hangar-intro">
        <Wordmark />
        <p>Fly through GitHub, together.</p>
      </section>
      <form className="hangar-form" onSubmit={e => { e.preventDefault(); if (!locked) launch(target); }}>
        <fieldset disabled={busy}>
          <label htmlFor="callsign">Callsign</label>
          <div className="hangar-field"><Icon name="pilot" />
            <input id="callsign" value={name} maxLength={18} autoComplete="off" spellCheck={false} placeholder="Pilot" onChange={e => setName(e.target.value)} />
            <label htmlFor="callsign" aria-label="Edit callsign"><Icon name="edit" /></label>
          </div>
          <label htmlFor="destination">Destination</label>
          <button type="button" id="destination" className="hangar-field" onClick={() => setPanel("Destination")}>
            <Icon name="planet" /><span>{target === "trending" ? "Trending hub" : '@' + target}</span><Icon name="down" />
          </button>
          <button type="submit" className="hangar-go" disabled={locked}>{busy ? "Loading…" : locked ? `Unlocks at level ${hullLevel(hull)}` : "Launch"}{!locked && <Icon name="launch" />}</button>
          {error && <p role="alert" className="orbit-error">{error}</p>}
        </fieldset>
      </form>

      <section className="hangar-bay" aria-label="Ship hangar">
        <ShipPreview color={color} hull={hull} />
        <div className="hangar-spec">
          <div className="hangar-cycle">
            <button aria-label="Previous ship" disabled={busy} onClick={() => cycle(-1)}><Icon name="left" /></button>
            <div aria-live="polite"><h2>{ship.name}</h2><p>{ship.blurb}</p></div>
            <button aria-label="Next ship" disabled={busy} onClick={() => cycle(1)}><Icon name="right" /></button>
          </div>
          <dl>{Object.entries(stats).map(([label, fraction]) => <div key={label}>
            <dt>{label}</dt><dd><meter min="0" max="1" value={fraction} aria-label={label} /><i style={{ width: fraction * 100 + "%" }} /></dd>
          </div>)}</dl>
          <div className="hangar-colors" role="group" aria-label="Ship colour">
            {paints.map(([label, c]) => <button key={c} disabled={busy} aria-pressed={color === c} aria-label={label} title={label}
              style={{ "--paint": c } as React.CSSProperties} onClick={() => setColor(c)} />)}
          </div>
        </div>
      </section>

      <footer className="hangar-foot">
        <button className="hangar-daily" disabled={busy || complete || locked} onClick={() => launch(today.login)}>
          <Icon name="target" /><span><b>{complete ? "Daily complete" : "Daily challenge"}</b>{today.goal.text} in {today.login}’s universe</span>
          {!complete && <Icon name="right" />}
        </button>
        <button disabled={busy} onClick={() => setPanel("Squad")} aria-label="Squad"><Icon name="squad" />{squad ? "Squad · " + squad : "Squad"}</button>
        <button disabled={busy} onClick={controls}><Icon name="keys" />Controls</button>
        <a href="/explorer/">Explorer<Icon name="external" /></a>
      </footer>
    </div>

    {panel && <HangarDialog title={panel} close={() => { setPanel(null); setInvalid(""); }}>
      {panel === "Pilot record" ? <PilotRecord career={career} saved={saved} />
      : panel === "Squad" ? <SquadInvite code={squad} change={changeSquad} room={target === "trending" ? target : "u:" + target} />
      : panel === "Leaderboard" ? leaders ? <section className="orbit-leaders">
        <div><h2>All-time best</h2>{list(leaders.all)}</div>
        <div><h2>Today · {today.login}</h2>{list(leaders.daily)}</div>
      </section> : <p>{status === "online" ? "Scores are unavailable right now." : "Connect to multiplayer to see scores."}</p>
      : <div className="hangar-targets">
        <button onClick={() => choose("trending")}><Icon name="planet" />Trending hub</button>
        {rooms.filter(r => r.room.startsWith("u:")).map(r =>
          <button key={r.room} onClick={() => choose(r.room.slice(2))}>@{r.room.slice(2)} · {r.count} flying</button>)}
        <form onSubmit={e => {
          e.preventDefault();
          try { choose(normalizeHandle(handle)); } catch (err) { setInvalid((err as Error).message); }
        }}>
          <label htmlFor="github-target">GitHub username or profile URL</label>
          <div className="hangar-field"><input id="github-target" placeholder="octocat" value={handle} onChange={e => setHandle(e.target.value)} />
            <button type="submit">Select <Icon name="launch" /></button></div>
          {invalid && <p className="orbit-error" role="alert">{invalid}</p>}
        </form>
      </div>}
    </HangarDialog>}
  </main>;
}
