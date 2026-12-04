// The Queue page, Library's second, as the *arr apps keep Queue and History under Activity. The title being processed
// large, like a download: its series' art, its speed so far and its color line filling in; then Up next and
// Completed, each title with its color line.
import { $, api, cssVar, esc, fmt, icon, plural, stripes } from "./shared.js";
import { tab } from "./app.js";

let QUEUE = null; // api/v1/queue
let DONE = []; // api/v1/completed
let doneKey = null;
let queueBusy = false;
let dragging = false;
const STRIPS = new Map(); // color lines by title (and when it finished), as api/v1/strips gives them
// The title being processed's color line: from its old track while it is analyzed again (none for a first analysis),
// then its new one's once its analysis is done.
// While a title is analyzed its line fills in, so it is fetched again every 2 % of progress.
const nowStrip = () =>
  `${QUEUE.now.id}@now-${QUEUE.now.step || ""}` +
  (QUEUE.now.step === "analysis" ? `-${Math.floor((QUEUE.now.progress || 0) * 50)}` : "");
const readyAt = (seconds) =>
  new Date(Date.now() + (seconds || 0) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export async function loadQueue() {
  if (queueBusy || dragging) return;
  queueBusy = true;
  try {
    QUEUE = await api("api/v1/queue");
    // Completed changes when a title finishes: fetched again then, not every poll.
    const key = [QUEUE.now?.id, QUEUE.remaining, QUEUE.done].join();
    if (key !== doneKey) {
      DONE = await api("api/v1/completed");
      doneKey = key;
    }
    renderQueue();
  } catch {
    return;
  } finally {
    queueBusy = false;
  }
}
const pad2 = (n) => String(n ?? 0).padStart(2, "0");
const titleOf = (item) => item.series || item.title || item.name;
const subOf = (item) =>
  item.season != null && item.episode != null
    ? `S${pad2(item.season)}E${pad2(item.episode)}${item.title ? ` · ${item.title}` : ""}`
    : item.type === "Movie"
      ? item.year
        ? `Film · ${item.year}`
        : "Film"
      : "Video";
const poster = (item) => `<img src="api/v1/art/${encodeURIComponent(item.art)}/poster.jpg" alt="" loading="lazy">`;
// Long waits in hours and minutes, short ones to the second.
const wait = (seconds) =>
  seconds < 3600 ? fmt(seconds) : `${Math.floor(seconds / 3600)} h ${pad2(Math.floor((seconds % 3600) / 60))} min`;

function renderQueue() {
  const queue = QUEUE;
  $("qsummary").textContent = queue.remaining
    ? `${plural(queue.remaining, "title")} · all ready around ${readyAt(queue.left)}` +
      (queue.waiting ? ` · Waiting: ${queue.waiting}` : "")
    : "";
  renderNow();
  renderNext();
  renderDone();
  wantStrips();
}
// A canvas sized to its box at the screen's pixel ratio.
function sized(canvas) {
  const ratio = devicePixelRatio || 1;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  return { ctx, W, H };
}
// A title's color line: its colors from start to end, filled up to `upto`; the rest, and a title whose colors aren't
// known yet, hatched. `mark` puts the yellow marker where processing has reached.
function colorLine(canvas, strip, upto = 1, mark = false) {
  if (!canvas.clientWidth) return;
  const { ctx, W, H } = sized(canvas);
  if (strip && upto > 0) {
    const n = strip.length;
    for (let i = 0; i < n && i / n < upto; i++) {
      ctx.fillStyle = "#" + strip[i];
      ctx.fillRect((i / n) * W, 0, Math.min(W / n + 1, upto * W - (i / n) * W), H);
    }
  }
  const from = strip ? upto * W : 0;
  if (from < W) stripes(ctx, from, 0, W, H);
  if (mark) {
    ctx.fillStyle = cssVar("--accent");
    ctx.fillRect(upto * W - 1.5, 0, 3, H);
  }
}
// --- the title being processed ---
let heroArt = null;
function renderNow() {
  const now = QUEUE.now;
  $("qnow").hidden = !now;
  // Paused with nothing to show: the toolbar's Resume.
  $("qresume").hidden = !(QUEUE.paused && !now);
  if (!now) return;
  if (heroArt !== now.art) {
    heroArt = now.art;
    $("qhero").style.backgroundImage = `url(api/v1/art/${encodeURIComponent(now.art)}/backdrop.jpg)`;
  }
  $("qseries").textContent = titleOf(now);
  $("qep").textContent = subOf(now) + (now.runtime ? ` · ${Math.round(now.runtime / 60)} min` : "");
  const speed = now.speed || [];
  const latest = speed[speed.length - 1];
  const paused = QUEUE.paused && !QUEUE.current && !now.preparing;
  $("qeyebrow").textContent = paused ? "Paused" : "Analyzing";
  $("qstats").innerHTML = paused
    ? `<span class="qchip">Paused</span>` + (now.left != null ? `<span><b>${fmt(now.left)}</b> left</span>` : "")
    : `<span class="qchip">${Math.floor((now.progress || 0) * 100)} %</span>` +
      (now.left != null ? `<span><b>${fmt(now.left)}</b> left</span>` : "") +
      (latest != null ? `<span><b>${latest.toFixed(1)}×</b> real time</span>` : "");
  $("qspeedtext").innerHTML =
    speed.length && !paused
      ? `now <b>${latest.toFixed(1)}×</b> · peak <b>${Math.max(...speed).toFixed(1)}×</b> real time`
      : "";
  // Pause or resume processing; take the title out of the queue.
  const label = QUEUE.paused ? "Resume analysis" : "Pause analysis";
  if ($("qpause").getAttribute("aria-label") !== label) {
    $("qpause").setAttribute("aria-label", label);
    $("qpause").title = QUEUE.paused ? "Resume" : "Pause";
    $("qpause").innerHTML = icon(QUEUE.paused ? "play" : "pause");
  }
  drawSpeed(speed);
  colorLine($("qline"), STRIPS.get(nowStrip()) || null, now.progress || 0, true);
}
// The title's speed like a Steam download: one bar each time its progress and time left update (every 2 s), the newest
// at the right edge, earlier ones to its left.
// Bars keep one width until they fill the space, then narrow so the chart always shows the whole title. Speed is
// seconds of the title processed per second (the same progress its time left comes from). The oldest bars fade out
// to the left, gone by the art's edge.
function drawSpeed(speed) {
  const canvas = $("qchart");
  if (!canvas.clientWidth) return;
  const { ctx, W, H } = sized(canvas);
  const n = speed.length;
  if (!n) return;
  const top = 6;
  const base = H - 6;
  const max = Math.max(...speed, 0.1) * 1.15;
  const y = (v) => base - (v / max) * (base - top);
  const bar = W / Math.max(n, Math.floor(W / 14));
  const gap = bar > 6 ? 2 : 1;
  ctx.fillStyle = cssVar("--accent");
  speed.forEach((v, i) => {
    ctx.globalAlpha = i === n - 1 ? 1 : 0.85;
    ctx.fillRect(W - (n - i) * bar + gap / 2, y(v), bar - gap, base - y(v));
  });
  ctx.globalAlpha = 1;
  const reach = W * 0.35;
  const fade = ctx.createLinearGradient(0, 0, reach, 0);
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    fade.addColorStop(t, `rgba(0,0,0,${1 - t * t * (3 - 2 * t)})`);
  }
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, reach, H);
  ctx.globalCompositeOperation = "source-over";
}

