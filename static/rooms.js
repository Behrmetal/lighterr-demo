// The Rooms page: a room is a link (links.py), with its name, its players and the Hue area whose lamps it lights. The
// lamp editor (roomview.js) shows the room's area; under its list, the room's Players and Timing. As on the Look page,
// changes wait for Save: the rooms, the timings and the lamps as edited are held here until then. Adding and removing a
// room have their own steps and happen at once.
import { $, api, ask, esc, icon, offsetText, plural } from "./shared.js";
import { STATUS } from "./app.js";
import { roomEditor } from "./roomview.js";

let DATA = null; // {links, devices, areas, error, settings}, as saved
let WORK = []; // the links as edited, in the same order as DATA.links
let OFFS = {}; // timing offsets changed, by player id
let EDITS = {}; // lamp edits not saved, by area id: the editor's model {id, inches, lamps}
let ROOM = 0; // the room shown: its index among the rooms
let OPEN = null; // the room's row that is open: "players", "timing" or null
let MANUAL = false; // the list of players to add by hand is open
let RENAMING = false;
// Learning a player: {room, playing} while waiting for one to start, room being the room's index or "new" for the
// add-a-room steps; playing what plays now, or null before the first answer.
let learning = null;
let PLAYING = []; // what played at the last look, for the names of apps not in Jellyfin's device list yet
let editor = null;

// From Home: show this room (its index) when the page opens.
export const showRoom = (i) => {
  ROOM = i;
  OPEN = null;
};
export const linkName = (link) => (link.any ? "Anything else" : link.name || "Unnamed room");
// On this page the link for anything else is a room like the others, named after its lamps: the room set up first,
// lit by every app until it learns its player.
const roomName = (link) => (link.any ? link.name || areaOf(link)?.name || "Every app" : linkName(link));
const timingText = offsetText;
const rooms = () => WORK;
const room = () => rooms()[ROOM];
const areaOf = (link) => DATA.areas.find((area) => area.id === link?.area);
// An app's name and its device's: Jellyfin's list has the latest, the link keeps them for apps not seen lately.
function appOf(player) {
  const device =
    DATA.devices.find((candidate) => candidate.id === player.id) || PLAYING.find((p) => p.id === player.id);
  return { id: player.id, name: device?.name || player.name || "Unknown", app: device?.app || player.app || "" };
}
const roomWith = (id) => rooms().find((link) => link.players.some((player) => player.id === id));

export async function loadRooms() {
  const [areaInfo, settings] = [await api("api/v1/areas"), await api("api/v1/settings")];
  // Changes held from before (coming back to the page) are kept; checked against the rooms as they were saved.
  const held = DATA !== null && dirty();
  DATA = { links: settings.links, devices: areaInfo.devices || [], areas: areaInfo.areas, error: areaInfo.error };
  DATA.settings = settings;
  if (held) return renderRows();
  WORK = structuredClone(DATA.links);
  // The room playing now, the first time the page opens.
  const playing = rooms().findIndex((link) => link.area && link.area === STATUS?.player?.lamps_area);
  if (editor === null && playing >= 0) ROOM = playing;
  ROOM = Math.min(ROOM, Math.max(0, rooms().length - 1));
  render();
}
// Links stored at once (adding or removing a room): the server's tidied list.
async function storeLinks(links) {
  return (await api("api/v1/links", { method: "PUT", body: { links } })).links;
}
// `links` with these players moved to the one at `target`: an app lights one room. A room lit by every app becomes
// the room of the players it learns.
function moved(links, ids, target) {
  return links.map((link, i) => {
    const players = link.players.filter((player) => !ids.includes(player.id));
    if (i !== target || !ids.length) return { ...link, players };
    players.push(...ids.map((id) => appOf({ id })).map(({ id, name, app }) => ({ id, name, app })));
    return { ...link, players, any: false, name: roomName(link) };
  });
}
// A player is a device: its other apps that lighterr has seen come with it.
const withDevice = (id) => {
  const name = appOf({ id }).name;
  return [id, ...DATA.devices.filter((d) => d.id !== id && d.name === name).map((d) => d.id)];
};

