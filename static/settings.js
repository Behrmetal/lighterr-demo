// The Settings page: the media server, the lights (Hue Bridge, Hyperion), processing, appearance, connections (ntfy,
// Discord, webhooks, Home Assistant) and security. As on Rooms and Look, settings wait for Save in the toolbar; actions
// (pairing, tests, a new API key) and adding or removing a light or a connection happen at once.
import { $, api, ask, esc, icon } from "./shared.js";
import { STATUS, poll } from "./app.js";
import { applyTheme } from "./gate.js";

let S = null; // the settings as loaded or last saved
let KIND = "jellyfin"; // the media server type chosen: "jellyfin" (or Emby) or "plex"
// Signing in with Plex: "out", "wait" (the sign-in page is open) or "in" (the account's servers are listed).
let PLEX = { state: "out", pin: null, servers: [], timer: null, until: 0 };
// The lights shown, whether the Add list is open, and the bridge pairing: open, bridges found, the one chosen, typed.
let LIGHTS = { hue: false, hyperion: false, pick: false, pairing: false, found: [], chosen: "", manual: false };
let KEY = ""; // the API key, shown on request
let SAVED_THEME = "slate";
let THEME = "slate"; // the theme chosen, kept on Save
const HIDDEN_KEY = "•".repeat(32);

export async function loadSettings() {
  S = await api("api/v1/settings");
  const auth = await api("api/v1/auth/state");
  KIND = S.server_type === "plex" ? "plex" : "jellyfin";
  stopPlex();
  PLEX = { state: "out", pin: null, servers: [], timer: null, until: 0 };
  $("jfurl").value = S.server_type === "plex" ? "" : S.jellyfin_url;
  $("jfkey").value = "";
  $("jfkey").placeholder = S.jellyfin_key_set && S.server_type !== "plex" ? "Saved" : "";
  $("jfmsg").textContent = "";
  renderMedia();
  LIGHTS = { ...LIGHTS, hue: !!S.bridge || !!STATUS?.paired, hyperion: !!S.hyperion.host, pick: false };
  LIGHTS.pairing = LIGHTS.hue && !STATUS?.paired;
  fillHyperion();
  renderLights();
  if (LIGHTS.pairing) findBridges();
  $("auto_process").checked = S.auto_process;
  $("only_when_idle").checked = S.only_when_idle;
  THEME = SAVED_THEME = S.theme;
  renderThemes();
  CONNS = S.connections;
  closeForms();
  renderConns();
  $("authreq").value = S.auth_required;
  $("acuser").value = auth.user || "";
  $("accur").value = $("acnew").value = $("acconfirm").value = "";
  $("acmsg").textContent = "";
  $("authwhere").textContent = `This browser: ${auth.ip} (${auth.local ? "local" : "not local"})`;
  KEY = (await api("api/v1/apikey")).key;
  showKey(false);
  SNAP = formState();
  dirty();
}

