// The Home page: what plays or played last, the rooms, the system's state and the library at a glance. Every title,
// row and figure goes to the page it comes from.
import { $, ago, api, bytes, esc, fmt, ms, plural } from "./shared.js";
import { STATUS, arriveAt } from "./app.js";
import { linkName, showRoom } from "./rooms.js";
import { showLibrary, showTitle, titleState } from "./library.js";
import { LIGHT_GAP, pend, saved } from "./look.js";

const pad2 = (n) => String(n ?? 0).padStart(2, "0");
const poster = (art) => `api/v1/art/${encodeURIComponent(art)}/poster.jpg`;
const artOf = (item) => item.series_id || item.id;
const keyOf = (item) => (item.type === "Episode" ? item.series_id || item.series : item.id);
const nameOf = (item) => (item.type === "Episode" ? item.series : item.title) || item.name;
const epOf = (item) =>
  item.season != null && item.episode != null
    ? `S${pad2(item.season)}E${pad2(item.episode)}${item.title ? ` · ${item.title}` : ""}`
    : item.year
      ? String(item.year)
      : "";
const about = (seconds) =>
  seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${(seconds / 3600).toFixed(1)} h`;

// --- color lines, drawn as gradients: the known part, a playhead, and what lies after it shaded ---
const STRIPS = new Map();
const HEX = /^[0-9a-f]{6}$/i;
const gradient = (strip) =>
  "linear-gradient(90deg," +
  strip
    .map((c, i) => {
      const [from, to] = [(i / strip.length) * 100, ((i + 1) / strip.length) * 100];
      return `#${HEX.test(c) ? c : "000000"} ${from.toFixed(2)}% ${to.toFixed(2)}%`;
    })
    .join(",") +
  ")";
function line(strip, { upto = 1, head = null, dim = false, cls = "" } = {}) {
  const known = strip?.length ? strip.slice(0, Math.max(1, Math.round(strip.length * upto))) : null;
  return (
    `<div class="hmline ${cls}">` +
    (known ? `<i style="width:${upto * 100}%;background:${gradient(known)}"></i>` : "") +
    (dim && head != null ? `<span class="hmpast" style="width:${(1 - head) * 100}%"></span>` : "") +
    (head != null ? `<span class="hmhead" style="left:calc(${head * 100}% - 1px)"></span>` : "") +
    `</div>`
  );
}
// Fetch the color lines not here yet; "fresh" ones (the title being analyzed) every time.
async function wantStrips(ids, fresh = []) {
  const missing = [...new Set(ids.filter((id) => id && (!STRIPS.has(id) || fresh.includes(id))))];
  if (!missing.length) return false;
  const found = await api(`api/v1/strips?ids=${missing.join(",")}`).catch(() => ({}));
  missing.forEach((id) => STRIPS.set(id, found[id] || null));
  return true;
}

// --- what changes slowly: fetched at most every 30 s ---
const SLOW = { at: 0, data: null };
async function slow() {
  if (SLOW.data && Date.now() - SLOW.at < 30000) return SLOW.data;
  const [areas, health, tasks, system, completed] = await Promise.all([
    STATUS.paired ? api("api/v1/areas").catch(() => ({ areas: [] })) : { areas: [] },
    api("api/v1/health").catch(() => ({ checks: [] })),
    api("api/v1/system/tasks").catch(() => ({ tasks: [] })),
    api("api/v1/system/status").catch(() => null),
    api("api/v1/completed").catch(() => []),
  ]);
  SLOW.data = { areas: areas.areas || [], checks: health.checks || [], tasks: tasks.tasks || [], system, completed };
  SLOW.at = Date.now();
  return SLOW.data;
}

const serverDown = () =>
  !!STATUS.processor?.sync_error ||
  /unreachable/i.test(STATUS.player?.note || "") ||
  /unreachable/i.test(STATUS.processor?.waiting || "");
const playing = () => ["following", "paused"].includes(STATUS.player.mode);
const roomOf = (settings, deviceId) =>
  settings.links.find((link) => !link.any && link.players.some((p) => p.id === deviceId)) ||
  settings.links.find((link) => link.any);

