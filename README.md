# CodeVerse

Fly through a GitHub profile with friends, or explore its repositories at your own pace. Each repository becomes a planet. In **Orbit**, you can fling that planet at a swarm of aliens. In **Explorer**, you can open it and read the code behind a recent commit.

[Play Orbit](https://codeverse-orbit.vercel.app/) · [Open Explorer](https://codeverse-orbit.vercel.app/explorer/) · [Run locally](#run-locally) · [Documentation](docs/README.md)

![Orbit hangar with a rotating Dart, paint selection and launch destination](docs/images/hangar.jpg)

## Your first flight

1. Pick a ship and paint in the hangar. Start in the **Trending hub** or choose a GitHub user or organization under **Destination**. Select **Launch**.
2. Press **G** to open the map. Find a repository by name or language, select **Set route** and follow the marker. Press **Enter** near the planet to dock and read its README.
3. Fly through gold satellites to collect real commits. Charge your supernova, dodge incoming fire and watch for the mothership every fifth wave.
4. To fly together, choose **Squad → Create squad → Copy link** in the hangar. Squadmates can fight the same boss without damaging each other. Other pilots can still join the public universe.

![Staged encounter showing the player ship, armored mothership and four smaller alien species](docs/images/aliens.jpg)

| Action | Default controls |
| --- | --- |
| Thrust, reverse and strafe | **W A S D** or arrow keys |
| Aim and fire | Move the mouse and hold left click or **Space** |
| Boost or dash | Hold **Shift** or tap **X** |
| Grab a planet or alien and fling it | Hold **E** or right click, then release |
| Fire a charged supernova | **Q** |
| Open the map | **G** |
| Dock or undock | **Enter** |
| Ping your location | **P** |
| View pilots | **Tab** |
| Show controls | **H** |

On touchscreens, use the on-screen stick and action buttons. The [flight guide](docs/03-gameplay.md) covers gamepads, tilt steering, missions, upgrades and boss attacks. XP, badges and unlocks stay in the current browser.

## Explore a repository

![Explorer with monthly star gains, eight repository planets and camera controls](docs/images/explorer.jpg)

Open [Explorer](https://codeverse-orbit.vercel.app/explorer/) for GitHub’s monthly trending projects or enter a profile such as [@torvalds](https://codeverse-orbit.vercel.app/@torvalds). Search the list, select a planet and scrub through up to 60 recent commits. Choose **Read message, code & AI explanation** to inspect the changes.

| | Orbit | Explorer |
| --- | --- | --- |
| Example profile link | [Fly to torvalds](https://codeverse-orbit.vercel.app/?u=torvalds) | [Browse torvalds](https://codeverse-orbit.vercel.app/@torvalds) |
| Repositories | Up to 18 planets per universe | Up to 8 planets per sector, with paging |
| Commits | Up to 14 collectible satellites per planet | Up to 60 recent commits per repository |
| Multiplayer | Up to 24 pilots in a public room | Individual browsing |

For a local Git repository, open **Local history viewer → Explore the demo** to try playback, or [export a JSON bundle](docs/09-analyzer.md) and choose **Import bundle**. The browser reads the file locally.

## Run locally

Use Node.js **22.12 or newer**, npm and a browser with WebGL. Public browsing and gameplay work without API keys.

```bash
git clone https://github.com/Dhruv-Sharma29/CodeVerse.git
cd CodeVerse/viewer
npm ci
npm run dev
```

Open [Orbit](http://localhost:5173/) or [Explorer](http://localhost:5173/explorer/). The development server includes the multiplayer relay. Launch into the same destination in two tabs to try it.

Run these commands from `viewer/` in a second terminal.

```bash
npm run lint
npm test
npm run build
npm start
```

The production server runs both pages and the relay at [127.0.0.1:4173](http://127.0.0.1:4173/). See [setup and troubleshooting](docs/01-getting-started.md) for optional configuration.

## How it works

- **Worlds.** The primary language sets a planet’s palette and terrain. Stars, forks and recent pushes influence its size. Orbit and Explorer share the [planet shaders](viewer/src/scene/World.tsx).
- **Flight.** A [TypeScript simulation](viewer/src/game/sim.ts) runs the same rules in the browser and in Node tests. React Three Fiber draws the ships, [alien bodies](viewer/src/game/xenofauna.ts) and orbital scenery.
- **Multiplayer.** One pilot hosts the alien waves. The [WebSocket relay](viewer/server/multiplayer.mjs) forwards updates and picks a new host when needed. Each pilot’s client handles damage. Score checks catch implausible runs, but a modified client can still ignore hits.

## Project guides

| For | Start here |
| --- | --- |
| Players | [Gameplay](docs/03-gameplay.md) · [Explorer and local history](docs/08-explorer.md) |
| Contributors | [Viewer setup](viewer/README.md) · [Architecture](docs/02-architecture.md) · [Simulation](docs/04-simulation.md) · [Contributing](docs/11-contributing.md) |
| Server operators | [Multiplayer protocol](docs/05-multiplayer.md) · [Deployment](docs/06-deployment.md) |
| Project background | [Charter](docs/00-charter.md) · [Testing](docs/07-testing.md) · [Implementation notes](docs/10-implementation-notes.md) · [Remaining work](REMAINING.md) |

[MIT license](LICENSE)
