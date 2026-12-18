import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { parse } from "csv-parse/sync";
import type { Dataset } from "../src/data.ts";
import { enrichFilms } from "../src/films.ts";

const dataset = (name: string, rows: Record<string, string>[]): Dataset => ({ name, path: `${name}.csv`, columns: [], rows });

const datasets = [
  dataset("watched", [
    { Name: "Heat", Year: "1995", "Letterboxd URI": "https://boxd.it/heat" },
    { Name: "The Penguin", Year: "2024", "Letterboxd URI": "https://boxd.it/penguin" },
  ]),
  dataset("watchlist", [{ Name: "Nowhere Film", Year: "2030", "Letterboxd URI": "https://boxd.it/nowhere" }]),
  dataset("lists/faves", [{ Name: "Heat", Year: "1995", URL: "https://boxd.it/heat" }]),
  dataset("diary", [{ Name: "Heat", Year: "1995", "Letterboxd URI": "https://boxd.it/diary-entry" }]),
];

const tmdb: Record<string, unknown> = {
  "/3/search/movie?query=Heat&primary_release_year=1995": { results: [{ id: 1, title: "Heat 2" }, { id: 949, title: "Heat" }] },
  "/3/movie/949?append_to_response=credits": {
    id: 949,
    imdb_id: "tt0113277",
    genres: [{ name: "Crime" }, { name: "Drama" }],
    runtime: 170,
    release_date: "1995-12-15",
    production_countries: [{ name: "United States of America" }],
    spoken_languages: [{ english_name: "English" }],
    original_language: "en",
    production_companies: [{ name: "Regency" }],
    vote_average: 7.9,
    vote_count: 7000,
    popularity: 50,
    budget: 60000000,
    revenue: 187000000,
    poster_path: "/heat.jpg",
    overview: 'A "cop" and a thief.',
    credits: { cast: [{ name: "Al Pacino" }, { name: "Robert De Niro" }], crew: [{ job: "Director", name: "Michael Mann" }, { job: "Writer", name: "X" }] },
  },
  "/3/search/tv?query=The+Penguin&first_air_date_year=2024": { results: [{ id: 194764, name: "The Penguin" }] },
  "/3/tv/194764?append_to_response=credits%2Cexternal_ids": {
    id: 194764,
    genres: [{ name: "Crime" }],
    episode_run_time: [60],
    first_air_date: "2024-09-19",
    created_by: [{ name: "Lauren LeFranc" }],
    external_ids: { imdb_id: "tt15435876" },
    vote_average: 8.5,
    vote_count: 900,
    poster_path: "/penguin.jpg",
    credits: { cast: [{ name: "Colin Farrell" }] },
  },
};

function stubTmdb() {
  const requests: Request[] = [];
  const fetchMock = mock.method(globalThis, "fetch", async (input: URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);
    const url = new URL(input);
    url.searchParams.delete("api_key");
    return Response.json(tmdb[url.pathname + url.search] ?? { results: [] });
  });
  return { requests, restore: () => fetchMock.mock.restore() };
}

test("enrichFilms matches films and shows on TMDB, keeps unmatched rows, and caches", async () => {
  const cachePath = join(mkdtempSync(join(tmpdir(), "lbx-")), "cache.json");
  const stub = stubTmdb();
  try {
    const result = await enrichFilms(datasets, "v3key", cachePath);
    const rows: Record<string, string>[] = parse(result.csv, { columns: true });
    const byName = Object.fromEntries(rows.map((r) => [r.Name, r]));

    assert.equal(result.total, 3);
    assert.equal(result.matched, 2);
    assert.deepEqual(rows.map((r) => r.Name), ["Heat", "The Penguin", "Nowhere Film"]);
    assert.equal(byName.Heat["TMDB ID"], "949");
    assert.equal(byName.Heat.Directors, "Michael Mann");
    assert.equal(byName.Heat.Genres, "Crime; Drama");
    assert.equal(byName.Heat.Runtime, "170");
    assert.equal(byName.Heat["Poster URL"], "https://image.tmdb.org/t/p/w500/heat.jpg");
    assert.equal(byName.Heat.Overview, 'A "cop" and a thief.');
    assert.equal(byName["The Penguin"]["TMDB Type"], "tv");
    assert.equal(byName["The Penguin"].Directors, "Lauren LeFranc");
    assert.equal(byName["The Penguin"]["IMDb ID"], "tt15435876");
    assert.equal(byName["Nowhere Film"]["TMDB ID"], "");
    assert.ok(stub.requests.every((r) => new URL(r.url).searchParams.get("api_key") === "v3key"));

    const before = stub.requests.length;
    const again = await enrichFilms(datasets, "v3key", cachePath);
    assert.equal(stub.requests.length, before, "second run should be served from the cache");
    assert.equal(again.csv, result.csv);
  } finally {
    stub.restore();
  }
});

test("enrichFilms sends a read access token as a Bearer header", async () => {
  const cachePath = join(mkdtempSync(join(tmpdir(), "lbx-")), "cache.json");
  const stub = stubTmdb();
  try {
    await enrichFilms([datasets[0]], "eyJtoken", cachePath);
    assert.ok(stub.requests.length > 0);
    for (const r of stub.requests) {
      assert.equal(r.headers.get("authorization"), "Bearer eyJtoken");
      assert.equal(new URL(r.url).searchParams.has("api_key"), false);
    }
  } finally {
    stub.restore();
  }
});
