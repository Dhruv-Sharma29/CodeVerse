/* eslint-disable react/set-state-in-effect -- These effects synchronize cancellable GitHub requests, clearing stale repository data before the next response. */
import { useEffect, useMemo, useRef, useState } from "react";
import { RepositorySystem } from "../scene/RepositorySystem";
import { planetStyle } from "./planetStyle";
import { fetchProfile, fetchRepositories, fetchCommits, fetchCommit, fetchContributors, fetchMoons, normalizeHandle, errorMessage, repoUrl, commitUrl, issuesUrl, discussionsUrl } from "./api";
import type { Repository, GitHubProfile, GitCommit, CommitDetail, Contributor, MoonData } from "./api";
import { repositoryMoons } from './moons';
import { profileHandleFromUrl, profilePath } from "./profileRoute";
import { evolutionTimeline, repositoriesAtTimestamp, formatEvolutionDate, initialEvolutionState } from "./evolution";
import "./explorer.css";
import { CommitInspector } from "./CommitInspector";
import { UniverseCard } from "./UniverseCard";

type TrendingRepo = Repository & { monthlyStars?: number };
const compact = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
const date = (value?: string) => value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Unknown date";
const SECTOR_SIZE = 8;

const SPOTLIGHT_CATEGORIES = [
  { id: "trending", label: "Trending", handles: [] },
  { id: "ai", label: "AI & ML", handles: ["karpathy", "huggingface", "meta-llama"] },
  { id: "web", label: "Web", handles: ["shadcn", "gaearon", "antfu"] },
  { id: "systems", label: "Systems", handles: ["torvalds", "mit-pdos", "ziglang"] },
  { id: "games", label: "Games", handles: ["mrdoob", "bevyengine"] },
] as const;

