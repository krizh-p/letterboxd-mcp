export type Activity = {
  name: string;
  year: string;
  watchedDate: string;
  rating: number | null;
  rewatch: boolean;
  liked: boolean;
  tmdbId: number | null;
  poster: string | null;
  link: string;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const CDATA = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/;

/** Text of the first `<tag>` in `xml`, decoded and trimmed; CDATA is kept raw. */
function tag(xml: string, name: string): string | undefined {
  const raw = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1];
  if (raw === undefined) return undefined;
  const cdata = raw.match(CDATA);
  return (cdata ? cdata[1] : decode(raw)).trim();
}

function posterOf(description: string | undefined): string | null {
  return description?.match(/<img[^>]*\ssrc="([^"]+)"/)?.[1] ?? null;
}

/** Film entries of a Letterboxd member RSS feed. Items that are not films (lists) are skipped. */
export function parseFeed(xml: string): Activity[] {
  const activity: Activity[] = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const name = tag(item, "letterboxd:filmTitle");
    if (!name) continue;
    const rated = tag(item, "letterboxd:memberRating");
    activity.push({
      name,
      year: tag(item, "letterboxd:filmYear") ?? "",
      watchedDate: tag(item, "letterboxd:watchedDate") ?? "",
      rating: rated && Number.isFinite(Number(rated)) ? Number(rated) : null,
      rewatch: tag(item, "letterboxd:rewatch") === "Yes",
      liked: tag(item, "letterboxd:memberLike") === "Yes",
      tmdbId: Number(tag(item, "tmdb:movieId")) || null,
      poster: posterOf(tag(item, "description")),
      link: tag(item, "link") ?? "",
    });
  }
  return activity;
}

/** A member's latest diary entries (the feed holds about 10). Letterboxd serves this feed to plain HTTP clients. */
export async function fetchActivity(username: string): Promise<Activity[]> {
  if (!/^\w+$/.test(username)) throw new Error(`"${username}" is not a valid Letterboxd username.`);
  const res = await fetch(`https://letterboxd.com/${username}/rss/`, { headers: { "user-agent": "letterboxd-mcp" } });
  if (res.status === 404) throw new Error(`No public Letterboxd member named ${username}.`);
  if (!res.ok) throw new Error(`Letterboxd returned ${res.status} for ${username}'s feed.`);
  return parseFeed(await res.text());
}
