import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { EXPORT_DIR, HOME, downloadExport, openSignIn, signedInAs } from "./browser.ts";
import { loadDatasets, unpackExport, writeExport, writeImportCsv, type Dataset } from "./data.ts";
import { enrichFilms } from "./films.ts";
import { fetchActivity } from "./rss.ts";
import { diaryYears, latestYear, renderWrapped, wrap, type FriendFeed } from "./wrapped.ts";

function summarize(datasets: Dataset[]) {
  return {
    exportFolder: EXPORT_DIR,
    datasets: datasets.map((d) => ({
      name: d.name,
      rows: d.rows.length,
      columns: d.columns,
      csvPath: join(EXPORT_DIR, d.path),
    })),
  };
}

const MAX_FRIENDS = 10;
const ENV_FILE = fileURLToPath(new URL("../.env", import.meta.url));

// Read on every sync so editing .env needs no restart. A key in the MCP client's env wins.
function tmdbKey(): string | undefined {
  if (process.env.TMDB_API_KEY) return process.env.TMDB_API_KEY;
  try {
    return parseEnv(readFileSync(ENV_FILE, "utf8")).TMDB_API_KEY || undefined;
  } catch {
    return undefined;
  }
}

function filmsSummary({ matched, total, pending }: { matched: number; total: number; pending: number }): string {
  const done = `films: matched ${matched}/${total} on TMDB.`;
  return pending ? `${done} ${pending} films not looked up yet (TMDB rate limit); call sync again to continue.` : done;
}

async function filmsCsv(datasets: Dataset[]): Promise<{ extra: Record<string, string>; filmsNote: string }> {
  const key = tmdbKey();
  if (!key) return { extra: {}, filmsNote: `films dataset skipped: set TMDB_API_KEY in ${ENV_FILE} (see README).` };
  try {
    const films = await enrichFilms(datasets, key, join(HOME, "tmdb-cache.json"));
    return { extra: { "films.csv": films.csv }, filmsNote: filmsSummary(films) };
  } catch (e) {
    return { extra: {}, filmsNote: `films dataset skipped: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// Shared by `sync` (downloaded export) and `import_export` (export the user downloaded themselves).
async function ingest(zip: Uint8Array): Promise<{ datasets: Dataset[]; filmsNote: string }> {
  const { extra, filmsNote } = await filmsCsv(unpackExport(zip));
  return { datasets: writeExport(zip, EXPORT_DIR, extra), filmsNote };
}

async function sync() {
  return ingest(readFileSync(await downloadExport()));
}

async function importExport(path: string) {
  if (!isAbsolute(path) || !/\.zip$/i.test(path)) throw new Error(`Give the absolute path to the export .zip, got "${path}".`);
  let zip: Uint8Array;
  try {
    zip = readFileSync(path);
  } catch (e) {
    throw new Error(`Cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return ingest(zip);
}

function exportUsername(): string | undefined {
  try {
    return loadDatasets(EXPORT_DIR).find((d) => d.name === "profile")?.rows[0]?.Username || undefined;
  } catch {
    return undefined;
  }
}

async function recentActivity(username?: string) {
  const name = username ?? exportUsername();
  if (!name) throw new Error("No local export to read the username from. Pass a Letterboxd `username`.");
  return { username: name, activity: await fetchActivity(name) };
}

async function makeWrapped(year?: number, friends: string[] = []) {
  const names = [...new Map(friends.map((f) => f.replace(/^@/, "")).map((f) => [f.toLowerCase(), f])).values()];
  if (names.length > MAX_FRIENDS) throw new Error(`At most ${MAX_FRIENDS} friends, got ${names.length}.`);
  const datasets = loadDatasets(EXPORT_DIR);
  const y = year ?? latestYear(datasets);
  const results = await Promise.allSettled(names.map(fetchActivity));
  const feeds: FriendFeed[] = [];
  const friendErrors: { username: string; error: string }[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") feeds.push({ username: names[i], activity: r.value });
    else friendErrors.push({ username: names[i], error: r.reason instanceof Error ? r.reason.message : String(r.reason) });
  });
  const wrapped = wrap(datasets, y, feeds);
  if (!wrapped.entries) {
    throw new Error(`No diary entries watched in ${y}. Years with entries: ${diaryYears(datasets).join(", ") || "none"}.`);
  }
  const path = join(HOME, `wrapped-${y}.html`);
  writeFileSync(path, renderWrapped(wrapped));
  return { path, url: pathToFileURL(path).href, ...wrapped, friendErrors };
}

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });

