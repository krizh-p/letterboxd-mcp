// Builds the story from the embedded data. Every user string goes through textContent.
const D = JSON.parse(document.getElementById("data").textContent);
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const DURATION = 6000;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const card = document.getElementById("card");
const barsEl = document.getElementById("bars");
const stage = document.getElementById("stage");

const u = (n) => "calc(var(--u)*" + n + ")";
const plural = (n, one, many) => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);

function el(tag, cls, text, style) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  if (style) for (const k in style) node.style.setProperty(k, style[k]);
  return node;
}

let riseIndex = 0;
function rise(node) {
  node.classList.add("rise");
  node.style.setProperty("--i", String(riseIndex++));
  return node;
}

// Font size (in u) that keeps the longest word inside `width` u.
function fit(text, width, max) {
  const longest = Math.max(1, ...String(text).split(/\s+/).map((w) => w.length));
  return Math.min(max, width / (0.66 * longest));
}
const big = (text, width, max) => el("div", "big", text, { "font-size": u(fit(text, width, max)) });

function tickUp(node, to, decimals) {
  const fmt = (v) => (decimals ? v.toFixed(decimals) : Math.round(v).toLocaleString("en-US"));
  node.textContent = fmt(REDUCED ? to : 0);
  if (REDUCED) return;
  const t0 = performance.now();
  requestAnimationFrame(function step(now) {
    if (!node.isConnected) return;
    const p = Math.min(1, (now - t0) / 1300);
    node.textContent = fmt(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  });
}
function counter(value, width, max, decimals) {
  const node = big(decimals ? value.toFixed(decimals) : value.toLocaleString("en-US"), width, max);
  tickUp(node, value, decimals || 0);
  return node;
}

function poster(film, w, h, withTitle) {
  const box = el("div", "poster", null, { width: u(w), height: u(h) });
  if (withTitle) box.append(el("span", null, film.name));
  if (film.poster) {
    const img = el("img");
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => img.remove());
    img.src = film.poster;
    box.append(img);
  }
  return box;
}

function chart(values, labels, height) {
  const max = Math.max(...values, 1);
  const top = values.indexOf(Math.max(...values));
  const wrap = el("div", "chart");
  const plot = el("div", "plot", null, { height: u(height) });
  values.forEach((v, i) => {
    const h = (v / max) * 84;
    const col = el("div", "col");
    col.append(el("div", "bar" + (i === top ? " hot" : ""), null, { height: v ? h + "%" : "2px", "--i": String(i) }));
    if (i === top && v > 0) col.append(el("div", "val", String(v), { bottom: "calc(" + h + "% + " + u(1) + ")" }));
    plot.append(col);
  });
  const axis = el("div", "axis");
  labels.forEach((l) => axis.append(el("span", null, l)));
  wrap.append(plot, axis);
  return wrap;
}

// Items are { name, count }, plus optional label (replaces the count text), note (a line under the name), and hot (emphasised row).
function rows(items, startRank) {
  const max = Math.max(...items.map((x) => x.count)) || 1;
  const list = el("div", "rows");
  items.forEach((x, i) => {
    const row = rise(el("div", x.hot ? "row hot" : "row"));
    row.append(el("span", "rank dim", String(startRank + i)), el("span", "rname", x.name), el("span", "rcount", x.label ?? String(x.count)));
    if (x.note) row.append(el("span", "rnote small dim", x.note));
    const meter = el("div", "meter");
    meter.append(el("i", null, null, { width: (x.count / max) * 100 + "%" }));
    row.append(meter);
    list.append(row);
  });
  return list;
}

function stars(avg) {
  const wrap = el("div", "stars");
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label", avg.toFixed(1) + " out of 5 stars");
  wrap.append(el("span", "off", "★★★★★"));
  wrap.append(el("span", "on", "★★★★★", { width: (avg / 5) * 100 + "%" }));
  return wrap;
}

// ---- slides: each returns { theme: [bg, fg], nodes } ----

function introSlide() {
  const nodes = [];
  if (D.username) nodes.push(rise(el("div", "kicker", "@" + D.username)));
  nodes.push(rise(big(String(D.year), 86, 34)), rise(big("Wrapped", 86, 22)), rise(el("p", "sub", "Your year in film.")));
  nodes.push(rise(el("p", "small dim", "Tap or press → to continue")));
  return { theme: ["#2a0a5e", "#c6ff3d"], nodes };
}

