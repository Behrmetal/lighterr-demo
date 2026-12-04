// The System page: health, tasks, backups, about and the log.
import { $, ago, api, bytes, esc, icon } from "./shared.js";
import { STATUS } from "./app.js";

const inTime = (ts) => {
  const wait = ts - Date.now() / 1000;
  if (wait <= 0) return "Now";
  if (wait < 60) return `in ${Math.round(wait)} s`;
  if (wait < 3600) return `in ${Math.round(wait / 60)} min`;
  if (wait < 86400) return `in ${Math.round(wait / 3600)} h`;
  const days = Math.round(wait / 86400);
  return `in ${days} ${days === 1 ? "day" : "days"}`;
};
const every = (seconds) =>
  seconds < 60
    ? `${seconds} s`
    : seconds < 3600
      ? `${seconds / 60} min`
      : seconds < 86400 || seconds % 86400
        ? `${seconds / 3600} h`
        : `${seconds / 86400} ${seconds === 86400 ? "day" : "days"}`;
const dur = (seconds) =>
  seconds < 3600
    ? `${Math.floor(seconds / 60)} min`
    : seconds < 86400
      ? `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`
      : `${Math.floor(seconds / 86400)} d ${Math.floor((seconds % 86400) / 3600)} h`;
export function renderHealth(list) {
  const count = list.length;
  const hasError = list.some((check) => check.level === "error");
  $("healthbadge").hidden = !count;
  $("healthbadge").textContent = count;
  $("healthbadge").classList.toggle("bad", hasError);
  const pageNames = { options: "Settings", settings: "Settings", rooms: "Rooms", library: "Library" };
  $("health").innerHTML = count
    ? list
        .map(
          (check) =>
            `<div class="hc"><span class="label ${check.level === "error" ? "failed" : "queued"}">` +
            `${check.level === "error" ? "Error" : "Warning"}</span><span>${esc(check.message)}</span>` +
            `<a class="cardlink" href="#${check.page}">${pageNames[check.page] || ""}</a></div>`,
        )
        .join("")
    : `<div class="hc"><span class="label done">OK</span><span>No issues</span></div>`;
}
// The backups: each with its kind and size, to restore, download or delete; and the automatic schedule.
function renderBackups(list, settings) {
  const kindNames = { manual: "Manual", scheduled: "Scheduled", "pre-restore": "Pre-restore" };
  $("backups").innerHTML = list.length
    ? `<table class="tbl"><thead><tr><th>Date</th><th class="num">Type</th><th class="num">Size</th>` +
      `<th class="act2"></th></tr></thead><tbody>` +
      list
        .map(
          (backup) =>
            `<tr><td class="nowrap">` +
            new Date(backup.created * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) +
            `</td><td class="num">${kindNames[backup.kind] || backup.kind}</td>` +
            `<td class="num">${bytes(backup.size)}</td><td class="act2">
      <button class="btn small" data-restore="${backup.name}">${icon("undo")}<span>Restore</span></button>` +
            `<a class="btn small" href="api/v1/system/backups/${backup.name}" download>` +
            `${icon("down")}<span>Download</span></a>
      <button class="btn small icon" data-del="${backup.name}" title="Delete" aria-label="Delete">` +
            `${icon("x")}</button>` +
            `</td></tr>`,
        )
        .join("") +
      `</tbody></table>`
    : `<div class="empty small">No backups yet. The first scheduled one is made a minute after lighterr starts.</div>`;
  $("backups")
    .querySelectorAll("[data-restore]")
    .forEach((button) => (button.onclick = () => restoreBackup(button.dataset.restore)));
  $("backups")
    .querySelectorAll("[data-del]")
    .forEach(
      (button) =>
        (button.onclick = async () => {
          if (!confirm("Delete this backup?")) return;
          await api(`api/v1/system/backups/${button.dataset.del}`, { method: "DELETE" });
          loadSystem();
        }),
    );
  $("bkdays").value = settings.backup_interval_days;
  $("bkkeep").value = settings.backup_keep;
}
// The recurring tasks, each with its last and next run and a button to run it now.
function renderTasks(list) {
  $("tasks").innerHTML =
    `<table class="tbl"><thead><tr><th>Task</th><th class="num">Interval</th><th class="stat">Last run</th>` +
    `<th class="stat">Next run</th><th class="act"></th></tr></thead><tbody>` +
    list
      .map(
        (task) =>
          `<tr><td>${esc(task.name)}${task.running ? ' <span class="label processing">Running</span>' : ""}</td>` +
          `<td class="num">${every(task.interval_s)}</td><td class="stat muted">${ago(task.last_run)}</td>` +
          `<td class="stat muted">${task.next_run ? inTime(task.next_run) : "On demand"}</td>
      <td class="act"><button class="btn small icon" data-run="${task.id}" title="Run now" aria-label="Run now">` +
          `${icon("play")}</button></td></tr>`,
      )
      .join("") +
    `</tbody></table>`;
  $("tasks")
    .querySelectorAll("[data-run]")
    .forEach(
      (button) =>
        (button.onclick = async () => {
          button.disabled = true;
          await api(`api/v1/system/tasks/${button.dataset.run}/run`, { method: "POST" });
          setTimeout(() => loadSystem(), 1500);
        }),
    );
}
// About: the version, where it runs, what it talks to.
function renderAbout(status) {
  const rows = [
    ["Version", status.version],
    ["Uptime", dur(status.uptime_s)],
    ["Started", new Date(status.start_time * 1000).toLocaleString()],
    ["Python", status.python],
    ["Runtime", status.is_docker ? "Docker" : status.os],
    ["Config folder", status.config_dir],
    ["Analysis data", `${bytes(status.tracks.bytes)} (${status.tracks.count.toLocaleString("en-US")} files)`],
    [STATUS?.server_name || "Media server", status.jellyfin_url || "Not configured"],
    ["Hue Bridge", status.bridge || "Not paired"],
  ];
  $("about").innerHTML =
    `<div class="rows">${rows.map(([label, value]) => `<span>${label}</span><b>${esc(value)}</b>`).join("")}</div>`;
}
// The log's last lines, errors and warnings marked, scrolled to the end.
function renderLog(logs) {
  $("loglevel").value = logs.level;
  $("logs").innerHTML =
    logs.lines
      .map(
        (line) =>
          `<span class="${/ ERROR /.test(line) ? "bad" : / WARNING /.test(line) ? "warn" : ""}">${esc(line)}</span>`,
      )
      .join("\n") || "No log lines yet.";
  $("logs").scrollTop = $("logs").scrollHeight;
}
let sysBusy = false;
export async function loadSystem(fresh = false) {
  if (sysBusy) return;
  sysBusy = true;
  try {
    const [health, tasks, status, logs, backups, settings] = await Promise.all([
      api(`api/v1/health${fresh ? "?fresh=true" : ""}`),
      api("api/v1/system/tasks"),
      api("api/v1/system/status"),
      api("api/v1/system/logs?lines=300"),
      api("api/v1/system/backups"),
      api("api/v1/settings"),
    ]);
    renderHealth(health.checks);
    renderBackups(backups.backups, settings);
    renderTasks(tasks.tasks);
    renderAbout(status);
    renderLog(logs);
    $("sysinfo").textContent = `lighterr ${status.version} · up ${dur(status.uptime_s)}`;
  } finally {
    sysBusy = false;
  }
}
$("sysrefresh").onclick = () => loadSystem(true);
async function restoreBackup(name, file) {
  if (!confirm("Replace the settings and library database with this backup? The current state is backed up first."))
    return;
  const response = file
    ? await fetch("api/v1/system/restore", {
        method: "POST",
        headers: { "Content-Type": "application/zip" },
        body: file,
      })
    : await fetch(`api/v1/system/backups/${name}/restore`, { method: "POST" });
  if (!response.ok) {
    alert((await response.json().catch(() => ({}))).detail || response.statusText);
    return;
  }
  alert("Restored. If the backup holds another login, log in again.");
  location.reload();
}
$("bknow").onclick = async () => {
  $("bknow").disabled = true;
  try {
    await api("api/v1/system/backups", { method: "POST" });
    await loadSystem();
  } finally {
    $("bknow").disabled = false;
  }
};
$("bkfile").onchange = () => {
  const file = $("bkfile").files[0];
  $("bkfile").value = "";
  if (file) restoreBackup(null, file);
};
["bkdays", "bkkeep"].forEach(
  (id) =>
    ($(id).onchange = () =>
      api("api/v1/settings", {
        method: "PUT",
        body: { [id === "bkdays" ? "backup_interval_days" : "backup_keep"]: +$(id).value },
      }).then(loadSystem)),
);
$("loglevel").onchange = () => api("api/v1/settings", { method: "PUT", body: { log_level: $("loglevel").value } });