function render() {
  renderPills();
  showArea();
  renderRows();
}
function renderPills() {
  const list = rooms();
  $("roomerror").hidden = !DATA.error;
  $("roomerror").textContent = DATA.error ? `Can't show the lamps: ${DATA.error}.` : "";
  $("roompills").innerHTML = list
    .map(
      (link, i) =>
        `<button type="button" data-room="${i}" aria-pressed="${i === ROOM}">${esc(roomName(link))}</button>`,
    )
    .join("");
}
function editedArea() {
  const area = areaOf(room());
  if (!area) return null;
  return {
    id: area.id,
    inches: area.tv_inches,
    lamps: area.channels.map((channel) => ({
      channel: channel.channel,
      name: channel.name,
      x: channel.x,
      y: channel.y,
      z: channel.z,
      wall: channel.mount === "wall",
      hue: channel.hue,
      hueWall: channel.hue_mount === "wall",
    })),
  };
}
function showArea(keepView = false) {
  const model = EDITS[room()?.area] || editedArea();
  $("roomedit").hidden = !room();
  if (model) {
    editor ||= roomEditor({
      canvas: $("roomview"),
      list: $("roomlist"),
      hint: $("roomhint"),
      onEdit: (next) => {
        EDITS[next.id] = next;
        dirty();
      },
      onIdentify: (lamp) => api(`api/v1/areas/${room().area}/lamps/${lamp.channel}/identify`, { method: "POST" }),
    });
    $("roomview").hidden = false;
    editor.load(model, keepView);
    roomsLive();
  } else if (room()) {
    // A room without Hue lamps: Hyperion only, or an area the Hue app no longer has.
    $("roomview").hidden = true;
    $("roomlist").innerHTML = `<div class="help">${
      room().area ? "This room's lamps are no longer in the Hue app." : "No Hue lamps: Hyperion only."
    }</div>`;
    $("roomhint").textContent = "";
  }
  dirty();
}
// The lamps' colors right now while they light this room, and a player being learned.
export function roomsLive() {
  const player = STATUS?.player;
  const area = room()?.area;
  editor?.colors(player?.lamps && area && player.lamps_area === area ? player.lamps : null);
  if (learning) listen();
}
export const roomsUnsaved = () => dirty();
// Leaving without saving: the held changes go; the page shows the saved rooms when it opens again.
export function roomsDiscard() {
  WORK = structuredClone(DATA?.links || []);
  OFFS = {};
  EDITS = {};
  learning = null;
  RENAMING = false;
}
function dirty() {
  const changed =
    Object.keys(EDITS).length > 0 ||
    Object.keys(OFFS).length > 0 ||
    JSON.stringify(WORK) !== JSON.stringify(DATA?.links || []);
  $("roomsaved").textContent = changed ? "Unsaved changes" : "";
  $("roomsave").disabled = !changed;
  return changed;
}

