import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dataset } from "../src/data.ts";
import type { Activity } from "../src/rss.ts";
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

const act = (name: string, year: string, rating: number | null, poster: string | null = null): Activity => ({
  name,
  year,
  watchedDate: "2026-12-01",
  rating,
  rewatch: false,
  liked: false,
  tmdbId: null,
  poster,
  link: "",
});
const mine = [
  diary,
  dataset("watched", [
    { Name: "Heat", Year: "1995" },
    { Name: "Alien", Year: "1979" },
    { Name: "Old Favourite", Year: "1960" },
  ]),
  dataset("ratings", [
    { Name: "Heat", Year: "1995", Rating: "4.5" },
    { Name: "Alien", Year: "1979", Rating: "5" },
    { Name: "Old Favourite", Year: "1960", Rating: "3" },
  ]),
];

test("wrap leaves friends, hotTake, and radar empty without feeds", () => {
  const w = wrap(mine, 2026);
  assert.deepEqual(w.friends, []);
  assert.equal(w.hotTake, null);
  assert.deepEqual(w.radar, []);
});

test("wrap ranks friends by the share of their recent films you have seen, counting a rewatch once", () => {
  const w = wrap(mine, 2026, [
    { username: "low", activity: [act("Heat", "1995", 4), act("Nope", "2020", 3), act("Nada", "2021", 3), act("Nil", "2022", 3)] },
    { username: "high", activity: [act("Alien", "1979", 5), act("Alien", "1979", 5), act("Old Favourite", "1960", null), act("Nope", "2020", 3)] },
    { username: "empty", activity: [] },
  ]);
  assert.deepEqual(w.friends, [
    { username: "high", recent: 3, seen: 2 },
    { username: "low", recent: 4, seen: 1 },
  ]);
});

test("wrap picks the shared film with the biggest rating gap, and only from 1.5 stars apart", () => {
  const feeds = (theirs: number) => [{ username: "pal", activity: [act("Heat", "1995", theirs, "https://img/heat.jpg"), act("Alien", "1979", 4)] }];
  assert.deepEqual(wrap(mine, 2026, feeds(2)).hotTake, {
    name: "Heat",
    year: "1995",
    poster: "https://img/heat.jpg",
    yours: 4.5,
    friend: "pal",
    theirs: 2,
  });
  // Heat is 1.5 apart (kept); Alien is 1 apart.
  assert.equal(wrap(mine, 2026, feeds(3)).hotTake?.name, "Heat");
  // Heat is 1 apart and Alien is 1 apart: no hot take.
  assert.equal(wrap(mine, 2026, feeds(3.5)).hotTake, null);
  // An unrated friend entry, or a film you did not rate, never makes a hot take.
  assert.equal(wrap(mine, 2026, [{ username: "pal", activity: [act("Heat", "1995", null), act("Nope", "2020", 0.5)] }]).hotTake, null);
});

test("wrap's radar skips films you watched, ranks by friend count then best rating, and keeps five", () => {
  const w = wrap(mine, 2026, [
    { username: "a", activity: [act("Heat", "1995", 5), act("Both", "2020", 3, "https://img/both.jpg"), act("Solo High", "2021", 5), act("Solo Low", "2022", 2)] },
    { username: "b", activity: [act("Both", "2020", 4), act("Ran", "1985", 5), act("Solo Mid", "2023", 3), act("Six", "2024", 1)] },
    { username: "c", activity: [act("Seven", "2025", 1)] },
  ]);
  // Ran is in the diary (watched in 2026) even though it is not in `watched`.
  assert.deepEqual(w.radar.map((f) => f.name), ["Both", "Solo High", "Solo Mid", "Solo Low", "Seven"]);
  // Seven and Six tie on friends and rating; the name breaks it, and Six falls off the end.
  assert.deepEqual(w.radar[0], { name: "Both", year: "2020", poster: "https://img/both.jpg", friends: ["a", "b"] });
});