// --- what waits for Save: by card, compared with the settings as loaded or last saved ---
let SNAP = null;
function formState() {
  return {
    general: {
      auto_process: $("auto_process").checked,
      only_when_idle: $("only_when_idle").checked,
      theme: THEME,
      auth_required: $("authreq").value,
    },
    media:
      KIND === "plex"
        ? {
            kind: "plex",
            pin: PLEX.state === "in" ? PLEX.pin : null,
            server: PLEX.state === "in" ? $("plexserver").value : null,
          }
        : { kind: "jellyfin", url: $("jfurl").value, key: $("jfkey").value },
    hyperion: LIGHTS.hyperion
      ? {
          host: $("hyphost").value,
          port: $("hypport").value,
          priority: $("hypprio").value,
          token: $("hyptoken").value,
          token_clear: HYPCLEAR,
        }
      : null,
    account: { user: $("acuser").value, password: $("acnew").value },
  };
}
function changed() {
  if (!SNAP) return [];
  const now = formState();
  return Object.keys(SNAP).filter((card) => JSON.stringify(now[card]) !== JSON.stringify(SNAP[card]));
}
export const settingsUnsaved = () => changed().length > 0;
function dirty() {
  const unsaved = settingsUnsaved();
  $("setsaved").textContent = unsaved ? "Unsaved changes" : "";
  $("setsave").disabled = !unsaved;
}
// Leaving without saving: the theme tried goes back; the page loads the saved settings when it opens again.
export function settingsDiscard() {
  applyTheme(SAVED_THEME);
  stopPlex();
  SNAP = null;
}
$("options").addEventListener("input", dirty);
$("options").addEventListener("change", dirty);
// --- theme: a tile per theme, drawn in its own colors (style.css); choosing one shows it at once, Save keeps it ---
const THEMES = [
  ["slate", "Slate"],
  ["slate-rgb", "Slate RGB"],
  ["black", "Black"],
  ["white", "White"],
  ["sand", "Sand"],
  ["ocean", "Ocean"],
  ["ember", "Ember"],
  ["forest", "Forest"],
  ["dusk", "Dusk"],
  ["pastel", "Pastel"],
];
function renderThemes() {
  $("themes").innerHTML = THEMES.map(
    ([id, name]) =>
      `<button class="themetile" type="button" data-theme-id="${id}" aria-pressed="${id === THEME}">` +
      `<span class="mini" data-theme-preview="${id}" aria-hidden="true"><span class="bar"></span>` +
      `<span class="side"><i></i><i></i><i></i></span><span class="main"><span class="box"><i></i><i></i><b></b>` +
      `</span></span></span>${name}</button>`,
  ).join("");
  $("themesel").innerHTML = THEMES.map(
    ([id, name]) => `<option value="${id}"${id === THEME ? " selected" : ""}>${name}</option>`,
  ).join("");
}
function chooseTheme(id) {
  if (!id || id === THEME) return;
  THEME = id;
  applyTheme(THEME);
  renderThemes();
  dirty();
}
$("themes").onclick = (e) => chooseTheme(e.target.closest("[data-theme-id]")?.dataset.themeId);
$("themesel").onchange = () => chooseTheme($("themesel").value);

