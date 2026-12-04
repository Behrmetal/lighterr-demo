// Timing the lamps against the TV with the phone's camera (the Calibration page's Timing step).
import { $, api, esc, LINL, ms, offsetText } from "./shared.js";
import { STATUS, tab } from "./app.js";
import { loadCalibration } from "./calibration.js";

// The TV plays a clip switching between black and gray; lighterr switches the lamps the other way (white while the TV
// is black), so the TV's own light on the lamp spot can't be mistaken for the lamp. The phone's camera watches a spot
// on the TV and one lit by a lamp and times each change in brightness; the median gap is how late the lamps are.
export async function calState() {
  return api("api/v1/calibration").catch(() => null);
}
let CAL = null; // the calibration run in progress
function calStop() {
  if (CAL?.stream) CAL.stream.getTracks().forEach((track) => track.stop());
  CAL = null;
  $("calib").hidden = true;
}
$("calclose").onclick = calStop;
export async function startPhoneTiming() {
  let prepared;
  try {
    prepared = await api("api/v1/calibration/prepare", { method: "POST" });
  } catch (e) {
    alert(e.message);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("This browser can't use the camera. Open lighterr on your phone over https.");
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", frameRate: { ideal: 60 } },
      audio: false,
    });
  } catch (e) {
    alert("Can't use the camera: " + e.message);
    return;
  }
  CAL = {
    stream,
    step: "play",
    tv: null,
    lamp: null,
    samples: [],
    intro: prepared.intro,
    changes: prepared.changes,
    length: prepared.length,
  };
  $("calib").hidden = false;
  calPlayers();
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  // A steady exposure: the TV's flashes mustn't change how the lamp spot looks.
  CAL.lock = () => {
    const manual = {};
    if ((caps.exposureMode || []).includes("manual")) manual.exposureMode = "manual";
    if ((caps.whiteBalanceMode || []).includes("manual")) manual.whiteBalanceMode = "manual";
    if (Object.keys(manual).length) track.applyConstraints({ advanced: [manual] }).catch(() => {});
  };
  const video = $("calvideo");
  video.srcObject = stream;
  await video.play();
  calStep();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const sample = (now, meta) => {
    if (!CAL) return;
    if (CAL.step === "find") {
      canvas.width = 96;
      canvas.height = Math.round((96 * video.videoHeight) / video.videoWidth);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      calFind(ctx, canvas.width, canvas.height);
    }
    if (CAL.step === "rec") {
      canvas.width = 96;
      canvas.height = Math.round((96 * video.videoHeight) / video.videoWidth);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      // A spot's brightness (for the timing) and linear color.
      const spot = (center) => {
        const spotSize = Math.max(2, Math.round(0.1 * canvas.width));
        const x = Math.max(0, Math.min(canvas.width - spotSize, Math.round(center[0] * canvas.width - spotSize / 2)));
        const y = Math.max(0, Math.min(canvas.height - spotSize, Math.round(center[1] * canvas.height - spotSize / 2)));
        const data = ctx.getImageData(x, y, spotSize, spotSize).data;
        const count = data.length / 4;
        let brightness = 0;
        const linear = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
          brightness += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          linear[0] += LINL[data[i]];
          linear[1] += LINL[data[i + 1]];
          linear[2] += LINL[data[i + 2]];
        }
        return [brightness / count, linear.map((v) => v / count)];
      };
      // When the camera took the frame. (A live camera's mediaTime can stand still, so every change looked
      // simultaneous.)
      const time = (meta?.captureTime || meta?.expectedDisplayTime || now) / 1000;
      CAL.clock = meta?.captureTime ? "capture" : meta ? "frame" : "animation";
      const tvSpot = spot(CAL.tv);
      const lampSpot = spot(CAL.lamp);
      // Frame time, TV and lamp brightness, wall-clock time, TV and lamp color.
      CAL.samples.push([time, tvSpot[0], lampSpot[0], Date.now() / 1000, tvSpot[1], lampSpot[1]]);
      calProgress();
    }
    drawCalOver();
    video.requestVideoFrameCallback ? video.requestVideoFrameCallback(sample) : requestAnimationFrame((t) => sample(t));
  };
  video.requestVideoFrameCallback ? video.requestVideoFrameCallback(sample) : requestAnimationFrame((t) => sample(t));
}
// Where the camera picture sits in the overlay (letterboxed to fit): [x, y, width, height].
function vidRect() {
  const overlay = $("calover");
  const video = $("calvideo");
  const scale = Math.min(overlay.clientWidth / video.videoWidth, overlay.clientHeight / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  return [(overlay.clientWidth - w) / 2, (overlay.clientHeight - h) / 2, w, h];
}
// Finds the TV and a lamp in a camera frame. While the clip is red the lamps are blue: the TV is the red area, the
// lamp the bluest spot outside it.
function calFind(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h).data;
  const isRed = new Uint8Array(w * h);
  let redCount = 0;
  let sumX = 0;
  let sumY = 0;
  let x0 = w;
  let x1 = 0;
  let y0 = h;
  let y1 = 0;
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    if (r > 100 && r - Math.max(g, b) > 60) {
      isRed[i] = 1;
      redCount++;
      const x = i % w;
      const y = (i / w) | 0;
      sumX += x;
      sumY += y;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  let tv = null;
  let lamp = null;
  if (redCount > 0.01 * w * h) {
    // The TV: the red pixel nearest the red area's middle.
    const cx = sumX / redCount;
    const cy = sumY / redCount;
    let best = 1e9;
    for (let i = 0; i < w * h; i++)
      if (isRed[i]) {
        const dist2 = ((i % w) - cx) ** 2 + (((i / w) | 0) - cy) ** 2;
        if (dist2 < best) {
          best = dist2;
          tv = [((i % w) + 0.5) / w, (((i / w) | 0) + 0.5) / h];
        }
      }
  }
  // Blueness outside the TV and a margin around it, summed (a summed-area table) for 5x5 averages.
  const blueSum = new Float64Array((w + 1) * (h + 1));
  const marginX = tv ? 0.05 * w : 0;
  const marginY = tv ? 0.05 * h : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const inTv = tv && x >= x0 - marginX && x <= x1 + marginX && y >= y0 - marginY && y <= y1 + marginY;
      const blueness = !inTv && b > 35 ? Math.max(0, b - Math.max(r, g)) : 0;
      blueSum[(y + 1) * (w + 1) + x + 1] =
        blueness + blueSum[y * (w + 1) + x + 1] + blueSum[(y + 1) * (w + 1) + x] - blueSum[y * (w + 1) + x];
    }
  let bestBlue = 15;
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const blueness =
        (blueSum[(y + 3) * (w + 1) + x + 3] -
          blueSum[(y - 2) * (w + 1) + x + 3] -
          blueSum[(y + 3) * (w + 1) + x - 2] +
          blueSum[(y - 2) * (w + 1) + x - 2]) /
        25;
      if (blueness > bestBlue) {
        bestBlue = blueness;
        lamp = [x, y];
      }
    }
  // The lamp: the blue blob's middle, not its bluest pixel.
  if (lamp) {
    const blueAt = (x, y) =>
      blueSum[(y + 1) * (w + 1) + x + 1] -
      blueSum[y * (w + 1) + x + 1] -
      blueSum[(y + 1) * (w + 1) + x] +
      blueSum[y * (w + 1) + x];
    let weightSum = 0;
    let weightedX = 0;
    let weightedY = 0;
    let radius = Math.round(0.12 * w);
    for (let y = Math.max(0, lamp[1] - radius); y < Math.min(h, lamp[1] + radius + 1); y++)
      for (let x = Math.max(0, lamp[0] - radius); x < Math.min(w, lamp[0] + radius + 1); x++) {
        const blueness = blueAt(x, y);
        if (blueness > 0.5 * bestBlue) {
          weightSum += blueness;
          weightedX += blueness * x;
          weightedY += blueness * y;
        }
      }
    lamp = [(weightedX / weightSum + 0.5) / w, (weightedY / weightSum + 0.5) / h];
  }
  CAL.cand = { tv, lamp };
  const lastFinds = (CAL.hist = [...(CAL.hist || []).slice(-19), CAL.cand]);
  const near = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
  // Found once both stay put for 20 frames (about two thirds of a second).
  if (lastFinds.length >= 20 && lastFinds.every((found) => near(found.tv, tv) && near(found.lamp, lamp)))
    calFound(tv, lamp);
}
function calFound(tv, lamp) {
  CAL.tv = tv;
  CAL.lamp = lamp;
  CAL.lock();
  CAL.step = "rec";
  CAL.samples = [];
  calStep();
  const position = CAL.clip0 != null ? Date.now() / 1000 - CAL.clip0 : 0;
  // Skip the rest of the red part.
  if (CAL.device && position < CAL.intro - 2)
    api("api/v1/calibration/seek", { method: "POST", body: { device: CAL.device } }).catch(() => {});
}
// The TV and then the lamp can also be tapped by hand.
$("calover").onclick = (e) => {
  if (!CAL || CAL.step !== "find") return;
  const rect = $("calover").getBoundingClientRect();
  const [ox, oy, w, h] = vidRect();
  const point = [(e.clientX - rect.left - ox) / w, (e.clientY - rect.top - oy) / h];
  if (point[0] < 0 || point[0] > 1 || point[1] < 0 || point[1] > 1) return;
  if (!CAL.tapTv) {
    CAL.tapTv = point;
    $("calmsg").textContent = "Now tap the lamp or the wall it lights.";
  } else calFound(CAL.tapTv, point);
};
// The players lighterr can start the clip on, the one it followed last first.
async function calPlayers() {
  const result = await api("api/v1/calibration/players").catch(() => ({ players: [] }));
  const lastDevice = STATUS?.player?.device_id;
  const found = result.players.sort((a, b) => (b.id === lastDevice) - (a.id === lastDevice));
  $("calplayer").innerHTML = found
    .map((player) => `<option value="${esc(player.id)}">${esc(player.name)}</option>`)
    .join("");
  $("calplayer").hidden = $("calgo").hidden = !found.length;
  $("calrecheck").hidden = !!found.length;
  if (!found.length)
    $("calmsg").textContent =
      "No player app is open on the TV. Open Jellyfin, Emby or Plex there, then tap Check again.";
}
$("calrecheck").onclick = () => calPlayers();
const calRec = (device) => {
  Object.assign(CAL, {
    step: "find",
    device,
    samples: [],
    t0: Date.now(),
    clip0: null,
    hist: [],
    cand: null,
    tapTv: null,
    tv: null,
    lamp: null,
    result: null,
  });
  calStep();
};
$("calself").onclick = () => {
  calRec(null);
  $("calmsg").textContent = 'Play "lighterr calibration" on the TV and point the phone at the TV and a lamp.';
};
$("calgo").onclick = async () => {
  if (CAL?.step !== "play" || CAL.starting) return;
  // One start per press.
  CAL.starting = true;
  $("calgo").disabled = true;
  try {
    const device = $("calplayer").value;
    await api("api/v1/calibration/play", { method: "POST", body: { device } });
    calRec(device);
  } catch (e) {
    $("calmsg").textContent = e.message;
  } finally {
    // The dialog may have been closed while the request was out.
    if (CAL) CAL.starting = false;
    $("calgo").disabled = false;
  }
};
function calStep() {
  const text = {
    play: ["1 of 2", "Start the clip on the TV."],
    find: [
      "2 of 2",
      "Point the phone at the TV and a lamp, or tap the TV, then the lamp. The TV turns red and the lamps blue; the test starts once both are found.",
    ],
    rec: ["2 of 2", "Recording. Hold the phone still."],
    done: ["", ""],
  }[CAL.step];
  $("calstep").textContent = text[0];
  $("calmsg").textContent = text[1];
  $("calapply").hidden = $("calagain").hidden = CAL.step !== "done";
  $("calplay").hidden = CAL.step !== "play";
}
// After a run: both spots' brightness over time and lines joining the matched changes.
function drawCalTrace() {
  const trace = CAL?.trace;
  if (!trace || !trace.S.length) return;
  const canvas = $("calover");
  canvas.width = canvas.clientWidth;
  canvas.height = canvas.clientHeight;
  const ctx = canvas.getContext("2d");
  const t0 = trace.S[0][0];
  const t1 = trace.S[trace.S.length - 1][0];
  const xAt = (t) => 12 + ((t - t0) / (t1 - t0)) * (canvas.width - 24);
  const band = Math.min(140, canvas.height / 3);
  const y0 = canvas.height - band * 2 - 30;
  ctx.fillStyle = "rgba(0,0,0,.72)";
  ctx.fillRect(0, y0 - 16, canvas.width, band * 2 + 46);
  [
    [1, "#5d9cec", "TV"],
    [2, "#f5a524", "Lamp"],
  ].forEach(([column, color, name], row) => {
    const values = trace.S.map((sample) => sample[column]);
    const lo = Math.min(...values);
    const hi = Math.max(...values) || 1;
    const top = y0 + row * (band + 14);
    ctx.beginPath();
    trace.S.forEach((sample, i) => {
      const y = top + band - ((sample[column] - lo) / (hi - lo || 1)) * band;
      i ? ctx.lineTo(xAt(sample[0]), y) : ctx.moveTo(xAt(sample[0]), y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = "600 12px Inter, system-ui";
    ctx.fillText(name, 14, top + 12);
  });
  ctx.strokeStyle = "rgba(255,255,255,.75)";
  ctx.lineWidth = 1;
  trace.pairs.forEach(([tvTime, lampTime]) => {
    ctx.beginPath();
    ctx.moveTo(xAt(tvTime), y0);
    ctx.lineTo(xAt(lampTime), y0 + band * 2 + 14);
    ctx.stroke();
  });
}
function drawCalOver() {
  const canvas = $("calover");
  const video = $("calvideo");
  if (!CAL || !video.videoWidth) return;
  if (CAL.step === "done") return drawCalTrace();
  canvas.width = canvas.clientWidth;
  canvas.height = canvas.clientHeight;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineWidth = 3;
  const [ox, oy, vw, vh] = vidRect();
  const found = CAL.step === "rec";
  const tv = found ? CAL.tv : CAL.tapTv || CAL.cand?.tv;
  const lamp = found ? CAL.lamp : CAL.cand?.lamp;
  for (const [spot, color, label] of [
    [tv, "#5d9cec", "TV"],
    [lamp, "#f5a524", "Lamp"],
  ]) {
    if (!spot) continue;
    const side = 0.1 * vw;
    const x = ox + spot[0] * vw - side / 2;
    const y = oy + spot[1] * vh - side / 2;
    ctx.setLineDash(found ? [] : [6, 5]);
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, side, side);
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = "600 14px Inter, system-ui";
    ctx.fillText(label, x, y - 6);
  }
}
// When a [time, brightness] series crosses the middle of its range (10th to 95th percentile), up (+1) or down (-1),
// interpolated between frames.
function changes(series) {
  const values = series.map((sample) => sample[1]).sort((a, b) => a - b);
  const lo = values[Math.floor(values.length * 0.1)];
  const hi = values[Math.floor(values.length * 0.95)];
  if (series.length < 2 || hi - lo < 10) return [];
  const mid = (lo + hi) / 2;
  const crossings = [];
  let side = series[0][1] > mid ? 1 : -1;
  for (let i = 1; i < series.length; i++) {
    const [t0, a] = series[i - 1];
    const [t1, b] = series[i];
    if (side < 0 && a <= mid && b >= mid) {
      crossings.push([t0 + ((mid - a) / (b - a)) * (t1 - t0), 1]);
      side = 1;
    } else if (side > 0 && a >= mid && b <= mid) {
      crossings.push([t0 + ((a - mid) / (a - b)) * (t1 - t0), -1]);
      side = -1;
    }
  }
  return crossings;
}
// When the clip started on the TV, from the position lighterr reports (a seek or restart moves it).
function calClip() {
  const player = STATUS?.player;
  if (
    player &&
    (player.mode === "following" || player.mode === "paused") &&
    (player.name || "").toLowerCase().includes("lighterr calibration") &&
    player.position != null
  ) {
    const clipStart = STATUS.at - player.position;
    // Small changes are smoothed; after a jump of over 0.5 s (a restart) the older samples fall outside the window.
    CAL.clip0 =
      CAL.clip0 == null || Math.abs(clipStart - CAL.clip0) > 0.5 ? clipStart : 0.8 * CAL.clip0 + 0.2 * clipStart;
  }
  return CAL.clip0;
}
// Between frames: the clip never starting, or the red part ending before the phone found both.
function calWatch() {
  if (!CAL || (CAL.step !== "find" && CAL.step !== "rec")) return;
  const clipStart = calClip();
  const now = Date.now() / 1000;
  if (clipStart == null && Date.now() - CAL.t0 > 40000) {
    CAL.step = "play";
    calPlayers();
    calStep();
    $("calmsg").textContent = "The clip didn't start on the TV.";
  } else if (CAL.step === "find" && clipStart != null && now - clipStart > CAL.intro - 0.3) {
    CAL.step = "play";
    calPlayers();
    calStep();
    $("calmsg").textContent = "Couldn't find the TV and a lamp. Get both in view, or tap them while the TV is red.";
  }
}
setInterval(calWatch, 500);
// How late the lamps are, from the clip's black and gray part (starting at `testStart`): sets CAL.result and returns
// the message, or why it can't tell.
function calTiming(testStart) {
  // The test part has 3 s of black at each end; samples from 1.5 s in to 1 s before the end keep every change.
  const inWindow = CAL.samples.filter(
    (sample) => sample[3] >= testStart + 1.5 && sample[3] <= testStart + CAL.length - 1,
  );
  // Frame times that hardly move: use the wall clock instead.
  const stuck =
    inWindow.length > 10 &&
    inWindow[inWindow.length - 1][0] - inWindow[0][0] < 0.5 * (inWindow[inWindow.length - 1][3] - inWindow[0][3]);
  const samples = stuck ? inWindow.map((sample) => [sample[3], sample[1], sample[2], sample[3]]) : inWindow;
  const tv = changes(samples.map((sample) => [sample[0], sample[1]]));
  const lamp = changes(samples.map((sample) => [sample[0], sample[2]]));
  // The lamps run inverted (white while the TV is dark): each TV change is answered by a lamp change the other way,
  // from 0.3 s before to 1.2 s after it.
  const pairs = tv
    .map(([t, direction]) => {
      const answer = lamp
        .filter(([time, lampDirection]) => lampDirection === -direction && time > t - 0.3 && time < t + 1.2)
        .sort((a, b) => a[0] - b[0])[0];
      return answer == null ? null : [t, answer[0]];
    })
    .filter(Boolean);
  const delays = pairs.map(([tvTime, lampTime]) => lampTime - tvTime);
  const sorted = [...delays].sort((a, b) => a - b);
  CAL.trace = { S: samples, tv, lamp, pairs };
  CAL.device = STATUS?.player?.device_id || CAL.device;
  CAL.deviceName = STATUS?.player?.device;
  api("api/v1/calibration/result", {
    method: "POST",
    body: { device: `${CAL.deviceName || ""} (${CAL.clock} clock)`, gaps: delays },
  }).catch(() => {});
  if (sorted.length < 4) {
    CAL.result = null;
    return `Only ${sorted.length} changes matched. Point at a spot the lamp lights.`;
  }
  const median = sorted[Math.floor(sorted.length / 2)];
  const spread = sorted[Math.floor(sorted.length * 0.8)] - sorted[Math.floor(sorted.length * 0.2)];
  CAL.result = median;
  return (
    `Lamps ${ms(median)} ${median > 0 ? "late" : "early"} ` +
    `on ${CAL.deviceName || "this player"} (±${ms(spread / 2)}).`
  );
}
function calProgress() {
  if (CAL.step !== "rec") return;
  const now = Date.now() / 1000;
  if (calClip() == null) {
    $("calmsg").textContent = "Waiting for the clip to start…";
    return;
  }
  const testStart = CAL.clip0 + CAL.intro;
  if (now < testStart) {
    $("calmsg").textContent = "Found the TV and the lamp.";
    return;
  }
  if (now < testStart + CAL.length - 1) {
    const recent = CAL.samples.filter((sample) => sample[3] >= testStart + 1.5);
    const tv = changes(recent.map((sample) => [sample[3], sample[1]]));
    const lamp = changes(recent.map((sample) => [sample[3], sample[2]]));
    $("calmsg").textContent =
      `Recording: ${Math.min(tv.length, CAL.changes.length)} of ${CAL.changes.length} changes ` +
      `on the TV, ${Math.min(lamp.length, CAL.changes.length)} on the lamp.`;
    return;
  }
  const message = calTiming(testStart);
  CAL.step = "done";
  calStep();
  drawCalTrace();
  $("calmsg").textContent =
    message +
    (CAL.result != null && !CAL.device ? " Can't apply it: lighterr didn't see which player played the clip." : "");
  $("calapply").hidden = !(CAL.result != null && CAL.device);
}
$("calagain").onclick = () => {
  if (!CAL) return;
  CAL.step = "play";
  calPlayers();
  calStep();
};
$("calapply").onclick = async () => {
  const settings = await api("api/v1/settings");
  const lines = [];
  if (CAL.result != null && CAL.device) {
    const current = settings.player_offsets[CAL.device] || 0;
    await api("api/v1/players/offset", {
      method: "POST",
      body: { id: CAL.device, seconds: current + CAL.result, measured: true },
    });
    lines.push(`${CAL.deviceName}: ${offsetText(current + CAL.result)}.`);
  }
  $("calmsg").textContent = `${lines.join(" ")} Run it again to check it reads close to 0.`;
  $("calapply").hidden = true;
  if (tab === "calibration") loadCalibration();
};