// --- the room's own rows: Players and Timing ---
function playersBody(link) {
  // Per device, its apps; an app reinstalled has a new id, so one app can hold several (taken out together).
  const groups = new Map();
  for (const player of link.players.map(appOf)) {
    const apps = groups.get(player.name) || new Map();
    const app = player.app || "App not seen lately";
    apps.set(app, [...(apps.get(app) || []), player.id]);
    groups.set(player.name, apps);
  }
  const players = [...groups]
    .map(
      ([name, apps]) =>
        `<div class="rplayer"><b>${esc(name)}</b><div class="row">` +
        [...apps]
          .map(
            ([app, ids]) =>
              `<span class="pchip">${esc(app)}<button type="button" data-drop="${esc(ids.join(" "))}" ` +
              `aria-label="Remove ${esc(app)} from this room">${icon("x")}</button></span>`,
          )
          .join("") +
        `</div></div>`,
    )
    .join("");
  return (
    (players ||
      `<div class="help">${link.any ? "Every app not in another room lights this room. Learn a player to keep it to that one." : "No players yet. Every app on a player you add lights this room."}</div>`) +
    (learning?.room === ROOM ? learnBox() : MANUAL ? manualList(link) : "") +
    (learning?.room === ROOM || MANUAL
      ? ""
      : `<div class="row"><button class="btn small" type="button" data-learn>` +
        `Detect player</button>` +
        `<button class="btn small" type="button" data-manual>Add manually</button></div>`)
  );
}
// Waiting for something to play, then what plays: the room's own players are left out.
function learnBox() {
  const target = learning.room === "new" ? null : rooms()[learning.room];
  const found = (learning.playing || []).filter((p) => !target?.players.some((player) => player.id === p.id));
  const where = target ? ` in ${esc(roomName(target))}` : "";
  return (
    `<div class="learn">` +
    (found.length
      ? found
          .map((p) => {
            const other = roomWith(p.id);
            return (
              `<div>Playing now on <b>${esc(p.name)} · ${esc(p.app)}</b>${other ? ` (in ${esc(roomName(other))})` : ""}` +
              `.</div><div class="row"><button class="btn small primary" type="button" data-learned="${esc(p.id)}">` +
              `Choose</button></div>`
            );
          })
          .join("")
      : target
        ? `<div><span class="pulse"></span>Play something on the TV${where}, in any app.</div>` +
          `<div class="help">Waiting for playback…</div>`
        : `<div><span class="pulse"></span>Waiting for playback…</div>`) +
    (target ? `<div class="row"><button class="btn small" type="button" data-learnstop>Stop</button></div>` : "") +
    `</div>`
  );
}
// Every app seen lately or in a room and not in `link`: one entry per app on a device (a reinstalled app has several
// ids), as {label, ids, room}.
function appChoices(link) {
  const known = [...DATA.devices];
  for (const other of rooms())
    for (const player of other.players) if (!known.some((d) => d.id === player.id)) known.push(appOf(player));
  const entries = new Map();
  for (const d of known.filter((d) => !link?.players.some((player) => player.id === d.id))) {
    const label = `${d.app || "App"} · ${d.name}`;
    entries.set(label, [...(entries.get(label) || []), d.id]);
  }
  return [...entries].map(([label, ids]) => ({ label, ids, room: roomWith(ids[0]) }));
}
const choiceList = (choices, attr) =>
  `<div class="picklist">` +
  (choices.length
    ? choices
        .map(
          (c) =>
            `<button type="button" ${attr}="${esc(c.ids.join(" "))}"><span>${esc(c.label)}</span>` +
            `<small>${c.room ? `in ${esc(roomName(c.room))}` : ""}</small></button>`,
        )
        .join("")
    : `<div class="help">No other players seen lately.</div>`) +
  `</div>`;
const manualList = (link) =>
  choiceList(appChoices(link), "data-addp") +
  `<div class="row"><button class="btn small" type="button" data-manualstop>Done</button></div>`;
