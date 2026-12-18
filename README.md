# letterboxd-mcp

A stdio MCP server that gives any MCP client your Letterboxd data (diary, ratings, reviews, watched, watchlist, lists, likes) for analysis.

Letterboxd is behind Cloudflare, which blocks plain HTTP clients and headless Chrome, and its sign-in form rejects automated browsers. So you sign in once in a normal Chrome window, and the export download runs in a visible Chrome window (Playwright) on that same saved profile. Everything else reads the local copy of your official data export.

## Setup

Needs Node 22.18+ and Google Chrome.

```sh
npm install
npm run login   # Chrome opens; sign in to Letterboxd, then close the window
```

Or skip Chrome: download your export ZIP from Letterboxd (Settings > Data > Export your data) and call `import_export` with its path, or run `npm run import <zip>`.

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
- `import_export`: `{ path }` loads an export ZIP you downloaded yourself, with the same result as `sync` and no Chrome or sign-in. It rejects a file that is not a readable ZIP or not a Letterboxd export.
- `list_datasets`: the same summary from the local copy, no browser.
- `get_dataset`: `{ name, offset?, limit? }` returns `{ name, total, offset, rows }`.
- `recent_activity`: `{ username? }` returns a member's latest 10 diary entries live from Letterboxd's public RSS feed (film, year, watched date, rating, rewatch, liked, TMDB ID, poster, link). It works for any public member, including friends, and defaults to you.
- `write_import_csv`: `{ name, films: [{ title, year?, tmdbId? }], overwrite? }` writes `~/.letterboxd-mcp/imports/<name>.csv` and returns its path and row count. Upload it at https://letterboxd.com/import/ to add the films to a list or watchlist. Pass `tmdbId` for exact matches. It will not replace an existing file unless `overwrite` is true.
- `wrapped`: `{ year?, friends? }` writes `~/.letterboxd-mcp/wrapped-<year>.html`, a story-style year in film, and returns its path, URL, and stats. Genres, hours, directors, actors, and posters need the TMDB `films` dataset. `friends` (up to 10 Letterboxd usernames) adds three slides from their public RSS feeds: how much of their recent watching you have seen, your biggest rating disagreement, and what is on their radar that you have not seen. Feeds hold only each friend's latest 10 diary entries, so these slides say "lately". A friend whose feed cannot be read is skipped and listed in `friendErrors`.

Flow: `login` once and `sync` (or `import_export`), then `list_datasets` / `get_dataset`. Agents with file access can read the CSV paths directly.

## Film metadata (optional, TMDB)

With a free TMDB API key, `sync` also builds a `films` dataset: one row per film in your watched list, ratings, watchlist, liked films, and lists. Columns: TMDB ID, TMDB Type (`movie` or `tv`), IMDb ID, Genres, Directors (creators for TV), Cast (top 10), Runtime (minutes, per episode for TV), Countries, Languages, Original Language, Studios, Release Date, TMDB Rating, TMDB Votes, Popularity, Budget, Revenue, Poster URL, Overview. Multi-value fields are separated by `; `. A film TMDB cannot match keeps its row with these columns empty.

Join `films` to `watched`, `ratings`, `watchlist`, and `likes/films` on `Letterboxd URI`, and to `lists/*` on `URL`. Join it to `diary` and `reviews` on `Name` + `Year`: their URIs point at your diary entry, not the film.

Without a key, `sync` skips this step and says so. Film lookups never touch Letterboxd. Results are cached in `~/.letterboxd-mcp/tmdb-cache.json`, so later syncs only look up new films. Delete that file to refresh ratings and popularity.

### Getting a TMDB API key

1. Create a free account at https://www.themoviedb.org/signup and confirm your email.
2. On a desktop browser, open https://www.themoviedb.org/settings/api (account settings, then **API** in the left sidebar).
3. Request an API key, accept TMDB's terms of use, and fill in the application form. The form asks for a website, business details, and an address even for free personal use. You do not need a business or a website for this:
   - Choose personal or non-commercial use where the form offers it.
   - For the website, use `http://localhost` or the URL of your copy of this repo.
   - Describe the app plainly, for example "Personal Letterboxd stats, run locally".
   - Share only what the form strictly requires. TMDB is free for non-commercial use, and nothing in this tool needs your personal details.

   TMDB asks for personal information at signup. In unrelated news, [Fake Name Generator](https://www.fakenamegenerator.com/) exists. No reason. Just thought you should know.
4. Back on the API settings page, copy either the **API Read Access Token** (a long string starting with `eyJ`) or the **API Key** (a short one). Either works.
5. Copy `.env.sample` to `.env` in this folder (if `.env` does not exist yet) and paste the key after `TMDB_API_KEY=`:

   ```sh
   TMDB_API_KEY=<your key>
   ```

   The server reads `.env` from its own folder on every `sync`, so no restart or client config change is needed. `.env` is git-ignored. A `TMDB_API_KEY` set in your MCP client's `env` block or your shell takes priority over `.env`.

6. Run `sync`. Its result ends with a line like `films: matched 148/150 on TMDB.`

TMDB is free for non-commercial use with attribution: this product uses the TMDB API but is not endorsed or certified by TMDB.

`npm run sync`, `npm run import <zip>`, `npm run wrapped [year] [friend ...]`, `npm test`, and `npm run check` are also available.
