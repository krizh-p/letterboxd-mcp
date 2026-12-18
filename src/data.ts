import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse } from "csv-parse/sync";
import { strFromU8, unzipSync } from "fflate";

export type Dataset = {
  name: string;
  path: string;
  columns: string[];
  rows: Record<string, string>[];
};

const LIST_PREAMBLE = /^\uFEFF?Letterboxd list export/;

function parseCsv(text: string): { columns: string[]; rows: Record<string, string>[] } {
  if (LIST_PREAMBLE.test(text)) {
    const blank = text.search(/\r?\n\r?\n/);
    if (blank >= 0) text = text.slice(text.indexOf("\n", blank + 1) + 1);
  }
  let columns: string[] = [];
  const rows: Record<string, string>[] = parse(text, {
    columns: (header: string[]) => (columns = header),
    skip_empty_lines: true,
    relax_column_count: true,
    bom: true,
  });
  return { columns, rows };
}

function toDataset(path: string, text: string): Dataset {
  return { name: path.replace(/\.csv$/, ""), path, ...parseCsv(text) };
}

function csvEntries(zip: Uint8Array): [string, Uint8Array][] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip, { filter: (f) => f.name.endsWith(".csv") && !f.name.includes("..") });
  } catch {
    throw new Error("That file is not a readable ZIP.");
  }
  const entries = Object.entries(files).filter(([n]) => !n.startsWith("__MACOSX/"));
  if (!entries.some(([n]) => n === "diary.csv" || n === "watched.csv")) {
    throw new Error("That ZIP is not a Letterboxd export: it has no diary.csv or watched.csv at its top level.");
  }
  return entries;
}

export function unpackExport(zip: Uint8Array): Dataset[] {
  return csvEntries(zip).map(([path, bytes]) => toDataset(path, strFromU8(bytes)));
}

let cache: Dataset[] | undefined;

export function writeExport(zip: Uint8Array, dir: string, extra: Record<string, string> = {}): Dataset[] {
  const entries: [string, Uint8Array | string][] = [...csvEntries(zip), ...Object.entries(extra)];
  rmSync(dir, { recursive: true, force: true });
  for (const [path, bytes] of entries) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  cache = undefined;
  return loadDatasets(dir);
}

export function loadDatasets(dir: string): Dataset[] {
  if (cache) return cache;
  let files: string[];
  try {
    files = readdirSync(dir, { recursive: true, encoding: "utf8" });
  } catch {
    throw new Error("No local export found. Call the `sync` or `import_export` tool first.");
  }
  cache = files
    .filter((f) => f.endsWith(".csv"))
    .map((f) => f.replaceAll("\\", "/"))
    .sort()
    .map((f) => toDataset(f, readFileSync(join(dir, f), "utf8")));
  return cache;
}

export type ImportFilm = { title: string; year?: number; tmdbId?: number };

const csvField = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The CSV Letterboxd's importer reads: header `Title,Year,tmdbID`, RFC 4180 quoting, CRLF. */
export function importCsv(films: ImportFilm[]): string {
  const rows = films.map((f) => [f.title, f.year ?? "", f.tmdbId ?? ""].map((v) => csvField(String(v))).join(","));
  return ["Title,Year,tmdbID", ...rows].map((line) => `${line}\r\n`).join("");
}

export function importSlug(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) throw new Error(`"${name}" has no letters or digits to name the file with.`);
  return slug;
}

export function writeImportCsv(dir: string, name: string, films: ImportFilm[], overwrite = false): { path: string; rows: number } {
  const path = join(dir, `${importSlug(name)}.csv`);
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(path, importCsv(films), { flag: overwrite ? "w" : "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`${path} already exists. Pass overwrite: true to replace it.`);
    throw e;
  }
  return { path, rows: films.length };
}
