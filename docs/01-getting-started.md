# 01 — Getting started

## Requirements

- Node.js **22.12 or newer** for the locked Vite version and native TypeScript test runner
- npm and a browser with WebGL for 3D rendering
- Optional Python 3.12 or 3.13 and [uv](https://docs.astral.sh/uv/) for the [analyzer](09-analyzer.md)

## Run the game locally

From the root of a [CodeVerse checkout](../README.md#run-locally), install the locked dependencies and start Vite.

```bash
cd viewer
npm ci
npm run dev
```

| Address | Page |
|---|---|
| <http://localhost:5173/> | Orbit hangar and [flight controls](03-gameplay.md#default-controls) |
| <http://localhost:5173/?u=torvalds> | Hangar with a destination selected |
| <http://localhost:5173/explorer/> | [Explorer](08-explorer.md) and the local history demo |
| <http://localhost:5173/@torvalds> | The explorer, opened on a profile |

If Vite prints another port, use that port in the links above. The development server handles
trending data, the optional GitHub proxy and Oracle, and the WebSocket relay at `/api/play`.

To check multiplayer, open the same destination in two tabs. Choose distinct callsigns,
launch both ships and press **Tab** to see the pilots board. For friendly fire protection,
create a squad in the first hangar and use its invite link in the second tab.

Public GitHub data needs network access. To try the bundled example, open **Local history viewer**
in the Explorer footer and choose **Explore the demo**.

## Production build

Run these commands in `viewer/`. The build produces both browser entry points.

```bash
npm run build      # type-checks, then builds both pages into dist/
npm start          # serves dist/ plus all APIs and the relay on http://127.0.0.1:4173
```

`PORT` and `HOST` change the address. `npm run preview` (Vite's preview server) also includes the relay.

## Environment variables

The default local setup needs no credentials. The variables below are server-side except `VITE_RELAY_URL`, which is built into the page and is not secret.

| Variable | Used by | Purpose |
|---|---|---|
| `PORT`, `HOST` | `npm start`, `npm run relay` | Listen address (default `127.0.0.1:4173`; relay `0.0.0.0:8787`) |
| `VITE_RELAY_URL` | Build of the game | `wss://` address of a separately hosted relay; empty uses the page's own server |
| `RELAY_ORIGINS` | `npm run relay` | Page origins allowed to connect to the standalone relay |
| `GITHUB_TOKEN` | GitHub proxy | Optional. Raises the shared GitHub rate limit; see [github-proxy.md](github-proxy.md) |
| `NVIDIA_API_KEY` or `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Oracle | Optional AI commit explanations; see [oracle.md](oracle.md) |
| `CODEVERSE_ORACLE_ENABLED` | Oracle on Vercel | Must be `true` to enable the Oracle there |

Keep credentials out of client code and version control.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| HUD says "Solo: multiplayer server offline" | The page is served without the Node server (for example static hosting). Use `npm run dev`, `npm run preview` or `npm start`. |
| A universe fails to load with a rate-limit message | GitHub's unauthenticated limit (60 requests/hour per IP) is used up. Wait, or configure the proxy with a token. |
| `npm` errors about `package.json` | Run commands from the `viewer/` folder. |
| Blank page in dev after editing many files | Reload once; Vite's hot reload can lose track of moved exports. |