async function tool(fn: () => unknown | Promise<unknown>) {
  try {
    return text(await fn());
  } catch (e) {
    return { ...text(e instanceof Error ? e.message : String(e)), isError: true };
  }
}

const cmd = process.argv[2];

if (cmd === "login") {
  console.log("Sign in to Letterboxd in the Chrome window, then close it.");
  await openSignIn();
  const user = await signedInAs();
  console.log(user ? `Signed in as ${user}` : "Not signed in. Run `pnpm run login` again.");
  process.exitCode = user ? 0 : 1;
} else if (cmd === "sync") {
  const { datasets, filmsNote } = await sync();
  for (const d of datasets) console.log(`${d.name}\t${d.rows.length} rows`);
  console.log(filmsNote);
} else if (cmd === "import") {
  if (!process.argv[3]) throw new Error("Usage: pnpm run import <path to export.zip>");
  const { datasets, filmsNote } = await importExport(resolve(process.argv[3])).catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
  for (const d of datasets) console.log(`${d.name}\t${d.rows.length} rows`);
  console.log(filmsNote);
} else if (cmd === "wrapped") {
  const args = process.argv.slice(3);
  const year = /^\d{4}$/.test(args[0] ?? "") ? Number(args.shift()) : undefined;
  const { path, friendErrors } = await makeWrapped(year, args);
  console.log(path);
  for (const e of friendErrors) console.error(`${e.username}: ${e.error}`);
} else {
  const server = new McpServer({ name: "letterboxd", version: "0.1.0" });

  server.registerTool(
    "login",
    {
      description:
        "One of two ways to get the user's data (the other is `import_export`, which needs no Chrome or sign-in). Step 1 of the Chrome route, once (or when `sync` says not signed in). Opens a normal Chrome window on Letterboxd's sign-in page and returns immediately. Tell the user to sign in and then CLOSE the window, which saves the session; then call `sync`.",
    },
    () =>
      tool(() => {
        openSignIn().catch(() => {});
        return "Opened Chrome on the Letterboxd sign-in page. Ask the user to sign in and close the window, then call `sync`.";
      }),
  );

  server.registerTool(
    "sync",
    {
      description:
        "One of two ways to get the user's data (the other is `import_export`, which needs no Chrome or sign-in). Step 2 of the Chrome route, and again whenever fresh data is wanted. Requires `login` first. Briefly opens Chrome, downloads the user's official Letterboxd data export (diary, ratings, reviews, watched, watchlist, lists, likes), and replaces the local copy. If TMDB_API_KEY is set, also builds a `films` dataset with TMDB metadata per film (genres, directors, cast, runtime, countries, languages, studios, release date, TMDB rating and votes, poster URL, overview, IMDb ID); `filmsNote` reports the match count or why it was skipped. Returns each dataset's name, row count, columns and CSV file path. Agents that can read files may load those CSV paths directly (pandas, DuckDB, etc.). Film metadata: this product uses the TMDB API but is not endorsed or certified by TMDB.",
    },
    () =>
      tool(async () => {
        const { datasets, filmsNote } = await sync();
        return { ...summarize(datasets), filmsNote };
      }),
  );

  server.registerTool(
    "import_export",
    {
      description:
        "One of two ways to get the user's data (the other is `login` then `sync`). Needs no Chrome or sign-in: the user downloads their export ZIP from Letterboxd (Settings > Data > Export your data), and you pass its absolute path. Replaces the local copy exactly as `sync` does, including the `films` TMDB step when TMDB_API_KEY is set, and returns each dataset's name, row count, columns and CSV file path plus `filmsNote`. Rejects a path that is not a readable .zip, and a ZIP that is not a Letterboxd export.",
      inputSchema: { path: z.string().describe("Absolute path to the export .zip") },
    },
    ({ path }) =>
      tool(async () => {
        const { datasets, filmsNote } = await importExport(path);
        return { ...summarize(datasets), filmsNote };
      }),
  );

  server.registerTool(
    "list_datasets",
    {
      description:
        "Lists the datasets in the local export (name, row count, columns, CSV path) without opening a browser. Errors if neither `sync` nor `import_export` has been run.",
    },
    () => tool(() => summarize(loadDatasets(EXPORT_DIR))),
  );

  server.registerTool(
    "get_dataset",
    {
      description:
        "Returns rows of one dataset from the local export as JSON {name, total, offset, rows}. Use list_datasets for valid names (e.g. diary, ratings, reviews, watched, watchlist, films, lists/<list-name>, likes/films). Join `films` to watched, ratings, watchlist, likes/films on `Letterboxd URI` (lists use `URL`); join it to diary and reviews on Name + Year, because their URIs point at the entry, not the film. Multi-value film fields are separated by '; '. Page with offset and limit; for bulk analysis prefer reading the CSV path directly if you can.",
      inputSchema: {
        name: z.string().describe("Dataset name from list_datasets"),
        offset: z.number().int().min(0).default(0).describe("First row to return"),
        limit: z.number().int().min(1).max(5000).default(500).describe("Max rows to return"),
      },
    },
    ({ name, offset, limit }) =>
      tool(() => {
        const datasets = loadDatasets(EXPORT_DIR);
        const dataset = datasets.find((d) => d.name === name);
        if (!dataset) {
          throw new Error(`Unknown dataset "${name}". Valid names: ${datasets.map((d) => d.name).join(", ")}`);
        }
        return { name, total: dataset.rows.length, offset, rows: dataset.rows.slice(offset, offset + limit) };
      }),
  );

  server.registerTool(
    "recent_activity",
    {
      description:
        "Live from Letterboxd's public RSS feed, no export or Chrome needed: a member's latest diary entries (film, year, watched date, rating, rewatch, liked, TMDB ID, poster URL, link). Limited to the latest 10 entries. Works for any public member, so use it to see what a friend has watched lately. Defaults to the user's own username from the local export. Errors if the member does not exist.",
      inputSchema: {
        username: z.string().optional().describe("Letterboxd username. Defaults to the user's own, read from the local export."),
      },
    },
    ({ username }) => tool(() => recentActivity(username)),
  );

  server.registerTool(
    "write_import_csv",
    {
      description:
        "Writes a CSV of films to ~/.letterboxd-mcp/imports/<name>.csv (name is lowercased and slugged) in the format Letterboxd's importer accepts. The user uploads it at https://letterboxd.com/import/ to add the films to a list or watchlist; Letterboxd has no API to do that for you. Prefer passing `tmdbId` (the `TMDB ID` column of the `films` dataset) for exact matches; otherwise Letterboxd matches on title and year. Refuses to replace an existing file unless `overwrite` is true. Returns { path, rows }.",
      inputSchema: {
        name: z.string().describe("File name, e.g. \"friends-radar\""),
        films: z
          .array(
            z.object({
              title: z.string().min(1),
              year: z.number().int().optional(),
              tmdbId: z.number().int().positive().optional().describe("TMDB movie ID, for an exact match"),
            }),
          )
          .describe("Films to put in the file"),
        overwrite: z.boolean().optional().describe("Replace the file if it already exists"),
      },
    },
    ({ name, films, overwrite }) => tool(() => writeImportCsv(join(HOME, "imports"), name, films, overwrite)),
  );

  server.registerTool(
    "wrapped",
    {
      description:
        "Call this when the user asks for their wrapped, year in review, or year in film. Builds a Spotify-Wrapped-style story page (entries, hours, busiest month, film night, favourite decade, top genres, directors, actors, rating personality, likes and reviews, top rated films, share card) from the local export and writes it to an HTML file. Run `sync` or `import_export` first so the export is current. Pass `friends` (up to 10 Letterboxd usernames) to add 'you vs your friends' slides (how much of their recent watching you have seen, your biggest disagreement, what is on their radar) from their public RSS feeds, which hold only their latest 10 diary entries; a friend whose feed cannot be read is skipped and listed in `friendErrors`. Give the user the returned `path` or `url` to open in a browser; the stats are also returned. Genres, hours, directors, actors, and posters need the `films` dataset, which needs TMDB_API_KEY set at sync time (see README); without it those slides are left out.",
      inputSchema: {
        year: z.number().int().optional().describe("Calendar year to wrap. Defaults to the year of the latest diary watch."),
        friends: z
          .array(z.string())
          .max(MAX_FRIENDS)
          .optional()
          .describe("Letterboxd usernames of friends (public profiles). Adds slides comparing you with what they logged lately."),
      },
    },
    ({ year, friends }) => tool(() => makeWrapped(year, friends)),
  );

  await server.connect(new StdioServerTransport());
}
