# letterboxd-mcp

A stdio MCP server that gives any MCP client your Letterboxd data (diary, ratings, reviews, watched, watchlist, lists, likes) for analysis.

Letterboxd is behind Cloudflare, which blocks plain HTTP clients and headless Chrome, and its sign-in form rejects automated browsers. So you sign in once in a normal Chrome window, and the export download runs in a visible Chrome window (Playwright) on that same saved profile. Everything else reads the local copy of your official data export.

## Setup

Needs Node 22.18+ and Google Chrome.

```sh
npm install
npm run login   # Chrome opens; sign in to Letterboxd, then close the window
```

Data lives in `~/.letterboxd-mcp` (override with `LETTERBOXD_MCP_HOME`). Set `LETTERBOXD_MCP_CHROME` to the Chrome executable if it is not in the default install location.

## MCP client config

Claude Code:

```sh
claude mcp add letterboxd -- node /abs/path/to/letterboxd-mcp/src/index.ts
```

Claude Desktop, Cursor, and others:

```json
{
  "mcpServers": {
    "letterboxd": {
      "command": "node",
      "args": ["/abs/path/to/letterboxd-mcp/src/index.ts"]
    }
  }
}
```

## Tools

- `login`: opens Chrome on the sign-in page and returns at once. Sign in, then close the window to save the session.
- `sync`: download a fresh export and replace the local copy; returns each dataset's name, rows, columns, and CSV path.
- `list_datasets`: the same summary from the local copy, no browser.
- `get_dataset`: `{ name, offset?, limit? }` returns `{ name, total, offset, rows }`.

Flow: `login` once, `sync`, then `list_datasets` / `get_dataset`. Agents with file access can read the CSV paths directly.

## Film metadata (optional, TMDB)

With a free TMDB API key, `sync` also builds a `films` dataset: one row per film in your watched list, ratings, watchlist, liked films, and lists. Columns: TMDB ID, TMDB Type (`movie` or `tv`), IMDb ID, Genres, Directors (creators for TV), Cast (top 10), Runtime (minutes), Countries, Languages, Original Language, Studios, Release Date, TMDB Rating, TMDB Votes, Popularity, Budget, Revenue, Poster URL, Overview. Multi-value fields are separated by `; `. A film TMDB cannot match keeps its row with these columns empty.

Join `films` to `watched`, `ratings`, `watchlist`, and `likes/films` on `Letterboxd URI`, and to `lists/*` on `URL`. Join it to `diary` and `reviews` on `Name` + `Year`: their URIs point at your diary entry, not the film.

Without a key, `sync` skips this step and says so. Film lookups never touch Letterboxd. Results are cached in `~/.letterboxd-mcp/tmdb-cache.json`, so later syncs only look up new films. Delete that file to refresh ratings and popularity.

### Getting a TMDB API key

1. Create a free account at https://www.themoviedb.org/signup and confirm your email.
2. On a desktop browser, open https://www.themoviedb.org/settings/api (account settings, then **API** in the left sidebar).
3. Request an API key, accept TMDB's terms of use, and fill in the short application form. For a personal project, describe it plainly, for example "Personal Letterboxd stats".
4. Back on the API settings page, copy either the **API Read Access Token** (a long string starting with `eyJ`) or the **API Key** (a short one). Either works.
5. Give the key to the server as `TMDB_API_KEY`:

   Claude Code (replace the entry you added during setup):

   ```sh
   claude mcp remove letterboxd -s user
   claude mcp add letterboxd --scope user -e TMDB_API_KEY=<your key> -- node /abs/path/to/letterboxd-mcp/src/index.ts
   ```

   Claude Desktop, Cursor, and others: add an `env` block to the server entry:

   ```json
   "letterboxd": {
     "command": "node",
     "args": ["/abs/path/to/letterboxd-mcp/src/index.ts"],
     "env": { "TMDB_API_KEY": "<your key>" }
   }
   ```

   Terminal: `TMDB_API_KEY=<your key> npm run sync` (PowerShell: `$env:TMDB_API_KEY="<your key>"; npm run sync`).

6. Run `sync`. Its result ends with a line like `films: matched 148/150 on TMDB.`

TMDB is free for non-commercial use with attribution: this product uses the TMDB API but is not endorsed or certified by TMDB.

`npm run sync` and `npm test` / `npm run check` are also available.
