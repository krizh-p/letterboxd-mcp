import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeed } from "../src/rss.ts";

const feed = `<?xml version="1.0"?><rss xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org"><channel>
<item>
  <title>Mad Max: Fury Road &amp; Friends, 2015 - ★★★★</title>
  <link>https://letterboxd.com/someone/film/fury/</link>
  <pubDate>Wed, 16 Dec 2026 12:05:11 +1300</pubDate>
  <letterboxd:watchedDate>2026-12-15</letterboxd:watchedDate>
  <letterboxd:rewatch>Yes</letterboxd:rewatch>
  <letterboxd:filmTitle>Mad Max: Fury Road &amp; Friends &#039;15</letterboxd:filmTitle>
  <letterboxd:filmYear>2015</letterboxd:filmYear>
  <letterboxd:memberRating>4.5</letterboxd:memberRating>
  <letterboxd:memberLike>Yes</letterboxd:memberLike>
  <tmdb:movieId>76341</tmdb:movieId>
  <description><![CDATA[ <p><img src="https://a.ltrbxd.com/fury.jpg?v=1"/></p> <p>Review &amp; text</p> ]]></description>
</item>
<item>
  <title>Heat, 1995</title>
  <link>https://letterboxd.com/someone/film/heat/</link>
  <letterboxd:watchedDate>2026-12-10</letterboxd:watchedDate>
  <letterboxd:rewatch>No</letterboxd:rewatch>
  <letterboxd:filmTitle>Heat</letterboxd:filmTitle>
  <letterboxd:filmYear>1995</letterboxd:filmYear>
  <letterboxd:memberLike>No</letterboxd:memberLike>
  <tmdb:movieId>949</tmdb:movieId>
  <description><![CDATA[ <p>No poster here.</p> ]]></description>
</item>
<item>
  <title>My ranked list</title>
  <link>https://letterboxd.com/someone/list/ranked/</link>
  <description><![CDATA[ <p><img src="https://a.ltrbxd.com/list.jpg"/></p> ]]></description>
</item>
</channel></rss>`;

test("parseFeed reads film items, decodes entities, and skips list items", () => {
  const activity = parseFeed(feed);
  assert.equal(activity.length, 2);
  assert.deepEqual(activity[0], {
    name: "Mad Max: Fury Road & Friends '15",
    year: "2015",
    watchedDate: "2026-12-15",
    rating: 4.5,
    rewatch: true,
    liked: true,
    tmdbId: 76341,
    poster: "https://a.ltrbxd.com/fury.jpg?v=1",
    link: "https://letterboxd.com/someone/film/fury/",
  });
});

test("parseFeed leaves an unrated, poster-less item with null rating and poster", () => {
  const heat = parseFeed(feed)[1];
  assert.equal(heat.name, "Heat");
  assert.equal(heat.rating, null);
  assert.equal(heat.poster, null);
  assert.equal(heat.rewatch, false);
  assert.equal(heat.liked, false);
});

test("parseFeed returns nothing for a feed without items", () => {
  assert.deepEqual(parseFeed("<rss><channel></channel></rss>"), []);
});
