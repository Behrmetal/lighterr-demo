// Demo copy: answers the page's API calls from data saved from a running lighterr. Nothing is connected. Analysis is
// simulated: queue titles, pause, cancel or analyze one now, and the pages follow. A reload starts over.
(() => {
  const DATA = window.DEMO_DATA;
  const realFetch = window.fetch.bind(window);
  const LIB = DATA.api["api/v1/library"];
  const BY_ID = new Map(LIB.items.map((item) => [item.id, item]));
  const COMPLETED = DATA.api["api/v1/completed"];
  const SECONDS_PER_TITLE = 24; // a simulated analysis, fast enough to watch
  const SIM = { paused: false, current: null, queue: [], speed: [], batch: 0, cancelled: new Set() };

  // A few titles start out not analyzed, so there is something to start.
  for (const id of DATA.fresh) {
    const item = BY_ID.get(id);
    if (item) Object.assign(item, { status: "new", progress: null, processed_at: null });
  }

  const about = (item) => ({
    type: item.type,
    series: item.series,
    season: item.season,
    episode: item.episode,
    title: item.title,
    year: item.year,
    runtime: item.runtime,
    art: item.series_id || item.id,
  });
  const leftOf = (item) => SECONDS_PER_TITLE * (1 - (item.progress || 0));
  const enqueue = (item) => {
    if (!item || ["queued", "processing"].includes(item.status)) return false;
    Object.assign(item, { status: "queued", progress: 0, error: null });
    SIM.queue.push(item);
    return true;
  };
  const unqueue = (item) => {
    SIM.queue = SIM.queue.filter((entry) => entry !== item);
    if (SIM.current === item) SIM.current = null;
    Object.assign(item, { status: item.processed_at ? "done" : "new", progress: null });
  };

  function queueState() {
    const now = SIM.current || (SIM.paused ? SIM.queue[0] : null);
    let ready = SIM.current ? leftOf(SIM.current) : 0;
    const items = SIM.queue.map((item) => {
      ready += leftOf(item);
      return { id: item.id, name: item.name, ready_in: ready, analyze: true, done: 0, auto: false, ...about(item) };
    });
    return {
      done: SIM.batch,
      remaining: SIM.queue.length + (SIM.current ? 1 : 0),
      current: SIM.current?.id || null,
      current_left: SIM.current ? leftOf(SIM.current) : null,
      left: ready,
      items,
      now: now
        ? {
            id: now.id,
            name: now.name,
            progress: now.progress || 0,
            left: leftOf(now),
            step: "analysis",
            speed: now === SIM.current ? SIM.speed.slice() : [],
            ...about(now),
          }
        : null,
      waiting: null,
      paused: SIM.paused,
    };
  }

  // One second of simulated work.
  setInterval(() => {
    if (SIM.paused) return;
    if (!SIM.current && SIM.queue.length) {
      SIM.current = SIM.queue.shift();
      SIM.current.status = "processing";
      SIM.speed = [];
    }
    const item = SIM.current;
    if (!item) {
      if (SIM.batch && !SIM.queue.length) SIM.batch = 0;
      return;
    }
    const rate = (item.runtime / SECONDS_PER_TITLE) * (0.9 + Math.random() * 0.2);
    SIM.speed.push(rate);
    item.progress = Math.min(1, (item.progress || 0) + 1 / SECONDS_PER_TITLE);
    if (item.progress >= 1) {
      const at = Date.now() / 1000;
      Object.assign(item, { status: "done", progress: 1, processed_at: at });
      COMPLETED.unshift({ id: item.id, name: item.name, at, elapsed: SECONDS_PER_TITLE, ...about(item) });
      SIM.current = null;
      SIM.batch += 1;
    }
  }, 1000);

  const reply = (body, status = 200) =>
    new Promise((resolve) =>
      setTimeout(
        () => resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })),
        40,
      ),
    );

  function get(path, url) {
    if (path === "api/v1/strips") {
      const ids = (url.searchParams.get("ids") || "").split(",");
      return reply(
        Object.fromEntries(
          ids.map((id) => {
            const item = BY_ID.get(id);
            const known = item && (item.status === "done" || item === SIM.current);
            return [id, known ? DATA.strips[id] || null : null];
          }),
        ),
      );
    }
    if (path === "api/v1/library") {
      const counts = {};
      for (const item of LIB.items) counts[item.status] = (counts[item.status] || 0) + 1;
      const queue = queueState();
      if (SIM.current) SIM.current.left = queue.current_left;
      return reply({ ...LIB, counts, queue });
    }
    if (path === "api/v1/queue") return reply(queueState());
    if (path === "api/v1/completed") return reply(COMPLETED);
    if (path === "api/v1/status") {
      const status = structuredClone(DATA.api["api/v1/status"]);
      const queue = queueState();
      status.queue = queue.remaining;
      if (status.last_played && !status.last_played.at) status.last_played.at = Date.now() / 1000 - 7900;
      Object.assign(status.processor, { current: queue.current, waiting: null });
      return reply(status);
    }
    const full = path + url.search;
    if (full in DATA.api) return reply(DATA.api[full]);
    if (path in DATA.api) return reply(DATA.api[path]);
    const near = Object.keys(DATA.api).find((key) => key.startsWith(path + "?"));
    if (near) return reply(DATA.api[near]);
    return reply({ detail: "Not available in this demo" }, 404);
  }

  function post(path, body) {
    let match;
    if ((match = path.match(/^api\/v1\/library\/([^/]+)\/process$/))) {
      enqueue(BY_ID.get(match[1]));
      return reply({ ok: true });
    }
    if ((match = path.match(/^api\/v1\/library\/([^/]+)\/unqueue$/))) {
      const item = BY_ID.get(match[1]);
      if (item) unqueue(item);
      return reply({ ok: true });
    }
    if (path === "api/v1/library/process") {
      const wanted = body.ids
        ? body.ids.map((id) => BY_ID.get(id))
        : LIB.items
            .filter((item) => ["new", "failed"].includes(item.status))
            .sort((a, b) => (a.series || a.name).localeCompare(b.series || b.name) || (a.episode || 0) - (b.episode || 0));
      return reply({ queued: wanted.filter(enqueue).length });
    }
    if (path === "api/v1/library/delete") {
      const wanted = body.ids ? body.ids.map((id) => BY_ID.get(id)) : LIB.items;
      for (const item of wanted.filter(Boolean)) {
        unqueue(item);
        Object.assign(item, { status: "new", progress: null, processed_at: null });
      }
      return reply({ deleted: wanted.length });
    }
    if (path === "api/v1/library/sync" || path === "api/v1/library/reprocess-outdated") return reply({ queued: 0 });
    if (path === "api/v1/queue/pause") {
      SIM.paused = !!body.paused;
      return reply({ paused: SIM.paused });
    }
    if (path === "api/v1/queue/cancel") {
      const item = SIM.current || (SIM.paused ? SIM.queue[0] : null);
      if (item) unqueue(item);
      return reply({ ok: true });
    }
    if ((match = path.match(/^api\/v1\/queue\/([^/]+)\/now$/))) {
      const item = BY_ID.get(match[1]);
      if (item && item !== SIM.current) {
        SIM.queue = SIM.queue.filter((entry) => entry !== item);
        if (SIM.current) {
          SIM.current.status = "queued";
          SIM.queue.unshift(SIM.current);
        }
        enqueue(item) || (item.status = "queued");
        SIM.queue = [item, ...SIM.queue.filter((entry) => entry !== item)];
        SIM.current = null;
      }
      return reply({ ok: true });
    }
    if (path === "api/v1/queue/order") {
      const order = (body.ids || []).map((id) => BY_ID.get(id)).filter((item) => SIM.queue.includes(item));
      SIM.queue = [...order, ...SIM.queue.filter((item) => !order.includes(item))];
      return reply({ ok: true });
    }
    if (path === "api/v1/settings") {
      Object.assign(DATA.api["api/v1/settings"], body);
      return reply(DATA.api["api/v1/settings"]);
    }
    return reply({ ok: true, demo: true });
  }

  window.fetch = (input, options = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    const at = url.pathname.indexOf("/api/v1/");
    if (at < 0) return realFetch(input, options);
    const path = url.pathname.slice(at + 1);
    const method = (options.method || "GET").toUpperCase();
    if (method === "GET") return get(path, url);
    let body = {};
    try {
      body = options.body ? JSON.parse(options.body) : {};
    } catch {}
    return post(path, body);
  };
})();