// --- media server: Jellyfin or Emby by address and key; Plex by signing in at plex.tv ---
const SERVERNAME = { jellyfin: "Jellyfin", emby: "Emby", plex: "Plex" };
function renderMedia() {
  $("mskind")
    .querySelectorAll("[data-kind]")
    .forEach((button) => button.setAttribute("aria-pressed", button.dataset.kind === KIND));
  const error = STATUS?.processor?.sync_error;
  $("msstatus").innerHTML = S.jellyfin_url
    ? `<span class="label ${error ? "failed" : "done"}">${error ? "Not answering" : "Connected"}</span> ` +
      `<span class="muted">${SERVERNAME[S.server_type]} at ${esc(S.jellyfin_url)}</span>`
    : `<span class="label new">Not set up</span>`;
  $("jfform").hidden = KIND !== "jellyfin";
  $("plexpart").hidden = KIND !== "plex";
  $("plexserverrow").hidden = !(KIND === "plex" && PLEX.state === "in");
  if (KIND !== "plex") return;
  $("plexaccount").innerHTML =
    PLEX.state === "in"
      ? `<span class="label done">Signed in</span> <span class="muted">to Plex</span> ` +
        `<button class="linkish" type="button" data-plex="out">Sign out</button>`
      : PLEX.state === "wait"
        ? `<span class="pulse"></span>Waiting for sign-in at plex.tv… ` +
          `<button class="linkish" type="button" data-plex="out">Cancel</button>`
        : `<button class="btn primary" type="button" data-plex="start">Sign in with Plex</button>` +
          `<div class="help">${S.server_type === "plex" ? "Sign in again to use another server. " : ""}Opens plex.tv in a new tab.</div>`;
  if (PLEX.state === "in")
    $("plexserver").innerHTML = PLEX.servers.length
      ? PLEX.servers
          .map(
            (s) =>
              `<option value="${esc(s.id)}"${s.address ? "" : " disabled"}>${esc(s.name)} · ` +
              `${esc(s.address || "no local address")}</option>`,
          )
          .join("")
      : `<option value="">No servers on this account</option>`;
}
function stopPlex() {
  clearInterval(PLEX.timer);
  PLEX.timer = null;
}
$("mskind").onclick = (e) => {
  const button = e.target.closest("[data-kind]");
  if (!button || button.dataset.kind === KIND) return;
  KIND = button.dataset.kind;
  $("jfmsg").textContent = "";
  renderMedia();
  dirty();
};
$("plexaccount").onclick = async (e) => {
  const button = e.target.closest("[data-plex]");
  if (!button) return;
  stopPlex();
  if (button.dataset.plex === "out") {
    PLEX = { state: "out", pin: null, servers: [], timer: null, until: 0 };
    renderMedia();
    return dirty();
  }
  // The tab opens on the click itself, so the browser doesn't block it; the address follows.
  const tab = window.open("about:blank", "_blank");
  try {
    const started = await api("api/v1/plex/pin", { method: "POST" });
    if (tab) tab.location = started.url;
    PLEX = { state: "wait", pin: started.id, servers: [], timer: null, until: Date.now() + 10 * 60 * 1000 };
    PLEX.timer = setInterval(checkPlex, 2000);
    $("jfmsg").textContent = tab ? "" : "Allow pop-ups for lighterr, then sign in again.";
  } catch (err) {
    tab?.close();
    $("jfmsg").textContent = err.message;
  }
  renderMedia();
};
async function checkPlex() {
  if (PLEX.state !== "wait" || Date.now() > PLEX.until) {
    stopPlex();
    if (PLEX.state === "wait") {
      PLEX.state = "out";
      $("jfmsg").textContent = "Sign-in timed out.";
      renderMedia();
    }
    return;
  }
  try {
    const state = await api(`api/v1/plex/pin/${PLEX.pin}`);
    if (!state.signed_in || PLEX.state !== "wait") return;
    stopPlex();
    PLEX.state = "in";
    PLEX.servers = state.servers;
    renderMedia();
    dirty();
  } catch {
    // Asked again in two seconds.
  }
}

