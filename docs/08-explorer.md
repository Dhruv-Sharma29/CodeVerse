# 08 — Explorer and local history viewer

[Open Explorer](https://codeverse-orbit.vercel.app/explorer/) or [run it locally](01-getting-started.md) at [localhost:5173/explorer/](http://localhost:5173/explorer/). Choose **Play Orbit** to return to the game.

![Explorer showing monthly star gains, labeled repository planets and map controls](images/explorer.jpg)

## GitHub Explorer

**Trending** opens GitHub’s monthly list in ranked order. The sidebar shows stars gained this month. The star counts beside planet names on larger screens show total stars.

1. Enter a GitHub username, organization or profile URL, then choose **Explore**. **Spotlights** suggests profiles by topic.
2. If the loaded repositories have different dates, the profile timeline shows when they appeared. Choose **Exit timeline** to show all loaded repositories. **Evolve Universe** restarts playback.
3. Filter by repository, owner or language. Use the sector arrows to page through up to eight planets at a time. For larger profiles, **Load more repositories** fetches another page.
4. Select a planet, its label or a row in the list. On a phone, scroll below the map for the list or repository details. **All planets** returns to the overview.

To share a profile, use **Copy link**. A link such as [/@torvalds](https://codeverse-orbit.vercel.app/@torvalds) opens the Explorer. A [game invite](https://codeverse-orbit.vercel.app/?u=torvalds) opens the hangar with the same account selected.

### Move around the map

| Control | Effect |
| --- | --- |
| Drag | Change the viewing angle |
| Scroll or pinch | Zoom in or out |
| **Reset** | Restore the camera framing for the current view |
| **Pause** or **Resume** | Stop or restart orbital motion |
| **Map key** | Show or hide the symbols and activity ranges |
| Arrow keys, **Home**, **End** | Move between repositories while the overview canvas has focus |
| **Enter** or **Space** | Open the highlighted repository |

The overview starts with rotation paused if the browser requests reduced motion. Profile evolution and commit playback each have their own controls.

### Read the map

| Feature | Meaning |
| --- | --- |
| Planet color and surface | The primary language sets the palette and terrain family |
| Planet size | A combination of stars, forks and time since the last push |
| Atmosphere brightness | More recent pushes produce a brighter rim |
| Black hole | An archived repository |
| Moons | A sample of branches and releases |
| Satellites | Contributors whose profiles you can open |
| Comets | Recent commits on the default branch |

Orbit paths are decorative. The map key gives the activity thresholds. See [planet styling](../viewer/src/github/planetStyle.ts) for the exact calculation.

### Inspect a commit

Open a repository to load up to **60 recent default-branch commits**. Pick a comet or a commit in the list, or scrub the timeline. Pause playback to load additions, deletions and changed files.

The summary shows the first eight files. **Read message, code & AI explanation** opens the commit message, up to 100 returned files and any available patch excerpts. Follow **Inspect commit** for the GitHub page.

### Optional AI explanations

On the **AI explanation** tab, choose **Explain this commit** to send a request. The Oracle uses the public commit message and selected patch excerpts. Browsing and opening the inspector do not trigger a model call.

Configure the server with `NVIDIA_API_KEY` or `LLM_API_KEY`, plus `LLM_BASE_URL` and `LLM_MODEL`. Vercel also requires `CODEVERSE_ORACLE_ENABLED=true`. See the [Oracle guide](oracle.md) for setup, evidence limits and request budgets.

## Local history viewer

Use this mode to follow file changes through a repository’s first-parent Git history.

- **Try the demo.** Select **Local history viewer** in the Explorer footer, then **Explore the demo**.
- **Use your own repository.** [Export a JSON bundle](09-analyzer.md#analyze-a-local-repository). In Explorer, choose **Import bundle** and select the file. Within the local viewer, use **Open repository bundle** to switch files.
- **Replay changes.** Drag to orbit, scroll to zoom and select a planet to pin its information panel. Scrub or play the timeline at the bottom. **GitHub universe** returns to public browsing.

The browser validates and reads imports locally. The limit is 50 MiB and 50,000 paths per [bundle](bundle-schema.md). The app also looks for an optional `viewer/public/repo.json` at startup. Files placed in that directory become public when the site is built, so use the file picker for private data.

## Data sources and limits

The browser caches successful GitHub requests for five minutes. It uses the [public GitHub proxy](github-proxy.md) when enabled and otherwise requests public data from GitHub directly. A token is optional and stays on the server.

The server fetches GitHub’s monthly trending page through `/api/trending` and caches it for 30 minutes. If that page changes format, the feed can fail. Try opening a profile directly while trending is unavailable. The [development and production servers](06-deployment.md) provide this endpoint.
