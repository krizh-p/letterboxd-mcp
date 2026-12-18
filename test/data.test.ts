import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { importCsv, unpackExport, writeImportCsv } from "../src/data.ts";

test("unpackExport parses BOM, quoted multi-line fields, and nested lists", () => {
  const zip = zipSync({
    "diary.csv": strToU8('\uFEFFDate,Name,Review\n2024-01-01,Heat,"Great\nfilm, truly"\n2024-01-02,Alien,\n'),
    "ratings.csv": strToU8("Date,Name,Rating\n2024-01-01,Heat,4.5\n"),
    "lists/my-list.csv": strToU8(
      "Letterboxd list export v7\r\nDate,Name,Tags,URL,Description\r\n2024-01-01,My list,,https://x,d\r\n\r\nPosition,Name,Year\r\n1,Heat,1995\r\n2,Alien,1979\r\n",
    ),
    "notes.txt": strToU8("ignored"),
  });
  const byName = Object.fromEntries(unpackExport(zip).map((d) => [d.name, d]));

  assert.deepEqual(Object.keys(byName).sort(), ["diary", "lists/my-list", "ratings"]);
  assert.equal(byName.diary.rows.length, 2);
  assert.deepEqual(byName.diary.columns, ["Date", "Name", "Review"]);
  assert.equal(byName.diary.rows[0].Review, "Great\nfilm, truly");
  assert.equal(byName.ratings.rows[0].Rating, "4.5");
  assert.deepEqual(byName["lists/my-list"].columns, ["Position", "Name", "Year"]);
  assert.equal(byName["lists/my-list"].rows.length, 2);
  assert.equal(byName["lists/my-list"].rows[1].Name, "Alien");
});

test("unpackExport rejects bytes that are not a ZIP and ZIPs that are not an export", () => {
  assert.throws(() => unpackExport(strToU8("not a zip")), /not a readable ZIP/);
  assert.throws(() => unpackExport(zipSync({ "notes.csv": strToU8("a,b\n1,2\n") })), /not a Letterboxd export/);
  assert.equal(unpackExport(zipSync({ "watched.csv": strToU8("Date,Name,Year\n2024-01-01,Heat,1995\n") })).length, 1);
});

test("importCsv writes the Letterboxd header, quotes per RFC 4180, and ends rows with CRLF", () => {
  const csv = importCsv([
    { title: "Heat", year: 1995, tmdbId: 949 },
    { title: 'Say "Anything", 1989', year: 1989 },
    { title: "Untitled\nFilm" },
  ]);
  assert.equal(csv, 'Title,Year,tmdbID\r\nHeat,1995,949\r\n"Say ""Anything"", 1989",1989,\r\n"Untitled\nFilm",,\r\n');
  assert.equal(importCsv([]), "Title,Year,tmdbID\r\n");
});

test("writeImportCsv slugs the name and refuses to overwrite unless asked", () => {
  const dir = mkdtempSync(join(tmpdir(), "lbx-import-"));
  try {
    const first = writeImportCsv(dir, " Friends' Radar! ", [{ title: "Heat" }]);
    assert.equal(first.path, join(dir, "friends-radar.csv"));
    assert.equal(first.rows, 1);
    assert.equal(readFileSync(first.path, "utf8"), "Title,Year,tmdbID\r\nHeat,,\r\n");
    assert.throws(() => writeImportCsv(dir, "friends radar", [{ title: "Alien" }]), /already exists/);
    assert.equal(readFileSync(first.path, "utf8"), "Title,Year,tmdbID\r\nHeat,,\r\n");
    writeImportCsv(dir, "friends radar", [{ title: "Alien" }], true);
    assert.equal(readFileSync(first.path, "utf8"), "Title,Year,tmdbID\r\nAlien,,\r\n");
    assert.throws(() => writeImportCsv(dir, "!!!", []), /no letters or digits/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