// --- lights: the Hue Bridge and Hyperion, each shown once added ---
const LIGHTTYPES = {
  hue: ["Hue Bridge", "Philips Hue lamps in an entertainment area"],
  hyperion: ["Hyperion / HyperHDR", "LED strips and other lights"],
};
function renderLights() {
  $("lightpick").hidden = !LIGHTS.pick;
  $("lightpick").innerHTML =
    `<div class="pickhead"><span>Add lights</span><button class="linkish" type="button" data-pickclose>Cancel</button></div>` +
    Object.entries(LIGHTTYPES)
      .map(
        ([kind, [name, about]]) =>
          `<button type="button" data-addlight="${kind}"${LIGHTS[kind] ? " disabled" : ""}><b>${name}</b>` +
          `<small>${LIGHTS[kind] ? "Added" : about}</small></button>`,
      )
      .join("");
  $("hueout").hidden = !LIGHTS.hue;
  $("hypout").hidden = !LIGHTS.hyperion;
  $("lightsnone").hidden = LIGHTS.hue || LIGHTS.hyperion;
  pairState();
}
export function pairState() {
  if (!STATUS || !S) return;
  const paired = STATUS.paired;
  if (paired && STATUS.pairing.result === "paired") LIGHTS.pairing = false;
  $("huelabel").innerHTML = paired
    ? `<span class="label done">Paired</span>`
    : `<span class="label new">Not paired</span>`;
  $("hueat").textContent = paired ? STATUS.bridge : "";
  $("pairagain").hidden = !paired || LIGHTS.pairing;
  $("huepair").hidden = paired && !LIGHTS.pairing;
  const manual = LIGHTS.manual || !LIGHTS.found.length;
  $("huefound").innerHTML = manual
    ? ""
    : `<div class="choice">${LIGHTS.found
        .map(
          (address) =>
            `<button type="button" data-bridge="${esc(address)}" aria-pressed="${address === LIGHTS.chosen}">${esc(address)}</button>`,
        )
        .join("")}</div>`;
  $("bridge").hidden = !manual;
  $("huehelp").innerHTML = manual
    ? `Hue app: Settings → My Hue system → Bridge.` +
      (LIGHTS.found.length
        ? ` <button class="linkish" type="button" data-bridges>Back to the bridges found</button>`
        : "")
    : `Found on your network. <button class="linkish" type="button" data-manual>Enter an address</button>`;
  $("pairmsg").innerHTML = STATUS.pairing.active
    ? `<span class="pulse"></span>Press the button on the bridge…`
    : esc(
        STATUS.pairing.result && STATUS.pairing.result !== "paired"
          ? STATUS.pairing.result
          : "Press the bridge's link button within 60 s.",
      );
}
async function findBridges() {
  try {
    const bridges = await api("api/v1/bridges");
    LIGHTS.found = bridges.found;
    LIGHTS.chosen =
      bridges.current && bridges.found.includes(bridges.current) ? bridges.current : bridges.found[0] || "";
    if (!$("bridge").value) $("bridge").value = bridges.current || "";
  } catch {
    LIGHTS.found = [];
  }
  pairState();
}
let HYPCLEAR = false; // remove the saved token on save
function fillHyperion() {
  $("hyphost").value = S.hyperion.host;
  $("hypport").value = S.hyperion.port;
  $("hypprio").value = S.hyperion.priority;
  $("hyptoken").value = "";
  $("hyptoken").placeholder = S.hyperion.token_set ? "Saved" : "";
  $("hyptokenclear").hidden = !S.hyperion.token_set;
  $("hyptest").disabled = !S.hyperion.host;
  $("hypmsg").textContent = S.hyperion.host ? "" : "Not configured";
  HYPCLEAR = false;
}
$("lightadd").onclick = () => {
  LIGHTS.pick = !LIGHTS.pick;
  renderLights();
};
$("lightpick").onclick = (e) => {
  const button = e.target.closest("[data-addlight],[data-pickclose]");
  if (!button) return;
  LIGHTS.pick = false;
  if (button.dataset.addlight === "hue") {
    LIGHTS.hue = LIGHTS.pairing = true;
    findBridges();
  }
  if (button.dataset.addlight === "hyperion") {
    LIGHTS.hyperion = true;
    renderLights();
    $("hyphost").focus();
    return dirty();
  }
  renderLights();
};
$("hueout").onclick = (e) => {
  const button = e.target.closest("[data-bridge],[data-manual],[data-bridges]");
  if (!button) return;
  if (button.dataset.bridge) LIGHTS.chosen = button.dataset.bridge;
  if (button.dataset.manual !== undefined) LIGHTS.manual = true;
  if (button.dataset.bridges !== undefined) LIGHTS.manual = false;
  pairState();
};
$("pairagain").onclick = () => {
  LIGHTS.pairing = true;
  findBridges();
};
$("pair").onclick = async () => {
  const bridge = LIGHTS.manual || !LIGHTS.found.length ? $("bridge").value.trim() : LIGHTS.chosen;
  if (!bridge) return;
  await api("api/v1/pair", { method: "POST", body: { bridge } });
  await poll();
};
$("hueremove").onclick = async () => {
  const sure = await ask(
    "Remove the Hue Bridge?",
    "lighterr forgets the pairing. Rooms keep their lamp positions.",
    "Remove",
  );
  if (!sure) return;
  if (STATUS?.paired || S.bridge) await api("api/v1/pair", { method: "DELETE" });
  LIGHTS.hue = LIGHTS.pairing = false;
  S.bridge = "";
  await poll();
  renderLights();
};
$("hypremove").onclick = async () => {
  if (S.hyperion.host) {
    const sure = await ask("Remove Hyperion?", "", "Remove");
    if (!sure) return;
    const off = { host: "", port: S.hyperion.port, priority: S.hyperion.priority, token: "", token_clear: true };
    S = { ...S, hyperion: (await api("api/v1/settings", { method: "PUT", body: { hyperion: off } })).hyperion };
  }
  LIGHTS.hyperion = false;
  fillHyperion();
  SNAP.hyperion = null;
  renderLights();
  dirty();
};
$("hyptokenclear").onclick = (e) => {
  e.preventDefault();
  HYPCLEAR = true;
  $("hyptoken").placeholder = "removed on save";
  $("hyptokenclear").hidden = true;
  dirty();
};
$("hyptest").onclick = async () => {
  $("hyptest").disabled = true;
  try {
    await api("api/v1/hyperion/test", { method: "POST" });
    $("hypmsg").textContent = "On the LEDs for 10 s.";
  } catch (err) {
    $("hypmsg").textContent = err.message;
  } finally {
    setTimeout(() => {
      $("hyptest").disabled = false;
    }, 3000);
  }
};

