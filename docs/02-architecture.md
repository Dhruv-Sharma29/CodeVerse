# 02 — Architecture

CodeVerse is one Vite application (`viewer/`) with two pages, a small Node server, and a separate
Python analyzer.

```mermaid
flowchart LR
  subgraph Browser
    G["Game page /<br/>src/game/main.tsx"]
    E["Explorer page /explorer/<br/>src/main.tsx"]
  end
  subgraph Node server
    T["/api/trending"]
    P["/api/github proxy"]
    R["/api/play relay (WebSocket)"]
    O["/api/oracle"]
    H["/@handle profile HTML"]
  end
  GH[(GitHub)]
  G -- universes, commits --> P
  G -- trending hub --> T
  G <-- ships, shots, throws --> R
  E --> P & T & O
  H -- explorer template --> E
  P & T --> GH
```

## Pages

| Page | Entry | Purpose |
|---|---|---|
| `/` | `index.html` → `src/game/main.tsx` | The game |
| `/explorer/` | `explorer/index.html` → `src/main.tsx` | Repository map, commit inspector and local history viewer |
| `/@handle` | Server renders `explorer/index.html` with profile metadata | Shareable explorer profile links |

[Vite](../viewer/vite.config.ts) builds the two HTML entry points separately. Both use the
GitHub client, planet shaders and procedural star field. A game invite such as `/?u=torvalds`
selects a destination in the hangar. The profile route `/@torvalds` opens Explorer.

## Game modules (`src/game/`)

| File | Role |
|---|---|
| `sim.ts` | Pure simulation: universe creation, ships, aliens, bullets, planets, gate, supernova. No React, no three.js. Covered by `tests/orbitSim.test.mjs`. |
| `GameScene.tsx` | React Three Fiber scene. Reads the simulation every frame and draws it with instanced meshes, particles and sprites. Also renders the hangar ship preview. |
| `Hangar.tsx` | Ship, paint, callsign, destination, daily challenge and leaderboard controls. |
| `FlightDeck.tsx` | Galaxy map, routes, squad invitations and pilot record. |
| `career.ts` | XP, milestones, badges, mission selection and unlock rules. |
| `airframe.ts` | Shared hull geometry and paint colours for the preview and flight. |
| `xenofauna.ts` | Builds the five alien meshes and shaders. Vertex attributes control limb movement and glowing markings. |
| `StarCloud.tsx` | Generates the seeded background stars and nebula used by both pages. |
| `OrbitGame.tsx` | Coordinates launch, HUD, radar, dialogs, input, sound and networking. |
| `Tutorial.tsx` | First-flight lessons and the controls sheet. |
| `universe.ts` | Builds a universe from trending or a GitHub account. |
| `net.ts` | WebSocket client with reconnection backoff. |
| `game.css`, `hangar.css`, `flightDeck.css` | Flight HUD, launch screen and navigation panels. |

## Repository maps and shared rendering

- [Universe loading](../viewer/src/game/universe.ts) takes up to 18 trending entries or ranks the first page of an account’s repositories after removing forks.
- [Planet styling](../viewer/src/github/planetStyle.ts) maps language to materials and combines stars, forks and push activity to set each planet’s size. [World](../viewer/src/scene/World.tsx) renders the surface, atmosphere and rings.
- [Explorer](../viewer/src/github/Explorer.tsx) manages profile loading, search, eight-planet sectors and the commit inspector. [RepositorySystem](../viewer/src/scene/RepositorySystem.tsx) handles the camera, orbit motion and label placement. Both the overview and Orbit light the planets from the sun.
- [App](../viewer/src/App.tsx) switches between GitHub browsing and local history playback. [Bundle validation](../viewer/src/bundle.ts) runs before the viewer allocates scene buffers.

## Game frame flow

1. A driver component calls `step(sim, input, dt, events)` in `useFrame` with priority −1, before anything renders.
2. Scene components read the mutable simulation and update instance matrices directly, without React state.
3. Events (`shot`, `kill`, `commit`, `gate`, …) go to the UI for sound, toasts, tutorial progress and network messages.
4. The HUD and radar sample the simulation ten times a second into React state.

Keeping the simulation outside React keeps 60 fps updates out of React's render cycle and makes the
rules testable in plain Node.

## Server (`server/`)

| Module | Route | Notes |
|---|---|---|
| `trending.mjs` | `/api/trending` | Parses GitHub's monthly trending page; cached 30 minutes |
| `github.mjs` | `/api/github`, `/api/github/status` | Optional proxy for public GitHub routes with caching and per-client caps |
| `oracle.mjs` | `/api/oracle` | Optional AI commit explanations |
| `profileHtml.mjs` | `/@handle` | Explorer page with per-profile share metadata |
| `og.mjs` | `/api/og` | Share images |
| `multiplayer.mjs` | `/api/play` | WebSocket relay; see [multiplayer protocol](05-multiplayer.md) |
| `start.mjs` | — | Production server: static `dist/` plus everything above |

The same middlewares are mounted in Vite's dev and preview servers (`vite.config.ts`). On Vercel,
`api/*.mjs` functions expose the HTTP routes; the WebSocket relay is not available there.

## Design decisions

| Decision | Why | Trade-off |
|---|---|---|
| Pilot-hosted aliens | All pilots in a room share a wave | The simulation depends on the host’s frame rate and connection |
| Gate position from clock + room seed | Everyone agrees with no server state | Depends on roughly correct clocks |
| One relay process, rooms in memory | Simple, fast, no infrastructure | No horizontal scaling; restart drops rooms |
| Reusing the explorer's planet shaders | Strongest visuals already existed | Game and explorer share `src/scene/` |

## Repository layout

```
├── viewer/                  Web app (Vite + React + React Three Fiber)
│   ├── index.html           The game, served at /
│   ├── explorer/index.html  The explorer, served at /explorer/ and /@handle
│   ├── src/game/            Game: simulation, 3D scene, UI, tutorial, networking
│   ├── src/github/          GitHub client, planet styling, explorer UI
│   ├── src/scene/           Shared shader planets and sun
│   ├── server/              Node server: GitHub proxy, trending, Oracle, multiplayer relay
│   ├── api/                 Vercel serverless functions
│   └── tests/               node:test suites
├── analyzer/                Python package: Git history → JSON bundle
├── docs/                    Documentation and README images
├── game/                    Earlier single-file prototype (snapshot data, no multiplayer)
├── render.yaml              The relay as a Render service
└── .github/workflows/       CI and the relay keep-warm schedule
```