function entriesSlide() {
  const nodes = [rise(el("div", "kicker", "This year you watched")), rise(counter(D.films, 86, 46)), rise(el("div", "big", D.films === 1 ? "film" : "films", { "font-size": u(13) }))];
  const hours = D.minutes == null ? 0 : Math.round(D.minutes / 60);
  if (hours >= 1) nodes.push(rise(el("p", "sub", "That's " + plural(hours, "hour", "hours") + " in the dark.")));
  const lines = [];
  if (D.rewatches) lines.push(plural(D.rewatches, "rewatch", "rewatches"));
  if (lines.length) nodes.push(rise(el("p", "small dim", lines.join(" · "))));
  if (D.entries > 1 && D.firstFilm && D.lastFilm) {
    nodes.push(rise(el("p", "small dim", "Opened with " + D.firstFilm.name + ". Closed with " + D.lastFilm.name + ".")));
  }
  return { theme: ["#0a1030", "#ff3d8b"], nodes };
}

function monthsSlide() {
  const top = D.perMonth.indexOf(Math.max(...D.perMonth));
  const nodes = [rise(el("div", "kicker", "Your busiest month")), rise(big(MONTHS[top], 86, 26)), rise(el("p", "sub", plural(D.perMonth[top], "film", "films") + " logged."))];
  const c = chart(D.perMonth, MONTHS.map((m) => m[0]), 36);
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", "Films per month: " + MONTHS.map((m, i) => m + " " + D.perMonth[i]).join(", "));
  nodes.push(c);
  return { theme: ["#00444d", "#ff8a1f"], nodes };
}

function habitsSlide() {
  const top = D.perWeekday.indexOf(Math.max(...D.perWeekday));
  const nodes = [rise(el("div", "kicker", "Your film night")), rise(big(WEEKDAYS[top] + "s", 86, 22)), rise(el("p", "sub", plural(D.perWeekday[top], "film", "films") + " on " + WEEKDAYS[top] + "s."))];
  if (D.longestStreak >= 3) nodes.push(rise(el("p", "small dim", "Longest streak: " + D.longestStreak + " days in a row.")));
  const c = chart(D.perWeekday, WEEKDAYS.map((d) => d[0]), 30);
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", "Films per weekday: " + WEEKDAYS.map((d, i) => d + " " + D.perWeekday[i]).join(", "));
  nodes.push(c);
  return { theme: ["#0f3d2e", "#ffb3d9"], nodes };
}

function decadeSlide() {
  const nodes = [rise(el("div", "kicker", "The decade you lived in")), rise(big(D.topDecade.name, 86, 34)), rise(el("p", "sub", plural(D.topDecade.count, "film", "films") + " from the " + D.topDecade.name + "."))];
  if (D.oldestFilm) nodes.push(rise(el("p", "small dim", "Furthest back: " + D.oldestFilm.name + " (" + D.oldestFilm.year + ").")));
  return { theme: ["#ff5a36", "#14002e"], nodes };
}

function loveSlide() {
  const nodes = [rise(el("div", "kicker", "Straight from the heart"))];
  if (D.liked) nodes.push(rise(counter(D.liked, 86, 46)), rise(el("p", "sub", (D.liked === 1 ? "film" : "films") + " you hearted.")));
  else nodes.push(rise(counter(D.reviews, 86, 46)), rise(el("p", "sub", (D.reviews === 1 ? "review" : "reviews") + " written.")));
  const lines = [];
  if (D.liked && D.reviews) lines.push("You wrote " + plural(D.reviews, "review", "reviews") + ".");
  if (D.longestReview) lines.push("The longest, " + plural(D.longestReview.words, "word", "words") + ", was about " + D.longestReview.name + ".");
  if (lines.length) nodes.push(rise(el("p", "small dim", lines.join(" "))));
  return { theme: ["#e4dcff", "#4b00c2"], nodes };
}

function genresSlide() {
  const [first, ...rest] = D.topGenres;
  const nodes = [rise(el("div", "kicker", "Your top genre")), rise(big(first.name, 86, 24)), rise(el("p", "sub", plural(first.count, "film", "films") + ".") )];
  if (rest.length) nodes.push(rise(el("div", "kicker dim", "Also on repeat")), rows(rest, 2));
  return { theme: ["#0b0b0b", "#c7b2ff"], nodes };
}

// When every count is equal, ranking and meters would only imply a winner: show the shared count once, then the names.
function listSlide(kicker, items, theme) {
  return () => {
    const nodes = [rise(el("div", "kicker", kicker))];
    if (items.every((x) => x.count === items[0].count)) {
      const names = el("div", "names");
      items.forEach((x) => names.append(rise(el("div", "rname", x.name))));
      nodes.push(rise(big(items[0].count + "×", 86, 36)), rise(el("p", "sub", "films each.")), names);
    } else nodes.push(rows(items, 1));
    return { theme, nodes };
  };
}

