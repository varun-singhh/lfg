/* Memory & Power: the Mac-side panel as a first-class page. Desktop only for live data;
   browser shows a clear explanation and the command to get it. */
(function () {
  "use strict";
  if (typeof PAGES === "undefined") return;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (view, params = {}) => window.api(view, params);
  const save = (what, body) => window.save(what, body);
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : console.log(t));
  const desktop = () => !!window.__LFG_DESKTOP__;
  const bytes = n => {
    n = Number(n) || 0;
    if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + " GB";
    if (n >= 1024 ** 2) return Math.round(n / 1024 ** 2) + " MB";
    return Math.max(0, Math.round(n / 1024)) + " KB";
  };
  const pressureClass = l => l === "critical" ? "bad" : l === "warning" ? "warn" : "ok";
  const pressureWord = l => l === "critical" ? "Critical pressure" : l === "warning" ? "Warning" : "Normal";
  const trendWord = t => t === "rising" ? "Rising" : t === "easing" ? "Easing" : "Steady";

  let timer = null;

  function unavailable() {
    return `${head("Memory & Power", "Keep your Mac awake while Claude works, and see what is using memory.")}
      <div class="callout">Memory pressure and Keep Awake are part of the LFG Desktop app. In a browser, you can still see <a href="#usage">Usage</a> and your sessions.</div>
      <p class="muted">Open the LFG Desktop app, or run <code>lfg ui --desktop</code> from a terminal.</p>`;
  }

  let last = null;  // the latest snapshot, for the chart and the Stop confirmations

  async function powerPage() {
    if (!desktop()) return unavailable();
    const [mem, pw] = await Promise.all([api("desktop_memory", { limit: 8 }), api("desktop_power")]);
    last = mem;
    const power = pw.power || {}, mode = power.mode || "off";
    const level = mem.level || "normal", trend = mem.trend || "steady";
    const lfg = mem.lfg || {};
    const usedPct = mem.total ? Math.round(100 * (mem.used || 0) / mem.total) : 0;
    const procs = (mem.processes || []).slice(0, 8);
    const top = procs[0];
    const say = level === "critical" ? "Your Mac is short of memory. Quit something below to avoid slowdowns or apps being closed."
      : level === "warning" ? (trend === "rising" ? "Memory pressure is rising. If it keeps going, apps may slow down or quit." : "Memory pressure is elevated.")
      : "Memory pressure is normal.";
    const row = p2 => {
      const own = p2.group === "lfg";  // only what LFG itself started is protected
      return `<div class="m-proc"><span class="m-proc-name" title="${esc(p2.name)}">${esc(p2.name)}</span>
        <span class="m-proc-bar"><i style="width:${Math.max(2, Math.round(100 * p2.rss / Math.max(1, top ? top.rss : 1)))}%"></i></span>
        <b>${bytes(p2.rss)}</b>
        ${own ? '<span class="m-proc-own">LFG</span>' : `<button class="m-proc-x" data-power-kill="${p2.pid}" data-name="${esc(p2.name)}" title="Quit ${esc(p2.name)}" aria-label="Quit ${esc(p2.name)}">×</button>`}</div>`;
    };
    return `${head("Memory & Power", "How much memory your Mac has left, what is using it, and whether it stays awake while Claude works.")}
      <div class="m-status ${pressureClass(level)}"><span class="m-dot"></span><div><b>${pressureWord(level)}${level !== "normal" && trend !== "steady" ? ` · ${trendWord(trend).toLowerCase()}` : ""}</b><span>${esc(say)}</span></div></div>
      <div class="cols u-tiles">
        <div class="stat"><div class="k">Memory used</div><div class="v">${bytes(mem.used)}</div><div class="s">${usedPct}% of ${bytes(mem.total)}</div></div>
        <div class="stat"><div class="k">Swap</div><div class="v">${bytes(mem.swap_used)}</div><div class="s">memory moved to disk</div></div>
        <div class="stat"><div class="k">LFG itself</div><div class="v">${bytes(lfg.footprint)}</div><div class="s">${lfg.count || 0} processes${lfg.leftover ? ` · ${lfg.leftover} leftover` : ""}</div></div>
      </div>
      ${lfg.leftover ? `<div class="callout warn m-leftover"><span>${lfg.leftover} LFG engine${lfg.leftover === 1 ? " is" : "s are"} left over from earlier launches (${bytes(lfg.leftover_footprint)}).</span><button class="btn small" data-power-leftover>Clean up</button></div>` : ""}
      <div class="box pad u-chart-card"><div class="u-chart-h"><b>Memory used</b><span class="muted small">Sampled every 10 s while LFG is open</span></div><div id="mem-chart" class="lc"></div></div>
      <div class="section"><h2>Using the most memory</h2>
        <div class="box m-procs">${procs.map(row).join("") || '<p class="muted small pad">No process data.</p>'}</div>
        <p class="muted small mt">The same figures as Activity Monitor. × asks that app to quit, after you confirm. LFG never does this on its own. <a href="#" data-power-mem="activity">Open Activity Monitor</a></p>
      </div>
      <div class="section"><h2>Keep Mac awake</h2>
        <div class="m-awake">
          <div class="seg">${[["off", "Off"], ["active", "While Claude works"], ["active_power", "On power only"]].map(([m, l]) =>
            `<button class="pill${mode === m ? " on" : ""}" data-power-mode="${m}">${l}</button>`).join("")}</div>
          ${power.active ? `<span class="muted small">${power.temporary ? "Awake until the hour is up" : "Keeping your Mac awake"} · <a href="#" data-power-sleep>Allow sleep</a></span>`
            : `<a href="#" class="small" data-power-for="60">Keep awake for 1 hour</a>`}
        </div>
        <p class="muted small">Stops idle sleep only. The display still turns off and the Mac still locks.</p>
      </div>`;
  }

  function drawChart(root) {
    const box = $("#mem-chart", root), h = (last && last.history) || [];
    if (!box || !window.lfgChart) return;
    if (h.length < 2) { box.innerHTML = '<p class="muted small lc-empty">Collecting samples… the curve appears within a minute.</p>'; return; }
    const total = last.total || 0, gb = v => (v / 1024 ** 3);
    window.lfgChart.render(box, {
      label: "Memory used over time",
      labels: h.map(p => p.t),
      xfmt: t => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      tipTitle: i => new Date(h[i].t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      series: [
        { name: "Used", values: h.map(p => gb(p.used != null ? p.used : Math.max(0, total - p.free))), fmt: v => v.toFixed(1) + " GB" },
        { name: "Swap", values: h.map(p => gb(p.swap || 0)), fmt: v => v.toFixed(1) + " GB", area: false },
      ],
      yfmt: v => v.toFixed(v < 10 ? 1 : 0) + " GB",
      max: total ? Math.max(gb(total), ...h.map(p => gb(p.swap || 0))) : undefined,
      tip: i => `<div class="lc-row"><span>Pressure</span><b>${esc(pressureWord(h[i].level))}</b></div>`,
      height: 200,
    });
  }

  PAGES.power = powerPage;
  if (typeof TITLES !== "undefined") TITLES.power = "Memory & Power";
  if (typeof ICON !== "undefined") ICON.power = "M13 2 4 14h6l-1 8 9-12h-6z";

  window.wirePower = function (root) {
    clearTimeout(timer);
    if (!desktop()) return;
    drawChart(root);
    const reload = () => { if ((location.hash || "").startsWith("#power")) route({ soft: true }); };
    const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.message || "That didn't work"); } reload(); };
    $$("[data-power-mode]", root).forEach(b => b.onclick = () => act(() => save("desktop_keep_awake", { mode: b.dataset.powerMode })));
    $$("[data-power-for]", root).forEach(b => b.onclick = e => { e.preventDefault(); act(() => save("desktop_keep_awake_for", { minutes: 60 }), "Awake for 1 hour"); });
    $$("[data-power-sleep]", root).forEach(b => b.onclick = e => { e.preventDefault(); act(() => save("desktop_allow_sleep", {}), "Sleep allowed"); });
    $$("[data-power-mem]", root).forEach(b => b.onclick = e => { e.preventDefault(); act(() => save("desktop_memory_action", { action: "reveal_activity_monitor", confirmed: true })); });
    $$("[data-power-leftover]", root).forEach(b => b.onclick = () => act(async () => {
      const r = await save("desktop_memory_action", { action: "stop_leftover_engines", confirmed: true });
      if (r && r.ok === false) throw new Error(r.why);
      toast(`Stopped ${r.stopped || 0} leftover engine${r.stopped === 1 ? "" : "s"}`);
    }));
    $$("[data-power-kill]", root).forEach(b => b.onclick = () => {
      const name = b.dataset.name || "this app";
      if (!confirm(`Quit “${name}”?\n\nmacOS asks it to quit normally. Unsaved work in it may be lost.`)) return;
      act(async () => {
        const r = await save("desktop_memory_action", { action: "stop_process", pid: Number(b.dataset.powerKill), confirmed: true });
        if (r && r.ok === false) throw new Error(r.why);
        toast(`Asked ${name} to quit`);
      });
    });
    timer = setTimeout(() => { if (!document.hidden && !$(".lc-tip:not([hidden])", root)) reload(); else timer = setTimeout(reload, 10000); }, 10000);
  };
})();