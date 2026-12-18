import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { EXPORT_DIR, HOME, downloadExport, openSignIn, signedInAs } from "./browser.ts";
import { loadDatasets, unpackExport, writeExport, type Dataset } from "./data.ts";
import { enrichFilms } from "./films.ts";
import { diaryYears, latestYear, renderWrapped, wrap } from "./wrapped.ts";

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

async function filmsCsv(zip: Uint8Array): Promise<{ extra: Record<string, string>; filmsNote: string }> {
  const key = tmdbKey();
  if (!key) return { extra: {}, filmsNote: `films dataset skipped: set TMDB_API_KEY in ${ENV_FILE} (see README).` };
  try {
    const films = await enrichFilms(unpackExport(zip), key, join(HOME, "tmdb-cache.json"));
    return { extra: { "films.csv": films.csv }, filmsNote: filmsSummary(films) };
  } catch (e) {
    return { extra: {}, filmsNote: `films dataset skipped: ${e instanceof Error ? e.message : String(e)}` };
  }
}

async function sync(): Promise<{ datasets: Dataset[]; filmsNote: string }> {
  const zip = readFileSync(await downloadExport());
  const { extra, filmsNote } = await filmsCsv(zip);
  return { datasets: writeExport(zip, EXPORT_DIR, extra), filmsNote };
}

function makeWrapped(year?: number) {
  const datasets = loadDatasets(EXPORT_DIR);
  const y = year ?? latestYear(datasets);
  const wrapped = wrap(datasets, y);
  if (!wrapped.entries) {
    throw new Error(`No diary entries watched in ${y}. Years with entries: ${diaryYears(datasets).join(", ") || "none"}.`);
  }
  const path = join(HOME, `wrapped-${y}.html`);
  writeFileSync(path, renderWrapped(wrapped));
  return { path, url: pathToFileURL(path).href, ...wrapped };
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
  console.log(user ? `Signed in as ${user}` : "Not signed in. Run `npm run login` again.");
  process.exitCode = user ? 0 : 1;
} else if (cmd === "sync") {
  const { datasets, filmsNote } = await sync();
  for (const d of datasets) console.log(`${d.name}\t${d.rows.length} rows`);
  console.log(filmsNote);
} else if (cmd === "wrapped") {
  console.log(makeWrapped(process.argv[3] ? Number(process.argv[3]) : undefined).path);
} else {
  const server = new McpServer({ name: "letterboxd", version: "0.1.0" });

  server.registerTool(
    "login",
    {
      description:
        "Step 1, once (or when `sync` says not signed in). Opens a normal Chrome window on Letterboxd's sign-in page and returns immediately. Tell the user to sign in and then CLOSE the window, which saves the session; then call `sync`.",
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
        "Step 2, and again whenever fresh data is wanted. Requires `login` first. Briefly opens Chrome, downloads the user's official Letterboxd data export (diary, ratings, reviews, watched, watchlist, lists, likes), and replaces the local copy. If TMDB_API_KEY is set, also builds a `films` dataset with TMDB metadata per film (genres, directors, cast, runtime, countries, languages, studios, release date, TMDB rating and votes, poster URL, overview, IMDb ID); `filmsNote` reports the match count or why it was skipped. Returns each dataset's name, row count, columns and CSV file path. Agents that can read files may load those CSV paths directly (pandas, DuckDB, etc.). Film metadata: this product uses the TMDB API but is not endorsed or certified by TMDB.",
    },
    () =>
      tool(async () => {
        const { datasets, filmsNote } = await sync();
        return { ...summarize(datasets), filmsNote };
      }),
  );

  server.registerTool(
    "list_datasets",
    {
      description:
        "Lists the datasets in the local export (name, row count, columns, CSV path) without opening a browser. Errors if `sync` has never been run.",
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
    "wrapped",
    {
      description:
        "Call this when the user asks for their wrapped, year in review, or year in film. Builds a Spotify-Wrapped-style story page (entries, hours, busiest month, film night, favourite decade, top genres, directors, actors, rating personality, likes and reviews, top rated films, share card) from the local export and writes it to an HTML file. Run `sync` first so the export is current. Give the user the returned `path` or `url` to open in a browser; the stats are also returned. Genres, hours, directors, actors, and posters need the `films` dataset, which needs TMDB_API_KEY set at sync time (see README); without it those slides are left out.",
      inputSchema: {
        year: z.number().int().optional().describe("Calendar year to wrap. Defaults to the year of the latest diary watch."),
      },
    },
    ({ year }) => tool(() => makeWrapped(year)),
  );

  await server.connect(new StdioServerTransport());
}
