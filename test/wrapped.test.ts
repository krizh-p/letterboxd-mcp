import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dataset } from "../src/data.ts";
import { latestYear, renderWrapped, wrap } from "../src/wrapped.ts";

const dataset = (name: string, rows: Record<string, string>[]): Dataset => ({ name, path: `${name}.csv`, columns: [], rows });

const diary = dataset("diary", [
  // Logged in 2026 but watched in 2025: belongs to 2025.
  { Date: "2026-01-02", Name: "Heat", Year: "1995", Rating: "4", Rewatch: "", "Watched Date": "2025-12-30" },
  { Date: "2026-01-05", Name: "Alien", Year: "1979", Rating: "5", Rewatch: "", "Watched Date": "2026-01-05" },
  { Date: "2026-02-10", Name: "Heat", Year: "1995", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-02-10" },
  // No Watched Date: falls back to Date.
  { Date: "2026-02-11", Name: "Ran", Year: "1985", Rating: "5", Rewatch: "", "Watched Date": "" },
  { Date: "2026-03-01", Name: "Unrated", Year: "2000", Rating: "", Rewatch: "", "Watched Date": "2026-03-01" },
]);
const films = dataset("films", [
  { Name: "Heat", Year: "1995", Genres: "Crime; Drama", Directors: "Michael Mann", Cast: "Al Pacino; Robert De Niro", Runtime: "170", "Poster URL": "https://img/heat.jpg" },
  { Name: "Alien", Year: "1979", Genres: "Horror; Science Fiction", Directors: "Ridley Scott", Cast: "Sigourney Weaver", Runtime: "117", "Poster URL": "" },
  { Name: "Ran", Year: "1985", Genres: "Drama", Directors: "Akira Kurosawa", Cast: "", Runtime: "162", "Poster URL": "" },
  // Same title, different year: must not join to the 2000 diary entry.
  { Name: "Unrated", Year: "1999", Genres: "Comedy", Directors: "", Cast: "", Runtime: "999", "Poster URL": "" },
]);
const reviews = dataset("reviews", [
  { Date: "2026-01-06", Name: "Alien", Year: "1979", "Watched Date": "2026-01-05" },
  { Date: "2026-04-01", Name: "Heat", Year: "1995", "Watched Date": "2025-12-30" },
]);
const profile = dataset("profile", [{ Username: "krizhp" }]);

test("wrap assigns entries to the year by Watched Date, falling back to Date", () => {
  const w = wrap([diary, profile, reviews], 2026);
  assert.equal(w.username, "krizhp");
  assert.equal(w.entries, 4);
  assert.equal(w.films, 4);
  assert.equal(w.rewatches, 1);
  assert.equal(w.reviews, 1);
  assert.equal(w.perMonth[0], 1);
  assert.equal(w.perMonth[1], 2);
  assert.equal(w.perMonth[2], 1);
  assert.equal(wrap([diary], 2025).entries, 1);
  assert.equal(latestYear([diary]), 2026);
});

test("wrap rates, orders top films by rating then later watch, and counts stars", () => {
  const w = wrap([diary], 2026);
  assert.deepEqual(w.topRated.map((f) => f.name), ["Ran", "Alien", "Heat"]);
  assert.equal(w.averageRating, 4.83);
  assert.equal(w.ratingCounts[9], 2);
  assert.equal(w.ratingCounts[8], 1);
  assert.equal(w.firstFilm?.name, "Alien");
  assert.equal(w.lastFilm?.name, "Unrated");
});

test("wrap joins films on Name + Year for runtime, posters, and rankings", () => {
  const w = wrap([diary, films], 2026);
  assert.equal(w.minutes, 170 + 117 + 162);
  assert.equal(w.topRated.find((f) => f.name === "Heat")?.poster, "https://img/heat.jpg");
  assert.equal(w.topRated.find((f) => f.name === "Alien")?.poster, null);
  assert.deepEqual(w.topGenres[0], { name: "Drama", count: 2 });
  // Ties on count sort by name.
  assert.deepEqual(w.topGenres.slice(1).map((g) => g.name), ["Crime", "Horror", "Science Fiction"]);
  assert.deepEqual(w.topActors, [
    { name: "Al Pacino", count: 1 },
    { name: "Robert De Niro", count: 1 },
    { name: "Sigourney Weaver", count: 1 },
  ]);
});

test("wrap leaves minutes null and rankings empty without a films dataset", () => {
  const w = wrap([diary], 2026);
  assert.equal(w.minutes, null);
  assert.deepEqual(w.topGenres, []);
  assert.deepEqual(w.topDirectors, []);
});

test("latestYear and wrap handle an empty diary", () => {
  assert.throws(() => latestYear([dataset("diary", [])]), /no entries/);
  assert.equal(wrap([dataset("diary", [])], 2026).entries, 0);
});

test("renderWrapped keeps film names from breaking out of the data block", () => {
  const evil = "</script><img src=x onerror=alert(1)>";
  const w = wrap([dataset("diary", [{ Date: "2026-01-05", Name: evil, Year: "2026", Rating: "4" }])], 2026);
  const html = renderWrapped(w);
  assert.ok(!html.includes(evil));
  const block = html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)?.[1] ?? "";
  assert.equal(JSON.parse(block).topRated[0].name, evil);
});

test("wrap reads decade, weekday, streak, likes, and longest review from the export alone", () => {
  const likes = dataset("likes/films", [
    { Date: "2026-01-05", Name: "Alien", Year: "1979" },
    { Date: "2025-06-01", Name: "Heat", Year: "1995" },
  ]);
  const written = dataset("reviews", [
    { Date: "2026-01-06", Name: "Alien", Year: "1979", Review: "Perfect.", "Watched Date": "2026-01-05" },
    { Date: "2026-02-12", Name: "Ran", Year: "1985", Review: "Lear, but with horses and fire.", "Watched Date": "2026-02-11" },
  ]);
  const w = wrap([diary, likes, written], 2026);
  assert.deepEqual(w.topDecade, { name: "1970s", count: 1 });
  assert.equal(w.oldestFilm?.name, "Alien");
  // 2026-01-05 Monday, 2026-02-10 Tuesday, 2026-02-11 Wednesday, 2026-03-01 Sunday.
  assert.deepEqual(w.perWeekday, [1, 1, 1, 0, 0, 0, 1]);
  assert.equal(w.longestStreak, 2);
  assert.equal(w.liked, 1);
  assert.deepEqual(w.longestReview, { name: "Ran", words: 6 });
});
