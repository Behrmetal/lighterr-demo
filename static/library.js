// The Library page: what is processed and what isn't, as a wall of posters grouped by the media server's libraries.
// A title opens where it sits, growing from its poster to the wall's full width while the posters below slide down:
// its seasons as tabs and each episode's color line, as in the Queue. Badges and buttons say what is left to do.
import { $, api, ask, cssVar, esc, icon, plural, stripes } from "./shared.js";
import { STATUS } from "./app.js";

let LIB = null; // api/v1/library
let shown = null; // what the wall was last drawn from, so a poll that changes nothing leaves it alone
let busy = false; // a title is opening or closing
let loading = false;
let WANT = null; // a title to open on arrival, from Home
let LIBRARY = ""; // the library card picked, "" for all
let PICK = null; // the open title's key
const SEASON = {}; // the season tab picked, by title key
const STRIPS = new Map(); // color lines by item id, as api/v1/strips gives them
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const MS = 420;
const EASE = "cubic-bezier(.2,.8,.2,1)";
const pad2 = (n) => String(n ?? 0).padStart(2, "0");
const mins = (s) =>
  s >= 3600 ? `${Math.floor(s / 3600)} h ${pad2(Math.round((s % 3600) / 60))} min` : `${Math.round(s / 60)} min`;
const hours = (s) => (s >= 3600 ? mins(s) : `${Math.max(1, Math.round(s / 60))} min`);

export async function loadLibrary() {
  if (loading) return;
  loading = true;
  try {
    LIB = await api("api/v1/library");
  } catch {
    return;
  } finally {
    loading = false;
  }
  banners();
  // Statuses and progress decide what the wall shows; a poll with none of them changed leaves it as it is.
  const key = JSON.stringify(
    LIB.items.map((item) => [item.id, state(item), Math.round((item.progress || 0) * 100)]).concat(LIB.libraries),
  );
  if (key !== shown && !busy) {
    shown = key;
    render();
    const want = WANT && titles().find((title) => title.key === WANT);
    WANT = null;
    if (want) {
      PICK = want.key;
      open(want, false).then(() => cardOf(want.key)?.scrollIntoView({ block: "center" }));
    }
  }
}

// --- what each title's state is ---
// ready, processing, queued, outdated, failed or new (not processed). A title with its analysis done but its lamp
// colors still to come is queued until the lamps are being prepared, then processing.
function state(item) {
  if (item.status === "processing" || (item.status === "colors" && item.preparing)) return "processing";
  if (item.status === "queued" || item.status === "colors") return "queued";
  if (item.status === "failed") return "failed";
  if (item.status === "new") return "new";
  return item.outdated ? "outdated" : "ready";
}
export const titleState = state;
// From Home: open this title (its library-wide key) when the page loads, or show one library's titles.
export function showTitle(key) {
  WANT = key;
  LIBRARY = "";
  PICK = null;
  shown = null;
}
export function showLibrary(name) {
  LIBRARY = name;
  PICK = null;
  shown = null;
}
const LABEL = {
  ready: "Ready",
  processing: "Analyzing",
  queued: "Queued",
  outdated: "Outdated",
  failed: "Failed",
  new: "Not analyzed",
};
const ready = (items) => items.filter((item) => state(item) === "ready").length;
const todo = (items) => items.filter((item) => ["new", "failed", "outdated"].includes(state(item)));
const status = (item) =>
  state(item) === "processing"
    ? `<span class="st processing">Analyzing · ${Math.floor((item.progress || 0) * 100)} %</span>`
    : `<span class="st ${state(item)}">${LABEL[state(item)]}</span>`;
const ACTION = { new: "Analyze", failed: "Retry", outdated: "Update" };
// A film's button says what it does.
const action = (item) => {
  const label = ACTION[state(item)];
  return label ? `<button class="btn small" type="button" data-proc="${esc(item.id)}">${label}</button>` : "";
};
// An episode's is a round play button, named by its tooltip.
const play = (item) => {
  const label = ACTION[state(item)];
  return label
    ? `<button class="lplay" type="button" data-proc="${esc(item.id)}" title="${label}" aria-label="${label}">${icon("play")}</button>`
    : "";
};
// A season's or a whole show's: what isn't ready in it.
const groupAction = (items, label) => {
  const ids = todo(items).map((item) => item.id);
  return ids.length
    ? `<button class="btn small" type="button" data-procs="${esc(ids.join(","))}">${label}</button>`
    : "";
};
// Seconds of work left: the measured seconds of work per second of video, times what isn't ready yet.
const workLeft = (items) =>
  items
    .filter((item) => state(item) !== "ready")
    .reduce(
      (sum, item) => sum + (item.runtime || 0) * (1 - (state(item) === "processing" ? item.progress || 0 : 0)),
      0,
    ) * (LIB.rate || 0);

