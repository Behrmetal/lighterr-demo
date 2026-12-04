// Login: creating the first login, as a window over the page, and logging in. Everything else is set up in Settings
// and Rooms; what is missing shows under Health.
import { $, api, onUnauthorized } from "./shared.js";
import { poll, show, tab } from "./app.js";

// A theme's colors are in style.css; one it doesn't have shows as Slate.
export function applyTheme(theme) {
  const chosen = /^[a-z-]+$/.test(theme || "") ? theme : "slate";
  try {
    localStorage.setItem("lighterr-theme", chosen);
  } catch {}
  document.documentElement.dataset.theme = chosen;
}
// `over` shows it as a window over the page instead of a page of its own. Returns the form in `body`.
function gate(body, over = false) {
  $("gate").hidden = false;
  $("gate").classList.toggle("over", over);
  $("gatebody").innerHTML = body;
  const form = $("gatebody").querySelector("form");
  form.querySelector("input").focus();
  return form;
}
function onSubmit(form, run) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const message = form.querySelector(".gmsg");
    message.textContent = "";
    form.querySelector("button").disabled = true;
    try {
      await run(message);
    } catch (err) {
      message.textContent = err.message;
    } finally {
      form.querySelector("button").disabled = false;
    }
  };
}
const gfield = (id, label, type, attrs = "") =>
  `<label class="gl" for="${id}">${label}</label><input id="${id}" type="${type}" ${attrs}>`;
export async function start() {
  const auth = await api("api/v1/auth/state");
  applyTheme(auth.theme);
  if (!auth.configured) return gateAccount();
  if (!auth.logged_in) return gateLogin();
  $("whoname").textContent = auth.user;
  $("profile").classList.toggle("local", auth.via === "local");
  await poll();
  $("gate").hidden = true;
  show(tab);
}
function gateAccount() {
  onSubmit(
    gate(
      `<h2>Create a login</h2><p class="help lead">lighterr needs a login before anything else.</p><form>${gfield("guser", "Username", "text", 'autocomplete="username"')}
    ${gfield("gpass", "Password (8+ characters)", "password", 'autocomplete="new-password"')}
    ${gfield("gpass2", "Confirm password", "password", 'autocomplete="new-password"')}` +
        `<div class="gmsg"></div><button class="btn primary">Continue</button></form>`,
      true,
    ),
    async () => {
      if ($("gpass").value !== $("gpass2").value) throw new Error("Passwords do not match");
      await api("api/v1/auth/setup", { method: "POST", body: { user: $("guser").value, password: $("gpass").value } });
      start();
    },
  );
}
export function gateLogin() {
  onSubmit(
    gate(
      `<h2>Log in</h2><form>${gfield("guser", "Username", "text", 'autocomplete="username"')}
    ${gfield("gpass", "Password", "password", 'autocomplete="current-password"')}` +
        `<div class="gmsg"></div><button class="btn primary">Log in</button></form>`,
    ),
    async () => {
      await api("api/v1/auth/login", { method: "POST", body: { user: $("guser").value, password: $("gpass").value } });
      start();
    },
  );
}
onUnauthorized(() => {
  if ($("gate").hidden) gateLogin();
});