// --- the top card: what plays, or played last ---
function renderHero(lib, settings) {
  const player = STATUS.player;
  const last = STATUS.last_played;
  const live = playing();
  const id = live ? player.item : last?.item;
  const item = id && lib.items.find((entry) => entry.id === id);
  let kick = "Welcome";
  if (!settings.enabled) kick = "Off";
  else if (player.mode === "test") kick = "Test picture";
  else if (live) kick = player.mode === "paused" ? "Paused" : "Playing";
  else if (last) kick = `Last played ${ago(last.at).replace("Just now", "just now")}`;
  $("hmkick").textContent = kick;
  $("hmkick").classList.toggle("on", live || player.mode === "test");
  $("hmpst").hidden = !item;
  $("hmbg").style.backgroundImage = item ? `url(${poster(artOf(item))})` : "";
  if (item && $("hmpst").getAttribute("src") !== poster(artOf(item))) $("hmpst").src = poster(artOf(item));
  if (!item && !live) {
    const ready = lib.items.filter((entry) => titleState(entry) === "ready").length;
    $("hmnow").innerHTML = last
      ? `<h2>${esc(last.name)}</h2><div class="hmfacts">No longer in the library</div>`
      : `<h2>Nothing played yet</h2><p class="hmfirst">${
          ready ? `${plural(ready, "title")} ready. Play one on a room's player.` : "No titles analyzed yet."
        }</p>`;
    return [];
  }
  const position = (live ? player.position : last.position) || 0;
  const runtime = item?.runtime || 0;
  const room = live ? roomOf(settings, player.device_id) : null;
  const roomName = room ? linkName(room) : !live && last.room;
  const facts = [
    item ? epOf(item) : "",
    live ? player.device : last.device,
    roomName ? `${roomName} room` : "",
    live && player.mode === "following" && player.clock_error != null ? `In sync ±${ms(player.clock_error)}` : "",
    live ? "" : `Stopped at ${fmt(position)}`,
  ].filter(Boolean);
  const at = runtime ? Math.min(1, position / runtime) : 0;
  $("hmnow").innerHTML =
    (item
      ? `<h2><a class="hmtitle" href="#library" data-key="${esc(keyOf(item))}">${esc(nameOf(item))}</a></h2>`
      : `<h2>${esc(player.name)}</h2>`) +
    `<div class="hmfacts">${facts.map(esc).join(' <span class="hmdot">·</span> ')}</div>` +
    line(item ? STRIPS.get(item.id) : null, { head: at, dim: !live, cls: "tall" }) +
    `<div class="hmtimes"><span>${fmt(position)}</span><span>${fmt(runtime)}</span></div>`;
  return item ? [item.id] : [];
}

// --- rooms: name, lamps, players, offset and status ---
function roomStatus(link, settings) {
  const state = (cls, text) => `<span class="hmstate ${cls}"><i></i>${text}</span>`;
  if (!settings.enabled) return state("", "Off");
  if (!link.any && !link.players.length) return state("bad", "No player");
  if (serverDown()) return state("bad", "Offline");
  if (playing() && roomOf(settings, STATUS.player.device_id) === link) return state("on", "Active");
  return state("", "Idle");
}
function offsetOf(link, settings) {
  if (link.any || !link.players.length) return "–";
  const values = link.players.map((player) => settings.player_offsets[player.id] || 0);
  const value = values.find((v) => v) || 0;
  const text = `${value < 0 ? "−" : value > 0 ? "+" : ""}${ms(value)}`;
  return values.some((v) => Math.abs(v - value) > 1e-9) ? `<span title="Varies by player">${text}*</span>` : text;
}
function renderRooms(settings, areas) {
  if (!settings.links.length) {
    $("hmrooms").innerHTML = `<div class="empty small">None configured</div>`;
    return;
  }
  $("hmrooms").innerHTML =
    `<table class="hmtbl"><thead><tr><th>Name</th><th class="r opt">Lamps</th><th class="r opt">Players</th>` +
    `<th class="r">Offset</th><th>Status</th></tr></thead><tbody>` +
    settings.links
      .map((link, i) => {
        const area = areas.find((candidate) => candidate.id === link.area);
        const players = link.any ? "Any" : link.players.length || `<span class="muted">0</span>`;
        return (
          `<tr class="hmgo" data-room="${i}" title="Open in Rooms"><td class="nm">${esc(linkName(link))}</td>` +
          `<td class="r opt">${area ? area.channels.length : "–"}</td>` +
          `<td class="r opt" title="${esc(link.players.map((p) => p.name).join(", "))}">${players}</td>` +
          `<td class="r">${offsetOf(link, settings)}</td><td>${roomStatus(link, settings)}</td></tr>`
        );
      })
      .join("") +
    `</tbody></table>`;
}

// --- system: six figures, and the first error above everything ---
function renderSystem(slowData) {
  const errors = slowData.checks.filter((check) => check.level === "error");
  const lightsDown = errors.some((check) => /Hue Bridge/.test(check.message));
  const backup = slowData.tasks.find((task) => task.id === "backup");
  const tile = (label, value, state, to, at) =>
    `<a class="hmsy" href="#${to === "settings" ? "options" : to}" data-at="${at}"><span>${esc(label)}</span><b class="${state}">${state ? "<i></i>" : ""}${esc(value)}</b></a>`;
  const down = serverDown();
  const server = STATUS.setup.jellyfin
    ? tile(
        STATUS.server_name || "Media server",
        down ? "Unreachable" : "Connected",
        down ? "bad" : "ok",
        "settings",
        "setmedia",
      )
    : tile("Media server", "Not configured", "bad", "settings", "setmedia");
  const lights = STATUS.paired
    ? tile("Hue Bridge", lightsDown ? "Unreachable" : "Connected", lightsDown ? "bad" : "ok", "settings", "setlights")
    : STATUS.hyperion
      ? tile("Hyperion", "Configured", "ok", "settings", "setlights")
      : tile("Lights", "Not configured", "bad", "settings", "setlights");
  const issues = slowData.checks.length;
  $("hmsys").innerHTML =
    server +
    lights +
    tile("Health", issues ? plural(issues, "issue") : "OK", issues ? "bad" : "ok", "system", "syshealth") +
    tile("Last sync", ago(STATUS.processor?.last_sync), "", "system", "systasks") +
    tile("Last backup", ago(backup?.last_run), "", "system", "sysbackups") +
    tile("Analysis data", slowData.system ? bytes(slowData.system.tracks.bytes) : "–", "", "system", "sysabout");
  const first = errors[0];
  $("hmalert").hidden = !first;
  if (first)
    $("hmalert").innerHTML =
      `<b>${esc(first.message)}</b>${errors.length > 1 ? `<span>+${errors.length - 1} more</span>` : ""}` +
      `<span class="grow"></span><a class="cardlink" href="#${first.page === "settings" ? "options" : esc(first.page)}">Open</a>`;
}

// --- library: counts, each library, what is being analyzed, and what was analyzed lately ---
function renderLibrary(lib, slowData) {
  const states = lib.items.map(titleState);
  const count = (...names) => states.filter((state) => names.includes(state)).length;
  const stats = [
    ["Ready", count("ready", "outdated")],
    ["Analyzing", count("processing")],
    ["Queued", count("queued")],
    ["Failed", count("failed")],
  ];
  const libs = lib.libraries.map((name) => {
    const items = lib.items.filter((item) => (item.library || "") === name);
    return [name, items.filter((item) => ["ready", "outdated"].includes(titleState(item))).length, items.length];
  });
  const queue = lib.queue;
  const now = queue?.now;
  const ids = [];
  let analyzing = "";
  if (now && (queue.current || queue.paused)) {
    ids.push(now.id);
    const waiting = queue.items.filter((item) => item.id !== now.id);
    const label = (item) =>
      item.series ? `${item.series} S${pad2(item.season)}E${pad2(item.episode)}` : item.title || item.name;
    analyzing =
      `<div class="hmmini"><span>${queue.paused ? "Paused" : "Analyzing"}</span>` +
      `<span>${waiting.length ? `${waiting.length} queued · about ${about(queue.left)}` : ""}</span></div>` +
      `<a class="hmproc hmgo" href="#queue"><img src="${poster(now.art)}" alt="" loading="lazy"><div>` +
      `<div class="hmpt"><span class="nm">${esc(now.series || now.title || now.name)} <small>${esc(epOf(now))}</small>` +
      `</span><span class="pc">${Math.round((now.progress || 0) * 100)}% · ${about(now.left || 0)}</span></div>` +
      line(STRIPS.get(now.id), { upto: now.progress || 0 }) +
      `</div></a>` +
      (waiting.length
        ? `<a class="hmnext hmgo" href="#queue"><span class="muted">Queued</span>` +
          waiting
            .slice(0, 3)
            .map((item) => `<span>${esc(label(item))}</span>`)
            .join("") +
          (waiting.length > 3 ? `<span class="muted">+${waiting.length - 3} more</span>` : "") +
          `</a>`
        : "");
  }
  // Finished titles grouped by show, newest first.
  const groups = [];
  for (const done of slowData.completed.filter((entry) => !entry.error)) {
    const group = groups.find((g) => g.art === done.art);
    if (group) group.n++;
    else groups.push({ art: done.art, id: done.id, at: done.at, n: 1, done });
  }
  const week = slowData.completed.filter((entry) => !entry.error && Date.now() / 1000 - entry.at < 7 * 86400).length;
  const recent = groups.slice(0, analyzing ? 5 : 8);
  ids.push(...recent.map((g) => g.id));
  const row = (g) =>
    `<a class="hmrow hmgo" href="#library" data-key="${esc(g.done.type === "Episode" ? g.art : g.id)}">` +
    `<img src="${poster(g.art)}" alt="" loading="lazy"><span class="nm">${esc(nameOf(g.done))}` +
    `${g.n > 1 ? ` <small>${g.n} ep</small>` : ""}</span>${line(STRIPS.get(g.id))}` +
    `<span class="muted">${ago(g.at)}</span></a>`;
  $("hmlib").innerHTML =
    `<div class="hmstats">${stats
      .map(([label, n]) => `<a class="hmstat${n ? "" : " zero"}" href="#library"><b>${n}</b><span>${label}</span></a>`)
      .join("")}</div>` +
    `<div class="hmlibs">${libs
      .map(
        ([name, ready, total]) =>
          `<a class="hmlib hmgo" data-lib="${esc(name)}" href="#library"><span>${esc(name || "Other")}</span>` +
          `<div class="hmmeter"><i style="width:${total ? (ready / total) * 100 : 0}%"></i></div>` +
          `<span class="muted">${ready} of ${total}</span></a>`,
      )
      .join("")}</div>` +
    analyzing +
    (recent.length
      ? `<div class="hmmini"><span>Recently analyzed</span><span>${week} this week</span></div>` +
        recent.map(row).join("")
      : "");
  return { ids, fresh: now ? [now.id] : [] };
}

let homeBusy = false;
export async function loadHome() {
  if (homeBusy || !STATUS) return;
  homeBusy = true;
  try {
    const [lib, settings, slowData] = await Promise.all([api("api/v1/library"), api("api/v1/settings"), slow()]);
    $("onoff").checked = settings.enabled;
    if (document.activeElement !== $("hbright")) $("hbright").value = settings.light_high ** 3;
    $("hbrightv").textContent = pctB(+$("hbright").value);
    const heroIds = renderHero(lib, settings);
    renderRooms(settings, slowData.areas);
    renderSystem(slowData);
    const { ids, fresh } = renderLibrary(lib, slowData);
    // Color lines arrive after the first draw.
    if (await wantStrips([...heroIds, ...ids], fresh)) {
      renderHero(lib, settings);
      renderLibrary(lib, slowData);
    }
  } catch (e) {
    $("hmnow").textContent = e.message;
  } finally {
    homeBusy = false;
  }
}

// --- clicks: a title opens in the Library, a room in Rooms ---
$("home").addEventListener("click", (e) => {
  const card = e.target.closest("[data-at]");
  if (card) arriveAt(card.dataset.at);
  const row = e.target.closest("[data-room], [data-key], [data-lib]");
  if (!row) return;
  if (row.dataset.room !== undefined) {
    showRoom(+row.dataset.room);
    location.hash = "#rooms";
  } else if (row.dataset.key !== undefined) {
    e.preventDefault();
    showTitle(row.dataset.key);
    location.hash = "#library";
  } else showLibrary(row.dataset.lib);
});

// --- the live controls: on/off and the overall brightness, saved as they change; the lamps follow at once ---
const pctB = (v) => Math.round(v * 100) + "%";
// Brightness moves the whole light range so its top is at that share of the lamps' light, its width kept
// (config.overall_brightness).
const rangeAt = (share) => {
  const low = saved.light_low ?? 0,
    high = saved.light_high ?? 1,
    to = Math.cbrt(Math.max(0, Math.min(1, share)));
  return { light_low: Math.max(0, low + to - high), light_high: Math.max(to, LIGHT_GAP) };
};
let brT = null; // timer for saving the brightness
$("hbright").oninput = () => {
  $("hbrightv").textContent = pctB(+$("hbright").value);
  clearTimeout(brT);
  brT = setTimeout(
    () =>
      api("api/v1/settings", { method: "PUT", body: rangeAt(+$("hbright").value) }).then((settings) => {
        saved.light_low = pend.light_low = settings.light_low;
        saved.light_high = pend.light_high = settings.light_high;
      }),
    150,
  );
};
$("onoff").onchange = async () => {
  await api("api/v1/settings", { method: "PUT", body: { enabled: $("onoff").checked } });
  homeBusy = false;
  loadHome();
};