// --- titles: films and videos stand alone, a show holds its episodes ---
function titles() {
  const out = [];
  const shows = new Map();
  for (const item of LIB.items) {
    if (item.type !== "Episode") {
      out.push({
        key: item.id,
        kind: "title",
        name: item.title || item.name,
        art: item.id,
        library: item.library || "",
        items: [item],
        item,
      });
      continue;
    }
    const key = item.series_id || item.series;
    if (!shows.has(key)) {
      const show = { key, kind: "show", name: item.series, art: key, library: item.library || "", items: [] };
      shows.set(key, show);
      out.push(show);
    }
    shows.get(key).items.push(item);
  }
  for (const show of shows.values()) {
    show.items.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
    show.seasons = [...new Set(show.items.map((item) => item.season ?? 0))];
  }
  return out;
}
const added = (title) => Math.max(...title.items.map((item) => Date.parse(item.added) || 0));
const libraries = () => [...LIB.libraries, ...(LIB.items.some((item) => !item.library) ? [""] : [])];
const libraryName = (name) => name || "Other";

// A bar of the titles' states in proportion: ready green, processing and queued yellow, outdated amber, failed red,
// not processed hatched.
const ORDER = ["ready", "processing", "queued", "outdated", "failed", "new"];
function bar(items) {
  const counts = {};
  items.forEach((item) => (counts[state(item)] = (counts[state(item)] || 0) + 1));
  const title = ORDER.filter((s) => counts[s])
    .map((s) => `${counts[s]} ${LABEL[s].toLowerCase()}`)
    .join(", ");
  return (
    `<span class="lbar" title="${title}">` +
    ORDER.filter((s) => counts[s])
      .map((s) => `<i class="lb-${s}" style="width:${(counts[s] / Math.max(1, items.length)) * 100}%"></i>`)
      .join("") +
    `</span>`
  );
}

// --- the wall ---
function visible() {
  const query = $("q").value.trim().toLowerCase();
  const show = $("sf").value;
  const sort = $("sort").value;
  const list = titles().filter((title) => {
    if (LIBRARY && title.library !== LIBRARY) return false;
    if (
      query &&
      !title.name.toLowerCase().includes(query) &&
      !title.items.some((item) => (item.title || "").toLowerCase().includes(query))
    )
      return false;
    if (show === "ready") return ready(title.items) === title.items.length;
    if (show === "notready") return ready(title.items) < title.items.length;
    return true;
  });
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  const order = {
    za: (a, b) => -byName(a, b),
    new: (a, b) => added(b) - added(a) || byName(a, b),
    old: (a, b) => added(a) - added(b) || byName(a, b),
  }[sort];
  return list.sort(order || byName);
}
const poster = (art, className = "") =>
  `<img class="${className}" src="api/v1/art/${encodeURIComponent(art)}/poster.jpg" alt="" loading="lazy">`;
