# letterboxd-mcp

A stdio MCP server that gives any MCP client your Letterboxd data (diary, ratings, reviews, watched, watchlist, lists, likes) for analysis.

Letterboxd is behind Cloudflare, which blocks plain HTTP clients and headless Chrome. So sign-in and the export download run in a visible Chrome window (Playwright, persistent profile). Everything else reads the local copy of your official data export.

## Setup

Needs Node 22.18+ and Google Chrome.

```sh
npm install
npm run login   # Chrome opens; sign in to Letterboxd once
```

Data lives in `~/.letterboxd-mcp` (override with `LETTERBOXD_MCP_HOME`). Set `LETTERBOXD_MCP_BROWSER` to use another Playwright channel (default `chrome`).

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

- `login`: open Chrome so you can sign in; returns the username.
- `sync`: download a fresh export and replace the local copy; returns each dataset's name, rows, columns, and CSV path.
- `list_datasets`: the same summary from the local copy, no browser.
- `get_dataset`: `{ name, offset?, limit? }` returns `{ name, total, offset, rows }`.

Flow: `login` once, `sync`, then `list_datasets` / `get_dataset`. Agents with file access can read the CSV paths directly.

`npm run sync` and `npm test` / `npm run check` are also available.
