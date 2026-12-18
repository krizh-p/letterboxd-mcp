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

`npm run sync` and `npm test` / `npm run check` are also available.