// A corner badge: a check when all of it is ready, otherwise how much (red with a failure, yellow while queued).
function card(title) {
  const done = ready(title.items);
  const all = title.items.length;
  const states = title.items.map(state);
  const tone = states.includes("failed")
    ? "failed"
    : states.some((s) => s === "processing" || s === "queued")
      ? "working"
      : "";
  const badge =
    done === all
      ? `<span class="lbadge done" title="All ready">${icon("check")}</span>`
      : `<span class="lbadge ${tone}">${title.kind === "show" ? `${done}/${all}` : LABEL[states[0]]}</span>`;
  const meta =
    title.kind === "show"
      ? done === all
        ? plural(all, "episode")
        : `${all - done} of ${all} to go`
      : title.item.type === "Movie"
        ? title.item.year || ""
        : mins(title.item.runtime || 0);
  return (
    `<button class="lcard" type="button" data-pick="${esc(title.key)}"><div class="lart">${poster(title.art)}${badge}</div>` +
    `<b>${esc(title.name)}</b><span class="lmeta">${meta}</span></button>`
  );
}
function render() {
  if (!LIB) return;
  const all = LIB.items;
  $("libtabs").innerHTML = [
    ["", "All", all],
    ...libraries().map((name) => [name, libraryName(name), all.filter((item) => (item.library || "") === name)]),
  ]
    .map(
      ([name, label, items]) =>
        `<button class="libtab" type="button" data-lib="${esc(name)}" aria-pressed="${name === LIBRARY}">` +
        `<b>${esc(label)}</b><span>${ready(items)} of ${items.length} ready</span>${bar(items)}</button>`,
    )
    .join("");
  const list = visible();
  const sections = libraries()
    .filter((name) => !LIBRARY || name === LIBRARY)
    .map((name) => [name, list.filter((title) => title.library === name)])
    .filter(([, titlesIn]) => titlesIn.length);
  $("lib").innerHTML = sections.length
    ? sections
        .map(([name, titlesIn]) => {
          return (
            `<section><div class="lsec"><h3>${esc(libraryName(name))}</h3></div>` +
            `<div class="lwall">${titlesIn.map(card).join("")}</div></section>`
          );
        })
        .join("")
    : `<div class="empty">${all.length ? "Nothing matches." : "The library is empty. Check that the media server is reachable, then Refresh."}</div>`;
  const title = PICK && list.find((candidate) => candidate.key === PICK);
  if (title) open(title, false);
  else PICK = null;
}
function banners() {
  const working = LIB.items.filter((item) => ["processing", "queued"].includes(state(item))).length;
  $("qlink").innerHTML = working ? `<b>${working}</b> in the queue · <a href="#queue">Open the Queue</a>` : "";
  const processor = STATUS?.processor || {};
  $("procline").hidden = !processor.sync_error;
  $("procline").textContent = processor.sync_error ? `Can't reach ${STATUS.server_name}: ${processor.sync_error}` : "";
  const outdated = LIB.items.filter((item) => item.outdated).length;
  // A closed banner stays closed until more titles go out of date.
  let dismissedAt = -1;
  try {
    dismissedAt = +(localStorage.getItem("lighterr-outdated-closed") ?? -1);
  } catch {}
  $("outd").hidden = !(outdated && outdated > dismissedAt);
  $("outdtxt").textContent = `${plural(outdated, "title")} ${outdated === 1 ? "is" : "are"} outdated.`;
}