export default function Explorer({ onImport, onDemo }: { onImport: () => void; onDemo: () => void }) {
  const [handle, setHandle] = useState(() => profileHandleFromUrl(location.pathname, location.search) ?? "");
  const [profile, setProfile] = useState<GitHubProfile | null>(null);
  const [repos, setRepos] = useState<TrendingRepo[]>([]);
  const [mode, setMode] = useState<"trending" | "profile">("trending");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [inspecting, setInspecting] = useState<{repo: Repository; commit: CommitDetail} | null>(null);
  const [selected, setSelected] = useState<TrendingRepo | null>(null);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [commitIndex, setCommitIndex] = useState(0);
  const [commitBusy, setCommitBusy] = useState(false);
  const [commitError, setCommitError] = useState("");
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [contributors, setContributors] = useState<Contributor[]>([]);
  const [moonData, setMoonData] = useState<MoonData | null>(null);
  const [moonError, setMoonError] = useState("");
  const [moonBusy, setMoonBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [motion, setMotion] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [updated, setUpdated] = useState("");
  const [evolutionActive, setEvolutionActive] = useState(false);
  const [evolutionTime, setEvolutionTime] = useState(0);
  const [evolutionPlaying, setEvolutionPlaying] = useState(false);
  const [category, setCategory] = useState<string>("trending");
  const attemptedHandle = useRef<string | undefined>(undefined);
  const [viewReset, setViewReset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [detailRetry, setDetailRetry] = useState(0);
  const controller = useRef<AbortController | null>(null);

  const timeline = useMemo(() => evolutionTimeline(repos), [repos]);
  const activeRepos = useMemo(() => {
    if (!evolutionActive || !timeline) return repos;
    return repositoriesAtTimestamp(repos, evolutionTime);
  }, [repos, evolutionActive, timeline, evolutionTime]);

  const filtered = useMemo(() => activeRepos.filter(r => `${r.full_name} ${r.language ?? ""}`.toLowerCase().includes(query.toLowerCase())), [activeRepos, query]);
  const sectorCount = Math.max(1, Math.ceil(filtered.length / SECTOR_SIZE));
  const visible = filtered.slice(sector * SECTOR_SIZE, (sector + 1) * SECTOR_SIZE);
  const commit = commits[commitIndex];
  const moons = useMemo(() => selected ? repositoryMoons(selected, moonData) : [], [selected, moonData]);

  async function openUniverse(input?: string) {
    attemptedHandle.current = input;
    controller.current?.abort();
    const task = new AbortController(); controller.current = task;
    setBusy(true); setError(""); setSelected(null); setPlaying(false); setLoadingMore(false);
    setEvolutionActive(false); setEvolutionPlaying(false); setContributors([]);
    try {
      if (input) {
        const user = await fetchProfile(normalizeHandle(input), task.signal);
        const result = await fetchRepositories(user, 1, task.signal);
        if (task.signal.aborted) return;
        const opening = initialEvolutionState(result.repositories);
        setProfile(user); setRepos(result.repositories); setHasMore(result.hasMore); setMode("profile");
        setEvolutionActive(opening.active); setEvolutionTime(opening.time); setEvolutionPlaying(opening.playing);
        setHandle(user.login); setUpdated("");
        history.replaceState(null, "", profilePath(user.login));
      } else {
        const response = await fetch("/api/trending", { signal: task.signal });
        if (!response.ok) throw new Error("Monthly trending is temporarily unavailable. Retry, or enter a GitHub handle to explore a profile.");
        const data = await response.json() as { repositories: TrendingRepo[]; fetchedAt: string };
        if (!Array.isArray(data.repositories) || !data.repositories.length) throw new Error("The trending feed returned no repositories. Try a GitHub handle instead.");
        if (task.signal.aborted) return;
        setRepos(data.repositories); setUpdated(data.fetchedAt); setProfile(null); setMode("trending"); setHasMore(false);
        history.replaceState(null, "", "/explorer/");
      }
      setQuery(""); setSector(0); setPage(1); setViewReset(v => v + 1);
    } catch (e) { if (!task.signal.aborted) setError(errorMessage(e)); }
    finally { if (!task.signal.aborted) setBusy(false); }
  }
  useEffect(() => {
    void openUniverse(profileHandleFromUrl(location.pathname, location.search));
    return () => controller.current?.abort();
  }, []);

  async function moreRepositories() {
    if (!profile || loadingMore) return;
    const task = controller.current;
    setLoadingMore(true); setError("");
    try {
      const result = await fetchRepositories(profile, page + 1, task?.signal);
      if (task?.signal.aborted) return;
      setRepos(old => [...new Map([...old, ...result.repositories].map(r => [r.id, r])).values()]);
      setPage(p => p + 1); setHasMore(result.hasMore);
    } catch(e) { if (!task?.signal.aborted) setError(errorMessage(e)); }
    finally { if (!task?.signal.aborted) setLoadingMore(false); }
  }

  useEffect(() => {
    setCommits([]); setDetail(null); setCommitError(""); setDetailError(""); setPlaying(false);
    if (!selected) return;
    const task = new AbortController(); setCommitBusy(true);
    fetchCommits(selected, task.signal).then(result => {
      if (task.signal.aborted) return;
      setCommits([...result].reverse()); setCommitIndex(Math.max(0, result.length - 1));
    }).catch(e => { if(!task.signal.aborted) setCommitError(errorMessage(e)); })
      .finally(() => { if(!task.signal.aborted) setCommitBusy(false); });
    return () => task.abort();
  }, [selected, retry]);

  useEffect(() => {
    setContributors([]);
    if (!selected) return;
    const task = new AbortController();
    fetchContributors(selected, task.signal).then(result => {
      if (!task.signal.aborted) setContributors(result || []);
    }).catch(() => { /* contributors error is non-fatal */ });
    return () => task.abort();
  }, [selected]);

  useEffect(() => {
    setMoonData(null); setMoonError("");
    if (!selected) { setMoonBusy(false); return; }
    const task = new AbortController();
    setMoonBusy(true);
    fetchMoons(selected, task.signal).then(value => { if (!task.signal.aborted) setMoonData(value); })
      .catch(() => { if (!task.signal.aborted) setMoonError('Branches and releases are temporarily unavailable.'); })
      .finally(() => { if (!task.signal.aborted) setMoonBusy(false); });
    return () => task.abort();
  }, [selected]);

  useEffect(() => {
    setDetail(null); setDetailError("");
    if (!selected || !commit || playing) return;
    const task = new AbortController();
    const timeout = setTimeout(() => {
      fetchCommit(selected, commit.sha, task.signal).then(value => { if(!task.signal.aborted) setDetail(value); })
        .catch(e => { if(!task.signal.aborted) setDetailError(errorMessage(e)); });
    }, 350);
    return () => { clearTimeout(timeout); task.abort(); };
  }, [selected, commit, playing, detailRetry]);

  useEffect(() => {
    if (!playing || commits.length < 2) return;
    const timer = setInterval(() => setCommitIndex(index => {
      if (index >= commits.length - 1) { setPlaying(false); return index; }
      return index + 1;
    }), 1100);
    return () => clearInterval(timer);
  }, [playing, commits.length]);

  useEffect(() => {
    if (!evolutionPlaying || !timeline) return;
    const step = Math.max(1, (timeline.endMs - timeline.startMs) / 60);
    const timer = setInterval(() => {
      setEvolutionTime(current => {
        const next = current + step;
        if (next >= timeline.endMs) {
          setEvolutionPlaying(false);
          return timeline.endMs;
        }
        return next;
      });
    }, 200);
    return () => clearInterval(timer);
  }, [evolutionPlaying, timeline]);

  const startEvolution = () => {
    if (!timeline) return;
    setSelected(null);
    setEvolutionActive(true);
    setEvolutionTime(timeline.startMs);
    setEvolutionPlaying(true);
  };

  const selectCommit = (index: number) => { setPlaying(false); setCommitIndex(index); };
  const showRepo = (repo: Repository) => {
    setSelected(repo); setPlaying(false); setEvolutionPlaying(false); setRetry(0); setDetailRetry(0);
    if (matchMedia("(max-width: 760px)").matches) window.scrollTo(0, 0);
  };
  return <div className={`explorer ${selected ? "is-focused" : ""}`}>
    <header className="explorer-header">
      <button className="brand" onClick={() => void openUniverse()} aria-label="Codeverse monthly trending">
        <svg width="34" height="34" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="18" cy="18" r="11" />
          <ellipse cx="18" cy="18" rx="18" ry="4.7" transform="rotate(-32 18 18)" />
          <circle cx="29" cy="5" r="2" fill="currentColor" stroke="none" />
        </svg>
        CodeVerse <span className="brand-tag">Explorer</span>
      </button>
      <form className="handle-search" onSubmit={e => {e.preventDefault();if(handle.trim()) void openUniverse(handle);}}>
        <span aria-hidden="true">@</span><input aria-label="GitHub username" placeholder="GitHub username or profile URL" value={handle} onChange={e => setHandle(e.target.value)} maxLength={100} />
        <button type="submit" disabled={busy || !handle.trim()}>Explore <span aria-hidden="true">→</span></button>
      </form>
      <div className="explorer-actions">
        <button className="import-button" onClick={onImport}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6" /></svg>
          Import<span> bundle</span>
        </button>
        <a href="/">Play Orbit <span aria-hidden="true">↗</span></a>
      </div>
    </header>
    <div className="explorer-body">
      <aside className="repository-sidebar">
        <div className="source-summary">
          <h1>{profile ? "Repositories" : "Trending"}</h1>
          {mode === "trending" ? <a href="https://github.com/trending?since=monthly" target="_blank" rel="noreferrer" aria-label="Source: GitHub monthly trending">GitHub ↗</a> : <button className="text-button" onClick={() => void openUniverse()}>← Trending</button>}
        </div>
        {profile && <UniverseCard profile={profile} repositories={repos} onEvolve={timeline ? startEvolution : undefined} />}
        {mode === "trending" && <div className="discovery-tools">
          <span>This month</span>
          <select aria-label="Spotlight category" value={category} onChange={e => setCategory(e.target.value)}>
            {SPOTLIGHT_CATEGORIES.map(cat => <option key={cat.id} value={cat.id}>{cat.id === "trending" ? "Spotlights" : cat.label}</option>)}
          </select>
        </div>}
        {mode === "trending" && category !== "trending" && <div className="spotlight-handles">
          <span className="spotlight-title">Featured profiles</span>
          <div className="spotlight-chips">
            {SPOTLIGHT_CATEGORIES.find(c => c.id === category)?.handles.map(h => (
              <button key={h} type="button" className="spotlight-chip" onClick={() => void openUniverse(h)}>
                @{h} ↗
              </button>
            ))}
          </div>
        </div>}
        <label className="repo-filter">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
          <input type="search" aria-label="Filter repositories" placeholder="Filter by repo or language" value={query} onChange={e => {setQuery(e.target.value);setSector(0);}} />
        </label>
        <div className="repo-columns"><span>Repositories · {filtered.length}</span><span>{mode === "trending" ? "Stars gained" : "Stars"}</span></div>
        <div className="repository-list" key={sector} aria-label="Repositories" aria-busy={busy}>
          {busy ? <div className="list-state"><span className="loader" /> Mapping the universe…</div> : visible.map((repo, i) => <button key={repo.id}
            className={`repository-row ${selected?.id === repo.id ? "selected" : ""}`} onClick={() => showRepo(repo)}>
            <span className="repo-number">{String(sector * SECTOR_SIZE + i + 1).padStart(2,"0")}</span>
            <span className="repo-row-copy"><strong>{repo.name}</strong><span><i style={{background:planetStyle(repo).glow}} />{repo.language ?? "Mixed"} · {repo.full_name.split("/")[0]}</span></span>
            <span className="repo-row-stars"><span aria-hidden="true">★</span> {repo.monthlyStars !== undefined ? `+${compact(repo.monthlyStars)}` : compact(repo.stargazers_count)}</span>
          </button>)}
          {!busy && !visible.length && <p className="list-state">{query ? "No repositories match your search." : "No public repositories in this universe yet."}</p>}
        </div>
        {error && <div className="explorer-error" role="alert">{error}<button onClick={() => void openUniverse(attemptedHandle.current)}>Retry</button></div>}
        <div className="sector-controls"><button aria-label="Previous repository sector" disabled={sector === 0 || busy} onClick={() => setSector(p => p - 1)}>←</button><span>SECTOR {String(sector + 1).padStart(2,"0")} / {String(sectorCount).padStart(2,"0")}</span><button aria-label="Next repository sector" disabled={sector >= sectorCount - 1 || busy} onClick={() => setSector(p => p + 1)}>→</button></div>
        {hasMore && <button className="load-more" disabled={loadingMore || busy} onClick={() => void moreRepositories()}>{loadingMore ? "Loading…" : `Load more repositories (${repos.length} loaded)`}</button>}
      </aside>
      <main className="universe-stage">
        <div className="stage-caption">
          <div className="section-eyebrow">{selected ? "Repository orbit" : `Sector ${String(sector + 1).padStart(2, "0")}  /  ${String(sectorCount).padStart(2, "0")}`}</div>
          <h2>{selected ? selected.name : profile ? `${profile.name ?? profile.login}’s system` : "Repository map"}</h2>
        </div>
        {selected && <button className="back-to-system" onClick={() => {setSelected(null);setPlaying(false);}}>← All planets</button>}
        <div className="system-canvas">
          <RepositorySystem repositories={busy ? [] : visible} selected={selected} commits={commits} contributors={contributors} moons={moons} commitIndex={commitIndex}
            onRepo={showRepo} onCommit={selectCommit} onContributor={contributor => void openUniverse(contributor.login)}
            centerLabel={profile?.login ?? "OPEN SOURCE"} motion={motion} viewReset={viewReset} />
        </div>
        {!selected && evolutionActive && timeline && <div className="evolution-player">
          <button className="play-toggle" aria-label={evolutionPlaying ? "Pause universe evolution" : "Play universe evolution"}
            onClick={() => {
              if (!evolutionPlaying && evolutionTime >= timeline.endMs) setEvolutionTime(timeline.startMs);
              setEvolutionPlaying(p => !p);
            }}>
            {evolutionPlaying ? "Ⅱ" : "▶"}
          </button>
          <div className="evolution-track">
            <div className="evolution-track-header">
              <span>UNIVERSE EVOLUTION</span>
              <strong>{formatEvolutionDate(evolutionTime)}</strong>
              <span>{activeRepos.length} of {repos.length} worlds born</span>
            </div>
            <input className="evolution-slider" aria-label="Universe evolution timeline" type="range"
              min={timeline.startMs} max={timeline.endMs} value={evolutionTime}
              onChange={e => { setEvolutionPlaying(false); setEvolutionTime(Number(e.target.value)); }} />
          </div>
          <button className="evolution-close" onClick={() => { setEvolutionActive(false); setEvolutionPlaying(false); }}>Exit timeline ✕</button>
        </div>}
        {selected && commits.length > 0 && <div className="commit-player">
          <button aria-label={playing ? "Pause commit playback" : "Play recent commits"} onClick={() => {
            if (!playing && commitIndex === commits.length - 1) setCommitIndex(0);
            setPlaying(p => !p);
          }}>{playing ? "Ⅱ" : "▶"}</button>
          <div><span>{commit?.sha.slice(0,7)} <i>·</i> {date(commit?.commit.author?.date)}</span>
            <input aria-label="Recent commit timeline" type="range" min={0} max={Math.max(0,commits.length - 1)} value={commitIndex} onChange={e => selectCommit(Number(e.target.value))} /></div>
          <span>{commitIndex + 1}<small> / {commits.length}</small></span>
        </div>}
        <div className="stage-bottom">
          <span className="map-hint">Drag to orbit <i>·</i> Scroll to zoom <i>·</i> Select a {selected ? "commit" : "planet"}</span>
          <div className="map-controls">
            <button onClick={() => setMotion(m => !m)} aria-label={motion ? "Pause rotation" : "Resume rotation"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={motion ? "M8 5v14M16 5v14" : "M6 4v16l13-8Z"} /></svg>{motion ? "Pause" : "Resume"}
            </button>
            <button onClick={() => setViewReset(v => v + 1)} aria-label="Reset view">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5v6h6M3 11a9 9 0 1 1 2 7" /></svg>Reset
            </button>
            <details className="map-key" onKeyDown={e => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}>
              <summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4ZM3 12l9 4 9-4M3 17l9 4 9-4" /></svg>Map key</summary>
              <div className="cosmic-legend" aria-label="Universe visual legend">
                <span><b className="legend-star">★</b> GitHub stars</span>
                <span><b>●</b> repository planet</span>
                <span><b className="legend-moon">●</b> branch moon</span>
                <span><b className="legend-star">◆</b> release moon</span>
                <span><b className="legend-comet">✧</b> recent commit</span>
                <span><b className="legend-nebula">✦</b> primary-language nebula</span>
                <span><b className="legend-satellite">▣</b> contributor satellite</span>
                <span><b className="legend-black-hole">◉</b> archived black hole</span>
                <span><b className="legend-atmosphere">○</b> activity atmosphere</span>
                <span><b>↕</b> size = stars + forks + recency</span>
                <p>Brighter atmospheres show more recent pushes. Bright ≤30 days, medium 31–90, faint 91–365, minimal over a year, neutral if unknown. Orbit paths are decorative.</p>
              </div>
            </details>
          </div>
        </div>
      </main>
      {selected && <aside className="repository-detail" aria-label="Repository details">
        <div className="section-eyebrow">PLANET DOSSIER<button className="text-button" aria-label="Close repository details" onClick={() => {setSelected(null);setPlaying(false);}}>✕</button></div>
        <div className="detail-language"><span style={{background:planetStyle(selected).glow}} />{selected.language ?? "Mixed languages"}{selected.archived && " · Archived"}{selected.fork && " · Fork"}</div>
        <h2>{selected.name}</h2><p className="detail-owner">{selected.full_name.split("/")[0]}</p>
        <p className="detail-description">{selected.description || "This repository hasn’t added a description yet."}</p>
        <div className="repo-metrics"><div><strong>{compact(selected.stargazers_count)}</strong><span>STARS</span></div><div><strong>{compact(selected.forks_count)}</strong><span>FORKS</span></div>{selected.monthlyStars !== undefined && <div><strong>+{compact(selected.monthlyStars)}</strong><span>THIS MONTH</span></div>}</div>
        <a className="github-link" href={repoUrl(selected)} target="_blank" rel="noreferrer">View repository on GitHub ↗</a>
        <section className="repository-moons" aria-labelledby="repository-moons-title">
          <div className="contributor-heading"><h3 id="repository-moons-title">Moons</h3><span>{moonData ? 'BRANCHES + RELEASES' : 'LOADING'}</span></div>
          {moons.length > 0 && <div className="moon-links">{moons.map(moon => <a key={moon.key} href={moon.url} target="_blank" rel="noreferrer"
            aria-label={`${moon.kind === 'release' ? 'Release' : 'Branch'} ${moon.label}${moon.defaultBranch ? ', default branch' : ''} on GitHub`}>
            <span aria-hidden="true">{moon.kind === 'release' ? '◆' : '●'}</span> {moon.label}{moon.defaultBranch && <small>DEFAULT</small>}
          </a>)}</div>}
          {moonData && <p>{moonData.branchesError ? 'Branches unavailable' : `${moonData.branches.length} branch${moonData.branches.length === 1 ? '' : 'es'} loaded`} · {moonData.releasesError ? 'releases unavailable' : `${moonData.releases.length} release${moonData.releases.length === 1 ? '' : 's'} loaded`} (first page: up to 6 branches and 4 latest releases){moonData.branchesHaveMore || moonData.releasesHaveMore ? '; more are available on GitHub.' : '.'}</p>}
          {moonData?.branchesError && <p role="status">Branches could not be loaded; the known default branch is still shown.</p>}
          {moonData?.releasesError && <p role="status">Releases could not be loaded. Try this repository again later.</p>}
          {!moonData && <p>{moonBusy ? 'Checking for branches and releases…' : moonError || 'The known default branch is shown when available.'}</p>}
        </section>
        {(selected.has_discussions === true || selected.has_issues === true) && <section className="repository-community" aria-labelledby="repository-community-title">
          <div className="contributor-heading"><h3 id="repository-community-title">Repository community</h3><span>ON GITHUB</span></div>
          <p>Questions and conversation stay with the project’s maintainers and moderation.</p>
          <div>
            {selected.has_discussions === true && <a href={discussionsUrl(selected)} target="_blank" rel="noreferrer">Open discussions ↗</a>}
            {selected.has_issues === true && <a href={issuesUrl(selected)} target="_blank" rel="noreferrer">{selected.open_issues_count?.toLocaleString() ?? "Open"} issues ↗</a>}
          </div>
        </section>}
        {contributors.length > 0 && <div className="contributor-section">
          <div className="contributor-heading"><h3>Orbiting Contributors</h3><span>{contributors.length} EXPLORERS</span></div>
          <div className="contributor-grid">
            {contributors.map(c => <button key={c.id} type="button" className="contributor-chip"
              title={`Visit @${c.login}'s universe (${c.contributions} contributions)`}
              onClick={() => void openUniverse(c.login)}>
              <img src={c.avatar_url} alt="" className="contributor-avatar" loading="lazy" />
              <div className="contributor-info"><strong>@{c.login}</strong><span>{c.contributions} commit{c.contributions === 1 ? "" : "s"} ↗</span></div>
            </button>)}
          </div>
        </div>}
        <div className="detail-divider" />
        <div className="commit-heading"><h3>Signals from orbit</h3><span>{commits.length ? `${commits.length} RECENT` : "COMMITS"}</span></div>
        <p className="commit-explanation">{selected.default_branch ? `${selected.default_branch} branch` : "Default branch"} · up to 60 latest commits</p>
        {commitBusy && <p className="list-state"><span className="loader" /> Reading commit history…</p>}
        {commitError && <div className="explorer-error" role="alert">{commitError}<button onClick={() => setRetry(n => n + 1)}>Retry history</button></div>}
        {!commitBusy && !commitError && !commits.length && <p className="list-state">No commits yet. This world is waiting for its first signal.</p>}
        {commit && <div className="active-commit">
          <span className="active-commit-id">◉ {commit.sha.slice(0,7)} <span>{date(commit.commit.author?.date)}</span></span>
          <h4>{commit.commit.message.split("\n")[0]}</h4><p>{commit.commit.author?.name ?? "Unknown author"}</p>
          {playing ? <p className="detail-muted">Pause to inspect this commit’s files.</p> : detailError ? <div className="explorer-error" role="alert">{detailError}<button onClick={() => setDetailRetry(n => n + 1)}>Retry</button></div> : detail ? <>
            <div className="change-count"><span>+{detail.stats.additions.toLocaleString()}</span><span>−{detail.stats.deletions.toLocaleString()}</span><span>{detail.files.length} files{detail.files.length === 100 ? " shown" : ""}</span></div>
            <button className="inspect-code-button" onClick={() => { setPlaying(false); setInspecting({repo:selected,commit:detail}); }}>Read message, code & AI explanation ↗</button>
            <div className="changed-files">{detail.files.slice(0,8).map(file => <div key={file.filename} title={`${file.filename} · ${file.status}`}><span>{file.filename}</span><small>+{file.additions} −{file.deletions}</small></div>)}</div>
            {detail.files.length > 8 && <p className="detail-muted">Showing 8 files. See the complete change on GitHub.</p>}
          </> : <p className="detail-muted">Loading changed files…</p>}
          <a href={commitUrl(selected,commit.sha)} target="_blank" rel="noreferrer">Inspect commit ↗</a>
        </div>}
        <div className="commit-list">{commits.map((c,i) => ({ c,i })).reverse().map(({c,i}) => <button key={c.sha} className={i===commitIndex ? "active" : ""} onClick={() => selectCommit(i)}><span className="commit-node" /><span><strong>{c.commit.message.split("\n")[0]}</strong><small>{c.sha.slice(0,7)} · {c.commit.author?.name ?? "Unknown author"}</small></span></button>)}</div>
      </aside>}
    </div>
    {inspecting && <CommitInspector key={inspecting.commit.sha} repo={inspecting.repo} commit={inspecting.commit} onClose={() => setInspecting(null)} />}
    <footer className="explorer-footer">
      <span><span className="status-dot" /> {mode === "trending" ? "GitHub Trending" : "Public GitHub data"}{updated && ` · Updated ${date(updated)}`}</span>
      <button onClick={onDemo}>Local history viewer ↗</button>
    </footer>
  </div>;
}
