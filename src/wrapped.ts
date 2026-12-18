import { readFileSync } from "node:fs";
import type { Dataset } from "./data.ts";

export type Ranked = { name: string; count: number };
export type FilmCard = { name: string; year: string; rating: number | null; poster: string | null };
export type Wrapped = {
  year: number;
  username: string;
  entries: number;
  films: number;
  rewatches: number;
  reviews: number;
  minutes: number | null;
  perMonth: number[];
  averageRating: number | null;
  ratingCounts: number[];
  topRated: FilmCard[];
  topGenres: Ranked[];
  topDirectors: Ranked[];
  topActors: Ranked[];
  firstFilm: FilmCard | null;
  lastFilm: FilmCard | null;
};

type Row = Record<string, string>;

const rowsOf = (datasets: Dataset[], name: string): Row[] | undefined => datasets.find((d) => d.name === name)?.rows;
const dateOf = (r: Row) => r["Watched Date"] || r.Date || "";
const yearOf = (r: Row) => Number(dateOf(r).slice(0, 4));
const filmKey = (r: Row) => `${r.Name} (${r.Year})`;
const split = (s: string | undefined) => (s ? s.split("; ").filter(Boolean) : []);

function rank(values: string[], n: number): Ranked[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, n);
}

/** Years that have at least one diary entry, ascending. */
export function diaryYears(datasets: Dataset[]): number[] {
  const years = (rowsOf(datasets, "diary") ?? []).map(yearOf).filter(Number.isFinite);
  return [...new Set(years)].sort((a, b) => a - b);
}

export function latestYear(datasets: Dataset[]): number {
  const years = diaryYears(datasets);
  if (!years.length) throw new Error("The diary has no entries. Call the `sync` tool first.");
  return years[years.length - 1];
}

export function wrap(datasets: Dataset[], year: number): Wrapped {
  const entries = (rowsOf(datasets, "diary") ?? []).filter((r) => yearOf(r) === year);
  const filmRows = rowsOf(datasets, "films");
  const meta = filmRows && new Map(filmRows.map((r) => [filmKey(r), r]));
  const metaOf = (e: Row) => meta?.get(filmKey(e));

  const perMonth = Array<number>(12).fill(0);
  const ratingCounts = Array<number>(10).fill(0);
  const ratings: number[] = [];
  let minutes = 0;
  for (const e of entries) {
    perMonth[Number(dateOf(e).slice(5, 7)) - 1]++;
    minutes += Number(metaOf(e)?.Runtime) || 0;
    if (e.Rating) {
      const rating = Number(e.Rating);
      ratings.push(rating);
      ratingCounts[rating * 2 - 1]++;
    }
  }

  const card = (e: Row): FilmCard => ({
    name: e.Name,
    year: e.Year,
    rating: e.Rating ? Number(e.Rating) : null,
    poster: metaOf(e)?.["Poster URL"] || null,
  });
  const byDate = entries.toSorted((a, b) => dateOf(a).localeCompare(dateOf(b)));
  const topRated = entries
    .filter((e) => e.Rating)
    .toSorted((a, b) => Number(b.Rating) - Number(a.Rating) || dateOf(b).localeCompare(dateOf(a)))
    .filter((e, i, all) => all.findIndex((o) => filmKey(o) === filmKey(e)) === i)
    .slice(0, 5)
    .map(card);

  return {
    year,
    username: rowsOf(datasets, "profile")?.[0]?.Username ?? "",
    entries: entries.length,
    films: new Set(entries.map(filmKey)).size,
    rewatches: entries.filter((e) => e.Rewatch === "Yes").length,
    reviews: (rowsOf(datasets, "reviews") ?? []).filter((r) => yearOf(r) === year).length,
    minutes: meta ? minutes : null,
    perMonth,
    averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 100) / 100 : null,
    ratingCounts,
    topRated,
    topGenres: rank(entries.flatMap((e) => split(metaOf(e)?.Genres)), 5),
    topDirectors: rank(entries.flatMap((e) => split(metaOf(e)?.Directors)), 5),
    topActors: rank(entries.flatMap((e) => split(metaOf(e)?.Cast)), 5),
    firstFilm: byDate.length ? card(byDate[0]) : null,
    lastFilm: byDate.length ? card(byDate[byDate.length - 1]) : null,
  };
}

const CSS = readFileSync(new URL("./wrapped.css", import.meta.url), "utf8");
const SCRIPT = readFileSync(new URL("./wrapped.js", import.meta.url), "utf8");

export function renderWrapped(w: Wrapped): string {
  // "<" only occurs inside JSON strings, where < is the same character; it keeps "</script>" out of the page.
  const data = JSON.stringify(w).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>${w.year} Wrapped</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&display=swap">
<style>
${CSS}
</style>
</head>
<body>
<main id="card" aria-label="${w.year} Wrapped">
<div id="bars"></div>
<div id="stage"></div>
</main>
<noscript>This page needs JavaScript.</noscript>
<script type="application/json" id="data">${data}</script>
<script>
${SCRIPT}
</script>
</body>
</html>
`;
}
