// lighterr's page: navigation between its pages, the status polled from the server, and the start.
import { $, api, ask, bringIntoView, esc, fmt, ms } from "./shared.js";
import { start } from "./gate.js";
import { loadHome } from "./home.js";
import { loadLibrary } from "./library.js";
import { loadQueue } from "./queue.js";
import { loadRooms, roomsDiscard, roomsLive, roomsUnsaved } from "./rooms.js";
import { loadLook, lookDiscard, lookUnsaved } from "./look.js";
import { loadCalibration, leaveCalibration } from "./calibration.js";
import { loadSettings, pairState, mqState, settingsDiscard, settingsUnsaved } from "./settings.js";
import { loadSystem, renderHealth } from "./system.js";
import "./rgb.js";

// Pages under their earlier names: old bookmarks still land on them.
const MOVED = { lamps: "rooms", tuning: "lighting", look: "lighting", style: "lighting", adjustments: "lighting", settings: "options" };
const hashPage = () => MOVED[location.hash.slice(1)] || location.hash.slice(1);
export let tab = hashPage() || "home";
// The pages whose changes wait for Save (or Apply): whether something is unsaved, and how to drop it.
const HELD = {
  rooms: [roomsUnsaved, roomsDiscard],
  lighting: [lookUnsaved, lookDiscard],
  options: [settingsUnsaved, settingsDiscard],
};
const unsaved = () => !!HELD[tab]?.[0]();
// A card to scroll to once the next page has loaded (a link on Home names it with data-at).
let AT = null;
export const arriveAt = (id) => (AT = id);
export async function show(page) {
  // Leaving a page with unsaved changes asks first, and drops them.
  if (page !== tab && unsaved()) {
    if (!(await ask("Leave without saving?", "", "Leave"))) {
      history.replaceState(null, "", "#" + tab);
      AT = null;
      return;
    }
    HELD[tab][1]();
  }
  if (tab === "calibration" && page !== "calibration") leaveCalibration();
  tab = page;
  if (location.hash.slice(1) !== page) history.replaceState(null, "", "#" + page);
  document.querySelectorAll(".sidebar a").forEach((link) => link.classList.toggle("active", link.dataset.tab === page));
  document.querySelectorAll(".page").forEach((section) => section.classList.toggle("active", section.id === page));
  $("sidebar").classList.remove("open");
  // A section's own pages (Library's Queue, Rooms' Calibration) show under it while one of them is open, the yellow
  // edge along the whole group.
  const family = document.querySelector(`.sidebar a[data-tab="${page}"]`)?.dataset.family || page;
  document
    .querySelectorAll(".sidebar a")
    .forEach((link) =>
      link.classList.toggle(
        "fam",
        !!document.querySelector(`.sidebar a[data-family="${family}"]`) &&
          (link.dataset.tab === family || link.dataset.family === family),
      ),
    );
  const loaded = {
    home: loadHome,
    library: loadLibrary,
    queue: loadQueue,
    rooms: loadRooms,
    lighting: loadLook,
    calibration: loadCalibration,
    options: loadSettings,
    system: loadSystem,
  }[page]?.();
  const at = AT;
  AT = null;
  if (at) Promise.resolve(loaded).then(() => $(at) && bringIntoView($(at)));
}
addEventListener("hashchange", () => {
  const page = hashPage();
  if (page && page !== tab) show(page);
});
$("burger").onclick = () => $("sidebar").classList.toggle("open");
// Each page's toolbar height, for what stays in view below it (a wrapped toolbar on a phone is taller).
const toolbars = new ResizeObserver((entries) => {
  for (const entry of entries) entry.target.parentElement.style.setProperty("--bar", `${entry.target.offsetHeight}px`);
});
document.querySelectorAll(".page > .toolbar").forEach((bar) => toolbars.observe(bar));
// Closing or reloading the tab with unsaved changes: the browser asks.
addEventListener("beforeunload", (e) => {
  if (unsaved()) e.preventDefault();
});

// The status polled every two seconds: who plays what, the queue's count, whether the bridge is paired.
export let STATUS = null;
let POLLN = 0;
let ASSETS = null; // the page's version, to notice an update
export async function poll() {
  try {
    STATUS = await api("api/v1/status");
    STATUS.at = Date.now() / 1000;
  } catch {
    $("live").innerHTML = `<span class="chip"><span class="dot"></span>lighterr unreachable</span>`;
    return;
  }
  // A new version is running: reload to get its page.
  if (ASSETS && STATUS.assets !== ASSETS) {
    location.reload();
    return;
  }
  ASSETS = STATUS.assets;
  // Every 30 s: the health badge on System.
  if (POLLN++ % 15 === 0)
    api("api/v1/health")
      .then((health) => renderHealth(health.checks))
      .catch(() => {});
  const player = STATUS.player;
  const active = player.mode === "following" || player.mode === "test";
  let text = esc(player.note || player.mode);
  if (player.mode === "following" || player.mode === "paused")
    text =
      `<b>${player.mode === "paused" ? "Paused" : "Playing"}</b> ${esc(player.name || "")} · ` +
      `${fmt(player.position)} on ${esc(player.device)}` +
      (player.mode === "following" && player.clock_error != null ? ` · ±${ms(player.clock_error)}` : "");
  // While idle, analysis work shows beside the status.
  else if (player.mode === "idle" && STATUS.processor?.current && STATUS.queue)
    text += ` · Analyzing${STATUS.queue > 1 ? ` (${STATUS.queue} left)` : ""}`;
  $("live").innerHTML = `<span class="chip ${active ? "on" : ""}"><span class="dot"></span>${text}</span>`;
  $("ver").textContent = "lighterr " + STATUS.version + (STATUS.instance ? ` · ${STATUS.instance}` : "");
  document.body.classList.toggle("instance", !!STATUS.instance);
  document.querySelectorAll(".logo").forEach((logo) => (logo.dataset.instance = STATUS.instance || ""));
  if (tab === "library") loadLibrary();
  if (tab === "queue") loadQueue();
  if (tab === "home") loadHome();
  if (tab === "rooms") roomsLive();
  for (const badge of [$("libbadge"), $("qbadge")]) {
    badge.hidden = !STATUS.queue;
    badge.textContent = STATUS.queue || "";
  }
  if (tab === "options") {
    pairState();
    mqState();
  }
}
setInterval(() => $("gate").hidden && poll(), 2000);

$("logout").onclick = async () => {
  await api("api/v1/auth/logout", { method: "POST" });
  location.reload();
};
$("acctlink").onclick = () => {
  $("profile").open = false;
  setTimeout(() => $("logincard").scrollIntoView({ behavior: "smooth" }), 300);
};

start();