// --- an open title ---
function panel(title) {
  const show = title.kind === "show";
  const season = show
    ? (SEASON[title.key] ??
      title.seasons.find((s) => title.items.some((item) => (item.season ?? 0) === s && state(item) !== "ready")) ??
      title.seasons[0])
    : null;
  const list = show ? title.items.filter((item) => (item.season ?? 0) === season) : [title.item];
  const seasonName = (s) => (s === 0 ? "Specials" : `Season ${s}`);
  const tabs =
    show && title.seasons.length > 1
      ? `<div class="ltabs">${title.seasons
          .map((s) => {
            const inSeason = title.items.filter((item) => (item.season ?? 0) === s);
            return `<button type="button" data-season="${s}" aria-pressed="${s === season}">${seasonName(s)} · ${ready(inSeason)}/${inSeason.length}</button>`;
          })
          .join("")}</div>`
      : "";
  const left = workLeft(title.items);
  const todoLine = left
    ? `<div class="ltodo"><span>about <b>${hours(left)}</b> of analysis</span>${show ? groupAction(title.items, "Analyze all") : action(title.item)}</div>`
    : "";
  const close = `<button class="iconbtn" type="button" data-close aria-label="Close">${icon("x")}</button>`;
  const line = (item) => `<canvas class="qline" data-strip="${esc(item.id)}"></canvas>`;
  let body;
  let facts;
  if (show) {
    facts = `<b>${ready(title.items)}</b> of ${title.items.length} episodes ready${title.seasons.length > 1 ? ` · ${title.seasons.length} seasons` : ""}`;
    // An episode: its number as a small tile, its name and length, its color line; its state only when not ready.
    const row = (item) =>
      `<div class="erow"><span class="epn">${pad2(item.episode)}</span><div class="t"><b>${esc(item.title || "")}</b>` +
      (state(item) === "failed"
        ? `<span class="err">${esc(item.error || "")}</span>`
        : `<span>${mins(item.runtime || 0)}</span>`) +
      `${line(item)}</div>${state(item) === "ready" ? "" : `<div class="end">${status(item)}${play(item)}</div>`}</div>`;
    body =
      (tabs || (title.seasons.length > 1 && groupAction(list, `Analyze ${seasonName(season)}`))
        ? `<div class="ldtabs">${tabs}${title.seasons.length > 1 ? groupAction(list, `Analyze ${seasonName(season)}`) : ""}</div>`
        : "") + `<div class="llist">${list.map(row).join("")}</div>`;
  } else {
    const item = title.item;
    facts = item.type === "Movie" ? `Film${item.year ? ` · ${item.year}` : ""}` : "Video";
    // A film: its name once (in the header); its state and length, then its color line, in a box like an episode's.
    const reason =
      state(item) === "failed"
        ? `<span class="st failed">· ${esc(item.error || "")}</span>`
        : state(item) === "outdated"
          ? `<span class="muted">· made with an older version or preset</span>`
          : "";
    body = `<div class="llist"><div class="erow film"><div class="t"><div class="lstate">${status(item)}<span class="muted">· ${mins(item.runtime || 0)}</span>${reason}</div>${line(item)}</div></div></div>`;
  }
  return (
    `<div class="lpanel-in">${poster(title.art, "lposter")}<div class="lmain">` +
    `<div class="ltop"><div class="linfo"><h2>${esc(title.name)}</h2><div class="lfacts">${facts}</div></div>${todoLine}${close}</div>` +
    `${body}</div></div>`
  );
}
// Color lines: each title's colors from start to end, hatched where they aren't known yet; a title being processed
// fills in as far as it has got.
function sized(canvas) {
  const ratio = devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  return { ctx, W: canvas.clientWidth, H: canvas.clientHeight };
}
function drawLines(root) {
  root.querySelectorAll("canvas.qline").forEach((canvas) => {
    if (!canvas.clientWidth) return;
    const item = LIB.items.find((candidate) => candidate.id === canvas.dataset.strip);
    const strip = ["new", "failed"].includes(state(item)) ? null : STRIPS.get(item.id);
    const upto = state(item) === "processing" ? item.progress || 0 : 1;
    const { ctx, W, H } = sized(canvas);
    if (strip?.length)
      strip.forEach((color, i) => {
        if (i / strip.length >= upto) return;
        ctx.fillStyle = "#" + color;
        ctx.fillRect((i / strip.length) * W, 0, W / strip.length + 1, H);
      });
    const from = strip?.length ? upto * W : 0;
    if (from < W) stripes(ctx, from, 0, W, H);
    if (state(item) === "processing" && strip?.length) {
      ctx.fillStyle = cssVar("--accent");
      ctx.fillRect(upto * W - 1.5, 0, 3, H);
    }
  });
}
// Fetch the color lines in the open title that aren't here yet (100 at a time), then draw them.
async function wantStrips(root) {
  const missing = [...root.querySelectorAll("canvas.qline")]
    .map((canvas) => canvas.dataset.strip)
    .filter((id) => !STRIPS.has(id));
  for (let i = 0; i < missing.length; i += 100) {
    try {
      const found = await api(`api/v1/strips?ids=${missing.slice(i, i + 100).join(",")}`);
      Object.entries(found).forEach(([id, strip]) => STRIPS.set(id, strip));
    } catch {
      return;
    }
  }
  drawLines(root);
}

// --- opening and closing ---
const anim = (el, frames, options) =>
  still || !el?.animate ? Promise.resolve() : el.animate(frames, { duration: MS, easing: EASE, ...options }).finished;
const cardOf = (key) => [...$("lib").querySelectorAll(".lcard")].find((candidate) => candidate.dataset.pick === key);
const rects = (elements) => new Map(elements.map((el) => [el, el.getBoundingClientRect()]));
// The other posters glide from where they were to where they are now.
const glide = (before) =>
  Promise.all(
    [...before].map(([el, r]) => {
      const now = el.getBoundingClientRect();
      const dx = r.left - now.left;
      const dy = r.top - now.top;
      return dx || dy ? anim(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }]) : null;
    }),
  );
