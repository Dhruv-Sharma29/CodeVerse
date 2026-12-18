# 09 — Analyzer

The analyzer is a Python package (`analyzer/`, import name `codeverse`) that turns a local Git
repository into a JSON bundle for the [local history viewer](08-explorer.md#local-history-viewer).
It is independent of the game.

## Analyze a local repository

Use Python 3.12 or 3.13 and [uv](https://docs.astral.sh/uv/). Run the following from the
CodeVerse repository root. The example exports CodeVerse itself. Replace `..` in the last
command with the path to another local Git checkout to analyze that project.

```bash
cd analyzer
uv sync --locked --python 3.12
uv run codeverse analyze .. -o ../spike/out/my-repo.json
```

Open [Explorer](08-explorer.md#local-history-viewer), choose **Import bundle** and select
`spike/out/my-repo.json`. Analysis runs locally without an API key. The viewer accepts up
to 50 MiB and 50,000 paths. To end the history at a specific branch, tag or commit, add
`--rev` to the export command. This example uses the local `main` branch and runs from `analyzer/`.

```bash
uv run codeverse analyze .. --rev main -o ../spike/out/main.json
```

The exporter records first-parent history, including merges and empty commits,
renames, deletions, and contributor display names. Contributor email addresses and
file contents are not exported. Line counts are estimates from Git's line deltas;
binary files have a line count of zero. Remote URLs must be cloned locally first.
The exporter writes JSON.

See [bundle-schema.md](bundle-schema.md) for the JSON contract.


## Optional notebooks and model checks

The analysis command works independently of the notebook experiments. To try the LLM notebook,
configure the provider in the repository root’s `.env` using `.env.example` as a reference.
Keep existing settings intact. Run these commands from `analyzer/` with the environment above.

```bash
uv run codeverse llm-check
uv run jupyter lab ../notebooks
```

In Jupyter, pick the **Python (codeverse)** kernel. The `codeverse` package is installed in editable mode, and the notebooks use `%autoreload`, so edits in `analyzer/codeverse/` show up without restarting the kernel.

| Notebook | What it does |
|---|---|
| `00_setup_llm.ipynb` | Env check, Nemotron chat/stream, generate-code-then-test loop |
| `01_phase0_history_spike.ipynb` | Clone repo → history events → growth/hotspot charts → `spike/out/<repo>.json` |
