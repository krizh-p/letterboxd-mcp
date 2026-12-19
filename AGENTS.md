# letterboxd-mcp

A stdio MCP server that gives any agent your Letterboxd data. Letterboxd sits behind Cloudflare, which blocks plain HTTP clients and headless Chrome. The server drives a visible Chrome window (Playwright, `channel: "chrome"`, a persistent profile) only to sign in and to download Letterboxd's official data export ZIP. All queries then read the local copy.

## Layout

- `bin/letterboxd-mcp.js`: the `npx` entry. Node will not strip types under `node_modules`, so it strips them in a load hook, then imports `src/index.ts`.
- `src/index.ts`: entry point. No argument starts the MCP server. `login`, `sync`, `import <zip>`, and `wrapped [year] [friend ...]` run the same steps from a terminal.
- `src/browser.ts`: Chrome profile, sign-in, and export download.
- `src/data.ts`: unzips the export and parses each CSV into rows.
- `src/rss.ts`: parses and fetches a member's public RSS feed. Unlike the rest of letterboxd.com, the feed answers plain HTTP requests, so it needs no browser.
- `src/films.ts`: builds the `films` dataset from TMDB (needs `TMDB_API_KEY`), cached per film.

## Commands

- `pnpm run check`: type-check.
- `pnpm run login`: open Chrome to sign in.
- `pnpm run sync`: download a fresh export.
- `pnpm run import <zip>`: load an export ZIP you downloaded yourself, no Chrome.

Node 22.18 or later runs the TypeScript directly through type stripping, so the code may use only erasable syntax (no enums, namespaces, or parameter properties).

## Commits

Use Conventional Commits: `type(scope): subject`. Never add attribution (no `Co-Authored-By` or "Generated with" lines). Pick the type that fits the change: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `build`, `perf`. Write the subject in the imperative, lowercase, with no trailing period. Example: `fix(browser): wait for the export download to finish`.