const clipTo = (r, box) =>
  `inset(${r.top - box.top}px ${box.right - r.right}px ${box.bottom - r.bottom}px ${r.left - box.left}px round 6px)`;
const flyFrom = (r, el) => {
  const to = el.getBoundingClientRect();
  return `translate(${r.left - to.left}px, ${r.top - to.top}px) scale(${r.width / to.width})`;
};
// The title takes its poster's row: it goes in before the row's first poster, its poster steps out, and every poster
// from that row on moves down below it.
async function open(title, animate) {
  const posterCard = cardOf(title.key);
  if (!posterCard) return;
  const wall = posterCard.parentElement;
  const others = [...wall.querySelectorAll(".lcard")].filter((el) => el !== posterCard);
  const before = rects(others);
  const from = posterCard.querySelector(".lart").getBoundingClientRect();
  const rowStart = [...wall.children].find(
    (el) => el.classList.contains("lcard") && el.offsetTop === posterCard.offsetTop,
  );
  wall.querySelectorAll(".lpanel").forEach((el) => el.remove());
  const box = document.createElement("div");
  box.className = "lpanel";
  box.innerHTML = panel(title);
  rowStart.before(box);
  posterCard.hidden = true;
  wantStrips(box);
  if (!animate) return drawLines(box);
  busy = true;
  const bounds = box.getBoundingClientRect();
  const image = box.querySelector(".lposter");
  // Clear of the sticky top bar and toolbar, whose height differs on phones.
  const clear = $("library").querySelector(".toolbar").getBoundingClientRect().bottom + 16;
  window.scrollTo({ top: bounds.top + scrollY - clear, behavior: still ? "auto" : "smooth" });
  await Promise.all([
    glide(before),
    anim(box, [{ clipPath: clipTo(from, bounds) }, { clipPath: "inset(0 0 0 0 round 10px)" }]),
    anim(image, [
      { transformOrigin: "0 0", transform: flyFrom(from, image) },
      { transformOrigin: "0 0", transform: "none" },
    ]),
    anim(box.querySelector(".linfo"), [{ opacity: 0 }, { opacity: 1 }], {
      delay: 140,
      duration: 260,
      fill: "backwards",
    }),
    anim(
      box.querySelector(".lmain > :not(.ltop)"),
      [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "none" },
      ],
      {
        delay: 180,
        duration: 300,
        fill: "backwards",
      },
    ),
  ]);
  busy = false;
  drawLines(box);
}
// Closing: the poster comes back to its place, the title shrinks into it, and the posters move back up.
async function close() {
  const box = $("lib").querySelector(".lpanel");
  const posterCard = PICK && cardOf(PICK);
  PICK = null;
  if (!box || !posterCard) return render();
  const wall = posterCard.parentElement;
  const before = rects([...wall.querySelectorAll(".lcard")].filter((el) => el !== posterCard));
  // The title leaves the flow but stays where it is on screen while everything settles beneath it.
  box.style.cssText = `position:absolute;left:${box.offsetLeft}px;top:${box.offsetTop}px;width:${box.offsetWidth}px;z-index:2`;
  posterCard.hidden = false;
  posterCard.style.visibility = "hidden";
  busy = true;
  const bounds = box.getBoundingClientRect();
  const to = posterCard.querySelector(".lart").getBoundingClientRect();
  const image = box.querySelector(".lposter");
  await Promise.all([
    glide(before),
    anim(box, [{ clipPath: "inset(0 0 0 0 round 10px)" }, { clipPath: clipTo(to, bounds) }], { fill: "forwards" }),
    anim(
      image,
      [
        { transformOrigin: "0 0", transform: "none" },
        { transformOrigin: "0 0", transform: flyFrom(to, image) },
      ],
      {
        fill: "forwards",
      },
    ),
    anim(box.querySelector(".lmain"), [{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: "forwards" }),
  ]);
  busy = false;
  box.remove();
  posterCard.style.visibility = "";
}

// Opening another title while one is open: the open one goes at once, and the page keeps `keep` (the poster clicked)
// where it is on screen, so the new title opens from where the pointer is. Animating the close as well would move
// everything below it up by the open title's height, far from the pointer.
function drop(keep) {
  const box = $("lib").querySelector(".lpanel");
  const posterCard = PICK && cardOf(PICK);
  PICK = null;
  if (!box) return;
  const at = keep.getBoundingClientRect().top;
  box.remove();
  if (posterCard) posterCard.hidden = false;
  window.scrollBy(0, keep.getBoundingClientRect().top - at);
}

// --- clicks ---
$("lib").addEventListener(
  "error",
  (e) => {
    // A title without artwork keeps an empty tile.
    if (e.target.tagName === "IMG") e.target.classList.add("noimg");
  },
  true,
);
$("lib").addEventListener("click", async (e) => {
  if (busy) return;
  const button = e.target.closest("button");
  if (button?.dataset.proc || button?.dataset.procs) {
    if (button.dataset.proc) await api(`api/v1/library/${button.dataset.proc}/process`, { method: "POST" });
    else await api("api/v1/library/process", { method: "POST", body: { ids: button.dataset.procs.split(",") } });
    return loadLibrary();
  }
  if (button?.dataset.season !== undefined) {
    SEASON[PICK] = +button.dataset.season;
    const box = $("lib").querySelector(".lpanel");
    box.innerHTML = panel(titles().find((title) => title.key === PICK));
    return wantStrips(box);
  }
  // A click anywhere in the open title closes it, except on its buttons.
  if (button?.dataset.close !== undefined || (e.target.closest(".lpanel") && !button)) return close();
  const picked = e.target.closest(".lcard");
  if (!picked) return;
  if (PICK) drop(picked);
  PICK = picked.dataset.pick;
  const title = titles().find((candidate) => candidate.key === PICK);
  if (title) open(title, true);
});
$("libtabs").addEventListener("click", (e) => {
  const button = e.target.closest("[data-lib]");
  if (!button || busy) return;
  LIBRARY = button.dataset.lib;
  PICK = null;
  render();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && PICK && !busy && document.activeElement?.tagName !== "INPUT") close();
});
addEventListener("resize", () => {
  const box = $("lib").querySelector(".lpanel");
  if (box) drawLines(box);
});
["q", "sf", "sort"].forEach((id) => ($(id).oninput = render));
// Phones: the search box opens in place of the lists; closing it clears the search.
function searchOpen(open) {
  $("q").closest(".toolbar").classList.toggle("searching", open);
  $("qopen").setAttribute("aria-expanded", String(open));
  if (open) return $("q").focus();
  if ($("q").value) {
    $("q").value = "";
    render();
  }
}
$("qopen").onclick = () => searchOpen($("qopen").getAttribute("aria-expanded") !== "true");
$("q").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("qopen").getAttribute("aria-expanded") === "true") searchOpen(false);
});
$("outdgo").onclick = async () => {
  await api("api/v1/library/reprocess-outdated", { method: "POST" });
  loadLibrary();
};
$("outdx").onclick = () => {
  try {
    localStorage.setItem("lighterr-outdated-closed", LIB.items.filter((item) => item.outdated).length);
  } catch {}
  $("outd").hidden = true;
};
const size = (bytes) =>
  bytes < 1e6
    ? `${Math.round(bytes / 1e3)} KB`
    : bytes < 1e9
      ? `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`
      : `${(bytes / 1e9).toFixed(1)} GB`;
$("delall").onclick = async () => {
  const targets = LIB ? LIB.items.filter((item) => item.bytes && state(item) !== "processing") : [];
  const bytes = targets.reduce((sum, item) => sum + item.bytes, 0);
  if (!targets.length) return;
  if (
    !(await ask(
      "Delete all analysis data?",
      `This permanently deletes the analysis of ${plural(targets.length, "title")} (${size(bytes)}).`,
      "Delete",
    ))
  )
    return;
  await api("api/v1/library/delete", { method: "POST", body: {} });
  loadLibrary();
};
$("procall").onclick = async () => {
  const count = LIB ? LIB.items.filter((item) => ["new", "failed"].includes(item.status)).length : 0;
  if (!count) return;
  if (
    !(await ask("Analyze everything?", `Analyze all ${plural(count, "title")} that aren't ready.`, `Analyze ${count}`))
  )
    return;
  await api("api/v1/library/process", { method: "POST", body: {} });
  loadLibrary();
};
$("sync").onclick = async () => {
  $("sync").disabled = true;
  try {
    await api("api/v1/library/sync", { method: "POST" });
    await loadLibrary();
  } finally {
    $("sync").disabled = false;
  }
};
