import { badges, level, LEVEL_XP, UNLOCKS, type Career } from "./career";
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