// --- Up next and Completed: pages of 10, 25, 50, 100 or all (remembered in this browser) ---
const QSIZES = [10, 25, 50, 100, 0];
const qpaging = {};
function pageOf(key, total) {
  if (!qpaging[key]) {
    let size = 10;
    try {
      const saved = localStorage.getItem(`lighterr.queue.size.${key}`);
      if (saved !== null && QSIZES.includes(Number(saved))) size = Number(saved);
    } catch {}
    qpaging[key] = { size, page: 0 };
  }
  const paging = qpaging[key];
  const per = paging.size || Math.max(total, 1);
  const pages = Math.max(1, Math.ceil(total / per));
  paging.page = Math.min(paging.page, pages - 1);
  return { start: paging.page * per, end: Math.min(total, (paging.page + 1) * per), page: paging.page, pages };
}
function sizeButtons(key) {
  const size = qpaging[key].size;
  document.querySelector(`.qseg[data-list="${key}"]`).innerHTML = QSIZES.map(
    (n) => `<button type="button" data-size="${n}" aria-pressed="${n === size}">${n || "All"}</button>`,
  ).join("");
}
// A list's last row: which titles show, and its pages (the first, the last and the two beside this one).
function listFoot(key, pg, total, tail = "") {
  let pages = "";
  if (pg.pages > 1) {
    const shown = [...new Set([0, pg.page - 1, pg.page, pg.page + 1, pg.pages - 1])]
      .filter((n) => n >= 0 && n < pg.pages)
      .sort((a, b) => a - b);
    pages =
      `<button class="qpg" type="button" data-page="${pg.page - 1}" aria-label="Previous page"` +
      `${pg.page ? "" : " disabled"}>‹</button>`;
    shown.forEach((n, k) => {
      if (k && n - shown[k - 1] > 1) pages += `<span class="skip">…</span>`;
      pages += `<button class="qpg" type="button" data-page="${n}"${n === pg.page ? ' aria-current="page"' : ""}>${n + 1}</button>`;
    });
    pages +=
      `<button class="qpg" type="button" data-page="${pg.page + 1}" aria-label="Next page"` +
      `${pg.page < pg.pages - 1 ? "" : " disabled"}>›</button>`;
  }
  const range = total ? `${pg.start + 1}–${pg.end} of ${total}` : "None";
  return `<div class="qmore"><span>${range}${tail}</span><div class="qpages" data-list="${key}">${pages}</div></div>`;
}
const nextItems = () => (QUEUE.items || []).filter((item) => item.id !== QUEUE.now?.id);
let nextShown = null;
function renderNext() {
  const items = nextItems();
  const pg = pageOf("next", items.length);
  const list = $("qlist");
  $("qcount").textContent = items.length;
  sizeButtons("next");
  // Only the times change between polls: the rows stay, so a pointer over them or a focused button isn't disturbed.
  const shown = [items.map((item) => item.id).join(), pg.start, pg.end].join("|");
  if (shown === nextShown) {
    list.querySelectorAll(".qwhen b").forEach((cell, k) => {
      cell.textContent = wait(items[pg.start + k].ready_in);
    });
    return;
  }
  nextShown = shown;
  list.innerHTML =
    items
      .slice(pg.start, pg.end)
      .map((item, k) => {
        const i = pg.start + k;
        const actions =
          `<button class="qbtn" type="button" data-act="now" data-id="${esc(item.id)}" aria-label="Analyze now" title="Analyze now">${icon("top")}</button>` +
          `<button class="qbtn" type="button" data-act="remove" data-id="${esc(item.id)}" aria-label="Remove from queue" title="Remove from queue">${icon("x")}</button>` +
          `<button class="qhandle" type="button" data-i="${i}" title="Drag to reorder" ` +
          `aria-label="Move ${esc(titleOf(item))}, ${esc(subOf(item))}: drag, or use the arrow keys">${icon("grip")}</button>`;
        return (
          `<div class="qrow">${poster(item)}<div class="t"><b>${esc(titleOf(item))}</b><span>${esc(subOf(item))}</span>` +
          `<canvas class="qline" data-strip="${esc(item.id)}"></canvas></div>` +
          `<div class="qwhen">ready in <b>${wait(item.ready_in)}</b>` +
          `<span>${item.done ? `${Math.floor(item.done * 100)} % done · ` : ""}` +
          `${item.runtime ? Math.round(item.runtime / 60) + " min" : ""}</span></div>` +
          `<div class="qacts">${actions}</div></div>`
        );
      })
      .join("") + listFoot("next", pg, items.length);
  drawLines(list);
  list.querySelectorAll(".qhandle").forEach((handle) => dragRow(list, handle));
}
let doneShown = null;
function renderDone() {
  const pg = pageOf("done", DONE.length);
  const list = $("hlist");
  $("hcount").textContent = DONE.length;
  sizeButtons("done");
  const shown = [DONE.map((item) => item.id + item.at).join(), pg.start, pg.end].join("|");
  if (shown === doneShown) return;
  doneShown = shown;
  const today = new Date().toDateString();
  list.innerHTML =
    DONE.slice(pg.start, pg.end)
      .map((item) => {
        const at = new Date(item.at * 1000);
        const when =
          at.toDateString() === today
            ? `at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : at.toLocaleDateString([], { day: "numeric", month: "short" });
        const sub = item.failed
          ? `<span class="err" title="${esc(item.failed)}">Failed: ${esc(item.failed)}</span>`
          : `<span>${esc(subOf(item))}</span>`;
        return (
          `<div class="qrow done">${poster(item)}<div class="t"><b>${esc(titleOf(item))}</b>${sub}` +
          `<canvas class="qline" data-strip="${esc(item.id)}" data-at="${item.at}"></canvas></div>` +
          `<div class="qwhen">${item.elapsed ? fmt(item.elapsed) : ""}<span>${when}</span></div></div>`
        );
      })
      .join("") + listFoot("done", pg, DONE.length);
  drawLines(list);
}
// Rows' color lines: a title to be analyzed doesn't have its colors yet (hatched); one whose analysis is done, and a
// finished one, show theirs.
const stripKey = (canvas) => canvas.dataset.strip + "@" + (canvas.dataset.at || "");
function drawLines(list) {
  list.querySelectorAll("canvas.qline").forEach((canvas) => {
    const item = !canvas.dataset.at && nextItems().find((entry) => entry.id === canvas.dataset.strip);
    colorLine(canvas, item && item.analyze ? null : STRIPS.get(stripKey(canvas)) || null);
  });
}
// Fetch the color lines on show that aren't here yet, then draw them.
async function wantStrips() {
  const wanted = new Map();
  if (QUEUE.now) wanted.set(nowStrip(), QUEUE.now.id);
  document.querySelectorAll("#qlist canvas.qline, #hlist canvas.qline").forEach((canvas) => {
    const item = !canvas.dataset.at && nextItems().find((entry) => entry.id === canvas.dataset.strip);
    if (!item || !item.analyze) wanted.set(stripKey(canvas), canvas.dataset.strip);
  });
  const missing = [...wanted].filter(([key]) => !STRIPS.has(key));
  if (!missing.length) return;
  missing.forEach(([key]) => STRIPS.set(key, null));
  try {
    const found = await api(`api/v1/strips?ids=${[...new Set(missing.map(([, id]) => id))].join(",")}`);
    missing.forEach(([key, id]) => STRIPS.set(key, found[id] || null));
  } catch {
    missing.forEach(([key]) => STRIPS.delete(key));
    return;
  }
  drawLines($("qlist"));
  drawLines($("hlist"));
  if (QUEUE.now) colorLine($("qline"), STRIPS.get(nowStrip()), QUEUE.now.progress || 0, true);
}

// --- moving and removing ---
// Process now shows at once, like a download moved to the top: the title in the top slot, the one it takes the place of
// first in line with what it has done; the switch itself happens in the background, and the next update has the times.
function showNow(id) {
  const item = QUEUE.items.find((entry) => entry.id === id);
  if (!item) return;
  const before = QUEUE.now;
  QUEUE.now = { ...item, progress: item.analyze ? item.done : 0, left: null, speed: [], step: null };
  QUEUE.items = [
    ...(before ? [{ ...before, analyze: before.step === "analysis", done: before.progress, auto: false }] : []),
    ...QUEUE.items.filter((entry) => entry.id !== id && entry.id !== before?.id),
  ];
  nextShown = null;
  renderNow();
  renderNext();
  wantStrips();
}
const movable = nextItems;
async function moveTo(from, to) {
  const order = movable().map((item) => item.id);
  const [id] = order.splice(from, 1);
  order.splice(to, 0, id);
  // Shown in its new place at once; the times follow from the server.
  const byId = new Map(QUEUE.items.map((item) => [item.id, item]));
  QUEUE.items = [...QUEUE.items.filter((item) => item.id === QUEUE.now?.id), ...order.map((item) => byId.get(item))];
  nextShown = null;
  renderNext();
  await api("api/v1/queue/order", { method: "POST", body: { ids: order } }).catch(() => {});
  loadQueue();
}
// Dragging a row by its handle, within the page. The row lifts and follows the pointer; its space travels to whichever
// place is nearest the row's top edge, the other rows gliding out of the way. Letting go settles the row into that
// space. Over its own place, away from the list or on Escape, the space is back home and letting go changes nothing.
function dragRow(list, handle) {
  const from = Number(handle.dataset.i);
  handle.addEventListener("pointerdown", (e) => {
    if (e.button || dragging) return;
    e.preventDefault();
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {}
    dragging = true;
    const row = handle.closest(".qrow");
    const rows = [...list.querySelectorAll(".qrow")].filter((r) => r.querySelector(".qhandle"));
    const others = rows.filter((r) => r !== row);
    const start = from - rows.indexOf(row);
    const home = from - start;
    const base = rows[0].offsetTop;
    const h = row.offsetHeight;
    const origin = row.offsetTop - base;
    const grab = e.clientY - row.getBoundingClientRect().top;
    const edges = [0]; // where the row's top would sit in each place, from the first row's top
    others.forEach((r) => edges.push(edges[edges.length - 1] + r.offsetHeight));
    const rests = others.map((r) => r.offsetTop - base);
    const slot = document.createElement("div");
    slot.className = "qslot";
    Object.assign(slot.style, { top: `${base}px`, height: `${h}px`, transform: `translateY(${origin}px)` });
    list.prepend(slot);
    list.classList.add("sorting");
    row.classList.add("lifted");
    let at = home;
    let x = e.clientX;
    let y = e.clientY;
    let frame = 0;
    const place = (k) => {
      at = k;
      others.forEach((r, j) => {
        r.style.transform = `translateY(${edges[j] + (j >= k ? h : 0) - rests[j]}px)`;
      });
      slot.style.transform = `translateY(${edges[k]}px)`;
      slot.classList.toggle("open", k !== home);
    };
    // The row follows the pointer, at each move and at each frame (the list scrolls under it near the window's edge).
    const follow = () => {
      const box = list.getBoundingClientRect();
      const want = y - grab - box.top - base;
      row.style.transform = `translateY(${want - origin}px)`;
      const away = x < box.left || x > box.right || y < box.top - h || y > box.bottom + h;
      let k = home;
      if (!away) {
        k = 0;
        for (let j = 1; j < edges.length; j++) if (Math.abs(want - edges[j]) < Math.abs(want - edges[k])) k = j;
      }
      if (k !== at) place(k);
    };
    // Near the window's top or bottom edge, scroll on, faster the closer the pointer.
    const scroll = () => {
      const margin = 64;
      if (y < margin) scrollBy(0, -Math.ceil((margin - y) / 4));
      else if (y > innerHeight - margin) scrollBy(0, Math.ceil((y - innerHeight + margin) / 4));
      follow();
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    const stop = new AbortController();
    const end = (keep) => {
      stop.abort();
      cancelAnimationFrame(frame);
      if (!keep && at !== home) place(home);
      const to = at;
      row.classList.add("settling");
      row.style.transform = `translateY(${edges[to] - origin}px)`;
      setTimeout(
        () => {
          dragging = false;
          list.classList.remove("sorting");
          slot.remove();
          // Moved: the list is drawn again in its new order, in the same moment.
          if (to !== home) return moveTo(from, start + to);
          row.classList.remove("lifted", "settling");
          rows.forEach((r) => (r.style.transform = ""));
        },
        matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160,
      );
    };
    const toPointer = (m) => {
      x = m.clientX;
      y = m.clientY;
      follow();
    };
    handle.addEventListener("pointermove", toPointer, { signal: stop.signal });
    handle.addEventListener(
      "pointerup",
      (m) => {
        toPointer(m);
        end(true);
      },
      { signal: stop.signal },
    );
    handle.addEventListener("pointercancel", () => end(false), { signal: stop.signal });
    addEventListener("keydown", (k) => k.key === "Escape" && end(false), { signal: stop.signal });
  });
  handle.addEventListener("keydown", (e) => {
    const to = from + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0);
    if (to === from || to < 0 || to >= movable().length) return;
    e.preventDefault();
    const paging = qpaging.next;
    if (paging.size) paging.page = Math.floor(to / paging.size);
    moveTo(from, to).then(() => $("qlist").querySelector(`.qhandle[data-i="${to}"]`)?.focus());
  });
}
const qlists = { next: renderNext, done: renderDone };
$("queue").addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  const seg = button.closest(".qseg");
  const pages = button.closest(".qpages");
  if (seg) {
    const key = seg.dataset.list;
    qpaging[key] = { size: Number(button.dataset.size), page: 0 };
    try {
      localStorage.setItem(`lighterr.queue.size.${key}`, button.dataset.size);
    } catch {}
    nextShown = doneShown = null;
    qlists[key]();
    wantStrips();
  } else if (pages && !button.disabled) {
    qpaging[pages.dataset.list].page = Number(button.dataset.page);
    nextShown = doneShown = null;
    qlists[pages.dataset.list]();
    wantStrips();
    $(pages.dataset.list === "next" ? "qnext-h" : "qdone-h").scrollIntoView({ block: "nearest" });
  } else if (button.dataset.act === "now") {
    showNow(button.dataset.id);
    await api(`api/v1/queue/${button.dataset.id}/now`, { method: "POST" });
    loadQueue();
  } else if (button.dataset.act === "remove") {
    await api(`api/v1/library/${button.dataset.id}/unqueue`, { method: "POST" });
    loadQueue();
  }
});
// A title without artwork: an empty tile in its place.
$("queue").addEventListener(
  "error",
  (e) => {
    if (e.target.tagName !== "IMG") return;
    const tile = document.createElement("span");
    tile.className = "noart";
    e.target.replaceWith(tile);
  },
  true,
);
addEventListener("resize", () => {
  if (tab !== "queue" || !QUEUE || dragging) return;
  nextShown = doneShown = null;
  renderQueue();
});
$("qrefresh").onclick = loadQueue;
const pauseQueue = async (paused) => {
  QUEUE.paused = (await api("api/v1/queue/pause", { method: "POST", body: { paused } })).paused;
  loadQueue();
};
$("qpause").onclick = () => pauseQueue(!QUEUE.paused);
$("qresume").onclick = () => pauseQueue(false);
$("qcancel").onclick = async () => {
  await api("api/v1/queue/cancel", { method: "POST" });
  loadQueue();
};
