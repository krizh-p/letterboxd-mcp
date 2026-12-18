import { readFileSync } from "node:fs";
import type { Dataset } from "./data.ts";
import type { Activity } from "./rss.ts";

export type Ranked = { name: string; count: number };
export type FilmCard = { name: string; year: string; rating: number | null; poster: string | null };
export type FriendFeed = { username: string; activity: Activity[] };
export type Friend = { username: string; recent: number; seen: number };
export type HotTake = { name: string; year: string; poster: string | null; yours: number; friend: string; theirs: number };
export type RadarFilm = { name: string; year: string; poster: string | null; friends: string[] };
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
  topDecade: Ranked | null;
  oldestFilm: FilmCard | null;
  perWeekday: number[];
  longestStreak: number;
  liked: number;
  longestReview: { name: string; words: number } | null;
  /** From friends' public feeds, which hold only their latest diary entries: never a full year. */
  friends: Friend[];
  hotTake: HotTake | null;
  radar: RadarFilm[];
};

type Row = Record<string, string>;

const rowsOf = (datasets: Dataset[], name: string): Row[] | undefined => datasets.find((d) => d.name === name)?.rows;
const dateOf = (r: Row) => r["Watched Date"] || r.Date || "";
const yearOf = (r: Row) => Number(dateOf(r).slice(0, 4));
const filmKey = (r: Row) => `${r.Name} (${r.Year})`;
const split = (s: string | undefined) => (s ? s.split("; ").filter(Boolean) : []);
const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
const wordCount = (text = "") => text.split(/\s+/).filter(Boolean).length;

function longestStreak(dates: string[]): number {
  const days = [...new Set(dates.map(dayNumber))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  days.forEach((day, i) => {
    run = i > 0 && day - days[i - 1] === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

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
  if (!years.length) throw new Error("The diary has no entries. Call the `sync` or `import_export` tool first.");
  return years[years.length - 1];
}

const HOT_TAKE_GAP = 1.5;
const RADAR_SIZE = 5;
const activityKey = (a: Activity) => `${a.name} (${a.year})`;

function friendStats(datasets: Dataset[], feeds: FriendFeed[]): Pick<Wrapped, "friends" | "hotTake" | "radar"> {
  const seen = new Set([...(rowsOf(datasets, "watched") ?? []), ...(rowsOf(datasets, "diary") ?? [])].map(filmKey));
  const myRatings = new Map((rowsOf(datasets, "ratings") ?? []).map((r) => [filmKey(r), Number(r.Rating)]));

  // A rewatch puts a film in a feed twice; count and show it once per friend.
  const lately = feeds.map(({ username, activity }) => ({
    username,
    films: activity.filter((a, i) => activity.findIndex((o) => activityKey(o) === activityKey(a)) === i),
  }));

  const friends = lately
    .filter((f) => f.films.length > 0)
    .map((f) => ({ username: f.username, recent: f.films.length, seen: f.films.filter((a) => seen.has(activityKey(a))).length }))
    .toSorted((a, b) => b.seen / b.recent - a.seen / a.recent || b.recent - a.recent || a.username.localeCompare(b.username));

  const takes: HotTake[] = lately.flatMap((f) =>
    f.films.flatMap((a) => {
      const yours = myRatings.get(activityKey(a));
      return yours === undefined || a.rating === null
        ? []
        : [{ name: a.name, year: a.year, poster: a.poster, yours, friend: f.username, theirs: a.rating }];
    }),
  );
  const gap = (t: HotTake) => Math.abs(t.yours - t.theirs);
  const hotTake = takes.toSorted((a, b) => gap(b) - gap(a) || a.name.localeCompare(b.name))[0];

  const unseen = new Map<string, { film: RadarFilm; best: number }>();
  for (const f of lately) {
    for (const a of f.films.filter((a) => !seen.has(activityKey(a)))) {
      const entry = unseen.get(activityKey(a)) ?? { film: { name: a.name, year: a.year, poster: null, friends: [] }, best: -1 };
      entry.film.friends.push(f.username);
      entry.film.poster ??= a.poster;
      entry.best = Math.max(entry.best, a.rating ?? -1);
      unseen.set(activityKey(a), entry);
    }
  }
  const radar = [...unseen.values()]
    .toSorted((a, b) => b.film.friends.length - a.film.friends.length || b.best - a.best || a.film.name.localeCompare(b.film.name))
    .slice(0, RADAR_SIZE)
    .map((e) => e.film);

  return { friends, hotTake: hotTake && gap(hotTake) >= HOT_TAKE_GAP ? hotTake : null, radar };
}

export function wrap(datasets: Dataset[], year: number, feeds: FriendFeed[] = []): Wrapped {
  const entries = (rowsOf(datasets, "diary") ?? []).filter((r) => yearOf(r) === year);
  const filmRows = rowsOf(datasets, "films");
  const meta = filmRows && new Map(filmRows.map((r) => [filmKey(r), r]));
  const metaOf = (e: Row) => meta?.get(filmKey(e));

  const perMonth = Array<number>(12).fill(0);
  const perWeekday = Array<number>(7).fill(0);
  const ratingCounts = Array<number>(10).fill(0);
  const ratings: number[] = [];
  let minutes = 0;
  for (const e of entries) {
    perMonth[Number(dateOf(e).slice(5, 7)) - 1]++;
    perWeekday[(new Date(dayNumber(dateOf(e)) * 86_400_000).getUTCDay() + 6) % 7]++;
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

  const yearReviews = (rowsOf(datasets, "reviews") ?? []).filter((r) => yearOf(r) === year);
  const longest = yearReviews.toSorted((a, b) => wordCount(b.Review) - wordCount(a.Review))[0];
  const released = entries.filter((e) => Number(e.Year));
  const oldest = released.toSorted((a, b) => Number(a.Year) - Number(b.Year))[0];

  return {
    year,
    username: rowsOf(datasets, "profile")?.[0]?.Username ?? "",
    entries: entries.length,
    films: new Set(entries.map(filmKey)).size,
    rewatches: entries.filter((e) => e.Rewatch === "Yes").length,
    reviews: yearReviews.length,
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
    topDecade: rank(released.map((e) => `${Math.floor(Number(e.Year) / 10) * 10}s`), 1)[0] ?? null,
    oldestFilm: oldest ? card(oldest) : null,
    perWeekday,
    longestStreak: longestStreak(entries.map(dateOf)),
    liked: (rowsOf(datasets, "likes/films") ?? []).filter((r) => yearOf(r) === year).length,
    longestReview: longest && wordCount(longest.Review) ? { name: longest.Name, words: wordCount(longest.Review) } : null,
    ...friendStats(datasets, feeds),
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