function timing(link) {
  const offsets = { ...DATA.settings.player_offsets, ...OFFS };
  const values = link.players.map((player) => offsets[player.id] || 0);
  const value = values.find((v) => v) || 0;
  const measured = link.players.some((player) => (DATA.settings.timing_measured || {})[player.id]);
  return { value, mixed: values.some((v) => Math.abs(v - value) > 1e-9), measured };
}
function timingBody(link) {
  if (!link.players.length) return `<div class="help">Add a player first.</div>`;
  const t = timing(link);
  return (
    `<div class="help">${
      t.mixed
        ? "Varies by player. Earlier and Later apply to all players."
        : t.measured
          ? "Measured with the calibration video."
          : "Set manually. Measure it with the calibration video."
    }</div><div class="row"><button class="btn small" type="button" data-off="-0.05">Later</button>` +
    `<button class="btn small" type="button" data-off="0.05">Earlier</button>` +
    `<a class="btn small" href="#calibration">Measure</a></div>`
  );
}
function renderRows() {
  const link = room();
  if (!link) {
    $("roomrows").innerHTML = "";
    $("roomacts").innerHTML = "";
  } else {
    const t = timing(link);
    const sections = [
      {
        key: "players",
        name: "Players",
        icon: "tv",
        meta: link.any
          ? "Any app"
          : link.players.length
            ? [...new Set(link.players.map((p) => appOf(p).name))].join(", ")
            : "None",
        warn: !link.any && !link.players.length,
        body: playersBody(link),
      },
      {
        key: "timing",
        name: "Timing",
        icon: "clock",
        meta: link.players.length ? timingText(t.value) + (t.mixed ? " (varies)" : "") : "",
        body: timingBody(link),
      },
    ];
    $("roomrows").innerHTML = sections
      .map(
        (sec) =>
          `<div class="rvobj${OPEN === sec.key ? " open" : ""}"><button class="rvhead" type="button" data-sec="${sec.key}"` +
          ` aria-expanded="${OPEN === sec.key}"><span class="rvkey ic">${icon(sec.icon)}</span>` +
          `<span class="rvname">${sec.name}</span><span class="rvmeta${sec.warn ? " warn" : ""}">${esc(sec.meta)}</span>` +
          `<span class="rvchev"></span></button><div class="rvbody"${OPEN === sec.key ? "" : " hidden"}>${sec.body}</div></div>`,
      )
      .join("");
    $("roomacts").innerHTML = RENAMING
      ? `<input id="roomname" value="${esc(link.name)}" aria-label="Room name" placeholder="${esc(areaOf(link)?.name || "")}">`
      : `<button class="linkish" type="button" data-rename>Rename</button>` +
        `<button class="linkish" type="button" data-remove>Remove room</button>`;
    if (RENAMING) {
      const input = $("roomname");
      input.focus();
      input.select();
      input.onkeydown = (e) => {
        if (e.key === "Enter") input.blur();
        if (e.key === "Escape") {
          RENAMING = false;
          renderRows();
        }
      };
      input.onblur = async () => {
        if (!RENAMING) return;
        RENAMING = false;
        const name = input.value.trim();
        if (name && name !== link.name) {
          WORK = WORK.map((entry, i) => (i === ROOM ? { ...entry, name } : entry));
          renderPills();
          dirty();
        }
        renderRows();
      };
    }
  }
  // Apps in no room light nothing, or the lamps of the link for anything else.
  const other = rooms().find((link) => link.any);
  const rest = [...new Set(DATA.devices.filter((d) => !roomWith(d.id)).map((d) => d.name))];
  $("roomrest").textContent = rest.length
    ? `Unassigned players${other ? ` (lighting ${roomName(other)})` : ""}: ${rest.join(", ")}`
    : "";
}

// --- learning a player ---
async function listen() {
  if (listen.busy) return;
  listen.busy = true;
  try {
    const playing = (await api("api/v1/players/playing")).playing;
    PLAYING = playing;
    if (learning && JSON.stringify(playing) !== JSON.stringify(learning.playing)) {
      learning.playing = playing;
      learning.room === "new" ? addStep() : renderRows();
    }
  } catch {
    // Tried again at the next poll.
  } finally {
    listen.busy = false;
  }
}
function learn(where) {
  learning = { room: where, playing: null };
  listen();
}

