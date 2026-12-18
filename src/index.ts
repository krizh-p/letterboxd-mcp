import { readFileSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { EXPORT_DIR, downloadExport, openSignIn, signedInAs } from "./browser.ts";
import { loadDatasets, writeExport, type Dataset } from "./data.ts";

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

async function sync(): Promise<Dataset[]> {
  const zipPath = await downloadExport();
  return writeExport(readFileSync(zipPath), EXPORT_DIR);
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
  for (const d of await sync()) console.log(`${d.name}\t${d.rows.length} rows`);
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
        "Step 2, and again whenever fresh data is wanted. Requires `login` first. Briefly opens Chrome, downloads the user's official Letterboxd data export (diary, ratings, reviews, watched, watchlist, lists, likes), and replaces the local copy. Returns each dataset's name, row count, columns and CSV file path. Agents that can read files may load those CSV paths directly (pandas, DuckDB, etc.).",
    },
    () => tool(async () => summarize(await sync())),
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
        "Returns rows of one dataset from the local export as JSON {name, total, offset, rows}. Use list_datasets for valid names (e.g. diary, ratings, reviews, watched, watchlist, lists/<list-name>, likes/films). Page with offset and limit; for bulk analysis prefer reading the CSV path directly if you can.",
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

  await server.connect(new StdioServerTransport());
}
