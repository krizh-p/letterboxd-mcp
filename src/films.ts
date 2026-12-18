import { readFileSync, writeFileSync } from "node:fs";
import type { Dataset } from "./data.ts";

const API = "https://api.themoviedb.org/3";
const POSTER = "https://image.tmdb.org/t/p/w500";
const CONCURRENCY = 8;
const CACHE_VERSION = 1;
const CAST_SIZE = 10;
const FILM_LINK_DATASETS = new Set(["watched", "watchlist", "ratings", "likes/films"]);

type FilmRef = { name: string; year: string; uri: string };

type FilmMeta = {
  tmdbId: number;
  tmdbType: "movie" | "tv";
  imdbId: string;
  genres: string[];
  directors: string[];
  cast: string[];
  runtime: number | null;
  countries: string[];
  languages: string[];
  originalLanguage: string;
  studios: string[];
  releaseDate: string;
  tmdbRating: number;
  tmdbVotes: number;
  popularity: number;
  budget: number | null;
  revenue: number | null;
  posterUrl: string;
  overview: string;
};

type Cache = Record<string, FilmMeta | null>;
type Get = (path: string, params?: Record<string, string>) => Promise<any>;

const COLUMNS: [string, (m: FilmMeta) => string | number | string[] | null][] = [
  ["TMDB ID", (m) => m.tmdbId],
  ["TMDB Type", (m) => m.tmdbType],
  ["IMDb ID", (m) => m.imdbId],
  ["Genres", (m) => m.genres],
  ["Directors", (m) => m.directors],
  ["Cast", (m) => m.cast],
  ["Runtime", (m) => m.runtime],
  ["Countries", (m) => m.countries],
  ["Languages", (m) => m.languages],
  ["Original Language", (m) => m.originalLanguage],
  ["Studios", (m) => m.studios],
  ["Release Date", (m) => m.releaseDate],
  ["TMDB Rating", (m) => m.tmdbRating],
  ["TMDB Votes", (m) => m.tmdbVotes],
  ["Popularity", (m) => m.popularity],
  ["Budget", (m) => m.budget],
  ["Revenue", (m) => m.revenue],
  ["Poster URL", (m) => m.posterUrl],
  ["Overview", (m) => m.overview],
];

// Watched, watchlist, ratings, liked films and list entries link to the film itself.
// Diary and review links point at the entry, so those join to films on Name + Year.
function filmRefs(datasets: Dataset[]): FilmRef[] {
  const refs = new Map<string, FilmRef>();
  for (const d of datasets) {
    const column = d.name.startsWith("lists/") ? "URL" : FILM_LINK_DATASETS.has(d.name) ? "Letterboxd URI" : undefined;
    if (!column) continue;
    for (const row of d.rows) {
      const uri = row[column];
      if (uri && !refs.has(uri)) refs.set(uri, { name: row.Name, year: row.Year, uri });
    }
  }
  return [...refs.values()];
}

function tmdbClient(key: string): Get {
  const bearer = key.startsWith("eyJ");
  return async (path, params = {}) => {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    if (!bearer) url.searchParams.set("api_key", key);
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { headers: bearer ? { authorization: `Bearer ${key}` } : {} });
      if (res.status === 429 && attempt < 5) {
        await new Promise((r) => setTimeout(r, Number(res.headers.get("retry-after") ?? 1) * 1000));
        continue;
      }
      if (res.status === 401) throw new Error("TMDB rejected TMDB_API_KEY. See the README section on getting a TMDB API key.");
      if (!res.ok) throw new Error(`TMDB returned ${res.status} for ${path}`);
      return res.json();
    }
  };
}

async function findOnTmdb(get: Get, ref: FilmRef): Promise<{ type: "movie" | "tv"; id: number } | undefined> {
  const year = (param: string) => (ref.year ? { [param]: ref.year } : {});
  const searches = [
    { type: "movie", title: "title", params: year("primary_release_year") },
    { type: "movie", title: "title", params: year("year") },
    { type: "tv", title: "name", params: year("first_air_date_year") },
  ] as const;
  const wanted = ref.name.toLowerCase();
  for (const { type, title, params } of searches) {
    const { results } = await get(`/search/${type}`, { query: ref.name, ...params });
    const hit = results.find((r: any) => r[title]?.toLowerCase() === wanted) ?? results[0];
    if (hit) return { type, id: hit.id };
  }
  return undefined;
}

const names = (items: { name: string }[] | undefined) => (items ?? []).map((i) => i.name);

async function details(get: Get, type: "movie" | "tv", id: number): Promise<FilmMeta> {
  const d = await get(`/${type}/${id}`, { append_to_response: type === "movie" ? "credits" : "credits,external_ids" });
  const shared = {
    tmdbId: d.id,
    tmdbType: type,
    genres: names(d.genres),
    cast: names(d.credits?.cast?.slice(0, CAST_SIZE)),
    countries: names(d.production_countries),
    languages: (d.spoken_languages ?? []).map((l: { english_name: string }) => l.english_name),
    originalLanguage: d.original_language ?? "",
    studios: names(d.production_companies),
    tmdbRating: d.vote_average,
    tmdbVotes: d.vote_count,
    popularity: d.popularity,
    posterUrl: d.poster_path ? POSTER + d.poster_path : "",
    overview: d.overview ?? "",
  };
  return type === "movie"
    ? {
        ...shared,
        imdbId: d.imdb_id ?? "",
        directors: (d.credits?.crew ?? []).filter((c: { job: string }) => c.job === "Director").map((c: { name: string }) => c.name),
        runtime: d.runtime || null,
        releaseDate: d.release_date ?? "",
        budget: d.budget || null,
        revenue: d.revenue || null,
      }
    : {
        ...shared,
        imdbId: d.external_ids?.imdb_id ?? "",
        directors: names(d.created_by),
        runtime: d.episode_run_time?.[0] ?? null,
        releaseDate: d.first_air_date ?? "",
        budget: null,
        revenue: null,
      };
}

function readCache(path: string): Cache {
  try {
    const file = JSON.parse(readFileSync(path, "utf8"));
    return file.version === CACHE_VERSION ? file.films : {};
  } catch {
    return {};
  }
}

async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

const cell = (value: string | number | string[] | null) =>
  `"${(Array.isArray(value) ? value.join("; ") : String(value ?? "")).replaceAll('"', '""')}"`;

export async function enrichFilms(
  datasets: Dataset[],
  key: string,
  cachePath: string,
): Promise<{ csv: string; matched: number; total: number }> {
  const refs = filmRefs(datasets);
  const cache = readCache(cachePath);
  const get = tmdbClient(key);
  try {
    await forEachLimit(
      refs.filter((r) => !(r.uri in cache)),
      CONCURRENCY,
      async (ref) => {
        const hit = await findOnTmdb(get, ref);
        cache[ref.uri] = hit ? await details(get, hit.type, hit.id) : null;
      },
    );
  } finally {
    writeFileSync(cachePath, JSON.stringify({ version: CACHE_VERSION, films: cache }));
  }
  const header = ["Name", "Year", "Letterboxd URI", ...COLUMNS.map(([name]) => name)];
  const lines = refs.map((ref) => {
    const meta = cache[ref.uri];
    return [ref.name, ref.year, ref.uri, ...COLUMNS.map(([, read]) => (meta ? read(meta) : null))].map(cell).join(",");
  });
  return {
    csv: [header.map(cell).join(","), ...lines].join("\r\n") + "\r\n",
    matched: refs.filter((r) => cache[r.uri]).length,
    total: refs.length,
  };
}