// --- clicks on the page ---
function chooseRoom(i) {
  if (i === ROOM) return;
  ROOM = i;
  OPEN = null;
  MANUAL = false;
  RENAMING = false;
  learning = null;
  render();
}
$("rooms").addEventListener("click", async (e) => {
  const t = e.target.closest(
    "[data-room],[data-sec],[data-learn],[data-learnstop],[data-learned],[data-manual],[data-manualstop]," +
      "[data-addp],[data-drop],[data-off],[data-rename],[data-remove]",
  );
  if (!t || t.closest("#addroom")) return;
  const link = room();
  const d = t.dataset;
  if (d.room !== undefined) return chooseRoom(+d.room);
  if (d.sec) {
    OPEN = OPEN === d.sec ? null : d.sec;
    return renderRows();
  }
  if (d.learn !== undefined) {
    MANUAL = false;
    learn(ROOM);
    return renderRows();
  }
  if (d.learnstop !== undefined) {
    learning = null;
    return renderRows();
  }
  if (d.manual !== undefined || d.manualstop !== undefined) {
    MANUAL = d.manual !== undefined;
    learning = null;
    return renderRows();
  }
  if (d.learned || d.addp) {
    learning = null;
    MANUAL = false;
    WORK = moved(WORK, d.learned ? withDevice(d.learned) : d.addp.split(" "), ROOM);
    renderPills();
    dirty();
    return renderRows();
  }
  if (d.drop) {
    const ids = d.drop.split(" ");
    WORK = WORK.map((entry, i) =>
      i === ROOM ? { ...entry, players: entry.players.filter((p) => !ids.includes(p.id)) } : entry,
    );
    dirty();
    return renderRows();
  }
  if (d.off) {
    // The room's timing: every app in it gets the same, within the ±3 s the server keeps.
    const seconds = Math.round(Math.max(-3, Math.min(3, timing(link).value + +d.off)) * 100) / 100;
    for (const player of link.players) OFFS[player.id] = seconds;
    dirty();
    return renderRows();
  }
  if (d.rename !== undefined) {
    RENAMING = true;
    return renderRows();
  }
  if (d.remove !== undefined) {
    const sure = await ask(
      `Remove ${roomName(link)}?`,
      "Its players light nothing until they're in a room again. Lamp positions are kept.",
      "Remove",
    );
    if (!sure) return;
    // Stored at once; the other rooms' changes stay held.
    const saved = DATA.links.filter((_, i) => i !== ROOM);
    const held = WORK.filter((_, i) => i !== ROOM);
    DATA.links = await storeLinks(saved);
    WORK = held;
    delete EDITS[link.area];
    for (const player of link.players) delete OFFS[player.id];
    ROOM = 0;
    OPEN = null;
    return render();
  }
});
// Save: the rooms, the timings, then each area's lamps. The TV's size goes first: the server then keeps every lamp
// where it is in the room, as the editor did, and the lamps moved by hand follow. A lamp brought back to its Hue app
// position drops its lighterr position.
$("roomsave").onclick = async () => {
  if (!dirty()) return;
  const shown = room()?.area;
  if (JSON.stringify(WORK) !== JSON.stringify(DATA.links)) DATA.links = await storeLinks(WORK);
  for (const [id, seconds] of Object.entries(OFFS))
    await api("api/v1/players/offset", { method: "POST", body: { id, seconds } });
  for (const edits of Object.values(EDITS)) {
    const area = DATA.areas.find((candidate) => candidate.id === edits.id);
    if (area && edits.inches !== area.tv_inches)
      await api(`api/v1/areas/${edits.id}/tv`, { method: "PUT", body: { inches: edits.inches } });
    for (const lamp of edits.lamps.filter((candidate) => candidate.touched)) {
      const atHue =
        lamp.wall === lamp.hueWall && [lamp.x, lamp.y, lamp.z].every((v, k) => Math.abs(v - lamp.hue[k]) < 1e-3);
      if (atHue) await api(`api/v1/areas/${edits.id}/lamps?channel=${lamp.channel}`, { method: "DELETE" });
      else {
        const body = { channel: lamp.channel, x: lamp.x, y: lamp.y, z: lamp.z, wall: lamp.wall };
        await api(`api/v1/areas/${edits.id}/lamps`, { method: "PUT", body });
      }
    }
  }
  EDITS = {};
  OFFS = {};
  DATA.settings = await api("api/v1/settings");
  DATA.links = DATA.settings.links;
  DATA.areas = (await api("api/v1/areas")).areas;
  WORK = structuredClone(DATA.links);
  // The server keeps rooms before the one for anything else, so the room shown may have moved.
  ROOM = Math.max(
    0,
    rooms().findIndex((link) => link.area === shown),
  );
  renderPills();
  showArea(true);
  renderRows();
};
$("roomadd").onclick = () => openAdd();