function ratingSlide() {
  const avg = D.averageRating;
  const [label, quip] = avg >= 4 ? ["Generous", "You never met a film you couldn't love."] : avg <= 2.5 ? ["Tough critic", "Stars are earned here."] : ["Fair", "Stars where stars are due."];
  const labels = ["½", "1", "", "2", "", "3", "", "4", "", "5"];
  return {
    theme: ["#f3ff4f", "#2a0a8a"],
    nodes: [
      rise(el("div", "kicker", "Your average rating")),
      rise(stars(avg)),
      rise(counter(avg, 86, 24, 1)),
      rise(big(label, 86, 15)),
      rise(el("p", "sub", quip)),
      chart(D.ratingCounts, labels, 26),
    ],
  };
}

function topRatedSlide() {
  const list = el("div", "rows");
  D.topRated.forEach((f) => {
    const row = rise(el("div", "film"));
    const meta = el("div", "meta");
    meta.append(el("div", "title", f.name), el("div", "when dim", f.year + "  ·  ★ " + f.rating));
    row.append(poster(f, 14, 21, true), meta);
    list.append(row);
  });
  list.style.setProperty("gap", u(3.2));
  return { theme: ["#ff3d8b", "#0a1030"], nodes: [rise(el("div", "kicker", "Your highest rated")), list] };
}

// Friends' feeds hold only their latest diary entries, so these slides say "lately", never "this year".
function crewSlide() {
  const friends = D.friends.slice(0, 5);
  const items = friends.map((f, i) => {
    const share = Math.round((f.seen / f.recent) * 100);
    return { name: "@" + f.username, count: share, label: share + "%", note: "seen " + f.seen + " of their last " + f.recent, hot: i === 0 };
  });
  const top = friends[0];
  const line = top.seen > 0 ? "You and @" + top.username + " are the most in sync." : "Nothing overlaps lately. Time to compare notes.";
  return { theme: ["#00b3a4", "#10243e"], nodes: [rise(el("div", "kicker", "Your crew, lately")), rise(el("p", "sub", line)), rows(items, 1)] };
}

const starText = (n) => "★" + n;

function hotTakeSlide() {
  const t = D.hotTake;
  const row = rise(el("div", "film"));
  const meta = el("div", "meta");
  meta.append(el("div", "title", t.name), el("div", "when dim", t.year));
  row.append(poster(t, 24, 36, true), meta);
  return {
    theme: ["#7a0019", "#ffd23f"],
    nodes: [
      rise(el("div", "kicker", "Hot take")),
      row,
      rise(counter(Math.abs(t.yours - t.theirs), 86, 30, 1)),
      rise(el("p", "sub", "stars apart.")),
      rise(el("p", "small", "You: " + starText(t.yours) + "  ·  @" + t.friend + ": " + starText(t.theirs))),
      rise(el("p", "small dim", "From their recent diary.")),
    ],
  };
}

function radarSlide() {
  const list = el("div", "rows");
  D.radar.forEach((f) => {
    const row = rise(el("div", "film"));
    const meta = el("div", "meta");
    meta.append(el("div", "title", f.name), el("div", "when dim", f.friends.map((n) => "@" + n).join(", ")));
    row.append(poster(f, 14, 21, true), meta);
    list.append(row);
  });
  list.style.setProperty("gap", u(3.2));
  return { theme: ["#06283d", "#ffb4a2"], nodes: [rise(el("div", "kicker", "On your friends' radar")), rise(el("p", "small dim", "Logged recently by friends. Not yet by you.")), list] };
}

function summarySlide() {
  const left = el("div", "panel");
  left.append(rise(el("div", "kicker", "Top films")));
  D.topRated.forEach((f, i) => {
    const row = rise(el("div", "mini"));
    row.append(el("span", "n", String(i + 1)), poster(f, 7, 10.5, false), el("span", "t", f.name));
    left.append(row);
  });

  const hours = D.minutes == null ? 0 : Math.round(D.minutes / 60);
  const stats = [];
  if (D.topGenres.length) stats.push(["Top genre", D.topGenres[0].name]);
  else if (D.topDecade) stats.push(["Top decade", D.topDecade.name]);
  stats.push(["Films", D.films.toLocaleString("en-US")]);
  if (hours >= 1) stats.push(["Hours", hours.toLocaleString("en-US")]);
  if (D.averageRating != null) stats.push(["Avg rating", D.averageRating.toFixed(1)]);
  if (stats.length < 4 && D.reviews) stats.push(["Reviews", String(D.reviews)]);
  const right = el("div", "panel");
  stats.slice(0, 4).forEach(([k, v]) => {
    const stat = rise(el("div", "stat"));
    stat.append(el("div", "k dim", k), el("div", "big v", v, { "font-size": u(fit(v, 33, 10)) }));
    right.append(stat);
  });

  const grid = el("div", "grid");
  grid.append(left, right);
  const foot = el("div", "foot");
  foot.append(el("div", "small dim", D.username ? "@" + D.username : "Your year in film"));
  const replay = el("button", "replay", "Replay");
  replay.type = "button";
  replay.addEventListener("click", () => go(0));
  foot.append(replay);
  return {
    theme: ["#c6ff3d", "#2a0a5e"],
    final: true,
    between: true,
    nodes: [rise(big(D.year + " Wrapped", 86, 14)), grid, rise(foot)],
  };
}