// --- connect: notifications through ntfy, Discord or a webhook, and Home Assistant; each stored at once ---
const CNEVENTS = {
  health: "A health error, and when it clears",
  failed: "An analysis failed",
  processed: "An analysis finished",
};
const CNSENDS = { health: "Health errors", failed: "failed analyses", processed: "finished analyses" };
const CNTYPE = { ntfy: "ntfy", discord: "Discord", webhook: "Webhook" };
const CNURL = {
  ntfy: ["https://ntfy.sh", "Leave empty for ntfy.sh."],
  discord: ["https://discord.com/api/webhooks/…", "Discord: channel settings → Integrations → Webhooks."],
  webhook: ["https://example.com/hook", "Gets a POST with a JSON body: event, title, message, data."],
};
const CONNTYPES = {
  ntfy: ["ntfy", "Notifications to ntfy.sh or your own server"],
  discord: ["Discord", "A channel's webhook"],
  webhook: ["Webhook", "A POST with a JSON body"],
  ha: ["Home Assistant", "lighterr as a device: on/off, brightness, now playing"],
};
let CONNS = [];
let cnEdit = null;
let cnType = "ntfy";
let CPICK = false;
const sends = (events) => {
  const parts = events.map((event) => CNSENDS[event]).filter(Boolean);
  if (!parts.length) return "Nothing";
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return text[0].toUpperCase() + text.slice(1);
};
function haState() {
  const mqtt = STATUS?.mqtt;
  if (!mqtt?.enabled) return "";
  return mqtt.connected ? " · connected" : mqtt.error ? ` · not connected: ${mqtt.error}` : " · connecting…";
}
function renderConns() {
  $("connpick").hidden = !CPICK;
  $("connpick").innerHTML =
    `<div class="pickhead"><span>Add an integration</span><button class="linkish" type="button" data-cclose>Cancel</button></div>` +
    Object.entries(CONNTYPES)
      .map(
        ([kind, [name, about]]) =>
          `<button type="button" data-addconn="${kind}"${kind === "ha" && S.mqtt.host ? " disabled" : ""}><b>${name}</b>` +
          `<small>${kind === "ha" && S.mqtt.host ? "Added" : about}</small></button>`,
      )
      .join("");
  const actions = (id, test) =>
    `<td class="acts"><button class="btn small icon" type="button" data-edit="${esc(id)}" title="Edit" aria-label="Edit">${icon("sliders")}</button>` +
    (test
      ? `<button class="btn small icon" type="button" data-test="${esc(id)}" title="Send a test" aria-label="Send a test">${icon("bell")}</button>`
      : "") +
    `<button class="btn small icon" type="button" data-del="${esc(id)}" title="Delete" aria-label="Delete">${icon("x")}</button></td>`;
  const rows = CONNS.map(
    (conn) =>
      `<tr><td>${esc(conn.name)}</td><td><span class="label">${CNTYPE[conn.type]}</span></td>` +
      `<td class="muted">${esc(sends(conn.events))}</td>${actions(conn.id, true)}</tr>`,
  );
  if (S.mqtt.host)
    rows.push(
      `<tr><td>Home Assistant</td><td><span class="label">MQTT</span></td>` +
        `<td class="muted">Status, now playing, on/off and brightness<span id="hastate">${esc(haState())}</span></td>` +
        `${actions("ha", false)}</tr>`,
    );
  $("conns").innerHTML = rows.length
    ? `<table class="tbl conntbl"><thead><tr><th>Name</th><th>Type</th><th>Sends</th><th></th></tr></thead>` +
      `<tbody>${rows.join("")}</tbody></table>`
    : `<div class="empty small">None configured</div>`;
}
function closeForms() {
  $("connform").hidden = $("mqform").hidden = true;
}
function connForm(conn, type) {
  closeForms();
  cnEdit = conn || null;
  cnType = conn ? conn.type : type;
  $("cnsavelabel").textContent = conn ? "Done" : "Add";
  $("connform").hidden = false;
  $("cnmsg").textContent = "";
  $("cnname").value = conn ? conn.name : "";
  $("cnurl").value = conn ? conn.url : "";
  $("cntopic").value = conn ? conn.topic : "";
  $("cntoken").value = "";
  $("cntoken").placeholder = conn && conn.token_set ? "Saved" : "";
  $("cntokenclear").hidden = !(conn && conn.token_set);
  CNCLEAR = false;
  $("cnevents").innerHTML = Object.entries(CNEVENTS)
    .map(
      ([key, label]) =>
        `<label class="chk"><input type="checkbox" value="${key}" ` +
        `${!conn || conn.events.includes(key) ? "checked" : ""}> ${label}</label>`,
    )
    .join("");
  document.querySelectorAll(".cn-ntfy").forEach((field) => (field.hidden = cnType !== "ntfy"));
  $("cnurl").placeholder = CNURL[cnType][0];
  $("cnurlhelp").textContent = CNURL[cnType][1];
  $("cnname").focus();
}
let MQCLEAR = false; // remove the saved password with this change
function mqForm() {
  closeForms();
  $("mqform").hidden = false;
  $("mqsavelabel").textContent = S.mqtt.host ? "Done" : "Add";
  $("mqhost").value = S.mqtt.host;
  $("mqport").value = S.mqtt.port;
  $("mquser").value = S.mqtt.username;
  $("mqpass").value = "";
  $("mqtls").checked = S.mqtt.tls;
  $("mqprefix").value = S.mqtt.discovery_prefix;
  $("mqpass").placeholder = S.mqtt.password_set ? "Saved" : "";
  $("mqpassclear").hidden = !S.mqtt.password_set;
  MQCLEAR = false;
  $("mqmsg").textContent = "";
  mqState();
  $("mqhost").focus();
}
export function mqState() {
  if ($("hastate")) $("hastate").textContent = haState();
  const mqtt = STATUS?.mqtt;
  if ($("mqform").hidden || !mqtt?.enabled || $("mqmsg").dataset.busy) return;
  $("mqmsg").textContent = mqtt.connected
    ? "Connected. lighterr is in Home Assistant."
    : mqtt.error
      ? `Not connected: ${mqtt.error}`
      : "Connecting…";
}
async function saveConns(list) {
  S = await api("api/v1/settings", { method: "PUT", body: { connections: list } });
  CONNS = S.connections;
  closeForms();
  renderConns();
}
let CNCLEAR = false; // remove the saved token with this change
$("cntokenclear").onclick = (e) => {
  e.preventDefault();
  CNCLEAR = true;
  $("cntoken").placeholder = "removed on save";
  $("cntokenclear").hidden = true;
};
function connFromForm() {
  return {
    id: cnEdit ? cnEdit.id : undefined,
    type: cnType,
    name: $("cnname").value,
    url: $("cnurl").value,
    topic: $("cntopic").value,
    token: $("cntoken").value,
    token_clear: CNCLEAR,
    events: [...$("cnevents").querySelectorAll("input:checked")].map((input) => input.value),
  };
}
async function connTest(conn, button) {
  button.disabled = true;
  try {
    await api("api/v1/connections/test", { method: "POST", body: conn });
    $("cnmsg").textContent = "Sent.";
    button.title = "Sent";
  } catch (e) {
    $("cnmsg").textContent = e.message;
    button.title = `Failed: ${e.message}`;
  } finally {
    setTimeout(() => {
      button.disabled = false;
      button.title = "Send a test";
    }, 2000);
  }
}
$("connadd").onclick = () => {
  CPICK = !CPICK;
  closeForms();
  renderConns();
};
$("connadd")
  .closest(".card")
  .addEventListener("click", async (e) => {
    const button = e.target.closest("[data-addconn],[data-cclose],[data-edit],[data-test],[data-del]");
    if (!button) return;
    const d = button.dataset;
    if (d.cclose !== undefined) CPICK = false;
    if (d.addconn) {
      CPICK = false;
      renderConns();
      return d.addconn === "ha" ? mqForm() : connForm(null, d.addconn);
    }
    if (d.edit) return d.edit === "ha" ? mqForm() : connForm(CONNS.find((conn) => conn.id === d.edit));
    if (d.test)
      return connTest(
        CONNS.find((conn) => conn.id === d.test),
        button,
      );
    if (d.del === "ha") {
      if (!(await ask("Remove Home Assistant?", "", "Remove"))) return;
      const off = { ...mqttBody(), host: "", username: "", password: "", password_clear: true };
      S = await api("api/v1/settings", { method: "PUT", body: { mqtt: off } });
      closeForms();
    } else if (d.del) {
      const conn = CONNS.find((entry) => entry.id === d.del);
      if (!(await ask(`Delete ${conn.name}?`, "", "Delete"))) return;
      return saveConns(CONNS.filter((entry) => entry.id !== d.del));
    }
    renderConns();
  });
