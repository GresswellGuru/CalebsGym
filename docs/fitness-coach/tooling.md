# Development setup

Use Node 26 from the current CI workflow. Install frozen dependencies with `npm ci` in the repository root and `mcp`, `npm ci --omit=optional` in `api`, and `npm ci --ignore-scripts` in `frontend`. Run `npm test` in each app directory and `npm run typecheck` and `npm run build` in `frontend`.

For local development start the API with `DATA_DIR=/path/to/local/data ORIGIN=http://localhost:5173 npm start` from `api`, and run `npm run dev -- --port 5173 --strictPort` from `frontend`. Choose a writable data directory outside Git. Vite forwards API requests to port 3000. Check `/api/health` via Vite.

## Repository skills

The TDD, codebase-design, grill-with-docs, domain-modeling and grilling skills are vendored from [Matt Pocock's official repository](https://github.com/mattpocock/skills) at `0cf239c83ccd814b53e8d526dd7bef0e9a49aca3`, including companion files and license. Codex can discover repository skills under `.agents/skills`. Upstream ignores that path, so explicitly stage only the reviewed skill files if updating them. The official README also documents the Codex plugin installer and a pinned-source copy option. The vendored copy keeps the project setup self-contained.

## Graphify

The [official Graphify repository](https://github.com/safishamsi/graphify) identifies the Python package as `graphifyy`. Install the pinned release in a separate environment using Python 3.12.

```sh
python3 -m venv /path/to/fitness-graphify
/path/to/fitness-graphify/bin/python -m pip install graphifyy==0.9.130
/path/to/fitness-graphify/bin/graphify --help
/path/to/fitness-graphify/bin/graphify update . --no-cluster
/path/to/fitness-graphify/bin/graphify query "session builder progression workout"
```

Run the last two commands from the repository root. The update command uses local AST extraction. For faster iterations point it at a smaller source directory. Keep graphify-out local. Verify graph edges in source before relying on them. Herdr is useful for local sessions and was omitted from the Cloud setup.

Cloud verification produced a 25,007-node AST graph. The query for `buildSession sessionRoutine` located the builder, its UI, fatigue calculation and tests. Graphify reported partial extraction for some Gradle and Kotlin files, so verify Android behavior in source and on device.