const ranked = (items) => items.length > 0 && items[0].count >= 2;
const slides = [
  introSlide,
  entriesSlide,
  monthsSlide,
  habitsSlide,
  D.topDecade && decadeSlide,
  ranked(D.topGenres) && genresSlide,
  ranked(D.topDirectors) && listSlide("Directors you kept coming back to", D.topDirectors, ["#1d2fe0", "#ffe94d"]),
  ranked(D.topActors) && listSlide("Faces you saw the most", D.topActors, ["#4a0d2a", "#6bffcf"]),
  D.averageRating != null && ratingSlide,
  (D.liked > 0 || D.reviews > 0) && loveSlide,
  D.topRated.length > 0 && topRatedSlide,
  D.friends.length > 0 && crewSlide,
  D.hotTake && hotTakeSlide,
  D.radar.length > 0 && radarSlide,
  summarySlide,
].filter(Boolean);

// Shape presets: [kind, left, top, size, dx, dy, rotation, seconds], all in u.
const SHAPES = [
  [["circle", 50, -12, 70, -12, 14, 0, 18], ["ring", -22, 110, 56, 16, -10, 40, 22], ["stripes", 60, 118, 50, -10, -14, -30, 26]],
  [["blob", -20, -10, 64, 18, 12, 50, 20], ["circle", 70, 100, 50, -14, -12, 0, 17], ["ring", 58, 40, 24, -8, 16, 60, 24]],
  [["half", -10, 128, 100, 10, -20, 0, 19], ["circle", 62, -10, 46, -18, 18, 0, 23], ["stripes", -16, 40, 36, 12, 10, 90, 28]],
  [["ring", 40, -20, 80, -16, 20, 30, 21], ["blob", -22, 100, 70, 20, -12, -40, 19]],
  [["circle", -18, 20, 52, 16, 18, 0, 20], ["stripes", 54, 96, 64, -14, -10, -50, 25], ["half", 56, -8, 40, -6, 18, 40, 17]],
];

// ---- player ----

let index = -1;
let elapsed = 0;
let paused = false;
const segs = slides.map(() => {
  const seg = el("div", "seg");
  seg.append(el("i"));
  barsEl.append(seg);
  return seg.firstChild;
});

function fill(i, p) {
  segs[i].style.transform = "scaleX(" + p + ")";
}

function go(i) {
  if (i >= slides.length) return;
  index = Math.max(0, i);
  elapsed = 0;
  riseIndex = 0;
  const s = slides[index]();
  const root = el("section", "slide", null, { "--bg": s.theme[0], "--fg": s.theme[1] });
  SHAPES[index % SHAPES.length].forEach(([kind, x, y, size, dx, dy, r, dur]) => {
    const shape = el("div", "shape " + kind, null, {
      left: u(x), top: u(y), width: u(size), height: u(size),
      "--dx": u(dx), "--dy": u(dy), "--r": r + "deg", "--dur": dur + "s",
    });
    root.append(shape);
  });
  const content = el("div", "content" + (s.between ? " between" : ""));
  content.append(...s.nodes);
  root.append(content);
  stage.replaceChildren(root);
  document.documentElement.style.setProperty("--page", s.theme[0]);
  segs.forEach((seg, j) => fill(j, j < index || (j === index && s.final) ? 1 : 0));
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(now - last, 100);
  last = now;
  if (!paused && index < slides.length - 1) {
    elapsed += dt;
    fill(index, Math.min(1, elapsed / DURATION));
    if (elapsed >= DURATION) go(index + 1);
  }
  requestAnimationFrame(tick);
}

let pressX = null;
let held = false;
let holdTimer = 0;
card.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || e.target.closest("button")) return;
  pressX = e.clientX;
  held = false;
  holdTimer = setTimeout(() => {
    held = true;
    paused = true;
  }, 220);
});
function release() {
  clearTimeout(holdTimer);
  paused = false;
  pressX = null;
}
card.addEventListener("pointerup", (e) => {
  if (pressX === null) return;
  const wasHeld = held;
  const x = pressX - card.getBoundingClientRect().left;
  release();
  if (!wasHeld) go(x < card.clientWidth / 3 ? index - 1 : index + 1);
});
card.addEventListener("pointercancel", release);
card.addEventListener("pointerleave", release);
addEventListener("keydown", (e) => {
  if (e.target.closest && e.target.closest("button")) return;
  if (e.key === "ArrowRight" || e.key === " ") go(index + 1);
  else if (e.key === "ArrowLeft") go(index - 1);
  else return;
  e.preventDefault();
});

go(0);
requestAnimationFrame(tick);