$("cncancel").onclick = closeForms;
$("cntest").onclick = () => connTest(connFromForm(), $("cntest"));
$("cnsave").onclick = async () => {
  try {
    const conn = connFromForm();
    await saveConns(cnEdit ? CONNS.map((other) => (other.id === cnEdit.id ? conn : other)) : [...CONNS, conn]);
  } catch (e) {
    $("cnmsg").textContent = e.message;
  }
};
function mqttBody() {
  return {
    host: $("mqhost").value,
    port: $("mqport").value || S.mqtt.port,
    username: $("mquser").value,
    password: $("mqpass").value,
    password_clear: MQCLEAR,
    tls: $("mqtls").checked,
    discovery_prefix: $("mqprefix").value || S.mqtt.discovery_prefix,
  };
}
$("mqpassclear").onclick = (e) => {
  e.preventDefault();
  MQCLEAR = true;
  $("mqpass").placeholder = "removed on save";
  $("mqpassclear").hidden = true;
};
$("mqcancel").onclick = closeForms;
// Home Assistant is stored at once, like the other connections, once its broker answers.
$("mqform").onsubmit = async (e) => {
  e.preventDefault();
  const mqtt = mqttBody();
  if (!mqtt.host.trim()) {
    $("mqmsg").textContent = "Enter the MQTT broker's address.";
    return;
  }
  $("mqmsg").dataset.busy = "1";
  $("mqmsg").textContent = "Checking…";
  try {
    await api("api/v1/mqtt/check", { method: "POST", body: mqtt });
    S = await api("api/v1/settings", { method: "PUT", body: { mqtt } });
    closeForms();
    renderConns();
    setTimeout(async () => {
      await poll();
      mqState();
    }, 3000);
  } catch (err) {
    $("mqmsg").textContent = err.message;
  } finally {
    delete $("mqmsg").dataset.busy;
  }
};

