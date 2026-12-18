# CodeVerse viewer

This directory contains the Orbit game, the GitHub Explorer and the local Git history player. Both browser entry points use React, TypeScript, Vite and React Three Fiber. The Node server provides the HTTP endpoints and multiplayer relay.

[Project home](../README.md) · [Setup and configuration](../docs/01-getting-started.md) · [Architecture](../docs/02-architecture.md)

## Start the app

Use Node.js 22.12 or newer. Run these commands from `viewer/`.

```bash
npm ci
npm run dev
```

| Local URL | What to try |
| --- | --- |
| [Game](http://localhost:5173/) | Launch from the hangar. Open another tab in the same universe to test multiplayer. |
| [Game destination](http://localhost:5173/?u=torvalds) | Start with a GitHub account selected in the hangar. |
| [Explorer](http://localhost:5173/explorer/) | Select a trending repository, inspect commits or open the local history demo. |
| [Profile](http://localhost:5173/@torvalds) | Open a shareable profile map directly. |

Use the port printed by Vite if 5173 is busy. The dev server includes the relay and GitHub endpoints. Public data requires network access. The [demo bundle](public/demo-repo.json) ships with the app.

## Commands

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Node test suites. Relay tests open local sockets. |
| `npm run lint` | Check the source with Oxlint. |
| `npm run build` | Type-check and bundle both pages into `dist/`. |
| `npm run preview` | Preview a completed build with Vite and the local middleware. |
| `npm start` | Serve a completed build and APIs on [127.0.0.1:4173](http://127.0.0.1:4173/). |
| `npm run relay` | Start the standalone multiplayer relay for a separate deployment. |

## Where to make changes

| Area | Files |
| --- | --- |
| Hangar, loadout and pilot record | [Hangar](src/game/Hangar.tsx), [FlightDeck](src/game/FlightDeck.tsx), [career](src/game/career.ts) |
| Game rules and input | [sim](src/game/sim.ts), [settings](src/game/settings.ts), [OrbitGame](src/game/OrbitGame.tsx) |
| Ships, aliens and sky | [airframe](src/game/airframe.ts), [xenofauna](src/game/xenofauna.ts), [StarCloud](src/game/StarCloud.tsx), [GameScene](src/game/GameScene.tsx) |
| Repository map and labels | [Explorer](src/github/Explorer.tsx), [RepositorySystem](src/scene/RepositorySystem.tsx), [label layout](src/scene/labelLayout.ts) |
| Data and local imports | [GitHub client](src/github/api.ts), [planet styling](src/github/planetStyle.ts), [bundle validation](src/bundle.ts) |
| Hosting and networking | [Vite middleware](vite.config.ts), [Node server](server/start.mjs), [relay](server/multiplayer.mjs) |

Before opening a pull request, follow the [contribution guide](../docs/11-contributing.md) and [browser checks](../docs/07-testing.md). See [deployment](../docs/06-deployment.md) for the standalone relay, allowed origins and production settings.
