# CodeVerse documentation

[Project home](../README.md) · [Play Orbit](https://codeverse-orbit.vercel.app/) · [Open Explorer](https://codeverse-orbit.vercel.app/explorer/)

## Choose a starting point

| I want to… | Guide |
| --- | --- |
| Fly a ship, dock at a repository or invite a squad | [Gameplay](03-gameplay.md) |
| Read a recent commit or share a profile map | [Explorer](08-explorer.md) |
| Replay a local repository’s history | [Export a bundle](09-analyzer.md) → [Open it in the viewer](08-explorer.md#local-history-viewer) |
| Run both pages and the relay | [Getting started](01-getting-started.md) |
| Find the source for a feature | [Viewer file guide](../viewer/README.md#where-to-make-changes) |
| Host the app | [Deployment](06-deployment.md) |

## How the two maps differ

**Orbit** turns public repositories into a shared game. Score, hull strength and combat matter here. Squadmates ignore each other’s shots and supernovas, while rival pilots can attack. Progress stays in the browser.

**Explorer** maps public repositories in sectors of eight. Select a planet to see its branches, releases, contributors and recent commits. For local history, the viewer can also replay a JSON bundle exported from a Git checkout.

Both views use the same planet styles. The primary language determines the terrain and palette. Stars, forks and time since the last push influence size.

## Engineering reference

| Guide | Contents |
| --- | --- |
| [00 · Charter](00-charter.md) | Scope, design goals and success criteria |
| [01 · Getting started](01-getting-started.md) | Requirements, installation, configuration and troubleshooting |
| [02 · Architecture](02-architecture.md) | Browser entry points, rendering, shared modules and servers |
| [03 · Gameplay](03-gameplay.md) | Controls, flight, missions, squads, alien waves and upgrades |
| [04 · Simulation](04-simulation.md) | Frame order, units and damage rules |
| [05 · Multiplayer](05-multiplayer.md) | Room protocol, validation, host handoff and trust boundaries |
| [06 · Deployment](06-deployment.md) | Node, Vercel and the standalone relay |
| [07 · Testing](07-testing.md) | Automated suites, browser checks and coverage gaps |
| [08 · Explorer](08-explorer.md) | Repository maps, commit inspection and local playback |
| [09 · Analyzer](09-analyzer.md) | Python exporter and optional notebook setup |
| [10 · Implementation notes](10-implementation-notes.md) | Bugs, design changes and lessons from deployment |
| [11 · Contributing](11-contributing.md) | Workflow, checks and conventions |

## Data formats and services

- [Bundle schema](bundle-schema.md) describes the JSON exchanged by the analyzer and local viewer.
- [GitHub proxy](github-proxy.md) covers the optional server token, caching and request limits.
- [Oracle](oracle.md) explains how to enable AI commit explanations and what data a request includes.

## Project history

See [remaining work](../REMAINING.md) for current limits. The [original build plan](PLAN.md) and [social layer proposal](social-layer.md) record earlier design ideas. Use the numbered guides above for current behavior.