// --- security: the login waits for Save; the API key is shown on request ---
function showKey(shown) {
  $("apikey").value = shown ? KEY : HIDDEN_KEY;
  $("keyshow").textContent = shown ? "Hide" : "Show";
}
$("keyshow").onclick = () => showKey($("apikey").value !== KEY);
$("copykey").onclick = async () => {
  try {
    await navigator.clipboard.writeText(KEY);
    $("keymsg").textContent = "Copied";
  } catch {
    showKey(true);
    $("apikey").select();
    $("keymsg").textContent = "Press Ctrl+C to copy";
  }
};
$("newkey").onclick = async () => {
  if (!(await ask("Regenerate the API key?", "Anything using the old key stops working.", "Regenerate"))) return;
  KEY = (await api("api/v1/apikey/regenerate", { method: "POST" })).key;
  showKey(true);
  $("keymsg").textContent = "New key";
};

// --- Save: each card that changed, on its own, its message on it; a card that fails keeps its changes ---
const SAVERS = {
  async general(general) {
    S = await api("api/v1/settings", { method: "PUT", body: general });
    SAVED_THEME = general.theme;
  },
  async media(media) {
    $("jfmsg").textContent = "Checking…";
    try {
      if (media.kind === "plex") {
        if (!media.pin || !media.server) throw new Error("Sign in with Plex and choose a server first.");
        const result = await api("api/v1/plex", { method: "POST", body: { pin: media.pin, server: media.server } });
        $("jfmsg").textContent = `Connected to ${result.server} (Plex)`;
        PLEX = { state: "out", pin: null, servers: [], timer: null, until: 0 };
      } else {
        const result = await api("api/v1/jellyfin", { method: "POST", body: { url: media.url, key: media.key } });
        $("jfmsg").textContent = `Connected to ${result.server} (${SERVERNAME[result.type]})`;
        $("jfkey").value = "";
      }
      S = await api("api/v1/settings");
      renderMedia();
    } catch (err) {
      $("jfmsg").textContent = err.message;
      throw err;
    }
  },
  async hyperion(hyperion) {
    $("hypmsg").textContent = hyperion.host.trim() ? "Checking…" : "";
    try {
      let server = { product: "Hyperion", version: "" };
      if (hyperion.host.trim()) server = await api("api/v1/hyperion/check", { method: "POST", body: hyperion });
      S = await api("api/v1/settings", { method: "PUT", body: { hyperion: { ...hyperion, product: server.product } } });
      fillHyperion();
      $("hypmsg").textContent = hyperion.host.trim() ? `Connected to ${server.product} ${server.version}` : "";
    } catch (err) {
      $("hypmsg").textContent = err.message;
      throw err;
    }
  },
  async account(account) {
    try {
      if (account.password !== $("acconfirm").value) throw new Error("Passwords do not match");
      await api("api/v1/account", { method: "POST", body: { current: $("accur").value, ...account } });
      $("acmsg").textContent = "Saved";
      $("accur").value = $("acnew").value = $("acconfirm").value = "";
    } catch (err) {
      $("acmsg").textContent = err.message;
      throw err;
    }
  },
};
async function saveAll() {
  const now = formState();
  for (const card of changed()) {
    try {
      if (now[card] !== null) await SAVERS[card](now[card]);
      SNAP[card] = formState()[card];
    } catch {
      // Its message is on its card; its changes stay.
    }
  }
  dirty();
}
$("setsave").onclick = saveAll;
// Enter in a field saves, as the toolbar's Save does.
for (const form of ["jfform", "hypform", "acctform"])
  $(form).onsubmit = (e) => {
    e.preventDefault();
    saveAll();
  };