// --- adding a room: its lamps (a Hue area), its player, then the editor ---
const STEPS = ["Lamps", "Player", "Place the lamps"];
let ADD = null; // {step, area, players}
function openAdd() {
  const free = DATA.areas.find((area) => !rooms().some((link) => link.area === area.id));
  ADD = { step: 0, area: free?.id || "", players: [], manual: false };
  learning = null;
  $("addroom").hidden = false;
  addStep();
}
function closeAdd() {
  if (learning?.room === "new") learning = null;
  ADD = null;
  $("addroom").hidden = true;
}
function addStep() {
  if (!ADD) return;
  $("addsteps").innerHTML = STEPS.map(
    (step, i) => `<span class="${i === ADD.step ? "on" : ""}">${i + 1} · ${step}</span>`,
  ).join("");
  $("addback").textContent = ADD.step ? "Back" : "Cancel";
  $("addnext").textContent =
    ADD.step === STEPS.length - 1 ? "Open the editor" : ADD.step === 1 && !ADD.players.length ? "Skip" : "Next";
  $("addnext").disabled = ADD.step === 0 && !ADD.area;
  if (ADD.step === 0) {
    const used = (area) => rooms().find((link) => link.area === area.id);
    $("addbody").innerHTML = DATA.areas.length
      ? `<p class="help">Choose a Hue entertainment area.</p>` +
        `<div class="picklist">` +
        DATA.areas
          .map((area) => {
            const owner = used(area);
            return (
              `<button type="button" data-area="${esc(area.id)}" aria-pressed="${area.id === ADD.area}"` +
              `${owner ? " disabled" : ""}><span>${esc(area.name)}</span><small>${plural(area.channels.length, "lamp")}` +
              `${owner ? ` · in ${esc(roomName(owner))}` : ""}</small></button>`
            );
          })
          .join("") +
        `</div>` +
        (DATA.areas.every(used)
          ? `<p class="help">Every entertainment area has a room. Create another in the Hue app.</p>`
          : "")
      : `<p class="help">${esc(DATA.error ? "Pair the Hue Bridge in Settings first." : "The Hue app has no entertainment areas.")}</p>`;
  } else if (ADD.step === 1) {
    const chosen = ADD.players.map((id) => appOf({ id }));
    // Listening for playback until a player is chosen.
    if (!chosen.length && !ADD.manual && learning?.room !== "new") learn("new");
    $("addbody").innerHTML =
      `<p class="help">Play something on the TV in this room, in any app. Every app on that device will light it.</p>` +
      (chosen.length
        ? `<div class="rplayer"><b>${esc(chosen[0].name)}</b><div class="row">${chosen
            .map((app) => `<span class="pchip">${esc(app.app || "App")}</span>`)
            .join("")}</div></div>`
        : ADD.manual
          ? choiceList(appChoices(null), "data-pick")
          : learnBox() +
            `<div class="help">Or <button class="linkish" type="button" data-pickmanual>add a player manually</button>.</div>`);
  } else {
    $("addbody").innerHTML =
      `<p class="help">The lamps start where the Hue app has them. Set the TV's size, then drag each lamp to where it stands.</p>`;
  }
}
$("addroom").addEventListener("click", (e) => {
  if (e.target === $("addroom")) return closeAdd();
  const t = e.target.closest("[data-area],[data-learned],[data-pick],[data-pickmanual]");
  if (!t) return;
  const d = t.dataset;
  if (d.area) ADD.area = d.area;
  if (d.learned || d.pick) {
    ADD.players = d.learned ? withDevice(d.learned) : d.pick.split(" ");
    learning = null;
  }
  if (d.pickmanual !== undefined) {
    ADD.manual = true;
    learning = null;
  }
  addStep();
});
$("addback").onclick = () => {
  if (!ADD.step) return closeAdd();
  if (ADD.step === 1) learning = null;
  ADD.step--;
  ADD.players = ADD.step < 1 ? [] : ADD.players;
  ADD.manual = false;
  addStep();
};
$("addnext").onclick = async () => {
  if (ADD.step === 1 && learning?.room === "new") learning = null;
  if (ADD.step < STEPS.length - 1) {
    ADD.step++;
    return addStep();
  }
  // Stored at once, after the other rooms and before the one for anything else, as the server keeps them; the other
  // rooms' changes stay held.
  const area = DATA.areas.find((candidate) => candidate.id === ADD.area);
  // The first room, added without a player, lights every app until it gets one.
  const any = !DATA.links.length && !ADD.players.length;
  const fresh = { name: area?.name || "", players: [], area: ADD.area, any };
  // One place in both lists, the saved one's (a held room may have stopped being the one for anything else).
  const at = DATA.links.filter((link) => !link.any).length;
  const withFresh = (links) => moved([...links.slice(0, at), fresh, ...links.slice(at)], ADD.players, at);
  const held = withFresh(WORK);
  DATA.links = await storeLinks(withFresh(DATA.links));
  WORK = held;
  ROOM = Math.max(
    0,
    rooms().findIndex((link) => link.area === fresh.area && link.any === any),
  );
  closeAdd();
  OPEN = null;
  render();
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && ADD && !$("addroom").hidden) closeAdd();
});
