/* The full-screen pages (product home, intro) never flash the dashboard shell while the first data loads. */
(h => { if (!h || h === "#" || /^#(lfg|onboarding|unlock=)/.test(h)) document.body.classList.add("bare"); })(location.hash);
/* Appearance (Settings → Appearance), kept per browser: mode, a light and a dark theme, accent, density, text size,
   glow and motion. Applied before the first paint, and again when the system switches light/dark. */
const AP_DEFAULT = { mode: "system", light: "lfg", dark: "graphite", accent: "orange", density: "comfortable", text: "m", glow: "on", motion: "on", sky: "milkyway", material: window.__LFG_DESKTOP__ ? "glass" : "solid" };
function apRead() {
  try {
    const saved = JSON.parse(localStorage.getItem("lfg.appearance") || "{}");
    if (!saved.v && saved.accent === "blue") delete saved.accent;  // blue was the default before v2, not a choice
    return Object.assign({}, AP_DEFAULT, saved);
  } catch (e) { return Object.assign({}, AP_DEFAULT); }
}
const LUXE_EMBED = document.documentElement.classList.contains("luxe-embed");
// Inside LFG Luxe only Luxe's own terminal frame has a terminal; the other hosted pages never open one
const LUXE_TERM = document.documentElement.classList.contains("luxe-term");
const LUXE_FINISHES = [["gold", "#d8b46a"], ["silver", "#c3c7cf"], ["copper", "#f08a4b"], ["graphite", "#8e8e94"], ["green", "#6cc79a"], ["blue", "#7ea7e6"]];
function apApply(a) {
  a = a || apRead();
  if (LUXE_EMBED) a = Object.assign({}, a, { mode: "dark", dark: "graphite", light: "graphite", material: "solid" });  // LFG Luxe is dark graphite
  const dark = a.mode === "dark" || (a.mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const r = document.documentElement.dataset;
  r.mode = dark ? "dark" : "light"; r.theme = dark ? a.dark : a.light;
  r.accent = a.accent; r.density = a.density; r.text = a.text; r.glow = a.glow; r.motion = a.motion; r.sky = a.sky || "none"; r.material = a.material === "glass" ? "glass" : "solid";
}
function apSet(k, v) { const a = apRead(); a[k] = v; a.v = 2; try { localStorage.setItem("lfg.appearance", JSON.stringify(a)); } catch (e) { /* private window: this visit only */ } apApply(a); apFavicon(); return a; }
/* The logo, drawn in the accent colour (inline, so it follows the theme); the favicon is rebuilt to match. */
let LOGO_N = 0;
function logoSvg(size) {
  const g = "lg" + (++LOGO_N);
  return `<svg class="lfg-logo" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--logo-a)"/><stop offset=".55" style="stop-color:var(--logo-b)"/><stop offset="1" style="stop-color:var(--logo-c)"/></linearGradient></defs><rect width="32" height="32" rx="7" fill="url(#${g})"/><path d="M8.5 9.5 15 16l-6.5 6.5" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 9.5 22 16l-6.5 6.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="26.2" cy="16" r="1.6" fill="#fff"/></svg>`;
}
function hexMix(a, b, t) {  // t of a, the rest b
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, "0")).join("");
}
function apFavicon() {
  const c = (getComputedStyle(document.documentElement).getPropertyValue("--blue") || "").trim();
  if (!/^#[0-9a-f]{6}$/i.test(c)) return;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hexMix(c, "#ffffff", .72)}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${hexMix(c, "#000000", .62)}"/></linearGradient></defs><rect width="32" height="32" rx="7" fill="url(#g)"/><path d="M8.5 9.5 15 16l-6.5 6.5" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 9.5 22 16l-6.5 6.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="26.2" cy="16" r="1.6" fill="#fff"/></svg>`;
  const link = document.querySelector('link[rel="icon"]');
  if (link) link.href = "data:image/svg+xml," + encodeURIComponent(svg);
}
apApply();
document.addEventListener("DOMContentLoaded", apFavicon); apFavicon();
try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { apApply(); apFavicon(); }); } catch (e) { /* old browsers */ }
/* LFG dashboard: a plain-language view of what LFG is doing in your repos. Read-only, except Settings, which saves
   only with the local edit key from `lfg ui`. Author: Varun Singh. No external resources. */
"use strict";

// ------------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = v => (v == null || v === "" ? "—" : Number(v).toLocaleString());
function compact(v) {
  if (v == null || isNaN(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
  return String(v);
}
function ago(ts) {
  if (!ts) return "never";
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) {  // day-granular (Omnigraph Date): compare calendar days, local time
    const t = new Date(), days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(ts + "T00:00")) / 864e5);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : days + " days ago";
  }
  const s = (Date.now() - new Date(ts).getTime()) / 1000;
  if (isNaN(s)) return esc(ts);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  const d = Math.floor(s / 86400);
  return d === 1 ? "yesterday" : d + " days ago";
}
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const plural = (k, w) => `${n(k)} ${w}${k === 1 ? "" : "s"}`;
const words = s => String(s || "").replace(/[-_]+/g, " ").replace(/\.md$/, "");
/* A repo tab (LFG Desktop) is one repo for its whole life; only the main window remembers "the last repo", in
   storage every window shares, so a tab can never make another window switch repos. */
// The repo this page is pinned to: a desktop repo tab's, or, inside LFG Luxe, the repo Luxe shows (in the frame's
// URL). A pinned page never reads or writes the shared "lfg.repo", so other windows can't change what it shows.
const TAB_REPO = (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo ||
  (LUXE_EMBED ? new URLSearchParams(location.search).get("repo") || "" : "");
/* LFG Desktop: each native tab is titled by its repo, so the tab bar always says which repo is in it. */
function nativeTabTitle() {
  const w = window.__TAURI__ && window.__TAURI__.window;
  if (!w || !w.getCurrentWindow) return;
  try { w.getCurrentWindow().setTitle(repoName(state.repo) || "LFG"); } catch (e) { /* older shell */ }
}
function rememberRepo(id) { if (!TAB_REPO) { try { localStorage.setItem("lfg.repo", id); } catch (e) { /* private window */ } } }
/* A repo tab never shows another repo: a link to one opens (or focuses) that repo's own tab and goes there. Returns
   true when it handed the link over. */
async function goOtherRepoTab(rid, href, branch) {
  if (!TAB_REPO || !rid || rid === TAB_REPO) return false;
  const t = window.__TAURI__ || {}, inv = t.core && t.core.invoke;
  if (!inv) return false;
  try {
    const r = await inv("open_workspace", { repo: rid, branch: branch || "", path: null });
    if (href && r && r.label && t.event && t.event.emitTo) await t.event.emitTo(r.label, "lfg-go", href);
  } catch (e) { toast(String(e)); }
  return true;
}
(function listenGo() {  // another tab sent this one a page to show
  const ev = window.__TAURI__ && window.__TAURI__.event;
  if (!ev || !ev.listen) return;
  const me = window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow && window.__TAURI__.window.getCurrentWindow();
  ev.listen("lfg-go", e => {
    if (e && typeof e.payload === "string" && e.payload.startsWith("#")) location.hash = e.payload;
  }, me && me.label ? { target: { kind: "WebviewWindow", label: me.label } } : undefined);
})();
const state = { repo: TAB_REPO || localStorage.getItem("lfg.repo") || "", branch: "", repos: [], cache: {} };
const branchPref = () => "lfg.branch." + state.repo;
const desktopToken = () => window.__LFG_DESKTOP_TOKEN__ || "";
const lfgHeaders = (extra = {}) => Object.assign({ "X-LFG": "1" },
  desktopToken() ? { "X-LFG-Desktop": desktopToken() } : {}, extra);
window.__lfgHeaders = lfgHeaders;
window.__lfgState = state;

async function api(view, params = {}) {
  const q = new URLSearchParams({ repo: state.repo, ...(state.branch ? { branch: state.branch } : {}), ...params });
  const r = await fetch(`/api/${view}?${q}`, { headers: lfgHeaders() });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return staleServer(await r.json());
}
/* The page is read fresh from disk on every reload, but `lfg ui` keeps the Python it started with: after an update,
   until it's restarted, newer requests get "unknown view", "unknown action" or "unknown setting" (the page only
   sends names it knows, so these mean the server is older than the page). Say what to do instead. */
const STALE = "LFG was updated, but the running `lfg ui` is still the old version: stop it (Ctrl-C in its terminal) and run `lfg ui` again.";
function staleServer(d) {
  if (d && ["unknown view", "unknown action", "unknown setting"].includes(d.why)) {
    d.why = STALE;
    if (!state.staleSaid) { state.staleSaid = true; toastText("Restart lfg ui to finish the update"); }
  }
  return d;
}

const repoName = (id = state.repo) => (state.repos || []).find(x => x.id === id)?.name || id;
const usd = v => "$" + (v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(2));
// ------------------------------------------------------------------ plain words for tool status values
/* Every status value the tools write, as [what a person reads, tone]. Unknown values show as written. */
const SAY = {
  // checks before commit (ready.json)
  green: ["Checks pass", "ok"], red: ["Checks failing", "bad"],
  // review verdict
  approve: ["Approved", "ok"], changes: ["Changes requested", "warn"], block: ["Blocked", "bad"],
  // security verdict
  safe: ["No problems", "ok"], "safe with caveats": ["Minor notes", "warn"], "don't": ["Problems to fix", "bad"],
  // ship check
  pass: ["Passed", "ok"], fail: ["Failed", "bad"],
  // graphs
  fresh: ["Up to date", "ok"], stale: ["Out of date", "warn"], syncing: ["Updating", "warn"], missing: ["Not built yet", "warn"], error: ["Error", "bad"],
  // issues and knowledge
  backlog: ["Backlog", ""], todo: ["To do", ""], in_progress: ["In progress", "on"], needs_review: ["In review", "warn"], hold: ["On hold", "warn"],
  done: ["Done", "ok"], canceled: ["Canceled", ""], duplicate: ["Duplicate", ""],
  accepted: ["Accepted", "ok"], proposed: ["Proposed", "warn"], rejected: ["Rejected", ""], superseded: ["Replaced", ""],
  holds: ["Holds", "ok"], violated: ["Broken", "bad"], unheld: ["Not checked by a test", "warn"],
  active: ["Active", "ok"], relaxed: ["Relaxed", ""], retired: ["Retired", ""],
  narrowing: ["Shrinking", "ok"], widened: ["Growing", "bad"], closed: ["Closed", "ok"],
  // review severity
  blocker: ["Must fix", "bad"], major: ["Should fix", "warn"], minor: ["Minor", ""], nit: ["Nitpick", ""],
  critical: ["Critical", "bad"], high: ["High", "bad"], medium: ["Medium", "warn"], moderate: ["Medium", "warn"], low: ["Low", ""],
  accept: ["You agreed", "ok"], reject: ["You disagreed", ""],
  // security test (pentest)
  refused: ["Didn't run", "warn"], completed: ["Finished", "ok"], findings: ["Found problems", "bad"],
};
const say = v => SAY[String(v ?? "").toLowerCase()] || [v == null || v === "" ? "" : String(v), ""];
function st(v, fallback) {
  const [text, t] = say(v);
  if (!text) return `<span class="muted">${esc(fallback || "—")}</span>`;
  return `<span class="st"><span class="dot ${t}"></span>${esc(text)}</span>`;
}
const dot = t => `<span class="dot ${t}"></span>`;
const fmtWhy = w => esc(w || "").replace(/`([^`]+)`/g, "<code>$1</code>");

/* Pipeline steps, in the words a person uses */
const STEP = { brief: "Idea written up", design: "Plan", tasks: "Task list", build: "Built", qa: "Tested", gate: "Checks run",
  secure: "Security check", review: "Code review", ship: "Ship check", packet: "Ready to commit" };
const NEXT = { brief: "write up the idea", design: "make a plan", tasks: "split it into tasks", build: "build it", qa: "test it",
  gate: "run the checks", secure: "check security", review: "review the code", ship: "run the ship check", packet: "prepare the commit message",
  "fix-checks": "fix the failing checks (/lfg:fix)", "fix-block": "decide what to do about the blocked review",
  "fix-review": "address the review's requested changes", "fix-security": "fix the security problems (/lfg:fix)",
  "fix-ship": "fix what the ship check found" };
function runPlace(stages, done, r) {
  /* done = steps that really happened; next = what blocks first (a failing check, a review asking for changes),
     else the step after the furthest one done (review-only runs skip the early steps, so those don't count as next) */
  const keys = stages.map(s => s[0]), last = keys.reduce((a, x, i) => (done[x] ? i : a), -1);
  const count = keys.filter(k => done[k]).length;
  const block = r && (r.ready === "red" ? "fix-checks" : r.review === "block" ? "fix-block" : r.secure === "don't" ? "fix-security"
    : r.review === "changes" ? "fix-review" : r.shipcheck === "fail" ? "fix-ship" : null);  // most serious first
  const next = block || keys.slice(last + 1)[0];
  return { done: count, total: keys.length, next, blocked: !!block, finished: !next };
}
const runName = r => r.title || (w => w.charAt(0).toUpperCase() + w.slice(1))(words(r.slug || "untitled run"));

// ------------------------------------------------------------------ components
function empty(title, body) {
  return `<div class="empty"><h3>${esc(title)}</h3><div>${body || ""}</div></div>`;
}
function unavailable(d, title) {
  return `<div class="callout warn"><b>${esc(title || "Not available yet")}</b><div class="small" style="margin-top:2px">${fmtWhy(d && d.why)}</div></div>`;
}
function head(title, text, back) {
  return `<div class="head">${back || ""}<h1>${esc(title)}</h1>${text ? `<p>${text}</p>` : ""}</div>`;
}
function section(title, body, sub) {
  return `<div class="section"><h2>${esc(title)}${sub ? `<span class="sub">${sub}</span>` : ""}</h2>${body}</div>`;
}
function stat(k, v, s) {
  return `<div class="box stat"><div class="k">${esc(k)}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
}

/* table(rows, cols, opts): cols = [{k, label, num, html: row => string, sort: row => value}] */
let TID = 0;
const TABLES = {};
/* Pager state: which page of each long list this browser is on. Kept in sessionStorage so a reload, Back,
   or a route change lands where you were, while the DOM only ever holds one page. */
const PAGE_SIZE = 50;
function pageState(id) {
  try { return Math.max(0, +(JSON.parse(sessionStorage.getItem("lfg.pages") || "{}")[id] || 0)); } catch (e) { return 0; }
}
function savePageState(id, page) {
  try {
    const all = JSON.parse(sessionStorage.getItem("lfg.pages") || "{}");
    all[id] = page;
    sessionStorage.setItem("lfg.pages", JSON.stringify(all));
  } catch (e) { /* private window */ }
}
function pagerHtml(id, page, pages, total) {
  if (pages <= 1) return "";
  return `<div class="pager" role="navigation" aria-label="Pages"><button class="btn small" data-page="${id}" data-go="prev" ${page <= 0 ? "disabled" : ""}>← Prev</button>
    <span class="pager-n">${page + 1} / ${pages}</span><button class="btn small" data-page="${id}" data-go="next" ${page >= pages - 1 ? "disabled" : ""}>Next →</button>
    <span class="grow"></span><span class="muted small">${n(total)} total</span></div>`;
}
function wirePager(id, page, pages, draw) {
  const host = document.getElementById(id + "-page");
  if (!host) return;
  host.innerHTML = pagerHtml(id, page, pages, TABLES[id] ? TABLES[id].rows.length : 0);
  $$("[data-page]", host).forEach(b => b.onclick = () => {
    const next = b.dataset.go === "next" ? Math.min(pages - 1, page + 1) : Math.max(0, page - 1);
    if (next === page) return;
    if (TABLES[id]) TABLES[id].page = next;
    savePageState(id, next);
    draw();
  });
}
function table(rows, cols, opts = {}) {
  const id = "t" + ++TID;
  if (!rows || !rows.length) return empty(opts.emptyTitle || "Nothing here yet", opts.emptyBody || "");
  TABLES[id] = { rows, cols, opts, sort: opts.sort || null, dir: opts.dir || -1, filter: "", page: pageState(id) };
  const tools = rows.length > 15 && opts.filter !== false ?
    `<div class="table-tools"><input type="search" placeholder="Search…" data-filter="${id}"><span class="count" id="${id}-count"></span></div>` : "";
  return `${tools}<div class="table-wrap"><table id="${id}"></table></div><div id="${id}-page"></div>`;
}
function drawTable(id) {
  const t = TABLES[id], el = document.getElementById(id);
  if (!t || !el) return;
  const f = t.filter.toLowerCase();
  const rows = f ? t.rows.filter(r => JSON.stringify(r).toLowerCase().includes(f)) : t.rows.slice();
  if (t.sort != null) {
    const c = t.cols.find(c => c.k === t.sort);
    const val = r => (c && c.sort ? c.sort(r) : r[t.sort]);
    rows.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null) return 1; if (y == null) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * t.dir;
    });
  }
  const size = t.opts.pageSize || PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(t.page || 0, pages - 1);
  const shown = rows.slice(page * size, page * size + size);
  el.innerHTML = `<thead><tr>${t.cols.map(c => `<th data-k="${esc(c.k)}" class="${c.num ? "num" : ""} ${t.sort === c.k ? (t.dir > 0 ? "sorted-asc" : "sorted-desc") : ""}">${esc(c.label)}</th>`).join("")}</tr></thead>
    <tbody>${shown.map(r => `<tr class="${t.opts.onRow ? "click" : ""}" data-i="${t.rows.indexOf(r)}">${t.cols.map(c => `<td class="${c.num ? "num" : ""}">${c.html ? c.html(r) : c.num ? n(r[c.k]) : esc(r[c.k])}</td>`).join("")}</tr>`).join("")}</tbody>`;
  const cnt = document.getElementById(id + "-count");
  if (cnt) cnt.textContent = rows.length === t.rows.length ? plural(rows.length, "item") : `${n(rows.length)} of ${n(t.rows.length)}`;
  $$("th", el).forEach(th => th.onclick = () => { const k = th.dataset.k; t.dir = t.sort === k ? -t.dir : -1; t.sort = k; t.page = 0; savePageState(id, 0); drawTable(id); });
  if (t.opts.onRow) $$("tbody tr", el).forEach(tr => tr.onclick = () => t.opts.onRow(t.rows[+tr.dataset.i]));
  wirePager(id, page, pages, () => drawTable(id));
}
function mountTables(root = document) {
  $$("table[id^=t]", root).forEach(el => drawTable(el.id));
  $$("input[data-filter]", root).forEach(inp => inp.oninput = () => { TABLES[inp.dataset.filter].filter = inp.value; drawTable(inp.dataset.filter); });
}

/* tabs(id, [[key, label, count, htmlFn]]): renders lazily; tabs with a 0 count are left out unless all are empty */
const TABS = {};
function tabs(id, items) {
  const shown = items.filter(it => it[2] == null || it[2] > 0);
  const list = shown.length ? shown : items.slice(0, 1);
  TABS[id] = list;
  return `<div class="tabs" data-tabs="${id}">${list.map(([k, l, c]) => `<button class="tab" data-k="${esc(k)}">${esc(l)}${c ? `<span class="n">${compact(c)}</span>` : ""}</button>`).join("")}</div><div id="${id}-body"></div>`;
}
function mountTabs(root = document) {
  $$("[data-tabs]", root).forEach(bar => {
    const id = bar.dataset.tabs;
    const show = k => {
      $$(".tab", bar).forEach(b => { b.classList.toggle("on", b.dataset.k === k); if (b.dataset.k === k && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = b.offsetLeft - 16; });
      const it = TABS[id].find(x => x[0] === k);
      const body = document.getElementById(id + "-body");
      body.innerHTML = it[3]();
      mountTables(body); mountTabs(body); wire(body);
      sessionStorage.setItem("lfg.tab." + id, k);
    };
    $$(".tab", bar).forEach(b => b.onclick = () => show(b.dataset.k));
    const saved = sessionStorage.getItem("lfg.tab." + id);
    show(TABS[id].some(x => x[0] === saved) ? saved : TABS[id][0][0]);
  });
}

/* Interactive bars: hover or focus a day for its numbers, click it to pin it (onPick), click a legend key to hide a
   series. data: [{label, values: [..], raw}], series: [[name, color, fmt]]. The y-axis gutter fits its labels. */
const ICHARTS = {};
let ICID = 0;
function iChart(data, series, opts = {}) {
  const id = "ic" + ++ICID;
  ICHARTS[id] = { data, series, opts, hidden: new Set(opts.hidden || []), pick: opts.pick ?? null };
  return `<div class="ichart" id="${id}">${iChartBody(id)}</div>`;
}
function iChartBody(id) {
  const C = ICHARTS[id], { data, series, opts } = C, h = opts.h || 180;
  if (!data.length) return '<div class="muted small">Nothing recorded in this period.</div>';
  const fmt = series[0][2] || compact;
  const shown = series.map((_, j) => !C.hidden.has(j));
  const tot = d => d.values.reduce((a, v, j) => a + (shown[j] ? v || 0 : 0), 0);
  const max = Math.max(...data.map(tot), 1);
  const P = Math.max(34, 8 + 7 * fmt(max).length), W = 760, top = 14, base = h - 22;
  const step = (W - P - 8) / data.length, bw = Math.max(3, Math.min(28, step - Math.max(2, step * 0.18)));
  const x = i => P + 4 + i * step + (step - bw) / 2;
  const every = Math.ceil(data.length / 9);
  let bars = "";
  data.forEach((d, i) => {
    let y = base;
    const segs = d.values.map((v, j) => {
      if (!shown[j] || !v) return "";
      const bh = Math.max(1, (v / max) * (base - top));
      y -= bh;
      const ghost = series[j][3] && series[j][3].ghost;
      return ghost ? `<rect class="ghost" x="${x(i) + 0.75}" y="${y + 0.75}" width="${bw - 1.5}" height="${Math.max(0, bh - 1.5)}" rx="2" style="stroke:${series[j][1]}"></rect>`
        : `<rect x="${x(i)}" y="${y}" width="${bw}" height="${bh}" rx="2" style="fill:${series[j][1]}"></rect>`;
    }).join("");
    bars += `<g class="bar ${C.pick === i ? "on" : ""}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(d.label)}: ${esc(series.map((sr, j) => shown[j] ? sr[0] + " " + (sr[2] || compact)(d.values[j] || 0) : "").filter(Boolean).join(", "))}"><rect class="hit" x="${P + 4 + i * step}" y="${top}" width="${step}" height="${base - top}"></rect>${segs}</g>`;
    if (i % every === 0 || data.length <= 10) bars += `<text x="${x(i) + bw / 2}" y="${h - 6}" text-anchor="middle">${esc(d.short || d.label.slice(5))}</text>`;
  });
  const grid = [0, 0.5, 1].map(t => `<line class="axis${t ? " faint" : ""}" x1="${P}" x2="${W}" y1="${base - t * (base - top)}" y2="${base - t * (base - top)}"/><text x="${P - 6}" y="${base - t * (base - top) + 4}" text-anchor="end">${esc(fmt(max * t))}</text>`).join("");
  const legend = series.length > 1 ? `<div class="legend">${series.map(([nm, c, , o], j) => `<button class="lkey ${shown[j] ? "" : "off"}" data-ic-key="${j}" title="Show or hide ${esc(nm)}"><i class="${o && o.ghost ? "ghost" : ""}" style="${o && o.ghost ? "border-color" : "background"}:${c}"></i>${esc(nm)}</button>`).join("")}</div>` : "";
  return `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(opts.title || "")}">${grid}${bars}</svg><div class="ic-tip" hidden></div></div>${legend}`;
}
function wireIChart(id) {
  const el = document.getElementById(id), C = ICHARTS[id];
  if (!el || !C) return;
  const tip = $(".ic-tip", el), svg = $("svg", el);
  const show = (g, ev) => {
    const i = +g.dataset.i, d = C.data[i];
    tip.textContent = "";
    const t = document.createElement("div"); t.className = "ic-t"; t.textContent = d.label; tip.appendChild(t);
    C.series.forEach(([nm, c, f], j) => {
      if (C.hidden.has(j)) return;
      const r = document.createElement("div"); r.className = "ic-r";
      const k = document.createElement("i"); k.style.background = c;
      const v = document.createElement("b"); v.textContent = (f || compact)(d.values[j] || 0);
      const l = document.createElement("span"); l.textContent = nm;
      r.append(k, v, l); tip.appendChild(r);
    });
    if (C.opts.total) {
      const tt = C.opts.total(d, C.hidden);
      if (tt) { const r = document.createElement("div"); r.className = "ic-h"; r.textContent = tt; tip.appendChild(r); }
    }
    if (C.opts.onPick) { const h = document.createElement("div"); h.className = "ic-h"; h.textContent = "Click for the breakdown"; tip.appendChild(h); }
    tip.hidden = false;
    const box = el.querySelector(".chart").getBoundingClientRect(), gr = g.getBoundingClientRect();
    const left = Math.min(Math.max(gr.left - box.left + gr.width / 2 - tip.offsetWidth / 2, 0), box.width - tip.offsetWidth);
    tip.style.left = left + "px";
    tip.style.top = Math.max(0, gr.top - box.top - tip.offsetHeight - 6) + "px";
  };
  $$("g.bar", svg).forEach(g => {
    g.onpointerenter = e => show(g, e);
    g.onfocus = e => show(g, e);
    g.onpointerleave = g.onblur = () => (tip.hidden = true);
    const pick = () => { if (!C.opts.onPick) return; C.pick = C.pick === +g.dataset.i ? null : +g.dataset.i; el.innerHTML = iChartBody(id); wireIChart(id); C.opts.onPick(C.pick); };
    g.onclick = pick;
    g.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } };
  });
  $$("[data-ic-key]", el).forEach(b => b.onclick = () => {
    const j = +b.dataset.icKey;
    if (C.hidden.has(j)) C.hidden.delete(j); else if (C.hidden.size < C.series.length - 1) C.hidden.add(j);
    el.innerHTML = iChartBody(id); wireIChart(id);
  });
}
function wireICharts(root) { $$(".ichart", root).forEach(el => wireIChart(el.id)); }
/* simple bar chart: data=[{label, values:[...]}], series=[[name,color]] */
function barChart(data, series, h = 160) {
  if (!data.length) return '<div class="muted small">Nothing recorded in this period.</div>';
  const W = 760, P = 34, bw = Math.max(4, Math.min(24, (W - P - 10) / data.length - 4));
  const max = Math.max(...data.map(d => d.values.reduce((a, b) => a + (b || 0), 0)), 1);
  const x = i => P + 6 + i * ((W - P - 10) / data.length);
  let bars = "";
  data.forEach((d, i) => {
    let y = h - 20;
    d.values.forEach((v, j) => {
      const bh = ((v || 0) / max) * (h - 34);
      y -= bh;
      bars += `<rect x="${x(i)}" y="${y}" width="${bw}" height="${bh}" rx="2" style="fill:${series[j][1]}"><title>${esc(d.label)} · ${esc(series[j][0])}: ${n(v)}</title></rect>`;
    });
    if (data.length <= 16 || i % Math.ceil(data.length / 8) === 0) bars += `<text x="${x(i) + bw / 2}" y="${h - 6}" text-anchor="middle">${esc(d.label.slice(5))}</text>`;
  });
  const ticks = [0, 1].map(t => `<line class="axis" x1="${P}" x2="${W}" y1="${h - 20 - t * (h - 34)}" y2="${h - 20 - t * (h - 34)}"/><text x="${P - 4}" y="${h - 17 - t * (h - 34)}" text-anchor="end">${compact(Math.round(max * t))}</text>`).join("");
  return `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img">${ticks}${bars}</svg></div><div class="legend">${series.map(([s, c]) => `<span><i style="background:${c}"></i>${esc(s)}</span>`).join("")}</div>`;
}

// ------------------------------------------------------------------ markdown (safe: escape first, allow-list links)
function inline(s, link) {
  const codes = [];
  s = esc(s).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
    const raw = u.replace(/&amp;/g, "&");
    if (/^https?:\/\//i.test(raw)) return `<a href="${esc(raw)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    const xd = link && /^lfgdoc:([a-z]+)\/(.+\.md)$/i.exec(raw);  // link to another docs source
    if (xd) return `<a href="#docs/${esc(xd[1])}/${esc(encodeURIComponent(xd[2]))}">${t}</a>`;
    if (link && /\.md(#.*)?$/i.test(raw) && !/^[a-z]+:/i.test(raw)) return `<a href="#" data-doclink="${esc(raw)}">${t}</a>`;
    return t;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(])_([^_]+)_(?=[\s).,;:]|$)/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,;:]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
}
function md(text, link) {
  const L = String(text || "").replace(/\r/g, "").split("\n");
  let out = "", i = 0;
  const para = [];
  const flush = () => { if (para.length) { out += `<p>${inline(para.join(" "), link)}</p>`; para.length = 0; } };
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) {
      flush(); const buf = [], lang = (/^```\s*([\w+-]*)/.exec(l)[1] || "").toLowerCase(); i++;
      while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]);
      i++;
      const src = buf.join("\n");
      out += lang === "mermaid" ? `<div class="md-diagram" data-mermaid="${esc(src)}"><pre><code>${esc(src)}</code></pre></div>`  // drawn by drawDiagrams
        : `<pre><code>${esc(src)}</code></pre>`;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(L[i + 1])) {
      flush();
      const cells = r => r.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
      const hd = cells(l); i += 2; const body = [];
      while (i < L.length && /^\s*\|/.test(L[i])) body.push(cells(L[i++]));
      out += `<div class="md-table"><table><thead><tr>${hd.map(h => `<th>${inline(h, link)}</th>`).join("")}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c, link)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      continue;
    }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { flush(); out += `<h${m[1].length}>${inline(m[2], link)}</h${m[1].length}>`; i++; continue; }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flush(); out += "<hr>"; i++; continue; }
    if (/^>\s?/.test(l)) {
      flush(); const buf = [];
      while (i < L.length && /^>\s?/.test(L[i])) buf.push(L[i++].replace(/^>\s?/, ""));
      out += `<blockquote>${md(buf.join("\n"), link)}</blockquote>`; continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/.test(l)) {
      flush(); const ordered = /^\s*\d+\./.test(l); const buf = [];
      while (i < L.length && /^\s*([-*+]|\d+\.)\s+/.test(L[i])) {
        let item = L[i++].replace(/^\s*([-*+]|\d+\.)\s+/, "");
        while (i < L.length && /^\s{2,}\S/.test(L[i]) && !/^\s*([-*+]|\d+\.)\s+/.test(L[i])) item += " " + L[i++].trim();
        buf.push(item);
      }
      const li = b => { const t = /^\[( |x|X)\]\s+(.*)$/.exec(b); return t ? `<li class="task${t[1] === " " ? "" : " done"}"><span class="cb" aria-hidden="true"></span><span>${inline(t[2], link)}</span></li>` : `<li>${inline(b, link)}</li>`; };
      out += `<${ordered ? "ol" : "ul"}>${buf.map(li).join("")}</${ordered ? "ol" : "ul"}>`; continue;
    }
    if (!l.trim()) { flush(); i++; continue; }
    para.push(l.trim()); i++;
  }
  flush();
  return out;
}

/* ```mermaid blocks become diagrams wherever Markdown is shown (docs, run files, chats). The renderer is vendored
   (ui_assets/vendor, served gzipped from 127.0.0.1) and loaded only once a page has a diagram. Until it's drawn, or
   if it can't be, the block shows its source. Colours come from the app's theme. */
const MERMAID_JS = "/assets/vendor/mermaid-12.2.0.min.js";
let mermaidLoad = null, mermaidKey = "", mermaidSeq = 0;
function loadMermaid() {
  if (!mermaidLoad) mermaidLoad = new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = MERMAID_JS; sc.onload = () => ok(window.mermaid);
    sc.onerror = () => { mermaidLoad = null; no(new Error("the diagram renderer didn't load")); };
    document.head.append(sc);
  });
  return mermaidLoad;
}
function mermaidTheme() {
  if (state.printLight) return { theme: "default", themeVariables: { fontFamily: "-apple-system, Helvetica, Arial, sans-serif", fontSize: "13px" } };
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim();
  const page = v("--page"), rgb = /^#([0-9a-f]{6})$/i.exec(page);
  const dark = rgb ? parseInt(rgb[1].slice(0, 2), 16) + parseInt(rgb[1].slice(2, 4), 16) + parseInt(rgb[1].slice(4), 16) < 384 : matchMedia("(prefers-color-scheme: dark)").matches;
  return { theme: "base", themeVariables: { darkMode: dark, background: v("--surface"), fontFamily: getComputedStyle(document.body).fontFamily, fontSize: "14px",
    primaryColor: v("--soft-2"), primaryTextColor: v("--text"), primaryBorderColor: v("--blue"), secondaryColor: v("--soft"), tertiaryColor: v("--surface"),
    lineColor: v("--muted"), textColor: v("--text"), nodeTextColor: v("--text"), clusterBkg: v("--soft"), clusterBorder: v("--line-2"), edgeLabelBackground: v("--surface") } };
}
async function drawDiagrams(root = document) {
  const boxes = $$(".md-diagram:not([data-drawn])", root);
  if (!boxes.length) return;
  boxes.forEach(b => { b.dataset.drawn = "1"; });
  let mm;
  try { mm = await loadMermaid(); } catch (e) { boxes.forEach(b => b.insertAdjacentHTML("beforeend", `<div class="md-diagram-err">${esc(e.message)}</div>`)); return; }
  const theme = mermaidTheme(), key = JSON.stringify(theme);
  if (key !== mermaidKey) { mm.initialize(Object.assign({ startOnLoad: false, securityLevel: "strict" }, theme)); mermaidKey = key; }
  for (const b of boxes) {
    const id = "mmd-" + (++mermaidSeq);
    try {
      const { svg } = await mm.render(id, b.dataset.mermaid);
      b.innerHTML = `${svg}<button class="icon-btn md-diagram-x" data-diagram-open aria-label="Open larger" title="Open larger">⤢</button>`;
      b.classList.add("drawn");
      sizeDiagram($("svg", b), b.clientWidth - 36, .8);
      if (b.scrollWidth > b.clientWidth + 4) { b.classList.add("overflows"); b.insertAdjacentHTML("beforeend", '<div class="md-diagram-more"><span>Wider than the page: scroll sideways, or</span><button class="btn small" data-diagram-open>Open larger</button></div>'); }
    } catch (e) {
      b.insertAdjacentHTML("beforeend", `<div class="md-diagram-err">Couldn't draw this diagram: ${esc(String((e && e.message) || e).split("\n")[0])}</div>`);
    } finally { const junk = document.getElementById("d" + id); if (junk) junk.remove(); }  // mermaid's scratch element
  }
}
/* A diagram fits its box unless that would shrink it below `least` of its real size (its text would be too small
   to read); then it keeps that size and the box scrolls sideways. */
function sizeDiagram(svg, room, least) {
  if (!svg || !svg.viewBox || !svg.viewBox.baseVal.width) return;
  const w = svg.viewBox.baseVal.width, shown = Math.round(Math.min(w, Math.max(room, w * least)));
  svg.style.maxWidth = "none"; svg.style.width = shown + "px"; svg.style.height = "auto";
}
let diagramQueued = false;
new MutationObserver(() => {  // new Markdown on the page (a route, a drawer, a chat refresh): draw its diagrams
  if (diagramQueued || !document.querySelector(".md-diagram:not([data-drawn])")) return;
  diagramQueued = true;
  requestAnimationFrame(() => { diagramQueued = false; drawDiagrams(); });
}).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener("click", e => {
  const b = e.target.closest("[data-diagram-open]");
  if (!b) return;
  const svg = b.closest(".md-diagram").querySelector("svg");
  if (!svg) return;
  openDrawer("Diagram", `<div class="dg-tools"><button class="btn small" data-zoom="-">−</button><button class="btn small" data-zoom="1">100%</button><button class="btn small" data-zoom="+">+</button><button class="btn small" data-zoom="fit">Fit</button><span class="muted small" id="dg-pct"></span></div>
    <div class="md-diagram drawn big" data-drawn="1">${svg.outerHTML}</div>`);
  const drawer = $("#drawer"), big = $("#drawer-body .md-diagram svg"), w = big.viewBox.baseVal.width;
  drawer.classList.add("wide");  // removed when the drawer closes
  let z = 1;
  const zoom = to => { z = Math.min(3, Math.max(.2, to)); big.style.maxWidth = "none"; big.style.width = Math.round(w * z) + "px"; big.style.height = "auto"; $("#dg-pct").textContent = Math.round(z * 100) + "%"; };
  const fit = () => zoom(($("#drawer-body .md-diagram").clientWidth - 8) / w);
  $$("#drawer-body [data-zoom]").forEach(x => x.onclick = () => { const k = x.dataset.zoom; if (k === "fit") fit(); else zoom(k === "1" ? 1 : z * (k === "+" ? 1.25 : .8)); });
  zoom(1);
});

// ------------------------------------------------------------------ drawer (file viewer)
function openDrawer(title, html, exp) {
  $("#drawer").classList.remove("wide", "td-x");
  $("#drawer-title").textContent = title;
  $("#drawer-x").innerHTML = exp ? exportBtn(typeof exp === "function" ? exp : () => exp, "drawer") : "";
  $("#drawer-body").innerHTML = html;
  $("#drawer").hidden = false;
  mountTables($("#drawer-body"));
}
function closeDrawer() { $("#drawer").hidden = true; $("#drawer").classList.remove("wide", "td-x"); if (state.tdSel) { state.tdSel = null; $$(".tdr.sel").forEach(x => x.classList.remove("sel")); } }
function renderFile(name, text) {
  if (/\.md$/i.test(name)) return `<div class="md">${md(frontMatter(text).body)}</div>`;
  if (/\.json$/i.test(name)) {
    let d;
    try { d = JSON.parse(text); } catch (e) { d = undefined; }
    if (d !== undefined) { const v = JSON_VIEWS[name.split("/").pop()]; return `<div class="readable">${v ? v(d) : readable(d)}</div>`; }
  }
  return `<pre class="raw">${esc(text)}</pre>`;
}

// ------------------------------------------------------------------ readable views (never raw JSON)
/* Agents sometimes write a field as structured data ({criterion, seam}, a list, counts) where a sentence was expected:
   flatten it to readable text instead of "[object Object]". */
const human = k => String(k).replace(/[_-]+/g, " ").replace(/^\w/, c => c.toUpperCase());
function plain(v) {
  if (v == null) return "";
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join("; ");
  return Object.entries(v).filter(([, x]) => x != null && x !== "" && !(Array.isArray(x) && !x.length))
    .map(([k, x]) => `${human(k)}: ${plain(x)}`).join(" · ");
}
const txt = v => inline(plain(v));
/* A task's verification: a sentence, or {criterion, seam} (what must hold, and where it's proved) */
function verifyHtml(v) {
  if (v && typeof v === "object" && !Array.isArray(v) && (v.criterion || v.seam)) {
    const rest = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "criterion" && k !== "seam"));
    return `${v.criterion ? `<p>${txt(v.criterion)}</p>` : ""}${v.seam ? `<p class="muted small">Proved by: ${txt(v.seam)}</p>` : ""}${Object.keys(rest).length ? `<p class="muted small">${txt(rest)}</p>` : ""}`;
  }
  return `<p>${txt(v)}</p>`;
}
const label = k => { const s = words(k).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
/* Any JSON as headings, lists and sentences */
function readable(v) {
  if (v == null || v === "") return '<span class="muted">—</span>';
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v !== "object") return txt(v);
  if (Array.isArray(v)) {
    if (!v.length) return '<span class="muted">None</span>';
    if (v.every(x => x == null || typeof x !== "object")) return `<ul>${v.map(x => `<li>${readable(x)}</li>`).join("")}</ul>`;
    return v.map(x => `<div class="card">${readable(x)}</div>`).join("");
  }
  return `<dl class="kv">${Object.entries(v).map(([k, x]) => `<dt>${esc(label(k))}</dt><dd>${readable(x)}</dd>`).join("")}</dl>`;
}
function moreDetails(d, skip) {
  const r = Object.fromEntries(Object.entries(d || {}).filter(([k, v]) => !skip.includes(k) && v != null && v !== "" && !(Array.isArray(v) && !v.length)));
  return Object.keys(r).length ? `<details class="more"><summary>More details</summary>${readable(r)}</details>` : "";
}
const AXIS = { standards: "Coding standards", spec: "Does what was asked", blast_radius: "Effect on other code", blast: "Effect on other code" };
/* One review or security finding: what's wrong, why, what to do, where */
function findingCard(f) {
  // scanner findings (lfg secure) have an id, item and evidence instead of a title
  const ev = [].concat(f.evidence || []).map(String);
  const head = f.title || f.finding || f.message || (f.type === "vuln" && f.item ? `${f.item} has a known vulnerability (${f.id})` : ev[0] && f.type === "code" ? ev[0] : f.item || f.id) || "Finding";
  const more = f.title ? f.detail || f.finding || f.message : f.detail;
  const where = f.file ? f.file + (f.line ? ":" + f.line : "") : f.where || f.package || f.target || "";
  const links = ev.filter(x => /^https?:\/\//.test(x));
  return `<div class="card"><div class="row">${st(f.severity)}${f.blocking === true ? '<span class="tag">must fix before shipping</span>' : ""}${f.axis ? `<span class="tag">${esc(AXIS[f.axis] || words(f.axis))}</span>` : ""}${f.feedback ? st(f.feedback) : ""}</div>
    <div class="title">${txt(head)}</div>
    ${more ? `<p>${txt(more)}</p>` : ""}
    ${f.fix ? `<p><b>What to do:</b> ${txt(f.fix)}</p>` : ""}
    ${f.reachable ? `<p class="muted small">Can an attacker reach it? ${txt(f.reachable)}</p>` : ""}
    ${f.principle && f.principle !== "None" ? `<p class="muted small">Based on: ${txt(f.principle)}</p>` : ""}
    ${links.length ? `<p class="small">${links.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Read the advisory ↗</a>`).join(" · ")}</p>` : ""}
    ${where ? `<div class="muted small mono">${esc(where)}</div>` : ""}</div>`;
}
const SEV_RANK = { blocker: 0, critical: 0, high: 1, major: 1, medium: 2, moderate: 2, minor: 3, low: 3, nit: 4 };
const sevRank = f => (f.blocking === true ? -1 : 0) + (SEV_RANK[String(f.severity).toLowerCase()] ?? 5);
const findingList = (fs, none) => (fs || []).length ? [...fs].sort((a, b) => sevRank(a) - sevRank(b)).map(findingCard).join("") : `<p class="muted">${esc(none || "Nothing found.")}</p>`;
/* A task: its description, opening to the steps and how it's checked */
function taskItem(t) {
  if (!t || typeof t !== "object") return "";
  const steps = Array.isArray(t.steps) ? t.steps : [], deps = Array.isArray(t.depends_on) ? t.depends_on : [];
  const body = `${steps.length ? `<div class="k">Steps</div><ol>${steps.map(s => `<li>${txt(s)}</li>`).join("")}</ol>` : ""}
    ${t.verification ? `<div class="k">How we know it works</div>${verifyHtml(t.verification)}` : ""}
    ${t.notes ? `<div class="k">Notes</div><p>${txt(t.notes)}</p>` : ""}
    ${deps.length ? `<p class="muted small">Waits for: ${esc(deps.join(", "))}</p>` : ""}`;
  return `<details class="item"><summary>${dot(t.passes ? "ok" : "")}<span class="grow">${txt(t.description || t.id || "Task")}</span><span class="muted small nowrap">${t.passes ? "done" : "to do"}</span></summary><div class="item-body">${body}</div></details>`;
}
/* A check that ran (tests, lint, ship check): failed ones open to show the error */
const CHECK_NAMES = { lint: "Lint", types: "Type check", test: "Tests", build: "Build", secrets: "Secret scan",
  suppressions: "No new lint or test suppressions" };
function checkItem(name, result, out, cmd) {
  const [word, tone] = { pass: ["passed", "ok"], fail: ["failed", "bad"], skip: ["not run", ""], na: ["doesn't apply", ""], manual: ["for you to do", "warn"] }[result];
  const body = !["pass", "skip", "na"].includes(result) && out ? `${cmd ? `<div class="muted small mono">${esc(cmd)}</div>` : ""}<pre class="out">${esc(out)}</pre>` : "";
  return `<details class="item${body ? "" : " plain"}"><summary>${dot(tone)}<span class="grow">${esc(CHECK_NAMES[name] || (/\s/.test(name || "") ? name : (w => w.charAt(0).toUpperCase() + w.slice(1))(words(name || ""))))}</span><span class="muted small nowrap">${word}</span></summary>${body ? `<div class="item-body">${body}</div>` : ""}</details>`;
}
const readyChecks = cs => (cs || []).map(c => checkItem(c.name, c.exit === 0 ? "pass" : c.exit == null ? "skip" : "fail", c.tail, c.cmd)).join("");
const shipChecks = cs => (cs || []).map(c => checkItem(c.check || c.name, c.manual ? "manual" : c.status === "n/a" ? "na" : c.ok ? "pass" : c.ok == null ? "skip" : "fail", c.detail)).join("");
/* 07-shipcheck.json: part A (container) checks + the shipping checklist, as one list (same as dash.shipcheck_items) */
const shipItems = d => [].concat(((d.part_a || {}).checks || []).map(c => ({ check: c.check, ok: c.severity === "warn" && c.ok === false ? null : c.ok, detail: c.detail })),
  (d.checklist || (d.part_b || {}).checks || []).map(i => ({ check: i.requirement || i.check, detail: i.detail, manual: i.status === "manual", status: i.status,
    ok: "ok" in i ? i.ok : i.status === "pass" ? true : i.status === "fail" ? false : null })));
const verdictOf = v => (v && typeof v === "object" ? v.overall : v);
const JSON_VIEWS = {
  "06-review.json": d => `<p>${st(d.verdict)}</p>${typeof d.summary === "string" ? `<p>${txt(d.summary)}</p>` : d.summary ? readable(d.summary) : ""}
    <h3>Findings</h3>${findingList(d.findings, "The review found nothing to change.")}${moreDetails(d, ["verdict", "summary", "findings", "run", "base", "lane", "remember"])}`,
  "05-secure.json": d => `<p>${st(verdictOf(d.verdict))}</p>${d.scope ? `<p class="muted">Checked: ${txt(d.scope)}</p>` : ""}
    <h3>Findings</h3>${findingList(d.findings, "No security problems found.")}${moreDetails(d, ["verdict", "scope", "findings", "ts", "run"])}`,
  "05-pentest.json": d => `<p>${st(d.status)}</p>${d.summary || d.conclusion ? `<p>${txt(d.summary || d.conclusion)}</p>` : ""}
    ${(d.preflight_failures || []).length ? `<h3>Why it didn't run</h3><ul>${d.preflight_failures.map(x => `<li>${txt(x)}</li>`).join("")}</ul>` : ""}
    ${d.next_steps ? `<h3>What to do next</h3><p>${txt(d.next_steps)}</p>` : ""}
    ${(d.findings || []).length ? `<h3>Findings</h3>${findingList(d.findings)}` : ""}${moreDetails(d, ["status", "summary", "conclusion", "preflight_failures", "next_steps", "findings", "ts", "ran"])}`,
  "tasks.json": d => { const l = Array.isArray(d) ? d : d.tasks || []; return l.length ? l.map(taskItem).join("") : '<p class="muted">No tasks.</p>'; },
  "ready.json": d => `<p>${st(d.green ? "green" : "red")}</p>${readyChecks(d.checks)}`,
  "07-shipcheck.json": d => `<p>${st(d.pass ? "pass" : "fail")}</p>${(d.part_a || {}).note ? `<p class="muted">${txt(d.part_a.note)}</p>` : ""}${shipChecks(shipItems(d))}${moreDetails(d, ["pass", "part_a", "part_b", "checklist", "ts", "run", "run_id"])}`,
};
/* ------------------------------------------------------------------ export: Markdown and PDF
   Anything worth sharing has an Export button: a Markdown file, Markdown on the clipboard, or a PDF (the browser's
   Save as PDF, from a clean light print view). Pages hand over a title and the Markdown; results kept as JSON (scans,
   reviews, tasks, checks) are written out the way the page shows them. */
const sevWord = v => { const k = String(v || "").toLowerCase(); return k ? k.charAt(0).toUpperCase() + k.slice(1) : ""; };
const mdCell = v => String(v ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
function mdOf(v, depth = 0) {  // any JSON, readable: lists, tables for lists of flat objects, labelled fields
  if (v == null || v === "") return "";
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return "_None_";
    if (v.every(x => x == null || typeof x !== "object")) return v.map(x => `- ${x}`).join("\n");
    const keys = [...new Set(v.flatMap(x => Object.keys(x || {})))];
    if (keys.length <= 6 && v.every(x => Object.values(x || {}).every(y => y == null || typeof y !== "object")))
      return `| ${keys.map(label).join(" | ")} |\n| ${keys.map(() => "---").join(" | ")} |\n${v.map(x => `| ${keys.map(k => mdCell(x[k])).join(" | ")} |`).join("\n")}`;
    return v.map((x, i) => `${"#".repeat(Math.min(6, depth + 3))} ${i + 1}\n\n${mdOf(x, depth + 1)}`).join("\n\n");
  }
  return Object.entries(v).filter(([, x]) => x != null && x !== "" && !(Array.isArray(x) && !x.length)).map(([k, x]) =>
    typeof x === "object" ? `**${label(k)}**\n\n${mdOf(x, depth + 1)}` : `**${label(k)}:** ${x}`).join("\n\n");
}
function findingMd(f) {
  const ev = [].concat(f.evidence || []).map(String);
  const head = f.title || f.finding || f.message || (f.type === "vuln" && f.item ? `${f.item} has a known vulnerability (${f.id})` : ev[0] && f.type === "code" ? ev[0] : f.item || f.id) || "Finding";
  const more = f.title ? f.detail || f.finding || f.message : f.detail;
  const where = f.file ? f.file + (f.line ? ":" + f.line : "") : f.where || f.package || f.target || "";
  const tags = [sevWord(f.severity), f.blocking === true ? "must fix before shipping" : "", f.axis ? AXIS[f.axis] || words(f.axis) : ""].filter(Boolean).join(" · ");
  return [`### ${head}`, tags ? `*${tags}*` : "", more || "", f.fix ? `**What to do:** ${f.fix}` : "", f.reachable ? `**Can an attacker reach it?** ${f.reachable}` : "",
    f.principle && f.principle !== "None" ? `**Based on:** ${f.principle}` : "", where ? `**Where:** \`${where}\`` : "",
    ev.filter(x => /^https?:\/\//.test(x)).map(u => `[Advisory](${u})`).join(" · ")].filter(Boolean).join("\n\n");
}
const findingsMd = (fs, none) => (fs || []).length ? [...fs].sort((a, b) => sevRank(a) - sevRank(b)).map(findingMd).join("\n\n") : `_${none || "Nothing found."}_`;
const taskMd = t => !t || typeof t !== "object" ? "" : [`### ${t.id ? `${t.id} · ` : ""}${t.description || "Task"}`, `_${t.passes ? "Done" : "To do"}_`,
  Array.isArray(t.steps) && t.steps.length ? `**Steps**\n\n${t.steps.map((x, i) => `${i + 1}. ${x}`).join("\n")}` : "",
  t.verification ? `**How we know it works:** ${typeof t.verification === "string" ? t.verification : mdOf(t.verification)}` : "",
  t.notes ? `**Notes:** ${t.notes}` : "", (t.depends_on || []).length ? `**Waits for:** ${t.depends_on.join(", ")}` : ""].filter(Boolean).join("\n\n");
const checksMd = cs => (cs || []).length ? `| Check | Result | Details |\n| --- | --- | --- |\n${cs.map(c => `| ${mdCell(CHECK_NAMES[c.name] || c.name)} | ${c.exit === 0 ? "passed" : c.exit == null ? "not run" : "failed"} | ${mdCell(c.exit ? (c.tail || "").split("\n").slice(-3).join(" ") : "")} |`).join("\n")}` : "_No checks recorded._";
const shipMd = items => items.length ? `| Check | Result | Details |\n| --- | --- | --- |\n${items.map(c => `| ${mdCell(c.check)} | ${c.manual ? "for you to do" : c.status === "n/a" ? "doesn't apply" : c.ok ? "passed" : c.ok == null ? "not run" : "failed"} | ${mdCell(c.detail)} |`).join("\n")}` : "_No checks._";
const MD_VIEWS = {
  "06-review.json": d => [`**Verdict:** ${d.verdict || "?"}`, typeof d.summary === "string" ? d.summary : d.summary ? mdOf(d.summary) : "", "## Findings", findingsMd(d.findings, "The review found nothing to change.")].filter(Boolean).join("\n\n"),
  "05-secure.json": d => [`**Verdict:** ${verdictOf(d.verdict) || "?"}`, d.scope ? `**Checked:** ${d.scope}` : "", "## Findings", findingsMd(d.findings, "No security problems found.")].filter(Boolean).join("\n\n"),
  "05-pentest.json": d => [`**Status:** ${d.status || "?"}`, d.summary || d.conclusion || "", (d.preflight_failures || []).length ? `## Why it didn't run\n\n${d.preflight_failures.map(x => `- ${x}`).join("\n")}` : "",
    d.next_steps ? `## What to do next\n\n${d.next_steps}` : "", (d.findings || []).length ? `## Findings\n\n${findingsMd(d.findings)}` : ""].filter(Boolean).join("\n\n"),
  "tasks.json": d => { const l = Array.isArray(d) ? d : d.tasks || []; return l.length ? l.map(taskMd).join("\n\n") : "_No tasks._"; },
  "ready.json": d => [`**Checks:** ${d.green ? "green" : "red"}`, checksMd(d.checks)].join("\n\n"),
  "07-shipcheck.json": d => [`**Ship check:** ${d.pass ? "pass" : "fail"}`, (d.part_a || {}).note || "", shipMd(shipItems(d))].filter(Boolean).join("\n\n"),
};
function fileMd(name, text) {  // a run file as Markdown
  if (/\.md$/i.test(name)) return frontMatter(text).body.trim();
  if (/\.json$/i.test(name)) {
    let d; try { d = JSON.parse(text); } catch (e) { d = undefined; }
    if (d !== undefined) { const v = MD_VIEWS[name.split("/").pop()]; return v ? v(d) : mdOf(d); }
  }
  return "```\n" + text + "\n```";
}
const EXPORTS = {};
let exportSeq = 0;
/* An Export button; `make` returns {title, md} (or a promise of it) when the user picks a format */
function exportBtn(make, id) {
  const k = id || "x" + (++exportSeq);
  EXPORTS[k] = make;
  return `<button class="btn small xp-btn" data-export="${k}" aria-haspopup="menu" title="Export as Markdown or PDF">${icon("download")}Export</button>`;
}
/* Headings in an included document, pushed down `by` levels so they sit under its section (code blocks left alone) */
function demote(text, by) {
  let fence = false;
  return String(text || "").split("\n").map(l => { if (/^\s*```/.test(l)) fence = !fence; return !fence && /^#{1,6}\s/.test(l) ? "#".repeat(Math.min(6, l.match(/^#+/)[0].length + by)) + l.replace(/^#+/, "") : l; }).join("\n");
}
const exportName = t => (String(t || "export").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "export");
function exportHeader(title) { return `${repoName() ? `${repoName()} · ` : ""}exported ${new Date().toLocaleString()} from LFG`; }
async function exportAs(how, x) {
  const body = `# ${x.title}\n\n_${exportHeader(x.title)}_\n\n${String(x.md || "").trim()}\n`;
  if (how === "md") return ssDownload(exportName(x.title) + ".md", body);
  if (how === "copy") { await navigator.clipboard.writeText(body); return toastText("Copied as Markdown"); }
  // PDF: a light print view of just this, then the browser's print dialog (Save as PDF)
  let box = $("#print-root");
  if (!box) { box = document.createElement("div"); box.id = "print-root"; document.body.append(box); }
  box.innerHTML = `<article class="print-doc"><header><h1>${esc(x.title)}</h1><p>${esc(exportHeader(x.title))}</p></header><div class="md">${md(String(x.md || ""), true)}</div></article>`;
  document.body.classList.add("printing");
  state.printLight = true;
  await drawDiagrams(box);
  state.printLight = false;
  const was = document.title;
  document.title = exportName(x.title);  // the PDF's suggested file name
  const done = () => { document.body.classList.remove("printing"); box.innerHTML = ""; document.title = was; removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  setTimeout(() => window.print(), 60);
}
function toastText(text) { const t = document.createElement("div"); t.className = "xp-toast"; t.textContent = text; document.body.append(t); setTimeout(() => t.remove(), 1600); }
document.addEventListener("click", async e => {
  const item = e.target.closest("[data-xp-how]"), btn = e.target.closest("[data-export]"), menu = $(".xp-menu");
  if (item) {
    const make = EXPORTS[item.closest(".xp-menu").dataset.for]; menu.remove();
    if (!make) return;
    try { await exportAs(item.dataset.xpHow, await make()); } catch (err) { alert(`Couldn't export: ${err.message || err}`); }
    return;
  }
  if (menu && !e.target.closest(".xp-menu")) menu.remove();
  if (!btn) return;
  e.preventDefault();
  const r = btn.getBoundingClientRect(), m = document.createElement("div");
  m.className = "xp-menu"; m.dataset.for = btn.dataset.export; m.setAttribute("role", "menu");
  m.innerHTML = `<button role="menuitem" data-xp-how="md">${icon("download")}Markdown file (.md)</button><button role="menuitem" data-xp-how="pdf">${icon("docs")}PDF</button><button role="menuitem" data-xp-how="copy">${icon("copy")}Copy as Markdown</button>`;
  document.body.append(m);
  m.style.top = `${r.bottom + 6 + window.scrollY}px`; m.style.left = `${Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + window.scrollX}px`;
});

/* Skill and rule files start with a YAML header; show its description, not the YAML */
function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(String(text || ""));
  if (!m) return { meta: {}, body: String(text || "") };
  const meta = {};
  let key = null;  // "key: value", or "key: >" / "key: |" followed by indented lines
  m[1].split("\n").forEach(l => {
    const k = /^([\w-]+):\s*(.*)$/.exec(l);
    if (k) { key = k[1]; meta[key] = /^[>|][-+]?$/.test(k[2]) ? "" : k[2].replace(/^["']|["']$/g, ""); }
    else if (key && /^\s+\S/.test(l)) meta[key] = (meta[key] ? meta[key] + " " : "") + l.trim();
  });
  return { meta, body: text.slice(m[0].length) };
}
// Knowledge entries open their full text: one listener for the page, so lazily drawn tabs need no wiring.
const openKnow = e => {
  const li = e.target.closest && e.target.closest("[data-kn]");
  if (!li || (e.type === "keydown" && e.key !== "Enter")) return;
  const make = (state.know || [])[+li.dataset.kn];
  if (make) openDrawer(...make());
};
document.addEventListener("click", openKnow);
document.addEventListener("click", async e => {  // [data-copy="<id>"]: copy that element's text
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  const el = document.getElementById(b.dataset.copy);
  try { await navigator.clipboard.writeText(el ? el.textContent : ""); b.textContent = "Copied"; } catch (err) { b.textContent = "Select and copy"; }
  setTimeout(() => (b.textContent = "Copy"), 1600);
});
document.addEventListener("keydown", openKnow);

async function checkUpdates() {
  const box = $("#update-banner");
  if (!box) return;
  let upd;
  try { upd = await api("updates"); } catch (e) { return; }
  if (!upd || !upd.update_available) return;
  let dismissed = null;
  try { dismissed = localStorage.getItem("lfg.update.dismissed"); } catch (e) { /* ignore */ }
  if (dismissed === upd.upstream) return;
  box.innerHTML = `<div class="promo" role="region" aria-label="Update available">
    <div class="grow">
      <div class="promo-title"><span class="tag">Update</span> LFG ${esc(upd.upstream)} is available</div>
      <div class="promo-text">You have ${esc(upd.current)}. <button class="btn small primary" data-update-open>See what's new and update</button></div>
      ${upd.notes ? `<details class="promo-notes"><summary>What's new</summary><div class="md">${md(upd.notes)}</div></details>` : ""}
    </div>
    <button class="icon-btn" id="update-close" aria-label="Close" title="Don't show for this version">&times;</button>
  </div>`;
  $("#update-close", box).onclick = () => {
    try { localStorage.setItem("lfg.update.dismissed", upd.upstream); } catch (e) { /* ignore */ }
    box.innerHTML = "";
  };
}

function wireOnboarding(root) {
  const saveBtn = $("#onboard-save", root);
  const skipBtn = $("#onboard-skip", root);
  const msgEl = $("#onboard-msg", root);
  if (!saveBtn) return;
  const count = () => { const n = $$("[data-feature]", root).filter(c => c.checked).length; $("#wl-count", root).textContent = `${n} selected`; };
  $$("[data-feature]", root).forEach(c => c.addEventListener("change", count)); count();
  saveBtn.onclick = async () => {
    saveBtn.disabled = true; saveBtn.textContent = "Saving…";
    const selected = $$("[data-feature]", root).filter(c => c.checked).map(c => c.dataset.feature);
    const r = await save("onboarding_save", { features: selected });
    if (r.ok) {
      state.pages = r.pages || NAV.map(p => p[0]);
      renderNav("sessions");
      state.pendingTour = "page-sessions";
      location.hash = "#sessions";
    } else {
      saveBtn.disabled = false; saveBtn.textContent = "Start with these";
      if (msgEl) saidMsg(msgEl, r);
    }
  };
  skipBtn.onclick = async () => {
    skipBtn.disabled = true;
    const r = await save("onboarding_save", { skip: true });
    if (r.ok) {
      state.pages = NAV.map(p => p[0]);
      renderNav("sessions");
      state.pendingTour = "page-sessions";
      location.hash = "#sessions";
    } else {
      skipBtn.disabled = false;
      if (msgEl) saidMsg(msgEl, r);
    }
  };
}

function wire(root) {
  $$("[data-run-file]", root).forEach(a => a.onclick = async e => {
    e.preventDefault();
    const [run, f] = JSON.parse(a.dataset.runFile);
    const d = await api("file", { run, f });
    openDrawer(a.textContent, renderFile(f, d.text), { title: `${a.textContent} · ${run}`, md: fileMd(f, d.text) });
  });
  $$("[data-rule-module]", root).forEach(a => a.onclick = e => {
    e.preventDefault();
    const m = (state.rules.modules || []).find(x => x.name === a.dataset.ruleModule);
    if (m) openDrawer(words(m.name), renderFile(m.name + ".md", m.text));
  });
  wireSettings(root);
  wireMap(root);
  $$("[data-run-checks]", root).forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = "Starting…";
    const r = await save("run_checks", { repo: state.repo, run: b.dataset.runChecks });
    if (!r.ok) { b.disabled = false; b.textContent = "Run checks again"; alert(String(r.why || "Couldn't start the checks.").replace(/`/g, "")); return; }
    state.cache = {}; route();
  });
  $$("[data-run-needed]", root).forEach(b => b.onclick = async () => {
    b.disabled = true;
    const r = await save("run_needed", { repo: state.repo, run: b.dataset.run, needed: b.dataset.runNeeded === "1" });
    if (!r.ok) { b.disabled = false; return alert(String(r.why || "Not saved.")); }
    state.cache = {}; route();
  });
  if ($("[data-checks-running]", root)) setTimeout(() => { if (document.body.contains(root) && $("[data-checks-running]", root)) { state.cache = {}; route(); } }, 10000);
  if ($("[data-run-working]", root)) setTimeout(() => { if (document.body.contains(root) && $("[data-run-working]", root)) { state.cache = {}; route(); } }, 8000);
  if ($("[data-spend-pending]", root)) setTimeout(() => { if (document.body.contains(root) && $("[data-spend-pending]", root)) route(); }, 4000);
}

// ------------------------------------------------------------------ rules: hover any mention to see what it means
const RULE_RX = /\b(?:[Rr]ule (\d{1,2})\b|lfg rule ([a-z][a-z-]+))/g;
function ruleTip(num, mod) {
  const R = state.rules;
  if (!R) return "";
  if (num) {
    const r = R.rules.find(x => x.id === num);
    return r ? `Rule ${r.id}: ${r.title}\n${r.summary}` : "";
  }
  const m = R.modules.find(x => x.name === mod);
  return m ? `${words(m.name)}\n${m.summary}` : "";
}
function decorateRules(root) {
  if (!state.rules || !root || root.nodeType !== 1 || root.closest(".rule-ref, textarea, script, style, option")) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: t => (t.parentElement.closest(".rule-ref, textarea, script, style, option, select") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const hits = [];
  for (let t = walk.nextNode(); t; t = walk.nextNode()) { RULE_RX.lastIndex = 0; if (RULE_RX.test(t.data)) hits.push(t); }
  for (const t of hits) {
    const frag = document.createDocumentFragment();
    let last = 0;
    RULE_RX.lastIndex = 0;
    for (const m of t.data.matchAll(RULE_RX)) {
      const tip = ruleTip(m[1], m[2]);
      if (!tip) continue;
      frag.append(t.data.slice(last, m.index));
      const span = document.createElement("span");
      span.className = "rule-ref"; span.dataset.tip = tip; span.textContent = m[0];
      frag.append(span);
      last = m.index + m[0].length;
    }
    if (!last) continue;
    frag.append(t.data.slice(last));
    t.replaceWith(frag);
  }
}
function mountRuleTips() {
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(decorateRules))).observe(document.body, { childList: true, subtree: true });
  decorateRules(document.body);
  const tip = document.createElement("div");
  tip.id = "tip"; tip.hidden = true; document.body.append(tip);
  document.addEventListener("mouseover", e => {
    const el = e.target.closest && e.target.closest("[data-tip]");
    if (!el) { tip.hidden = true; return; }
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect(), w = Math.min(360, window.innerWidth - 16);
    tip.style.maxWidth = w + "px";
    tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    const below = r.bottom + 6, h = tip.offsetHeight;
    tip.style.top = (below + h > window.innerHeight ? r.top - h - 6 : below) + "px";
  });
  window.addEventListener("scroll", () => (tip.hidden = true), true);
}

// ------------------------------------------------------------------ settings (the only writes)
const editKey = () => localStorage.getItem("lfg.editKey") || "";
async function isUnlocked() { return true; }  // editing is always on; the server only takes changes from this page
async function save(what, body) {
  try {
    const r = await fetch(`/api/save/${what}`, { method: "POST", body: JSON.stringify(body),
      headers: lfgHeaders({ "X-LFG-Key": editKey(), "Content-Type": "application/json" }) });
    return staleServer(await r.json());
  } catch (e) { return { ok: false, why: e.message }; }
}
function saidMsg(el, d, okText) {
  el.className = "save-msg " + (d.ok ? "ok" : "bad");
  el.innerHTML = d.ok ? esc(okText || "Saved.") + [].concat(d.notes || [], d.note || []).map(x => " " + fmtWhy(x)).join("") : fmtWhy(d.why || "Not saved.");
}
function fieldInput(f, locked) {
  const id = `cfg-${f.key}`, dis = locked ? "disabled" : "", v = f.value;
  if (f.type === "bool") return `<span class="tgl-wrap"><input type="checkbox" id="${id}" data-cfg="${esc(f.key)}" ${v ? "checked" : ""} ${dis} role="switch"><span class="tgl"></span></span>`;
  if (f.type === "model") return modelPicker(v, { label: false, attr: `id="${id}" data-cfg="${esc(f.key)}" ${dis}` });
  if (f.type === "choice") return `<select id="${id}" data-cfg="${esc(f.key)}" ${dis}>${f.options.map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  if (f.type === "int") return `<input type="number" id="${id}" data-cfg="${esc(f.key)}" min="${f.min}" max="${f.max}" value="${esc(v)}" ${dis}>`;
  const val = Array.isArray(v) ? v.join(", ") : v ?? "";
  return `<input type="text" id="${id}" data-cfg="${esc(f.key)}" value="${esc(val)}" ${dis}>`;
}
/* General settings, grouped by what they're for; the model choices get their own card */
const SET_GROUPS = [
  ["How LFG works", "What Claude may do, how big a change can be for each lane, and the line LFG adds to replies.", k => /^(guard|lanes|replies|graphs)\./.test(k)],
  ["Agent models", "Which Claude model each of LFG's agents uses.", k => k.startsWith("models.")],
  ["Dashboard and disk space", "", k => /^(ui|storage)\./.test(k)],
];
const settingRow = (f, unlocked) => `<label class="set-row" for="cfg-${esc(f.key)}"><div><div class="set-label">${esc(f.label.replace(/^Model:\s*/, "").replace(/-/g, " ").replace(/^./, c => c.toUpperCase()))}</div>${f.help ? `<div class="set-help">${esc(f.help)}</div>` : ""}</div><div class="set-input">${fieldInput(f, !unlocked)}</div></label>`;
function settingsGroups(cfg, unlocked) {
  const fields = cfg.fields.filter(f => !f.owner && f.key !== "updates.auto_check"), used = new Set();
  const row = f => settingRow(f, unlocked);
  const card = (title, note, list) => list.length ? `<div class="set-section"><h4>${esc(title)}</h4>${note ? `<p class="muted">${esc(note)}</p>` : ""}${list.some(f => f.type === "model") ? `<p class="model-key muted small set-model-key"><span>✓ works on your Claude account · models your Claude Code can't run are left out once checked</span> · <a href="#" data-model-check>Check which models work</a></p>` : ""}${list.map(row).join("")}</div>` : "";
  let out = SET_GROUPS.map(([t, n, test]) => { const list = fields.filter(f => test(f.key)); list.forEach(f => used.add(f.key)); return card(t, n, list); }).join("");
  out += card("Other", "", fields.filter(f => !used.has(f.key)));
  return out;
}
const AP_THEMES = {
  light: [["lfg", "LFG", "Soft white, cool ink", ["#f6f8fc", "#ffffff", "#0e1729", "#2563eb", "#f1f4fa"]],
    ["paper", "Paper", "Warm neutral, easy on the eyes", ["#fbfaf7", "#ffffff", "#2b2a26", "#2563eb", "#f6f4ef"]],
    ["mist", "Mist", "Cool grey, crisp contrast", ["#f4f5f7", "#ffffff", "#111318", "#2563eb", "#eceef2"]]],
  dark: [["midnight", "Midnight", "Deep navy with an accent glow", ["#070b14", "#0d1424", "#e6ebf5", "#3b82f6", "#0a101e"]],
    ["graphite", "Graphite", "Neutral grey, no tint", ["#111214", "#18191c", "#ececee", "#3b82f6", "#141518"]],
    ["carbon", "Carbon", "True black for OLED screens", ["#000000", "#0a0a0b", "#f2f2f3", "#3b82f6", "#050506"]]],
};
const AP_ACCENTS = [["orange", "#ea580c"], ["blue", "#2563eb"], ["violet", "#7c3aed"], ["green", "#059669"], ["rose", "#e11d48"]];
function settingsAppearance() {
  const a = apRead();
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button class="pill${a[k] === v ? " on" : ""}" data-ap="${k}" data-v="${v}">${t}</button>`).join("")}</div>`;
  const card = (kind, [id, name, about, [pg, sf, tx, , sd]]) => `<button class="ap-theme${a[kind] === id ? " on" : ""}" data-ap="${kind}" data-v="${id}" style="--p:${pg}">
    <span class="ap-prev" style="background:${pg}"><i class="s" style="background:${sd}"></i><span class="c" style="background:${sf};box-shadow:0 0 0 1px ${tx}1a"><b style="background:${tx}"></b><b style="background:${tx}55"></b><b class="a" style="background:var(--blue)"></b></span></span>
    <span class="ap-name">${esc(name)}<span class="muted">${esc(about)}</span></span></button>`;
  const row = (label, help, ctl) => `<div class="set-row"><div><div class="set-label">${label}</div>${help ? `<div class="set-help">${help}</div>` : ""}</div><div class="set-input">${ctl}</div></div>`;
  if (LUXE_EMBED) return settingsAppearanceLuxe(a, seg, row);
  return `<div class="set-section"><h4>Mode</h4>${row("Light or dark", "System follows your computer's setting.", seg("mode", [["system", "System"], ["light", "Light"], ["dark", "Dark"]]))}</div>
    <div class="set-section"><h4>Light theme</h4><div class="ap-grid">${AP_THEMES.light.map(t => card("light", t)).join("")}</div><p class="muted small">Used in light mode.</p></div>
    <div class="set-section"><h4>Dark theme</h4><div class="ap-grid">${AP_THEMES.dark.map(t => card("dark", t)).join("")}</div><p class="muted small">Used in dark mode.</p></div>
    <div class="set-section"><h4>Sky</h4><p class="muted small">A very faint backdrop behind your pages. It never sits behind text or cards.</p>
      <div class="sky-grid">${((window.lfgSky && window.lfgSky.list) || [["none", "None"]]).map(([v, l]) =>
        `<button class="sky-opt${(a.sky || "none") === v ? " on" : ""}" data-ap="sky" data-v="${v}">${v === "none" ? '<span class="sky-prev sky-p-none"></span>' : `<canvas class="sky-prev" data-sky-prev="${v}"></canvas>`}<span>${l}</span></button>`).join("")}</div></div>
    <div class="set-section"><h4>Look and feel</h4>
      ${row("Accent colour", "Buttons, links, selection and focus.", `<div class="ap-acc">${AP_ACCENTS.map(([v, c]) => `<button class="${a.accent === v ? "on" : ""}" data-ap="accent" data-v="${v}" style="background:${c}" title="${v}" aria-label="${v}"></button>`).join("")}</div>`)}
      ${row("Density", "Compact fits more rows on screen.", seg("density", [["comfortable", "Comfortable"], ["compact", "Compact"]]))}
      ${row("Text size", "", seg("text", [["s", "Small"], ["m", "Default"], ["l", "Large"]]))}
      ${row("Material", window.__LFG_DESKTOP__ ? "Glass lets your desktop show softly through the sidebar, bars and menus." : "Glass makes the sidebar, bars and menus frosted and translucent.", seg("material", [["glass", "Glass"], ["solid", "Solid"]]))}
      ${row("Background glow", "The faint coloured light behind the page.", seg("glow", [["on", "On"], ["off", "Off"]]))}
      ${row("Motion", "Animations and transitions.", seg("motion", [["on", "On"], ["off", "Reduced"]]))}
    </div>
    <div class="set-actions"><button class="btn" data-ap-reset>Reset to default</button><span class="muted small">Saved in this browser.</span></div>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-ap]");
  if (b) { apSet(b.dataset.ap, b.dataset.v); $$(`[data-ap="${b.dataset.ap}"]`).forEach(x => x.classList.toggle("on", x === b)); return; }
  if (e.target.closest("[data-ap-reset]")) { try { localStorage.removeItem("lfg.appearance"); } catch (err) { /* ignore */ } apApply(); apFavicon(); route({ soft: true }); }
});
/* LFG Luxe: always dark graphite. The finish is Luxe's metal (also at its top right); the sky is drawn in silver. */
function settingsAppearanceLuxe(a, seg, row) {
  let fin = "gold";
  try { fin = localStorage.getItem("lfg.luxe.accent") || "gold"; } catch (e) { /* private window */ }
  return `<div class="set-section"><h4>Sky</h4><p class="muted small">A very faint backdrop, always in silver in LFG Luxe.</p>
      <div class="sky-grid">${((window.lfgSky && window.lfgSky.list) || [["none", "None"]]).map(([v, l]) =>
        `<button class="sky-opt${(a.sky || "none") === v ? " on" : ""}" data-ap="sky" data-v="${v}">${v === "none" ? '<span class="sky-prev sky-p-none"></span>' : `<canvas class="sky-prev" data-sky-prev="${v}"></canvas>`}<span>${l}</span></button>`).join("")}</div></div>
    <div class="set-section"><h4>Look and feel</h4>
      ${row("Finish", "The metal on what the AI does and on Ship. Also at the top right of LFG Luxe.", `<div class="ap-acc">${LUXE_FINISHES.map(([v, c]) => `<button class="${fin === v ? "on" : ""}" data-luxe-finish="${v}" style="background:linear-gradient(135deg, #fff8, ${c} 50%, #0006)" title="${v}" aria-label="${v}"></button>`).join("")}</div>`)}
      ${row("Density", "Compact fits more rows on screen.", seg("density", [["comfortable", "Comfortable"], ["compact", "Compact"]]))}
      ${row("Text size", "", seg("text", [["s", "Small"], ["m", "Default"], ["l", "Large"]]))}
      ${row("Motion", "Animations and transitions.", seg("motion", [["on", "On"], ["off", "Reduced"]]))}
    </div>
    <div class="set-actions"><button class="btn" data-ap-reset>Reset to default</button><span class="muted small">Saved in this browser, for LFG Luxe and LFG Lite.</span></div>`;
}
document.addEventListener("click", e => {
  const f = e.target.closest("[data-luxe-finish]");
  if (!f) return;
  try { if (window.parent && window.parent !== window && window.parent.__luxeFinish) window.parent.__luxeFinish(f.dataset.luxeFinish); else localStorage.setItem("lfg.luxe.accent", f.dataset.luxeFinish); } catch (err) { /* */ }
  $$("[data-luxe-finish]").forEach(x => x.classList.toggle("on", x === f));
});
addEventListener("lfg-luxe-finish", () => {  // the finish changed at Luxe's top right
  let fin = "";
  try { fin = localStorage.getItem("lfg.luxe.accent") || ""; } catch (e) { /* */ }
  $$("[data-luxe-finish]").forEach(x => x.classList.toggle("on", x.dataset.luxeFinish === fin));
  if (window.lfgSky && window.lfgSky.apply) window.lfgSky.apply();
});
function settingsSidebar() {
  return `<div class="set-section"><h4>Sidebar</h4>
    <div class="set-row"><div><div class="set-label">Pages and their order</div><div class="set-help">Drag pages in the sidebar to reorder them. Right-click a page to hide it (it moves under More) or show it again. ⌘1–⌘9 follow your order.</div></div>
      <div class="set-input"><button class="btn" data-nav-reset>Reset sidebar</button></div></div></div>`;
}
document.addEventListener("click", e => {
  if (!e.target.closest("[data-nav-reset]")) return;
  try { localStorage.removeItem("lfg.nav.order"); } catch (err) { /* ignore */ }
  state.navLayout = sidebarLayout(); saveSidebarLayout(state.navLayout);
  renderNav((location.hash.slice(1) || "sessions").split("/")[0]);
  if (typeof toastText === "function") toastText("Sidebar reset");
});
function settingsGeneral() {
  const { cfg, unlocked } = state.settings;
  return `${settingsSidebar()}
    <div class="set-section"><h4>Features</h4><p class="muted">Pick what you use; feature packs add their own settings on the Integrations page.</p>
      <div id="features-section"><div class="loading">Loading features…</div></div>
      <p class="muted small" style="margin-top:8px"><a href="#onboarding">Run the welcome again</a></p>
    </div>
    <div class="set-section"><h4>Updates</h4>
      ${cfg.fields.filter(f => f.key === "updates.auto_check").map(f => settingRow(f, unlocked)).join("")}
      <div class="row" style="padding: 10px 0 4px"><button class="btn" id="check-updates-btn" ${!unlocked ? "disabled" : ""}>Check for updates</button><span id="updates-msg" class="save-msg ml"></span></div>
    </div>
    ${settingsGroups(cfg, unlocked)}
    <div class="set-actions"><button class="btn primary" id="cfg-save" ${unlocked ? "" : "disabled"}>Save</button><span class="save-msg" id="cfg-msg"></span></div>`;
}
function wireSidebarSettings() { /* the sidebar's own editor does this now */ }
function settingsSkills() {
  const { sk } = state.settings;
  return `<div class="skill-edit"><nav>${sk.skills.map(x => `<a href="#" data-skill="${esc(x.name)}" title="${esc(x.description)}">/lfg:${esc(x.name)}${x.edited ? '<span class="tag">edited</span>' : ""}</a>`).join("")}</nav>
    <div class="grow"><div id="skill-editor">${empty("Pick a skill to read or change it", "Your changes survive updates and apply to new Claude Code sessions.")}</div></div></div>`;
}
function settingsClaude() {
  const { cm, unlocked } = state.settings;
  return `<div class="row"><p class="muted grow">Your own instructions for every Claude Code session (<code>~/.claude/CLAUDE.md</code>). They always win over LFG, and LFG never writes to this file.${cm.has_lfg_section ? " It still has a block an older LFG added: Settings → Claude Code can remove it." : ""}</p>${unlocked ? '<button class="btn" id="cm-edit">Change</button>' : ""}</div>
    <div id="cm-read" class="box pad md">${md(cm.text)}</div>
    <div id="cm-write" hidden><p class="muted small">Written in Markdown.</p><textarea class="editor" id="cm-text" spellcheck="false">${esc(cm.text)}</textarea>
    <div class="set-actions"><button class="btn primary" id="cm-save">Save</button><button class="btn" id="cm-cancel">Cancel</button><span class="save-msg" id="cm-msg"></span></div></div>`;
}
function settingsRules() {
  const R = state.rules || { rules: [], modules: [] }, un = state.settings.unlocked;
  const rows = R.rules.map(r => `<li><span class="muted nowrap">${esc(r.id)}.</span><div class="grow"><div class="title">${esc(r.title)}</div><div class="meta">${esc(r.summary)}</div></div></li>`).join("");
  const tag = m => m.yours ? '<span class="tag">yours</span>' : m.edited ? '<span class="tag">edited</span>' : "";
  return `<div class="set-section" style="margin-top:0"><h4>Guidance agents read</h4>
    <p class="muted">Agents load these with <code>lfg rule &lt;name&gt;</code>. ${un ? "Change any of them in Markdown, or add your own: every new Claude Code session is told to follow rules you add." : "Unlock editing to change them or add your own."}</p>
    <div class="skill-edit"><nav>${R.modules.map(m => `<a href="#" data-rule="${esc(m.name)}" title="${esc(m.summary)}">${esc(words(m.name))}${tag(m)}</a>`).join("")}${un ? '<a href="#" data-rule-new class="add">+ Add a rule</a>' : ""}</nav>
    <div class="grow"><div id="rule-editor">${empty("Pick a rule to read or change it", "Your changes survive updates. A copy is kept every time you save.")}</div></div></div></div>
    <div class="set-section"><h4>Safety rules</h4><p class="muted">What every LFG session must follow. LFG enforces these in code, so they can't be changed or switched off here.</p>
    <div class="box"><ul class="list">${rows}</ul></div></div>`;
}
async function reloadRules(pick) {
  state.rules = await api("rules");
  const body = $("#settings-body");
  if (body) { body.innerHTML = settingsRules(); wire(body); }
  if (pick) { $$("[data-rule]").forEach(x => x.classList.toggle("on", x.dataset.rule === pick)); showRule(pick); }
}
function wireRules(root) {
  $$("[data-rule]", root).forEach(a => a.onclick = e => {
    e.preventDefault();
    $$("[data-rule], [data-rule-new]", root).forEach(x => x.classList.toggle("on", x === a));
    showRule(a.dataset.rule);
  });
  const nw = $("[data-rule-new]", root);
  if (nw) nw.onclick = e => {
    e.preventDefault();
    $$("[data-rule], [data-rule-new]", root).forEach(x => x.classList.toggle("on", x === nw));
    newRule();
  };
}
function newRule() {
  const box = $("#rule-editor");
  box.innerHTML = `<p><b>Add a rule</b></p><p class="muted small">Give it a short name (lowercase, dashes) and write it in Markdown. Agents read it with <code>lfg rule &lt;name&gt;</code>, and new sessions are told to follow it.</p>
    <label class="set-label" for="rule-name">Name</label><input type="text" id="rule-name" placeholder="api-style" maxlength="41" style="width:100%;margin:4px 0 12px">
    <textarea class="editor" id="rule-text" spellcheck="false"># api-style: one line saying what this rule is about

- What to always do
- What never to do, and why
</textarea>
    <div class="set-actions"><button class="btn primary" id="rule-save">Add</button><span class="save-msg" id="rule-msg"></span></div>`;
  $("#rule-save").onclick = async () => {
    const name = $("#rule-name").value.trim().toLowerCase();
    if ((state.rules?.modules || []).some(m => m.name === name) && !confirm(`A rule called "${name}" already exists. Replace its text with this?`)) return;
    const r = await save("rule", { name, text: $("#rule-text").value });
    saidMsg($("#rule-msg"), r);
    if (r.ok) reloadRules(r.saved);
  };
}
function showRule(name) {
  const box = $("#rule-editor"), un = state.settings.unlocked;
  const m = (state.rules?.modules || []).find(x => x.name === name);
  if (!m) { box.innerHTML = empty("Rule not found", ""); return; }
  const undo = m.yours ? '<button class="btn danger" id="rule-reset">Delete this rule</button>' : m.edited ? '<button class="btn" id="rule-reset">Undo my changes</button>' : "";
  box.innerHTML = `<div class="row" style="margin-bottom:8px"><b>${esc(words(name))}</b>${m.yours ? '<span class="tag">added by you</span>' : m.edited ? '<span class="tag">edited by you</span>' : ""}<span class="grow"></span>${un ? '<button class="btn" id="rule-edit">Change</button>' : ""}</div>
    <div id="rule-read"><p class="muted small">Agents read this with <code>lfg rule ${esc(name)}</code>.</p><div class="md">${md(m.text)}</div></div>
    <div id="rule-write" hidden><p class="muted small">Written in Markdown.</p>
    <textarea class="editor" id="rule-text" spellcheck="false">${esc(m.text)}</textarea>
    <div class="set-actions"><button class="btn primary" id="rule-save">Save</button><button class="btn" id="rule-cancel">Cancel</button>${undo}<span class="save-msg" id="rule-msg"></span></div></div>`;
  const mode = edit => { $("#rule-read").hidden = edit; $("#rule-write").hidden = !edit; if ($("#rule-edit")) $("#rule-edit").hidden = edit; };
  if ($("#rule-edit")) $("#rule-edit").onclick = () => mode(true);
  $("#rule-cancel").onclick = () => showRule(name);
  $("#rule-save").onclick = async () => {
    const r = await save("rule", { name, text: $("#rule-text").value });
    saidMsg($("#rule-msg"), r);
    if (r.ok) reloadRules(name);
  };
  const rs = $("#rule-reset");
  if (rs) rs.onclick = async () => {
    if (!confirm(m.yours ? `Delete the rule "${name}"? A copy is kept in LFG's backups.` : `Put "${name}" back to how LFG ships it? A copy of your version is kept.`)) return;
    const r = await save("rule_reset", { name });
    if (!r.ok) return saidMsg($("#rule-msg"), r);
    reloadRules(r.deleted ? null : name);
    if (r.deleted) $("#rule-editor").innerHTML = empty("Rule deleted", "A copy is kept in LFG's backups.");
  };
}
// ------------------------------------------------------------------ settings → Claude Code (LFG's footprint, all undoable)
/* Dictate's own options, right on its pack row */
function dictateControls(o, dis) {
  if (o.preview) dis = "disabled";
  return `<div class="dictate-opts${o.preview ? " preview" : ""}">${o.preview ? '<div class="preview-note">These controls work once Dictate is on.</div>' : ""}
    <label>Shortcut <select data-dict="dictate.shortcut" ${dis}>${o.shortcuts.map(([k, l]) => `<option value="${esc(k)}" ${k === o.shortcut ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
    <label>Put text in by <select data-dict="dictate.insert" ${dis}><option value="paste" ${o.insert === "paste" ? "selected" : ""}>Pasting</option><option value="type" ${o.insert === "type" ? "selected" : ""}>Typing</option></select></label>
    <label class="row"><input type="checkbox" data-dict="dictate.cleanup" ${o.cleanup ? "checked" : ""} ${dis}><span>Clean up with Claude <span class="meta">· removes filler words; sends the text (never audio) to Claude</span></span></label>
    <a href="#" class="small" data-tour-start="${o.preview ? "dictate-intro" : "dictate"}">Take the tour</a>
  </div>`;
}
function settingsClaudeCode() {
  return '<div id="cc-box"><div class="loading">Looking at your Claude Code setup…</div></div>';
}
let ccTimer = null;
const where = r => r.root.replace(/^\/Users\/[^/]+/, "~");
async function loadClaudeCode() {
  const box = $("#cc-box");
  if (!box) return;
  const d = await api("claude"), un = state.settings.unlocked, dis = un ? "" : "disabled";
  const R = d.repos, hr = d.headroom, sc = d.scan;
  const repoRows = R.repos.filter(r => r.exists).map(r => `<li>${dot(r.enabled ? "ok" : "")}<div class="grow"><div class="title">${esc(r.name)}</div><div class="meta">${esc(where(r))}${r.hardened ? " · hardened" : ""}${r.headroom ? " · Headroom" : ""}</div></div>
    ${R.everywhere ? '<span class="muted small">on everywhere</span>' : `<button class="btn small" data-cc="${r.enabled ? "repo_off" : "repo_on"}" data-root="${esc(r.root)}" ${dis}>${r.enabled ? "Turn off" : "Turn on"}</button>`}</li>`).join("");
  const job = name => {
    const j = d.jobs[name];
    return j ? `<div class="meta">${j.status === "running" ? "Installing…" : j.status === "done" ? "Installed." : "Install failed."}</div>${j.log.length ? `<pre class="joblog">${esc(j.log.slice(-12).join("\n"))}</pre>` : ""}` : "";
  };
  const packRows = d.packs.map(p => `<li data-pack="${esc(p.name)}">${dot(p.on ? (p.missing.length ? "warn" : "ok") : "")}<div class="grow"><div class="title">${esc(p.title.replace(" (experimental)", ""))}${p.experimental ? ' <span class="tag">Experimental</span>' : ""}</div><div class="meta">${esc(p.about)}${p.detail ? `<br>${fmtWhy(p.detail)}` : ""}${p.settings ? dictateControls(p.settings, dis) : ""}${p.on && p.missing.length ? ` · missing: ${esc(p.missing.map(m => m.split(":")[1]).join(", "))}` : ""}</div>${job(p.name)}</div>
    ${p.name === "core" ? '<span class="muted small">always on</span>' : p.on && !p.missing.length ? `<button class="btn small" data-cc="pack_remove" data-name="${esc(p.name)}" ${dis}>Turn off</button>` : `<button class="btn small" data-cc="pack_add" data-name="${esc(p.name)}" ${dis || ((d.jobs[p.name] || {}).status === "running" ? "disabled" : "")}>${p.on ? "Install missing" : "Add"}</button>`}</li>`).join("");
  const hrOpts = [["off", "Off"], ["repos", "Only repos where LFG is on"], ["everywhere", "Every Claude Code session"]];
  const hrBlocked = hr.cloud_provider ? `Not available: Claude Code uses ${esc(hr.cloud_provider)} here.` : !hr.installed ? "Add the Headroom pack first." : "";
  const changes = d.changes.length ? `<div class="box"><ul class="list">${d.changes.slice().reverse().map(c => `<li><span class="muted nowrap">#${c.id}</span><div class="grow"><div class="title">${fmtWhy(c.text)}</div><div class="meta">${esc(c.why)} · ${ago(c.ts)}</div></div><button class="btn small" data-cc="change_undo" data-id="${c.id}" ${dis}>Undo</button></li>`).join("")}</ul></div>`
    : `<div class="box calm">${dot("ok")}LFG has changed nothing outside ~/.lfg.</div>`;
  const legacy = d.legacy.length ? `<div class="set-section"><h4>Left over from an older LFG</h4><p class="muted">Older versions changed Claude Code for every session. Each fix below removes exactly what LFG added.</p>
    <div class="box"><ul class="list">${d.legacy.map(l => `<li>${dot("warn")}<div class="grow"><div class="title">${esc(l.title)}</div><div class="meta">${esc(l.fix)}</div></div>${l.default ? `<button class="btn small" data-cc="legacy_fix" data-id="${esc(l.id)}" ${dis}>Fix</button>` : ""}</li>`).join("")}</ul></div></div>` : "";
  box.innerHTML = `<p class="muted">What LFG does to Claude Code, and where. Everything here is recorded and can be undone; nothing outside the repos you pick is touched.</p>
    <span class="save-msg" id="cc-msg"></span>${legacy}
    <div class="set-section" id="cc-where"><h4>Where LFG is on</h4><p class="muted">In other repos Claude Code works exactly as if LFG weren't installed: no skills, hooks or MCP servers.</p>
      <label class="row"><input type="checkbox" data-cc="everywhere" ${R.everywhere ? "checked" : ""} ${dis}> Turn LFG on in every repo <span class="muted small">(not recommended)</span></label>
      <div class="box mt">${repoRows ? `<ul class="list">${repoRows}</ul>` : empty("No repos yet", "Run <code>lfg enable</code> in a repo, or open one in Claude Code after enabling it.")}</div></div>
    <div class="set-section"><h4>Integrations</h4><p class="muted">Feature packs (Headroom, SonarQube, Dictate, pentest with Ollama and Strix, and the rest) and their settings are on the <a href="#integrations">Integrations</a> page.</p></div>
    <div class="set-section"><h4>Safety</h4>
      <div class="box pad"><div class="row">${dot("ok")}<div class="grow"><b>Guard</b><div class="meta">On in every LFG repo: blocks pushes, secret reads, deploys and the rest of the 18 rules (Settings → Rules), and asks you before any commit. Recently blocked: ${d.blocked.length ? d.blocked.slice(0, 3).map(b => `rule ${esc(b.rule)} (${esc(b.tool)})`).join(", ") : "nothing"}.</div></div></div>
      <label class="row mt"><input type="checkbox" data-cc="commits" ${d.allow_commits ? "checked" : ""} ${dis}><span><b>Let Claude commit when I ask</b><span class="meta"> · each commit becomes an approval prompt in Claude Code; pushing, merging, rebasing, PRs, secrets and deploys stay blocked</span></span></label>
      <label class="row mt" id="cc-hardened"><input type="checkbox" data-cc="hardened" ${d.hardened ? "checked" : ""} ${dis}><span><b>Hardened mode</b><span class="meta"> · also add Claude Code deny rules (git commit/push, secret files…) to each LFG repo's <code>.claude/settings.local.json</code>, never to your user settings</span></span></label></div></div>
    <div class="set-section"><h4>MCP servers LFG brings</h4><p class="muted">Only in LFG repos. One that isn't set up stays quiet and offers no tools.</p>
      <div class="box"><ul class="list">${d.mcp.map(m => `<li>${dot(m.ready ? "ok" : "")}<div class="grow"><div class="title">${esc(m.name)}</div><div class="meta">${m.ready ? "ready" : fmtWhy(m.why)}</div></div></li>`).join("")}</ul></div></div>
    <div class="set-section"><h4>Your Claude Code setup <span class="muted small">(read-only; LFG leaves these alone)</span></h4>
      <div class="box"><ul class="list">
        <li><div class="grow"><div class="title">Claude Code ${esc(sc.claude.version || "not found")}</div><div class="meta">${sc.managed_settings ? "Managed by your organisation's policy: " + esc(sc.managed_settings) : "No organisation policy"}${sc.base_url_host ? " · API endpoint " + esc(sc.base_url_host) : ""}</div></div></li>
        <li><div class="grow"><div class="title">Your hooks</div><div class="meta">${sc.user_hooks.length ? esc(sc.user_hooks.join(", ")) : "none"}</div></div></li>
        <li><div class="grow"><div class="title">Your MCP servers (every session)</div><div class="meta">${sc.user_mcp_servers.length ? esc(sc.user_mcp_servers.join(", ")) : "none"}</div></div></li>
        <li><div class="grow"><div class="title">Skills that share a name with LFG's</div><div class="meta">${sc.skill_collisions.length ? sc.skill_collisions.map(x => `<code>/${esc(x)}</code> is yours, LFG's is <code>/lfg:${esc(x)}</code>`).join(" · ") : "none"}</div></div></li>
      </ul></div></div>
    <div class="set-section"><h4>Changes LFG made outside ~/.lfg</h4>${changes}
      <p class="muted small mt">To remove LFG completely, run <code>lfg uninstall</code> in your terminal. It lists everything it will undo before it does anything.</p></div>`;
  $$("[data-dict]", box).forEach(el => el.onchange = async () => {
    el.disabled = true;
    state.ccMsg = await save("config", { values: { [el.dataset.dict]: el.type === "checkbox" ? el.checked : el.value } });
    loadClaudeCode();
  });
  $$("[data-cc]", box).forEach(el => {
    const act = el.dataset.cc, ev = el.type === "checkbox" ? "onchange" : "onclick";
    el[ev] = async () => {
      if (act === "commits") { state.ccMsg = await save("config", { values: { "guard.allow_commits": el.checked } }); loadClaudeCode(); return; }
      const body = act === "everywhere" || act === "hardened" ? { on: el.checked } : act === "headroom" ? { scope: $("#cc-hr").value }
        : { root: el.dataset.root, name: el.dataset.name, id: el.dataset.id };
      if (act === "repo_off" && !confirm(`Turn LFG off in ${el.dataset.root}? Its graphs and runs are kept.`)) return;
      if (act === "everywhere" && el.checked && !confirm("Turn LFG on in every repo, including ones you never set up? Each repo can't opt out while this is on.")) { el.checked = false; return; }
      el.disabled = true;
      state.ccMsg = await save(act, body);
      loadClaudeCode();
    };
  });
  if (state.ccMsg) { saidMsg($("#cc-msg", box), state.ccMsg, state.ccMsg.ok ? "Done." : ""); state.ccMsg = null; }
  $$("[data-tour-start]", box).forEach(l => l.onclick = e => { e.preventDefault(); startTour(l.dataset.tourStart); });
  if (state.pendingTour && $('[data-pack="dictate"]', box)) { const t = state.pendingTour; state.pendingTour = null; setTimeout(() => startTour(t), 250); }
  clearTimeout(ccTimer);
  if (Object.values(d.jobs).some(j => j.status === "running")) ccTimer = setTimeout(() => { if (document.body.contains(box)) loadClaudeCode(); }, 2000);
}

// ------------------------------------------------------------------ integrations: every tool LFG works with, on one page
async function integrationsPage() {
  const [cfg, unlocked] = await Promise.all([api("settings"), isUnlocked()]);
  state.settings = Object.assign(state.settings || {}, { cfg, unlocked });
  return `${head("Integrations", "The tools LFG works with. Turn one on and its settings appear on its card; everything installs locally and can be turned off again.")}
    ${unlocked ? "" : `<div class="callout">Read-only. To change anything, run <code>lfg ui</code> in your own terminal; it opens this page unlocked.</div>`}
    <span class="save-msg" id="int-msg"></span><div id="int-box"><div class="loading">Checking each integration…</div></div>`;
}
let intTimer = null;
const INT_ICON = { core: "code", knowledge: "knowledge", headroom: "compress", sonarqube: "checks", dictate: "mic", pentest: "target", security: "lock", shipcheck: "box", linear: "issues", github: "branch" };
async function loadIntegrations() {
  const box = $("#int-box");
  if (!box) return;
  const d = await api("integrations"), un = state.settings.unlocked, dis = un ? "" : "disabled";
  const claude = await api("claude").catch(() => ({}));
  state.intOpen = state.intOpen || new Set();
  if (state.pendingTour) state.intOpen.add("dictate");
  const job = name => { const j = d.jobs[name]; return j ? `<div class="int-job"><span class="meta">${j.status === "running" ? "Installing…" : j.status === "done" ? "Installed" : "Install failed"}</span>${j.log.length ? `<pre class="joblog">${esc(j.log.slice(-8).join("\n"))}</pre>` : ""}</div>` : ""; };
  const sw = i => i.fixed || i.name === "core" ? '<span class="muted small nowrap">Always on</span>'
    : `<button class="tgl${i.on ? " on" : ""}" role="switch" aria-checked="${i.on}" aria-label="${i.on ? "Turn off" : "Turn on"} ${esc(i.title)}" data-int-switch="${esc(i.name)}" ${dis || ((d.jobs[i.name] || {}).status === "running" ? "disabled" : "")}></button>`;
  const field = f => `<label class="int-field"><span class="grow"><span class="set-label">${esc(f.label.replace(/^(Headroom|Ship check|SonarQube|Dictate|Pentest|Linear)\s*:?\s*/i, "").replace(/^./, c => c.toUpperCase()))}</span>${f.help ? `<span class="set-help">${esc(f.help)}</span>` : ""}</span>${f.type === "bool" ? `<span class="tgl-wrap"><input type="checkbox" data-cfg="${esc(f.key)}" aria-label="${esc(f.label)}" ${f.value ? "checked" : ""} ${dis}><span class="tgl" aria-hidden="true"></span></span>` : fieldInput(f, !un)}</label>`;
  const extra = i => {
    if (i.name === "headroom" && claude.headroom) {
      const hr = claude.headroom, opts = [["off", "Off"], ["repos", "LFG repos"], ["everywhere", "Every session"]];
      return `<label class="int-field"><span class="grow"><span class="set-label">Route Claude Code through it</span><span class="set-help">${hr.cloud_provider ? `Not available: Claude Code uses ${esc(hr.cloud_provider)} here.` : "New sessions pick it up."}</span></span><select id="int-hr" data-int-act="headroom" ${dis}>${opts.map(([v, l]) => `<option value="${v}" ${v === hr.scope ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    }
    if (i.name === "knowledge") return `<div class="int-acts"><button class="btn small" data-int-act="omnigraph_restart" ${dis}>Restart the servers</button></div>`;
    if (i.name === "sonarqube") return `<div class="int-acts">${/needs a restart/.test(i.status) ? `<button class="btn small primary" data-int-act="sonar_apply" ${dis}>Restart to apply</button>` : ""}<a class="btn small" href="http://127.0.0.1:9000" target="_blank" rel="noopener noreferrer">Open SonarQube ↗</a><span class="muted small">sign in as admin · <code>lfg sonar login</code></span></div>`;
    if (i.name === "dictate" && i.settings) return dictateControls(i.settings, dis);
    if (i.name === "pentest" && i.on) return '<div class="int-sub"><div class="set-label">Local AI models (Ollama)</div><div id="ollama-box"><div class="loading">Asking the local Ollama…</div></div></div>';
    return "";
  };
  const fieldsOf = i => i.name === "dictate" ? [] : i.name === "pentest" ? i.fields.filter(f => f.key !== "pentest.model") : i.fields;
  const hasPanel = i => !!((i.on || i.name === "dictate") && (fieldsOf(i).length || extra(i) || i.missing.length || d.jobs[i.name]));
  const status = i => i.on ? (i.status ? `<span class="int-st ${i.tone === "warn" || i.tone === "bad" ? i.tone : ""}">${fmtWhy(i.status)}</span>` : "")
    : `<span class="int-st">${esc((i.about || "").split(/(?<=\.)\s/)[0].replace(/\.$/, ""))}</span>`;
  const row = i => {
    const open = state.intOpen.has(i.name) && hasPanel(i);
    return `<div class="int-item${open ? " open" : ""}" data-pack="${esc(i.name)}"><div class="int-row"><button class="int-main" ${hasPanel(i) ? `data-int-open="${esc(i.name)}" aria-expanded="${open}"` : "tabindex=\"-1\""} title="${esc(i.about || "")}">${icon(INT_ICON[i.name] || "settings")}<span class="grow"><span class="int-nm">${esc(i.title.replace(/ \((experimental|local)\)/, ""))}${i.experimental ? ' <span class="tag">Experimental</span>' : ""}</span>${status(i)}</span>${hasPanel(i) ? icon(open ? "chevron-up" : "chevron-down", "ico chev") : ""}</button>${sw(i)}</div>
      ${open ? `<div class="int-panel">${i.missing.length && i.on ? `<div class="int-acts"><span class="int-st warn">Missing: ${esc(i.missing.map(m => m.split(":").pop()).join(", "))}</span><button class="btn small" data-cc="pack_add" data-name="${esc(i.name)}" ${dis}>Install missing</button></div>` : ""}${fieldsOf(i).map(field).join("")}${extra(i)}${job(i.name)}</div>` : ""}</div>`;
  };
  box.innerHTML = `<div class="int-list">${d.integrations.map(row).join("")}</div>
    <details class="int-tools"><summary class="muted small">Command-line tools LFG uses</summary><div id="int-tools" class="mt"><div class="loading">Checking…</div></div></details>`;
  const msg = $("#int-msg");
  const said = r => { if (msg) saidMsg(msg, r, r.ok ? "Saved" : ""); };
  $$("[data-int-open]", box).forEach(b => b.onclick = () => { const k = b.dataset.intOpen; state.intOpen.has(k) ? state.intOpen.delete(k) : state.intOpen.add(k); loadIntegrations(); });
  $$("[data-int-switch]", box).forEach(b => b.onclick = async () => {
    const name = b.dataset.intSwitch, on = b.classList.contains("on");
    if (on && !confirm(`Turn off ${name}? Its tools stay installed; you can turn it on again any time.`)) return;
    b.disabled = true; b.classList.toggle("on", !on);
    if (!on) state.intOpen.add(name);
    said(await save(on ? "pack_remove" : "pack_add", { name })); loadIntegrations();
  });
  $$("[data-cfg]", box).forEach(el => el.addEventListener("change", async () => {
    const v = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value;
    const r = await save("config", { values: { [el.dataset.cfg]: v } }); said(r); if (r.ok) loadIntegrations();
  }));
  $$("[data-dict]", box).forEach(el => el.onchange = async () => { el.disabled = true; said(await save("config", { values: { [el.dataset.dict]: el.type === "checkbox" ? el.checked : el.value } })); loadIntegrations(); });
  $$("[data-cc]", box).forEach(b => b.onclick = async () => { b.disabled = true; said(await save(b.dataset.cc, { name: b.dataset.name })); loadIntegrations(); });
  $$("[data-int-act]", box).forEach(b => b[b.tagName === "SELECT" ? "onchange" : "onclick"] = async () => {
    const act = b.dataset.intAct;
    if (act === "sonar_apply" && !confirm("Restart SonarQube with the new setting? It takes a minute or two; your login and results are kept.")) return;
    b.disabled = true; if (b.tagName === "BUTTON") b.textContent = "Working…";
    said(await save(act, act === "headroom" ? { scope: b.value } : {})); loadIntegrations();
  });
  $$("[data-tour-start]", box).forEach(l => l.onclick = e => { e.preventDefault(); startTour(l.dataset.tourStart); });
  if (state.pendingTour && $('[data-pack="dictate"]', box)) { const t = state.pendingTour; state.pendingTour = null; setTimeout(() => startTour(t), 250); }
  if ($("#ollama-box", box)) loadOllama();
  api("tools").then(t => { const el = $("#int-tools"); if (!el) return; const miss = t.tools.filter(x => !x.installed);
    el.innerHTML = miss.length ? `<div class="box"><ul class="list">${miss.map(x => `<li>${dot(x.required ? "bad" : "")}<div class="grow"><div class="title">${esc(x.tool)} is not installed</div><div class="meta">${esc(x.purpose)}</div></div></li>`).join("")}</ul></div>` : `<p class="muted small">All ${n(t.tools.length)} tools are installed.</p>`; });
  clearTimeout(intTimer);
  if (Object.values(d.jobs).some(j => j.status === "running")) intTimer = setTimeout(() => { if (document.body.contains(box)) loadIntegrations(); }, 2000);
}

function settingsTools() {
  return '<div id="tools-box"><div class="loading">Checking…</div></div>';
}
// "MCP: ✔ Connected" (raw `claude mcp list` text) -> "Connected"
const plainDetail = s => (s || "").replace(/MCP:\s*/g, "").replace(/[✔✓✘✗⏸]\uFE0F?\s*/g, "");
async function loadTools() {
  const box = $("#tools-box");
  if (!box) return;
  const d = await api("tools");
  const missing = d.tools.filter(t => !t.installed);
  box.innerHTML = `<p class="muted">Everything LFG connects to, checked ${ago(d.checked_at)}.</p>
    <div class="box"><ul class="list">${d.integrations.map(i => `<li>${dot(i.ok ? "ok" : i.optional ? "" : "bad")}<div class="grow"><div class="title">${esc(i.name)}</div><div class="meta">${esc(plainDetail(i.detail))}</div></div></li>`).join("")}</ul></div>
    <div class="set-section"><h4>Command-line tools</h4>${missing.length
      ? `<div class="box"><ul class="list">${missing.map(t => `<li>${dot(t.required ? "bad" : "")}<div class="grow"><div class="title">${esc(t.tool)} is not installed</div><div class="meta">${esc(t.purpose)}${t.required ? (t.pack === "core" ? " · needed: run lfg setup" : ` · needed by the ${esc(t.pack)} pack: lfg add ${esc(t.pack)}`) : ` · ${esc(t.pack)} pack, not added`}</div></div></li>`).join("")}</ul></div>`
      : `<div class="box calm">${dot("ok")}All ${n(d.tools.length)} tools are installed.</div>`}</div>`;
}
function settingsOllama() {
  return '<div id="ollama-box"><div class="loading">Asking the local Ollama…</div></div>';
}
const gb = v => (v ? `${v} GB` : "—");
function pullBar(name, p) {
  const pc = p.total ? Math.round((100 * p.completed) / p.total) : 0;
  const s = p.error ? `<span class="save-msg bad">${esc(p.error)}</span>` : p.done ? '<span class="save-msg ok">done</span>' : `${esc(p.status)}${p.total ? ` · ${pc}%` : ""}`;
  return `<div class="pull"><div class="row"><b>${esc(name)}</b><span class="muted small">${s}</span></div>${p.done || p.error ? "" : `<div class="bar"><span style="width:${pc}%"></span></div>`}</div>`;
}
let ollamaTimer = null;
async function loadOllama() {
  const box = $("#ollama-box");
  if (!box) return;
  const d = await api("ollama"), un = state.settings.unlocked, dis = un ? "" : "disabled";
  const canPull = un && d.running ? "" : "disabled";
  const pulls = Object.entries(d.pulls || {});
  const use = name => (name === d.current ? `<span class="st">${dot("ok")}In use</span>` : `<button class="btn" data-ollama-use="${esc(name)}" ${dis}>Use</button>`);
  box.innerHTML = `<p class="muted">Security tests (<code>/lfg:pentest</code>) run on a model on this computer, never in the cloud. ${d.running ? "" : fmtWhy(d.why)}</p>
    <div class="row">${dot(d.running ? "ok" : "bad")}<span>${d.running ? "Ollama is running" : "Ollama is not running"}</span><span class="muted small">· model in use: ${d.current ? esc(d.current) : "none yet"}${d.ram_gb ? ` · this computer has ${d.ram_gb} GB memory` : ""}</span></div>
    ${pulls.length ? `<div class="set-section"><h4>Downloading</h4>${pulls.map(([k, p]) => pullBar(k, p)).join("")}</div>` : ""}
    <div class="set-section"><h4>On this computer</h4><div class="box">${table(d.installed, [
      { k: "name", label: "Model", html: r => esc(r.name) }, { k: "size_gb", label: "Size", num: true, html: r => gb(r.size_gb) },
      { k: "use", label: "", html: r => (r.cloud ? '<span class="muted small">cloud model: not allowed</span>' : r.tools ? use(r.name) : '<span class="muted small">can\'t run pentests</span>') },
    ], { filter: false, emptyTitle: "No models yet", emptyBody: d.running ? "Download one below." : "" })}</div></div>
    <div class="set-section"><h4>Download a model</h4><div class="box">${table(d.catalog, [
      { k: "name", label: "Model", html: r => `${esc(r.name)}<div class="sub">${esc(r.note || "")}</div>` },
      { k: "size_gb", label: "Download", num: true, html: r => gb(r.size_gb) },
      { k: "fit", label: "Fits this computer", html: r => ({ fits: `${dot("ok")} Yes`, tight: `${dot("warn")} Just`, "too big": `${dot("bad")} No` }[r.fit] || "—") },
      { k: "act", label: "", html: r => (r.installed ? use(r.name) : `<button class="btn" data-ollama-pull="${esc(r.name)}" ${canPull}>Download</button>`) },
    ], { filter: false })}</div>
      <div class="row mt"><input type="text" id="ollama-name" placeholder="Other model, e.g. qwen3:14b" ${dis}><button class="btn" id="ollama-pull" ${canPull}>Download</button><span class="save-msg" id="ollama-msg"></span></div></div>`;
  mountTables(box);
  const pull = async name => {
    const r = await save("ollama_pull", { name });
    saidMsg($("#ollama-msg"), r, r.ok ? `Downloading ${name}…` : "");
    if (r.ok) loadOllama();
  };
  $$("[data-ollama-pull]", box).forEach(b => b.onclick = () => pull(b.dataset.ollamaPull));
  $("#ollama-pull", box).onclick = () => pull($("#ollama-name").value.trim());
  $$("[data-ollama-use]", box).forEach(b => b.onclick = async () => {
    const r = await save("config", { values: { "pentest.model": b.dataset.ollamaUse } });
    if (!r.ok) return saidMsg($("#ollama-msg"), r);
    state.settings.cfg = await api("settings");
    loadOllama();
  });
  clearTimeout(ollamaTimer);
  if (pulls.some(([, p]) => !p.done)) ollamaTimer = setTimeout(() => { if (document.body.contains(box)) loadOllama(); }, 1500);
}
function settingsStorage() {
  return '<div id="storage-box"><div class="loading">Measuring…</div></div>';
}
async function loadStorage() {
  const box = $("#storage-box");
  if (!box) return;
  const d = await api("storage"), un = state.settings.unlocked;
  const cands = d.candidates.length ? `<div class="box">${table(d.candidates, [
      { k: "pick", label: "", html: r => `<input type="checkbox" data-clean="${esc(r.id)}" ${un ? "" : "disabled"}>` },
      { k: "label", label: "What", html: r => `${esc(r.label)}<div class="sub">${esc(r.reason)}</div>` },
      { k: "mb", label: "Size", num: true, html: r => `${r.mb} MB` }], { filter: false })}</div>
    <div class="set-actions"><button class="btn danger" id="clean-go" disabled>Delete selected</button><span class="save-msg" id="clean-msg"></span></div>`
    : `<div class="box calm">${dot("ok")}Nothing to clean up. Everything kept is still in use.</div>`;
  box.innerHTML = `<p><b>${d.total_mb} MB</b> <span class="muted">used of your ${d.limit_mb} MB limit</span></p>
    <div class="bar ${d.over ? "over" : ""}"><span style="width:${Math.min(100, pct(d.total_mb, d.limit_mb))}%"></span></div>
    <p class="muted small">The code maps inside your projects (${d.in_repos_mb || 0} MB) don't count toward this. Git ignores them.</p>
    <div class="set-section"><h4>Safe to delete</h4>${cands}</div>
    <div class="set-section"><h4>By project</h4><div class="box">${table(d.repos, [
      { k: "repo", label: "Project", html: r => esc(repoName(r.repo)) },
      { k: "total", label: "Size", num: true, sort: r => (r.graphs_mb || 0) + (r.runs_mb || 0), html: r => `${Math.round(((r.graphs_mb || 0) + (r.runs_mb || 0)) * 10) / 10} MB` }], { filter: false })}</div></div>`;
  mountTables(box);
  const go = $("#clean-go", box);
  if (!go) return;
  const picked = () => $$("[data-clean]", box).filter(c => c.checked).map(c => c.dataset.clean);
  $$("[data-clean]", box).forEach(c => c.onchange = () => (go.disabled = !picked().length));
  go.onclick = async () => {
    const ids = picked();
    if (!confirm(`Permanently delete ${ids.length} item(s)?`)) return;
    go.disabled = true;
    const r = await save("storage_cleanup", { ids });
    if (!r.ok) { go.disabled = false; return saidMsg($("#clean-msg"), r); }
    await loadStorage();
    const msg = $("#clean-msg") || $("#storage-box p");
    if (msg) saidMsg(msg, r, "Done.");
    loadBranches();
  };
}
function wireSettings(root) {
  if ($("#cc-box", root)) loadClaudeCode();
  if ($("#skills-box", root)) loadSkills();
  if ($("#ollama-box", root)) loadOllama();
  if ($("#storage-box", root)) loadStorage();
  if ($("#tools-box", root)) loadTools();
  if ($("#int-box", root)) loadIntegrations();
  if ($("#features-section", root)) loadFeatures();
  wireRules(root);
  fillModels(root);
  const cs = $("#cfg-save", root);
  if (cs) cs.onclick = async () => {
    const values = {};
    for (const f of state.settings.cfg.fields) {
      const el = document.getElementById(`cfg-${f.key}`);
      let v = f.type === "bool" ? el.checked : f.type === "int" ? Number(el.value) : el.value;
      if (f.type === "list") v = el.value.split(",").map(x => x.trim()).filter(Boolean);
      if (JSON.stringify(v) !== JSON.stringify(f.value ?? (f.type === "list" ? [] : ""))) values[f.key] = v;
    }
    if (!Object.keys(values).length) return saidMsg($("#cfg-msg"), { ok: true }, "Nothing changed.");
    const d = await save("config", { values });
    saidMsg($("#cfg-msg"), d, d.ok ? `Saved ${plural(d.changed.length, "change")}.` : "");
    if (d.ok) state.settings.cfg = await api("settings");
  };
  const checkBtn = $("#check-updates-btn", root);
  if (checkBtn) checkBtn.onclick = async () => {
    checkBtn.disabled = true; checkBtn.textContent = "Checking…";
    let r;
    try { r = await save("updates_check", {}); } catch (e) { r = { ok: false, why: e.message }; }
    if (r.ok && r.current) {
      if (r.update_available) {
        saidMsg($("#updates-msg"), r, `LFG ${esc(r.upstream)} is available (you have ${esc(r.current)}). In your LFG clone run <code>git pull && ./install.sh</code>.`);
      } else {
        saidMsg($("#updates-msg"), r, `You're on the latest version (${esc(r.current)}).`);
      }
    } else if (!r.ok && !r.upstream) {
      saidMsg($("#updates-msg"), { ok: false }, `Couldn't reach GitHub: ${esc(r.why || "Unknown error")}`);
    }
    checkBtn.disabled = false; checkBtn.textContent = "Check for updates";
  };
  $$("[data-skill]", root).forEach(a => a.onclick = e => {
    e.preventDefault();
    $$("[data-skill]", root).forEach(x => x.classList.toggle("on", x === a));
    showSkill(a.dataset.skill);
  });
  const cmMode = edit => { $("#cm-read").hidden = edit; $("#cm-write").hidden = !edit; $("#cm-edit").hidden = edit; };
  const ce = $("#cm-edit", root);
  if (ce) ce.onclick = () => cmMode(true);
  const cc = $("#cm-cancel", root);
  if (cc) cc.onclick = () => { $("#cm-text").value = state.settings.cm.text; cmMode(false); };
  const ms = $("#cm-save", root);
  if (ms) ms.onclick = async () => {
    const d = await save("claudemd", { text: $("#cm-text").value });
    saidMsg($("#cm-msg"), d);
    if (d.ok) { state.settings.cm = await api("claudemd"); $("#cm-read").innerHTML = md(state.settings.cm.text); }
  };
}
async function showSkill(name) {
  const box = $("#skill-editor"), un = state.settings.unlocked;
  const d = await api("skill", { name });
  if (d.available === false) { box.innerHTML = unavailable(d); return; }
  const fm = frontMatter(d.text);
  box.innerHTML = `<div class="row" style="margin-bottom:8px"><b>/lfg:${esc(name)}</b>${d.edited ? '<span class="tag">edited by you</span>' : ""}<span class="grow"></span>${un ? '<button class="btn" id="skill-edit">Change</button>' : ""}</div>
    <div id="skill-read">${fm.meta.description ? `<p class="muted">${txt(fm.meta.description)}</p>` : ""}<div class="md">${md(fm.body)}</div></div>
    <div id="skill-write" hidden><p class="muted small">Written in Markdown. Keep the header between the <code>---</code> lines; Claude Code reads it.</p>
    <textarea class="editor" id="skill-text" spellcheck="false">${esc(d.text)}</textarea>
    <div class="set-actions"><button class="btn primary" id="skill-save">Save</button><button class="btn" id="skill-cancel">Cancel</button>${d.edited ? '<button class="btn" id="skill-reset">Undo my changes</button>' : ""}<span class="save-msg" id="skill-msg"></span></div></div>`;
  const mode = edit => { $("#skill-read").hidden = edit; $("#skill-write").hidden = !edit; if ($("#skill-edit")) $("#skill-edit").hidden = edit; };
  if ($("#skill-edit")) $("#skill-edit").onclick = () => mode(true);
  $("#skill-cancel").onclick = () => showSkill(name);
  const refreshList = async () => { state.settings.sk = await api("skills"); const a = $(`[data-skill="${name}"]`); if (a) a.innerHTML = `/lfg:${esc(name)}${state.settings.sk.skills.find(x => x.name === name)?.edited ? '<span class="tag">edited</span>' : ""}`; };
  $("#skill-save").onclick = async () => {
    const r = await save("skill", { name, text: $("#skill-text").value });
    saidMsg($("#skill-msg"), r);
    if (r.ok) { await refreshList(); showSkill(name); }
  };
  const rs = $("#skill-reset");
  if (rs) rs.onclick = async () => {
    if (!confirm(`Put /lfg:${name} back to how LFG ships it? A copy of your version is kept.`)) return;
    const r = await save("skill_reset", { name });
    if (!r.ok) return saidMsg($("#skill-msg"), r);
    await refreshList();
    showSkill(name);
  };
}

// ------------------------------------------------------------------ guided tours (first time, skippable)
const shortcutLabel = () => { const o = $('[data-dict="dictate.shortcut"]'); return o ? o.options[o.selectedIndex].text : "your shortcut"; };
/* One walkthrough of every Dictate control. While Dictate is off the controls are shown greyed and the last step is
   Add; once it's on, the same steps end with Turn off. */
function dictateTour(on) {
  const pre = on ? "" : " Works once Dictate is on.";
  return [
    { sel: '[data-pack="dictate"]', title: on ? "Meet LFG Dictate" : "New: LFG Dictate", body: () => `Speech-to-text that works in any app on your Mac: Slack, your editor, the browser, Claude. Speech is turned into text on this computer, so audio never leaves it and nothing you say is saved.${on ? " This row shows its shortcut, whether it's running and how many times you used it today." : " It's off until you add it."}` },
    { title: "How to talk to it", body: () => `<b>Hold ${esc(shortcutLabel())}</b>, speak, and let go: the words appear where your cursor is.<br><br><b>Double-tap</b> it for hands-free dictation; press it again or <b>Esc</b> to finish.<br><br>While it listens, a small pill at the bottom of your screen shows bars that move with your voice:<div class="tour-pill" aria-hidden="true">${"<i></i>".repeat(9)}</div>` },
    { sel: '[data-dict="dictate.shortcut"]', title: "Shortcut", body: () => `Which keys start Dictate: Option+Space, Right Option, Fn (globe), Control+Space or Command+Shift+Space. Right Option and Fn work on their own. Pick another one if an app already uses yours (the ChatGPT app and Raycast like Option+Space).${pre}` },
    { sel: '[data-dict="dictate.insert"]', title: "Put text in by", body: () => `Your words always go two places: where your cursor is, and your clipboard, so you can paste them again anywhere with ⌘V. <b>Pasting</b> is instant. <b>Typing</b> is for the odd app that blocks pasting; it's slower for long text.${pre}` },
    { sel: '[data-dict="dictate.cleanup"]', title: "Clean up with Claude", body: () => `On by default. Removes filler words ("um", "like"), applies spoken corrections ("Tuesday, no, Wednesday") and fixes punctuation: the text, never the audio, goes to Claude with your Claude Code sign-in. Untick it to keep everything on your Mac.${pre}` },
    on ? { sel: '[data-pack="dictate"] [data-int-switch]', title: "Turn it off", body: () => "Stops Dictate and deletes everything it installed: the model, its app and its login item. You can add it again any time." }
       : { sel: '[data-pack="dictate"] [data-int-switch]', title: "Turn it on", body: () => '<b>Add</b> downloads the speech model (about 90 MB, into ~/.lfg/dictate) and starts Dictate. macOS then asks for <b>Microphone</b> and <b>Accessibility</b> permission for "LFG Dictate". After that, the controls above come alive.' },
    { title: "From the terminal", body: () => `The same controls, if you prefer typing:<pre class="out">lfg add dictate                    # turn it on\nlfg dictate status\nlfg dictate shortcut right_option\nlfg dictate insert type            # or paste\nlfg dictate cleanup off            # or on\nlfg remove dictate                 # turn it off</pre>Replay this tour any time with <b>Take the tour</b> on the Dictate row.` },
  ];
}
const TOURS = { get dictate() { return dictateTour(true); }, get "dictate-intro"() { return dictateTour(false); } };
let TOUR = null;
function startTour(name) {
  endTour();
  const box = document.createElement("div");
  box.className = "tour";
  box.innerHTML = '<div class="tour-shade"></div><div class="tour-hole" hidden></div><div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title"></div>';
  document.body.append(box);
  TOUR = { name, i: 0, box, onKey: e => { if (e.key === "Escape") finishTour("skipped"); else if (e.key === "ArrowRight") tourGo(1); else if (e.key === "ArrowLeft") tourGo(-1); } };
  document.addEventListener("keydown", TOUR.onKey);
  window.addEventListener("resize", tourDraw);
  tourDraw();
}
function tourGo(d) { if (!TOUR) return; const n = TOUR.i + d; if (n >= TOURS[TOUR.name].length) return finishTour("finished"); TOUR.i = Math.max(0, n); tourDraw(); }
function tourDraw() {
  if (!TOUR) return;
  const steps = TOURS[TOUR.name], st = steps[TOUR.i], last = TOUR.i === steps.length - 1;
  const hole = $(".tour-hole", TOUR.box), card = $(".tour-card", TOUR.box), shade = $(".tour-shade", TOUR.box);
  const target = st.sel && $(st.sel);
  card.innerHTML = `<div class="tour-step">${TOUR.i + 1} of ${steps.length}</div><h3 id="tour-title">${esc(st.title)}</h3><div class="tour-body">${st.body()}</div>
    <div class="tour-actions"><button class="link" data-t="skip">Skip tour</button><span class="grow"></span>${TOUR.i ? '<button class="btn small" data-t="back">Back</button>' : ""}<button class="btn small primary" data-t="next">${last ? "Done" : "Next"}</button></div>`;
  $('[data-t="skip"]', card).onclick = () => finishTour("skipped");
  $('[data-t="next"]', card).onclick = () => tourGo(1);
  const back = $('[data-t="back"]', card); if (back) back.onclick = () => tourGo(-1);
  shade.classList.toggle("solid", !target);
  if (!target) {  // a step about how to use it, not a button: centred card
    hole.hidden = true;
    card.style.left = `${Math.max(16, (innerWidth - card.offsetWidth) / 2)}px`; card.style.top = `${Math.max(16, (innerHeight - card.offsetHeight) / 2)}px`;
  } else {
    const el = target.closest("label") && !target.closest("li > .grow > .title") && target.type === "checkbox" ? target.closest("label") : target;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
    hole.hidden = false;
    const below = r.bottom + pad + 12, h = card.offsetHeight, w = card.offsetWidth;
    card.style.top = `${below + h < innerHeight - 8 ? below : Math.max(8, r.top - pad - 12 - h)}px`;
    card.style.left = `${Math.min(innerWidth - w - 16, Math.max(16, r.left))}px`;
  }
  $('[data-t="next"]', card).focus();
}
function finishTour(how) {
  if (!TOUR) return;
  const name = TOUR.name;
  try { localStorage.setItem("lfg.tour." + name, how); } catch (e) { /* private window: the server copy still counts */ }
  save("tour_done", { name, how });
  endTour();
  const p = $("#tour-prompt"); if (p) p.remove();
}
function endTour() {
  if (!TOUR) return;
  document.removeEventListener("keydown", TOUR.onKey);
  window.removeEventListener("resize", tourDraw);
  TOUR.box.remove();
  TOUR = null;
}
/* The first time the dashboard opens after Dictate is set up: offer the tour, or skip it for good */
async function offerTours() {
  let t;
  try { t = await api("tours"); } catch (e) { return; }
  if (!t.setup_guide_done) { setupGuide(true); return; }  // first run: the setup guide comes before anything else
  const seen = k => { try { return localStorage.getItem("lfg.tour." + k); } catch (e) { return null; } };
  const remember = (k, how) => { try { localStorage.setItem("lfg.tour." + k, how); } catch (e) { /* ignore */ } save("tour_done", { name: k, how }); };
  const d = t.dictate || {};
  const promo = $("#promo");
  promo.innerHTML = "";
  // New in this version: Welcome (choose your pages) and Insights. Shown before the Dictate banner, once.
  if (!t.news_welcome_closed && !seen("news-welcome") && (location.hash.slice(1).split("/")[0] || "home") !== "onboarding") {
    promo.innerHTML = `<div class="promo" role="region" aria-label="New in LFG">
      <div class="grow"><div class="promo-title"><span class="tag">New</span> Choose your pages, and Insights</div>
        <div class="promo-text"><b>Welcome</b> lets you pick the features you use so the sidebar shows only their pages. <b>Insights</b> runs quick checks on this project: a review coach for your changes, explain a file, and test ideas.</div></div>
      <div class="promo-actions"><button class="btn small primary" data-news="welcome">Choose pages</button><button class="btn small" data-news="insights">Open Insights</button>
        <button class="icon-btn" data-news="close" aria-label="Close" title="Don't show again">&times;</button></div></div>`;
    const close = () => { remember("news-welcome", "closed"); promo.innerHTML = ""; };
    $('[data-news="welcome"]', promo).onclick = () => { close(); location.hash = "#onboarding"; };
    $('[data-news="insights"]', promo).onclick = () => { close(); location.hash = "#insights"; };
    $('[data-news="close"]', promo).onclick = close;
    return;
  }
  // A hidden feature the user has started to need: offer its pages once (yes, or "not now" for a month)
  let feats = null;
  try { feats = await api("features"); } catch (e) { feats = null; }
  const sug = feats && feats.suggestion;
  if (sug) {
    promo.innerHTML = `<div class="promo" role="region" aria-label="Show more of LFG">
      <div class="grow"><div class="promo-title">${esc(sug.name)}</div><div class="promo-text">${esc(sug.why)}</div></div>
      <div class="promo-actions"><button class="btn small primary" data-sug="yes">Show it</button><button class="btn small" data-sug="later">Not now</button></div></div>`;
    $$("[data-sug]", promo).forEach(b => b.onclick = async () => {
      const r = await save("feature_suggestion", { feature: sug.feature, answer: b.dataset.sug });
      promo.innerHTML = "";
      if (r.ok && b.dataset.sug === "yes") { applyPages(r); location.hash = "#" + sug.pages[0]; }
    });
    return;
  }
  // LFG Luxe: a premium banner for existing Lite users (browser and Lite in the desktop app). It opens the
  // desktop app in Luxe; the browser stays Lite. Shown until it's used or dismissed.
  const luxeOffer = await (async () => {
    if (seen("luxe-offer") === "closed") return null;
    try { if (localStorage.getItem("lfg.edition") === "luxe") return null; } catch (e) { /* private */ }
    try { return await api("desktop_offer"); } catch (e) { return null; }
  })();
  if (luxeOffer && luxeOffer.luxe) {
    const installed = !!luxeOffer.installed;
    const desktop = !!window.__LFG_DESKTOP__;
    const again = (() => { try { return +localStorage.getItem("lfg.luxe.offer.n") || 0; } catch (e) { return 0; } })();
    try { localStorage.setItem("lfg.luxe.offer.n", String(again + 1)); } catch (e) { /* private */ }
    promo.innerHTML = `<div class="promo luxe-promo" role="region" aria-label="LFG Luxe">
      <span class="luxe-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2.5c.5 4.6 2.9 7 9.5 9.5-6.6 2.5-9 4.9-9.5 9.5-.5-4.6-2.9-7-9.5-9.5 6.6-2.5 9-4.9 9.5-9.5Z"/></svg></span>
      <div class="grow"><div class="promo-title"><b>LFG Luxe</b><span class="tag">Premium</span></div>
        <div class="promo-text">The editor-centred workspace: your code in the middle, the agent beside it, and one-click review and ship. ${installed ? "Open LFG Desktop in Luxe." : "Install LFG Desktop to try Luxe."}</div></div>
      <div class="promo-actions"><button class="btn small primary" data-luxe="open">${installed ? "Switch to Luxe" : "Get LFG Luxe"}</button>
        <button class="icon-btn" data-luxe="close" aria-label="Close" title="Don't show again">&times;</button></div></div>`;
    $('[data-luxe="close"]', promo).onclick = () => { remember("luxe-offer", "closed"); promo.innerHTML = ""; };
    $('[data-luxe="open"]', promo).onclick = async e => {
      const b = e.currentTarget; b.disabled = true;
      try {
        if (desktop && window.__LFG_EDITION__) { await window.__LFG_EDITION__.set("luxe"); return; }
        if (installed) {
          const r = await save("desktop_install_open", {});
          if (!r.ok) throw new Error(r.why || "Couldn't open LFG Desktop");
          toastText("Opening LFG Desktop in Luxe…");
        } else {
          const r = await save("desktop_install", { confirmed: true });
          if (!r.ok) throw new Error(r.why || "Couldn't start the download");
          toastText("Downloading LFG Desktop…");
        }
        remember("luxe-offer", "opened");
        promo.innerHTML = "";
      } catch (err) { b.disabled = false; toastText(err.message || "Couldn't open LFG Luxe"); }
    };
    return;
  }
  // Dictate off: a banner on every page until it is turned on or closed (new installs and updates alike)
  if (!d.on && !d.banner_closed && !seen("dictate-banner")) {
    promo.innerHTML = `<div class="promo" role="region" aria-label="New: LFG Dictate">
      <div class="tour-pill" aria-hidden="true">${"<i></i>".repeat(9)}</div>
      <div class="grow"><div class="promo-title"><span class="tag">New</span> LFG Dictate</div>
        <div class="promo-text">Hold <b>Option+Space</b> anywhere on your Mac, speak, and let go: the words appear where your cursor is. Your voice is transcribed on this Mac and never saved; Claude tidies up the text.</div></div>
      <div class="promo-actions"><button class="btn small primary" data-promo="on">Turn it on</button><button class="btn small" data-promo="tour">Take the tour</button>
        <button class="icon-btn" data-promo="close" aria-label="Close" title="Don't show again">&times;</button></div></div>`;
    const go = () => { if ((location.hash.slice(1) || "home").split("/")[0] === "integrations") route(); else location.hash = "#integrations"; };
    $('[data-promo="close"]', promo).onclick = () => { remember("dictate-banner", "closed"); promo.innerHTML = ""; };
    $('[data-promo="tour"]', promo).onclick = () => { state.pendingTour = "dictate-intro"; go(); };
    $('[data-promo="on"]', promo).onclick = async e => {
      const r = await save("pack_add", { name: "dictate" });
      if (!r.ok) { e.target.closest(".promo").querySelector(".promo-text").innerHTML = `${fmtWhy(r.why || "Couldn't start it.")} You can also run <code>lfg add dictate</code> in your terminal.`; return; }
      promo.innerHTML = "";
      go();  // Integrations shows the download's progress
    };
    return;
  }
  // Dictate on: offer the controls tour once
  // (the walkthrough taken before turning it on already showed every control, so it counts)
  if (!d.on || d.done || seen("dictate") || seen("dictate-intro") === "finished" || $("#tour-prompt")) return;
  const card = document.createElement("div");
  card.id = "tour-prompt"; card.className = "tour-prompt"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "LFG Dictate is ready");
  card.innerHTML = `<div class="tour-pill small" aria-hidden="true">${"<i></i>".repeat(7)}</div><div class="grow"><b>LFG Dictate is ready</b><div class="meta">Take a 1-minute tour of its controls?</div></div>
    <button class="link" data-p="skip">Skip</button><button class="btn small primary" data-p="go">Start tour</button>`;
  document.body.append(card);
  $('[data-p="skip"]', card).onclick = () => { remember("dictate", "skipped"); card.remove(); };
  $('[data-p="go"]', card).onclick = () => {
    card.remove();
    state.pendingTour = "dictate";
    if ((location.hash.slice(1) || "home").split("/")[0] === "integrations") route(); else location.hash = "#integrations";
  };
}

// ------------------------------------------------------------------ pages
const NAV = [["sessions", "Studio"], ["inbox", "Overview"], ["todos", "Todos"], ["runs", "Runs"], ["issues", "Issues"], ["review", "Reviews"], ["conflicts", "Conflicts"], ["checks", "Checks"], ["code", "Code"], ["insights", "Insights"], ["docs", "Docs"],
  ["knowledge", "Knowledge"], ["editor", "Editor"], ["usage", "Usage"], ["skills", "Skills"], ["integrations", "Integrations"], ["settings", "Settings"], ["help", "Help"]];
const TITLES = Object.fromEntries(NAV);
TITLES.onboarding = "Welcome"; TITLES.lfg = "Home";
TITLES.work = "Work"; TITLES.brainpage = "Brain"; TITLES.power = "Memory & Power"; TITLES.editor = "Editor";
const PAGES = {};
state.pages = NAV.map(p => p[0]);  // visible nav pages, set from onboarding

/* The sidebar is deliberately small. Every page stays reachable from ⌘K or Settings; the user chooses what sits
   in the sidebar and in what order. "Show all" keeps the old behaviour for people who want it. */
const DEFAULT_NAV = ["sessions", "editor", "review", "docs", "usage", "integrations", "settings"];
const DESKTOP_NAV = ["sessions", "editor", "review", "docs", "usage", "power", "integrations", "settings"];
const ALL_PAGES = ["sessions", "inbox", "work", "editor", "todos", "runs", "issues", "review", "conflicts", "checks", "code", "insights", "docs", "knowledge", "brainpage", "power", "integrations", "usage", "skills", "settings"];  // Help sits in the sidebar's footer, always
function sidebarLayout() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem("lfg.nav.order") || "null"); } catch (e) { raw = null; }
  const desktop = !!window.__LFG_DESKTOP__;
  const defaults = desktop ? DESKTOP_NAV : DEFAULT_NAV;
  // Layout 2 (LFG 1.4): a shorter default sidebar. Older saved layouts start from it once; then it's yours again.
  if (!raw || raw.version !== 2 || !Array.isArray(raw.items)) {
    return { version: 2, showAll: false, items: defaults.map(k => ({ k, on: true }))
      .concat(ALL_PAGES.filter(k => !defaults.includes(k)).map(k => ({ k, on: false }))) };
  }
  const valid = new Set(ALL_PAGES);
  const seen = new Set();
  const items = raw.items.filter(it => it && valid.has(it.k) && !seen.has(it.k) && (seen.add(it.k), true))
    .map(it => ({ k: it.k, on: !!it.on }));
  // A headline page shipped after the layout was saved shows once, after Work (the user can still hide it);
  // any other new page goes under More, so the sidebar never fills up on its own.
  for (const k of ["editor"]) if (!seen.has(k)) {
    const at = items.findIndex(it => it.k === "work");
    items.splice(at < 0 ? 1 : at + 1, 0, { k, on: true }); seen.add(k);
  }
  for (const k of ALL_PAGES) if (!seen.has(k)) items.push({ k, on: false });
  return { version: 2, showAll: !!raw.showAll, items };
}
function saveSidebarLayout(layout) {
  try { localStorage.setItem("lfg.nav.order", JSON.stringify(layout)); } catch (e) { /* ignore */ }
  state.navLayout = layout;
}
function sidebarVisible() {
  const lay = state.navLayout || sidebarLayout();
  if (lay.showAll) return new Set(NAV.map(p => p[0]).filter(k => k !== "help").concat(["work", "brainpage", "power"]));
  return new Set(lay.items.filter(it => it.on).map(it => it.k));
}
function sidebarMove(k, dir) {
  const lay = state.navLayout || sidebarLayout();
  const i = lay.items.findIndex(it => it.k === k);
  if (i < 0) return;
  const j = i + dir;
  if (j < 0 || j >= lay.items.length) return;
  const [it] = lay.items.splice(i, 1);
  lay.items.splice(j, 0, it);
  saveSidebarLayout(lay);
}

async function cachedRuns() {
  const key = "runs:" + state.repo;
  if (!state.cache[key]) state.cache[key] = await api("runs");
  return state.cache[key];
}

/* What a run is doing, in one line: "Step 5 of 10 · next: run the checks" */
function runLine(r, stages) {
  if (r.fix) return r.fix.working ? `AI fixing ${plural(r.fix.total, "review comment")}` : r.fix.ok === undefined || r.fix.ok === null ? "Fix run" : r.fix.ok
    ? `Fixed ${r.fix.done.fixed} of ${r.fix.total}${r.fix.done.skipped ? ` · ${r.fix.done.skipped} skipped` : ""}${r.fix.done.failed ? ` · ${r.fix.done.failed} failed` : ""} · next: review and commit` : "The AI fix run didn't finish";
  const p = runPlace(stages, r.stages, r);
  return p.finished ? "All steps done" : `${p.done} of ${p.total} steps · next: ${NEXT[p.next]}`;
}
/* Things on a run that need a person, as [tone, text] */
function runAttention(r) {
  const out = [];
  if (r.review === "block") out.push(["bad", "The code review found something that must be fixed"]);
  else if (r.review === "changes") out.push(["warn", "The code review asked for changes"]);
  if (r.secure === "don't") out.push(["bad", "The security check found problems to fix"]);
  if (r.ready === "red") out.push(["bad", "Tests or checks are failing"]);
  else if (r.ready === "stale") out.push(["warn", "The last checks ran before the latest work, so their result is out of date: run /lfg:check"]);
  if (r.shipcheck === "fail") out.push(["bad", "The ship check failed"]);
  if (r.pentest === "refused") out.push(["warn", "The security test didn't run: open the Security test document to see why"]);
  return out.sort((a, b) => (a[0] === "bad" ? 0 : 1) - (b[0] === "bad" ? 0 : 1));
}

const FEATURE_ICON = { coding: "code", reviews: "review", security: "checks", knowledge: "knowledge", planning: "issues" };

/* Insights: understand code you didn't write, without opening an editor. Three tabs, each answering one question:
   Your changes (is this safe to approve?), Hotspots (where does this codebase break?), Files (what is this and why
   is it like this?). Everything comes from git on this computer; nothing here edits code. */
const INS = { file: "" };
PAGES.insights = async arg => {
  const [tab, ...rest] = (arg || "").split("/");
  if (tab === "files" && rest.length) { INS.file = rest.join("/"); sessionStorage.setItem("lfg.tab.insights", "files"); }
  else if (["changes", "hotspots", "files"].includes(tab)) sessionStorage.setItem("lfg.tab.insights", tab);
  return `${head("Insights", "Understand what changed, where the code is fragile, and why it looks the way it does. From your git history, on this computer.")}
    ${tabs("insights", [
      ["changes", "Your changes", null, () => `<div id="ins-changes"><div class="loading">Reading your changes…</div></div>`],
      ["hotspots", "Hotspots", null, () => `<div id="ins-hot"><div class="loading">Reading the history…</div></div>`],
      ["files", "Files", null, () => `<div class="fx-search"><span class="fx-search-ico">${icon("docs")}</span><input id="ins-file" list="ins-files" placeholder="Type a file path, e.g. src/billing.py" value="${esc(INS.file)}" autocomplete="off" aria-label="File"><button class="btn primary" id="ins-open">Explain</button></div><div id="ins-file-out"></div>`],
    ])}
    <datalist id="ins-files"></datalist>`;
};
const insLink = p => `<a href="#insights/files/${esc(p)}" class="ins-path">${esc(p)}</a>`;
const LEVEL = { HIGH_RISK: ["bad", "Fix before merging"], NEEDS_WORK: ["warn", "Needs a look"], READY_TO_REVIEW: ["ok", "No red flags"] };
function insChanges(d) {
  if (d.error) return unavailable({ why: d.error }, "Couldn't read your changes");
  if (d.message) return empty("No changes yet", "When this branch has changes, committed or not, they show up here with what to check before merging.");
  const [tone, label] = LEVEL[d.risk_level] || ["", d.risk_level];
  const files = d.files_reviewed || [];
  const added = files.reduce((a, f) => a + (f.additions || 0), 0);
  const issues = (d.issues || []).map(i => ({ severity: i.severity, file: i.file, line: i.line, title: i.message, fix: i.suggestion }));
  const shown = issues.filter(i => i.severity !== "low"), low = issues.filter(i => i.severity === "low");
  const q = d.questions || [], hot = d.touches_hotspots || [], pat = d.patterns || [];
  return `<div class="ins-summary"><span class="st"><span class="dot ${tone}"></span>${esc(label)}</span><span class="muted">${plural(files.length, "file")} · +${n(added)} lines · compared with <code>${esc(d.base_branch || "")}</code></span><span class="grow"></span><button class="btn small" id="ins-recheck">Check again</button></div>
    ${q.length ? `<h3 class="ins-h">Before you approve, ask</h3><ol class="ins-questions box">${q.map(x => `<li>${esc(x.q)}</li>`).join("")}</ol>` : ""}
    ${shown.length ? `<h3 class="ins-h">Worth a look</h3>${shown.map(findingCard).join("")}` : ""}
    ${hot.length ? `<h3 class="ins-h">Touches fragile code</h3><ul class="ins-hot box">${hot.slice(0, 5).map(h => `<li>${dot(h.level === "high" ? "bad" : "warn")}<div class="grow">${insLink(h.path)}<div class="muted small">${esc(h.reasons.join(" · "))}</div></div></li>`).join("")}${hot.length > 5 ? `<li class="muted">and ${hot.length - 5} more, in <a href="#insights/hotspots">Hotspots</a></li>` : ""}</ul>` : ""}
    ${pat.length ? `<h3 class="ins-h">Keeps coming up</h3><ul class="ins-list box">${pat.map(p => `<li>${esc(p.kind)}<span class="muted"> · in ${p.times} of your last ${p.of} checks</span></li>`).join("")}</ul>` : ""}
    ${!q.length && !shown.length && !hot.length ? `<p class="muted">Nothing stood out. These are pattern checks, not a review: <code>/lfg:review-coach</code> in Claude Code gives you one.</p>` : ""}
    <details class="ins-more"><summary>${plural(files.length, "changed file")}${low.length ? ` · ${plural(low.length, "note")} in tests` : ""}</summary>
      <ul class="ins-list">${files.map(f => `<li>${insLink(f.path)}<span class="muted"> · ${f.new ? "new, " : ""}+${n(f.additions || 0)}${f.deletions ? ` −${n(f.deletions)}` : ""}</span></li>`).join("")}</ul>
      ${low.length ? low.map(findingCard).join("") : ""}
      <div class="ins-pick mt"><input id="ins-base" placeholder="Compare with another branch (default: found automatically)"><button class="btn small" id="ins-base-go">Compare</button></div>
    </details>`;
}
function insHotspots(d) {
  if (d.error) return unavailable({ why: d.error }, "Couldn't read the history");
  const f = d.files || [];
  if (!f.length) return empty("No hotspots yet", `Nothing changed often enough in the last ${d.days} days to stand out.`);
  return `<p class="muted">The files that keep needing fixes are where the next bug most likely is. From ${plural(d.commits, "commit")} in the last ${d.days} days.</p>
    ${(d.rising || []).length ? `<p class="ins-warn">${dot("bad")}Fixes are rising in ${d.rising.map(a => `<code>${esc(a)}</code>`).join(", ")}: more in the last ${d.half} days than the ${d.half} before.</p>` : ""}
    <ul class="ins-hot box">${f.map(h => `<li>${dot(h.level === "high" ? "bad" : "warn")}<div class="grow">${insLink(h.path)}<div class="muted small">${esc(h.reasons.join(" · "))}</div>
      ${h.recent_fixes.length ? `<details class="ins-fixes"><summary>Recent fixes</summary><ul>${h.recent_fixes.map(c => `<li><code>${esc(c.sha.slice(0, 7))}</code> ${esc(c.date)} ${esc(c.subject)}</li>`).join("")}</ul></details>` : ""}</div></li>`).join("")}</ul>
    ${(d.areas || []).length > 1 ? `<h3 class="ins-h">By folder</h3><div class="box">${table(d.areas, [{ k: "area", label: "Folder", html: r => `<code>${esc(r.area)}</code>` }, { k: "files", label: "Files changed", num: true }, { k: "changes", label: "Changes", num: true }, { k: "fixes", label: "Fixes", num: true }, { k: "trend", label: "Trend", html: r => r.trend === "rising" ? `<b>rising</b> <span class="muted">${r.fixes_recent} vs ${r.fixes_earlier}</span>` : r.trend === "falling" ? `falling <span class="muted">${r.fixes_recent} vs ${r.fixes_earlier}</span>` : '<span class="muted">steady</span>' }], { sort: "fixes", filter: false })}</div>` : ""}
    <p class="muted small mt">Dependency risks (known vulnerabilities, end-of-life packages) are in <a href="#checks">Checks</a>, from <code>/lfg:secure</code>.</p>`;
}
function insWhy(d) {
  if (d.error) return `<p class="muted">${esc(d.error)}</p>`;
  if (!d.commits.length) return `<p class="muted">No history yet: this hasn't been committed.</p>`;
  return `<ol class="ins-timeline">${d.commits.map(c => `<li><div><b>${esc(c.subject)}</b></div>
    <div class="muted small">${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer"><code>${esc(c.sha.slice(0, 7))}</code></a>` : `<code>${esc(c.sha.slice(0, 7))}</code>`} · ${esc(c.author)} · ${esc(c.date)}${c.fix ? ' <span class="tag bad">fix</span>' : ""}${c.refs.map(r => ` · ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.label)}</a>` : esc(r.label)}`).join("")}</div>
    ${c.body ? `<details><summary class="small">Details</summary><div class="ins-body">${esc(c.body)}</div></details>` : ""}</li>`).join("")}</ol>`;
}
/* Files: understand one file without opening it. Empty: what this is for, and files worth starting with. */
function insFilePicker(hot) {
  const files = (hot && hot.files) || [];
  const fragile = files.slice(0, 5), recent = files.slice().sort((a, b) => (b.last || "").localeCompare(a.last || "")).slice(0, 5);
  const chip = f => `<button class="fx-chip" data-pick="${esc(f.path)}"><span class="fx-chip-dir">${esc(f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : "")}</span><b>${esc(f.path.split("/").pop())}</b></button>`;
  return `<div class="fx-intro box pad"><div class="fx-intro-h"><h3>Understand any file without opening it</h3><p class="muted">Pick a file and LFG reads it and its git history for you.</p></div>
    <div class="fx-what">${[["docs", "What it does", "Its purpose, in its own words, and everything it defines."], ["runs", "Why it's like this", "The commits, PRs and tickets that shaped each part."], ["checks", "What to test", "Test ideas, past bugs to guard, and a test file to start from."]].map(([ic, t, d]) => `<div><span class="fx-what-ico">${icon(ic)}</span><b>${t}</b><span class="muted">${d}</span></div>`).join("")}</div></div>
    ${fragile.length ? `<h3 class="ins-h">Start with a fragile file</h3><div class="fx-chips">${fragile.map(chip).join("")}</div>` : ""}
    ${recent.length ? `<h3 class="ins-h">Changed recently</h3><div class="fx-chips">${recent.map(chip).join("")}</div>` : ""}`;
}
function insFile(ex, ts) {
  if (ex.error) return unavailable({ why: ex.error }, "Couldn't open it");
  const w = ex.why_its_here || {};
  const defs = (ex.how_it_works || []).slice().sort((a, b) => a.line - b.line);
  const ideas = (ts && ts.suggested_tests) || [];
  const tests = ex.related_tests || [], fixes = w.recent_fixes || [];
  const dir = ex.file.includes("/") ? ex.file.slice(0, ex.file.lastIndexOf("/") + 1) : "", name = ex.file.split("/").pop();
  const P = { 1: "Start here", 2: "Edge case", 3: "Nice to have" };
  ideas.forEach(t => { if (t.category === "regression") t.kind = "Past bug"; });
  const kindTag = k => `<span class="tag ${k === "class" ? "blue" : ""}">${k === "class" ? "class" : "fn"}</span>`;
  const overview = `${ex.summary ? `<p class="fx-sum">${inline(ex.summary)}</p>` : '<p class="muted">The file doesn\'t describe itself. Ask Claude: <code>/lfg:explain</code> how it works.</p>'}
    ${fixes.length ? `<div class="callout warn fx-warn"><b>Fixed ${plural(fixes.length, "time")} in the last six months:</b> ${fixes.slice(0, 2).map(f => `“${esc(f.message.replace(/[.\s]+$/, ""))}”`).join(", ")}${fixes.length > 2 ? "…" : ""}. Change it carefully.</div>` : ""}
    ${defs.length ? `<h3 class="ins-h">What's in it <span class="tag">${defs.length}</span></h3>
      <div class="fx-defs box">${defs.map((x, k) => `<div class="fx-def"><div class="fx-def-row">${kindTag(x.type)}<code class="fx-def-n">${esc(x.name)}</code><span class="fx-def-d">${x.docstring ? inline(x.docstring) : '<span class="faint">no description</span>'}</span><span class="fx-def-l">line ${x.line}</span><button class="btn small" data-why="${x.line}" data-end="${defs[k + 1] ? defs[k + 1].line - 1 : ""}">History</button></div><div class="ins-why"></div></div>`).join("")}</div>` : ""}
    ${(ex.potential_issues || []).length ? `<h3 class="ins-h">Worth a look</h3><div class="box">${ex.potential_issues.map(i => `<div class="fx-issue"><span class="tag warn">line ${esc(i.line)}</span>${esc(i.message)}</div>`).join("")}</div>` : ""}`;
  const history = `<div id="ins-why-file"><div class="loading">Reading the history…</div></div>`;
  const testsTab = `${tests.length ? `<p class="muted">Already tested in ${tests.map(t => insLink(t)).join(", ")}.</p>` : '<p class="muted">No test file covers it yet: start with the file below.</p>'}
    ${ts && ts.skeleton ? `<div class="ins-skel"><div class="row"><b>A test file to start from</b><span class="muted small">every test is skipped until it's written, so it runs as-is</span><span class="grow"></span><button class="btn small" data-copy="ins-skel-code">Copy</button></div><pre class="out" id="ins-skel-code">${esc(ts.skeleton)}</pre></div>` : ""}
    ${ideas.length ? `<h3 class="ins-h">Test ideas <span class="tag">${ideas.length}</span></h3><div class="box">${table(ideas, [{ k: "priority", label: "", html: r => `<span class="tag ${r.kind ? "bad" : r.priority === 1 ? "blue" : ""}">${esc(r.kind || P[r.priority] || "")}</span>`, sort: r => r.priority }, { k: "test_name", label: "Test", html: r => `<code>${esc(r.test_name)}</code>` }, { k: "reason", label: "Why" }], { sort: "priority", dir: 1, filter: false })}</div>` : ""}`;
  return `<div class="fx-file">
    <div class="fx-head box pad"><div class="fx-path"><span>${esc(dir)}</span><b>${esc(name)}</b></div>
      <div class="fx-tags">${ex.language ? `<span class="tag">${esc(ex.language)}</span>` : ""}${w.total_commits ? `<span class="tag">${plural(w.total_commits, "commit")}</span>` : '<span class="tag">not committed yet</span>'}${tests.length ? `<span class="tag ok">tested</span>` : '<span class="tag warn">no tests</span>'}${fixes.length ? `<span class="tag bad">${fixes.length} recent ${fixes.length === 1 ? "fix" : "fixes"}</span>` : ""}</div>
      ${w.created_by ? `<div class="muted small">Added by ${esc(w.created_by)} on ${esc(w.created_date)} · last changed by ${esc(w.last_modified_by)} on ${esc(w.last_modified_date)}</div>` : ""}
      <button class="link small fx-back" data-fx-back>← Pick another file</button></div>
    ${tabs("insfile", [["overview", "Overview", null, () => overview], ["history", "History", null, () => history], ["tests", "Tests", ideas.length || null, () => testsTab]])}
  </div>`;
}
function wireInsights(root) {
  const dl = $("#ins-files", root);
  if (dl && !dl.dataset.loaded) { dl.dataset.loaded = "1"; api("insight_files").then(d => { dl.innerHTML = (d.files || []).map(f => `<option value="${esc(f)}">`).join(""); }).catch(() => {}); }
  const ch = $("#ins-changes", root);
  if (ch && !ch.dataset.done) {
    ch.dataset.done = "1";
    const load = async base => {
      ch.innerHTML = '<div class="loading">Reading your changes…</div>';
      try { ch.innerHTML = insChanges(await api("insight_review", base ? { base } : {})); } catch (e) { ch.innerHTML = unavailable({ why: e.message }); }
      const again = $("#ins-recheck", ch); if (again) again.onclick = () => load(base);
      const go = $("#ins-base-go", ch); if (go) go.onclick = () => load($("#ins-base", ch).value.trim());
    };
    load("");
  }
  const hot = $("#ins-hot", root);
  if (hot && !hot.dataset.done) {
    hot.dataset.done = "1";
    api("insight_hotspots").then(d => { hot.innerHTML = insHotspots(d); mountTables(hot); }).catch(e => { hot.innerHTML = unavailable({ why: e.message }); });
  }
  const out = $("#ins-file-out", root), inp = $("#ins-file", root);
  if (out && inp && !out.dataset.wired) {
    out.dataset.wired = "1";
    const wireFile = file => {
      const histBox = () => $("#ins-why-file", out);
      const loadHist = async () => { const b = histBox(); if (b && !b.dataset.done) { b.dataset.done = "1"; b.innerHTML = insWhy(await api("insight_why", { file })); } };
      $$("[data-tabs=insfile] .tab", out).forEach(t => t.addEventListener("click", () => setTimeout(() => { if (t.dataset.k === "history") loadHist(); wireDefs(); }, 0)));
      if (sessionStorage.getItem("lfg.tab.insfile") === "history") loadHist();
      const wireDefs = () => $$("[data-why]", out).forEach(b => b.onclick = async () => {
        const box = b.closest(".fx-def").querySelector(".ins-why");
        if (box.innerHTML) { box.innerHTML = ""; b.textContent = "History"; return; }
        b.textContent = "Reading…";
        box.innerHTML = insWhy(await api("insight_why", { file, start: b.dataset.why, end: b.dataset.end }));
        b.textContent = "Hide";
      });
      wireDefs();
      const back = $("[data-fx-back]", out); if (back) back.onclick = () => { INS.file = ""; inp.value = ""; showPicker(); };
    };
    const open = async file => {
      file = (file || inp.value).trim();
      if (!file) return;
      INS.file = file; inp.value = file;
      out.innerHTML = '<div class="loading">Reading the file and its history…</div>';
      const [ex, ts] = await Promise.all([api("insight_explain", { file }), api("insight_tests", { file }).catch(() => null)]);
      out.innerHTML = insFile(ex, ts); mountTabs(out); mountTables(out); wireFile(file);
    };
    const showPicker = async () => {
      out.innerHTML = insFilePicker(null);
      let hot = null; try { hot = await api("insight_hotspots"); } catch (e) { hot = null; }
      if (!INS.file) out.innerHTML = insFilePicker(hot);
      $$("[data-pick]", out).forEach(b => b.onclick = () => open(b.dataset.pick));
    };
    $("#ins-open", root).onclick = () => open();
    inp.onkeydown = e => { if (e.key === "Enter") open(); };
    if (INS.file) open(INS.file); else showPicker();
  }
  $$(".tab", root).forEach(t => { if (!t.dataset.insWired) { t.dataset.insWired = "1"; t.addEventListener("click", () => setTimeout(() => wireInsights(root), 0)); } });
}

/* ------------------------------------------------------------------ product home, intro journey, page tours
   The home (#lfg, what `lfg ui` opens) and the first-run intro are full-screen pages without the sidebar. Their
   pictures are small HTML snapshots of the real screens (aria-hidden), not screenshots, so they follow the theme. */
const BARE = ["lfg", "onboarding"];
/* Snapshots of the real screens, for the landing page and the intro. `A(d)` marks a part that animates in on the
   landing page, d steps after its row scrolls into view (elsewhere they just show). */
const A = (d, cls = "") => ` class="lp-a${cls ? " " + cls : ""}" style="--d:${d}"`;
const MOCK = {
  run: () => `<div class="mk mk-run"><div class="mk-row"><span class="tag blue">Standard lane</span><span class="mk-dim">run 0142 · feature/rate-limit</span></div>
    <div class="mk-title">Add rate limiting to the public API</div>
    <div class="mk-steps">${[["Brief", "done"], ["Plan", "done"], ["Build", "done"], ["Check", "now"], ["Review", ""], ["Ship", ""]].map(([st, c], i) => `<span${A(1 + i * .6, `mk-step ${c}`)}>${c === "done" ? "✓ " : ""}${st}</span>`).join("")}</div>
    <div class="mk-bar"><span style="--w:62%"></span></div>
    <div${A(5, "mk-dim")}>Tests 48 passed · lint clean · security check running…</div></div>`,
  diff: () => `<div class="mk mk-diff"><div class="mk-file"><span class="mk-st">M</span>api/limits.py<span class="grow"></span><span class="mk-add">+14</span><span class="mk-del">−3</span></div>
    <div class="mk-lines">
      <div${A(0, "mk-l")}><i>18</i><i></i><code>def allow(client, now):</code></div>
      <div${A(.5, "mk-l del")}><i>19</i><i>−</i><code>    window = now // 60</code></div>
      <div${A(1, "mk-l add")}><i>19</i><i>+</i><code>    hits = [t for t in log[client] if now - t &lt; 60]</code></div>
      <div${A(1.5, "mk-l add sel")}><i>20</i><i>+</i><code>    if len(hits) &gt;= LIMIT:</code></div>
      <div${A(2, "mk-l add")}><i>21</i><i>+</i><code>        return False</code></div>
    </div>
    <div class="mk-thread"><div${A(3.5, "mk-me")}>Why a sliding window and not a fixed one?</div>
      <div${A(5, "mk-ai wipe")}><span class="mk-ai-h"><span class="ai-badge">AI</span> from the diff and callers</span>A fixed minute lets a client send 2× the limit across the boundary (59s + 61s). The sliding window counts the last 60 seconds, so bursts stay capped. <code>login()</code> and <code>search()</code> call this.</div>
      <div${A(9, "mk-acts")}><span class="tag">Ask a follow-up</span><span class="tag ok">Resolve</span></div></div></div>`,
  comment: () => `<div class="mk mk-cmt"><div class="mk-row"><span class="tag bad">High</span><span class="mk-dim">reviewer · api/auth.py:42</span></div>
    <div class="mk-title">Token expiry isn't checked before refresh</div>
    <div class="mk-ai"><span class="mk-ai-h"><span class="ai-badge">AI</span> take</span>Valid: <code>refresh()</code> trusts the cached token. Fix is one line: compare <code>exp</code> first.</div>
    <div class="mk-acts"><span class="tag blue">Will fix</span><span class="tag">Discuss</span><span class="tag">Not now</span></div></div>`,
  questions: () => `<div class="mk mk-q"><div class="mk-row"><span class="st"><span class="dot warn"></span>Needs a look</span><span class="mk-dim">6 files · +212 lines vs main</span></div>
    <div class="mk-h">Before you approve, ask</div>
    <ol class="mk-ol"><li${A(1)}>It changes <code>billing.py</code>, which needed 4 fixes recently. How would you know if it broke?</li>
      <li${A(3)}>Your team decided <b>“money is integer cents”</b>. Does this still follow it?</li>
      <li${A(5)}>Nothing tests <code>refunds.py</code>. Which check shows it still works?</li></ol></div>`,
  hotspots: () => `<div class="mk mk-hot">${[["bad", "billing/charge.py", "needed 5 fixes · fixes rising · no tests", 92], ["warn", "api/limits.py", "changed 14 times · 3 people", 64], ["warn", "auth/session.py", "needed 2 fixes · 900 lines", 41]].map(([t, p, r, w], i) => `<div${A(i * 1.2, "mk-hot-r")}>${dot(t)}<div class="grow"><code>${p}</code><div class="mk-dim">${r}</div><span class="mk-heat ${t}"><i style="--w:${w}%;--d:${1 + i * 1.2}"></i></span></div></div>`).join("")}</div>`,
  why: () => `<div class="mk mk-why"><div class="mk-row"><code>def allow()</code><span class="mk-dim">· why is this here?</span></div>
    <ol class="mk-tl">${[["Count the last 60s instead of the minute", "PR #318", "Sarah · 3 days ago", ""], ["fix: clients doubled their burst at :00", "ENG-412", "Rahul · 2 weeks ago", "fix"], ["Add per-client rate limits", "PR #201", "Mike · 4 months ago", ""]].map(([t, r, w, f], i) => `<li${A(1 + i * 1.6)}><b>${t}</b><div class="mk-dim">${w} · <span class="tag blue">${r}</span>${f ? ' <span class="tag bad">fix</span>' : ""}</div></li>`).join("")}</ol></div>`,
  guard: () => `<div class="mk mk-term"><div class="mk-dots"><i></i><i></i><i></i></div>
    <div${A(0)}><span class="mk-p">claude ›</span> git push origin main</div>
    <div${A(1.5, "mk-red")}>✕ LFG guard: pushing is yours to do. Changes are ready to commit.</div>
    <div${A(3)}><span class="mk-p">claude ›</span> cat .env</div>
    <div${A(4.5, "mk-red")}>✕ LFG guard: secrets stay unread.</div>
    <div${A(6)}><span class="mk-p">claude ›</span> git commit -m "Add sliding-window rate limit"</div>
    <div${A(7.5, "mk-yel")}>? Asks you first. Approve in Claude Code.</div></div>`,
  dictate: () => `<div class="mk mk-dict"><div class="mk-dict-text">“${"Add a test for the refund path, and make it fail on negative amounts".split(" ").map((w, i, all) => `<span${A(1 + i * .35)}>${w}${i < all.length - 1 ? " " : ""}</span>`).join("")}”<span class="mk-caret"></span></div>
    <div class="mk-pill">${"<i></i>".repeat(9)}</div><div class="mk-dim mk-center">Hold <kbd>⌥</kbd> <kbd>Space</kbd>, speak, let go</div></div>`,
};
/* Go editorless: each editor as an app tile with its logo (ui_assets/editors): [name, file, tile background, logo size] */
const EDITORS = [["VS Code", "vscode", "#ffffff", 68], ["Cursor", "cursor", "", 100], ["JetBrains", "jetbrains", "linear-gradient(135deg, #ff8f1f, #ff318c 45%, #7b5cff)", 56],
  ["Zed", "zed", "#0c0e14", 54], ["Sublime Text", "sublime", "", 100], ["Xcode", "xcode", "#ffffff", 80], ["Antigravity", "antigravity", "#ffffff", 82]];
/* the hero's window: a Studio session, one sentence in, the pipeline running */
const HERO_STEPS = [["Grill", "brief and acceptance criteria"], ["Plan", "4 tasks · standard lane"], ["Build", "test-first, in its own worktree"],
  ["Check", "lint · types · tests · security"], ["Review", "standards · spec · blast radius"], ["Ship", "commit message and PR notes ready"]];
const FLOW = [["Ask", "/lfg:lfg add rate limiting", "One sentence in Claude Code."], ["Grill", "brief + acceptance criteria", "It asks until the goal is sharp."],
  ["Plan", "design · tasks · lane", "Small, testable slices."], ["Build", "agents in worktrees", "Test-first, one task each."],
  ["Check", "lint · tests · security · review", "Proof from exit codes."], ["Ship", "ready to commit", "You push. Always."]];
const SHOWCASE = [  // [kicker, icon, punch line (em = the highlight), what it is, snapshot, link]
  ["Reviews", "review", "Argue with the diff. <em>Win.</em>", "Open any pull request and ask about one line. Answers come from the code and everything that calls it, not from memory. Push back, decide what to fix, move on.", () => MOCK.diff(), "#review"],
  ["Insights", "insights", "Know what to ask <em>before you approve.</em>", "Every change arrives with the questions a senior engineer would ask: the fragile files it touches, the tests it skipped, the team decisions it might break.", () => MOCK.questions(), "#insights"],
  ["Hotspots", "target", "See the next bug <em>before it's filed.</em>", "Files that keep needing fixes, ranked from your own history, with the reason in plain words. Pay down debt where it actually hurts.", () => MOCK.hotspots(), "#insights/hotspots"],
  ["History", "branch", "Every line has a story. <em>Read it in seconds.</em>", "Any function's history, newest first: the commits that shaped it and the PRs and tickets behind them. Context without blame, without an editor.", () => MOCK.why(), "#insights/files"],
  ["Runs", "runs", "Watch the work, <em>not the keystrokes.</em>", "One sentence becomes a run you can follow: brief, plan, build, checks, review. You step in only where it needs a decision.", () => MOCK.run(), "#runs"],
  ["Guard", "checks", "It can't push, deploy or <em>read your secrets.</em>", "Guard rails enforced in code on every command, not asked for nicely in a prompt. Commits wait for your yes.", () => MOCK.guard(), "#settings"],
  ["Dictate", "mic", "Say it. <em>It's typed.</em>", "Hold a shortcut anywhere on your Mac and talk. Transcribed on the Mac and pasted where your cursor is; your audio never leaves it.", () => MOCK.dictate(), "#integrations"],
];
/* The open-source tools LFG stands on. Thank you. */
const THANKS = [
  ["Claude Code", "the agent LFG runs inside", "https://claude.com/claude-code"],
  ["code-review-graph", "the code map agents read instead of whole files", "https://pypi.org/project/code-review-graph/"],
  ["graphify", "the code wiki, call flows and architecture map", "https://pypi.org/project/graphifyy/"],
  ["Omnigraph", "dev-graph and second-brain: what LFG remembers", ""],
  ["Headroom", "context compression that saves tokens", ""],
  ["Cactus · Whistle", "on-device speech-to-text for Dictate", "https://cactuscompute.com/blog/whistle"],
  ["mattpocock/skills", "the grill, plan and TDD skills LFG adapts", "https://github.com/mattpocock/skills"],
  ["Cloudflare security-audit-skill", "the security review method", "https://github.com/cloudflare/security-audit-skill"],
  ["Semgrep", "code scanning", ""], ["Gitleaks", "secret scanning", ""], ["Trivy", "container and dependency scanning", ""],
  ["OSV-Scanner", "known vulnerabilities in dependencies", ""], ["Hadolint", "Dockerfile checks", ""], ["zizmor · actionlint", "GitHub Actions checks", ""],
  ["Strix", "offline pentests", ""], ["Ollama", "the local model for pentests", ""], ["SonarQube", "code quality, run locally", ""],
  ["uv", "fast, isolated Python tool installs", ""], ["PyObjC", "the macOS bits of Dictate", ""],
];
const lfgMark = () => `<span class="lp-mark">${logoSvg(22)}LFG</span>`;

PAGES.lfg = async () => {
  let n = 0;
  try { n = ((await api("guide")).skills || []).length; } catch (e) { n = 0; }
  return `<div class="lp">
  <header class="lp-nav"><a href="#lfg" class="lp-home" data-scroll="top" aria-label="Back to the top">${lfgMark()}</a><nav><a href="#lfg" data-scroll="lp-film">Film</a><a href="#lfg" data-scroll="lp-features">Features</a><a href="#lfg" data-scroll="lp-reviews">Reviews</a><a href="#lfg" data-scroll="lp-thanks">Open source</a><a href="#onboarding">Intro</a></nav>
    <a class="btn primary" href="#sessions">Open dashboard →</a></header>
  <section class="lp-hero">
    <span class="wl-pill"><span class="tag">New</span> Insights and talk-to-the-diff reviews</span>
    <h1>Stop writing code.<br><em>Start directing it.</em></h1>
    <p>The bottleneck moved. It isn't typing any more; it's deciding what to build, steering the agents that build it, and trusting what ships. LFG is the cockpit for that, inside Claude Code.</p>
    <div class="lp-cta"><a class="btn primary big" href="#sessions">Open dashboard</a><a class="btn big lp-ghost" href="#onboarding">Take the intro</a></div>
    <div class="lp-win" aria-hidden="true"><div class="lp-win-bar"><i></i><i></i><i></i><span>Studio · your-project</span></div>
      <div class="lp-win-b"><div class="lp-win-me">/lfg:lfg add rate limiting to the public API</div>
        <ol class="lp-win-steps">${HERO_STEPS.map(([t, d], i) => `<li class="todo" data-step="${t}" style="--i:${i}"><span class="lp-win-dot"></span><b>${t}</b><span>${d}</span><em></em></li>`).join("")}</ol>
        <div class="lp-win-ask"><span>Claude wants to edit <code>api/limits.py</code></span><span class="lp-win-btns"><span class="lp-win-btn on">Allow once</span><span class="lp-win-btn">Deny</span></span><span class="lp-win-ok">✓ Allowed</span></div>
        <div class="lp-win-done"><span class="lp-win-check">✓</span><b>Ready to commit.</b><span>6 files · 48 tests pass · review approved · nothing pushed</span></div></div></div>
  </section>
  <section class="lp-editors" id="lp-editors">
    <h2 class="lp-ed-h">Go editorless</h2>
    <div class="lp-ed">${EDITORS.map(([name, file, bg, size], i) => `<div class="lp-ed-i" style="--i:${i}"><span class="lp-ed-tile${bg ? "" : " bare"}" style="${bg ? `background:${bg};` : ""}--s:${size}%"><img src="/assets/editors/${file}.svg" alt="" draggable="false"><i class="lp-ed-x" aria-hidden="true"></i></span><span class="lp-ed-n">${esc(name)}</span></div>`).join("")}</div>
    <p class="lp-ed-p">Great editors. You just won't be editing.<br><b>Describe the change, review the result, ship.</b></p></section>
  <section class="lp-punch lp-reveal">
    <div><b>Coding was the skill.<br><em>Orchestration</em> is the new one.</b><p>You decide what gets built and in what order. Specialist agents do the typing, in their own worktrees.</p></div>
    <div><b>Read intent,<br>not diffs.</b><p>Every change arrives with why it was made, what it touches and what to ask before you approve it.</p></div>
    <div><b>Ship with proof,<br>not hope.</b><p>Lint, types, tests, security and a review on every change, judged from exit codes, never an agent's claim.</p></div>
  </section>
  <section class="lp-sec lp-film lp-reveal" id="lp-film"><div class="lp-k">The launch film</div><h2>See it in <em>a minute and a half.</em></h2>
    <div class="lp-film-v"><video src="${LAUNCH_VIDEO}" controls playsinline preload="metadata" aria-label="The LFG launch film"></video></div></section>
  <section class="lp-sec lp-feats" id="lp-features"><div class="lp-k">What you get</div><h2>Everything you'd open an editor for. <em>Without one.</em></h2>
    ${SHOWCASE.map(([k, ico, punch, d, v, href], i) => `<div class="lp-row lp-reveal${i % 2 ? " flip" : ""}"${k === "Reviews" ? ' id="lp-reviews"' : ""}><div class="lp-copy"><span class="lp-kick">${icon(ico)}${k}</span><h3>${punch}</h3><p>${d}</p><a href="${href}" class="lp-link">Open ${k} →</a></div><div class="lp-vis" aria-hidden="true">${v()}</div></div>`).join("")}
  </section>
  <section class="lp-facts lp-reveal"><div><b>${n || "25+"}</b><span>skills, one per job</span></div><div><b>8</b><span>specialist agents</span></div><div><b>18</b><span>guard rules, in code</span></div><div><b>0</b><span>lines of your code sent by Insights</span></div></section>
  <section class="lp-sec lp-thanks lp-reveal" id="lp-thanks"><div class="lp-k">Built on open source</div><h2>Thank you</h2>
    <p class="muted">LFG is a thin layer on top of other people's excellent work. These projects do the heavy lifting.</p>
    <div class="lp-tk">${THANKS.map(([n, what, url]) => `<${url ? `a href="${url}" target="_blank" rel="noopener noreferrer"` : "div"} class="lp-tk-i"><b>${esc(n)}</b><span>${esc(what)}</span></${url ? "a" : "div"}>`).join("")}</div></section>
  <section class="lp-end lp-reveal"><h2>Ready when you are.</h2><p class="muted">Open Claude Code in a repo, run <code>lfg enable</code>, and say what you want.</p>
    <div class="lp-cta"><a class="btn primary big" href="#sessions">Open dashboard</a><a class="btn big" href="https://github.com/varun-singhh/lfg" target="_blank" rel="noopener noreferrer" data-gh-star>★ Star on GitHub</a></div></section>
  <footer class="lp-foot"><div class="lp-lfg">Let's F<span>**</span>king go.</div>
    <div class="lp-foot-row">${lfgMark()}<span class="muted small">Runs on your computer · never pushes or deploys · open source</span><span class="grow"></span><a href="#sessions">Dashboard</a><a href="#help">Help</a></div></footer>
  </div>`;
};

/* The landing page: sections animate in as they scroll into view (once; none with reduced motion) */
function wireLanding(root) {
  const parts = $$("#lp-editors, .lp-reveal", root), win = $(".lp-win", root);
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    parts.forEach(x => x.classList.add("in"));
    if (win) { $$(".lp-win-steps li", win).forEach(li => { li.className = "done"; }); $(".lp-win-ask", win).classList.add("on", "ok"); $(".lp-win-done", win).classList.add("on"); }
    launchVideo();
    return;
  }
  if (win) heroRun(win);
  launchVideo();
  const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add("in"); io.unobserve(x.target); } }), { threshold: 0.2 });
  parts.forEach(x => io.observe(x));
}

/* The launch film, offered once on the home page. It counts as seen the moment it shows (tours.json, and this
   browser as a fallback), so quitting `lfg ui` or closing the tab mid-film doesn't bring it back: the next start goes
   straight to the home page, and the film stays on it under "The launch film". It waits until the first-run setup
   guide is done so the two never stack. */
const LAUNCH_VIDEO = "https://github.com/user-attachments/assets/bcc10777-99ec-4f32-9b55-19702dbade8f";
async function launchVideo() {
  if ($(".lv")) return;
  let t;
  try { t = await api("tours"); } catch (e) { return; }
  let local = null;
  try { local = localStorage.getItem("lfg.launchVideo"); } catch (e) { /* private window */ }
  if (!t || t.launch_video_seen || local || !t.setup_guide_done || (location.hash.slice(1).split("/")[0] || "lfg") !== "lfg") return;
  try { localStorage.setItem("lfg.launchVideo", "seen"); } catch (e) { /* private window */ }
  save("tour_done", { name: "launch-video", how: "finished" });  // seen once it shows, whatever happens next
  const box = document.createElement("div");
  box.className = "lv";
  box.innerHTML = `<div class="lv-shade"></div><video class="lv-v" src="${LAUNCH_VIDEO}" playsinline preload="auto" aria-label="The LFG launch film"></video>`;
  document.body.appendChild(box);
  const v = $(".lv-v", box);
  let gone = false;
  const close = () => {
    if (gone) return;
    gone = true;
    try { v.pause(); } catch (e) { /* ignore */ }
    box.remove();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", unmute, true);
  };
  // Browsers only autoplay with sound after the page has had a click or key press. If this one refuses, play muted
  // and turn the sound on at the first click or key press, which then also counts as permission to play.
  const unmute = () => { v.muted = false; v.play().catch(() => {}); document.removeEventListener("pointerdown", unmute, true); };
  const onKey = e => { if (e.key === "Escape") close(); else unmute(); };
  document.addEventListener("keydown", onKey, true);
  box.addEventListener("click", e => { if (e.target === v) { if (v.muted) return; v.paused ? v.play() : v.pause(); } else close(); });
  v.addEventListener("ended", close);
  window.addEventListener("hashchange", close, { once: true });
  v.play().catch(() => { v.muted = true; v.play().catch(() => {}); document.addEventListener("pointerdown", unmute, true); });
}

/* The hero's window plays a whole run: each stage works, then is done; the permission prompt shows up during Build
   and is allowed; then "Ready to commit", a pause, and again. Stops once the page is left. */
function heroRun(win) {
  const steps = $$(".lp-win-steps li", win), ask = $(".lp-win-ask", win), done = $(".lp-win-done", win);
  const set = (li, st) => { li.className = st; $("em", li).textContent = st === "run" ? "working…" : ""; };
  let t = 0;
  const at = (ms, fn) => setTimeout(() => { if (document.body.contains(win)) fn(); }, t += ms);
  const play = () => {
    t = 0;
    steps.forEach(li => set(li, "todo")); ask.classList.remove("on", "ok"); done.classList.remove("on");
    steps.forEach((li, i) => {
      at(i ? 250 : 1400, () => set(li, "run"));
      if (li.dataset.step === "Build") { at(1000, () => ask.classList.add("on")); at(1100, () => ask.classList.add("ok")); }
      at(li.dataset.step === "Build" ? 900 : 1150, () => set(li, "done"));
    });
    at(300, () => done.classList.add("on"));
    at(4500, play);
  };
  play();
}

/* ------------------------------------------------------------------ terminal panel
   ⌘` or Ctrl+` (or the button in the top bar) opens a terminal along the bottom, like Cloud Shell: a real login shell
   per tab, in the project's folder, run by `lfg ui` on this computer and drawn with xterm.js (vendored). Hidden, the
   shells keep running; after a reload the panel reattaches and replays their recent output. */
const XTERM_JS = "/assets/vendor/xterm-6.0.0.min.js", XTERM_FIT_JS = "/assets/vendor/xterm-addon-fit-0.11.0.min.js", XTERM_CSS = "/assets/vendor/xterm-6.0.0.css";
const TERM = { open: false, max: false, tabs: [], active: null, split: null, h: Math.max(160, +localStorage.getItem("lfg.term.h") || 320), load: null };
function loadXterm() {
  if (!TERM.load) TERM.load = new Promise((ok, no) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = XTERM_CSS; document.head.append(css);
    const js = src => new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error("the terminal didn't load")); document.head.append(sc); });
    js(XTERM_JS).then(() => js(XTERM_FIT_JS)).then(ok, e => { TERM.load = null; no(e); });
  });
  return TERM.load;
}
function termTheme() {
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim();
  return { background: v("--surface") || "#0d1424", foreground: v("--text") || "#e6ebf5", cursor: v("--blue") || "#2563eb", cursorAccent: v("--surface"), selectionBackground: v("--blue-bg") || "#1d3b6e" };
}
const termH = () => TERM.open ? (LUXE_TERM ? innerHeight : TERM.max ? Math.round(innerHeight * .78) : TERM.h) : 0;
function termLayout() {
  const dock = $("#term-dock");
  dock.hidden = !TERM.open;
  dock.style.height = termH() + "px";
  document.body.classList.toggle("term-open", TERM.open);
  document.body.style.setProperty("--term-h", termH() + "px");
  $("#term-btn").setAttribute("aria-expanded", TERM.open);
  $("#term-btn").classList.toggle("on", TERM.open);
  if ((location.hash.slice(1) || "").split("/")[0] === "sessions") ssFit(document);
  const t = TERM.tabs.find(x => x.id === TERM.active);
  if (t && TERM.open) requestAnimationFrame(() => { try { t.fit.fit(); } catch (e) { /* not drawn yet */ } });
}
function termTabs() {
  const shown = termShown();
  $("#term-tabs").innerHTML = TERM.tabs.map((t, i) => `<span class="term-tab${t.id === TERM.active ? " on" : shown.includes(t.id) ? " side" : ""}${t.dead ? " dead" : ""}" role="tab" aria-selected="${t.id === TERM.active}" data-term="${t.id}" title="${esc(t.cwd)}\nDouble-click to rename">${icon("terminal")}<span class="term-name">${esc(t.name)}${TERM.tabs.length > 1 && !t.renamed ? ` ${i + 1}` : ""}</span><button class="term-x" data-term-x="${t.id}" aria-label="Close this terminal" title="Close (ends its shell)">×</button></span>`).join("");
  const sp = $("#term-split"); if (sp) { sp.classList.toggle("on", !!TERM.split); sp.setAttribute("aria-pressed", !!TERM.split); sp.title = TERM.split ? "Unsplit: one terminal at a time" : "Split: two terminals side by side"; }
}
/* Which terminals are on screen: the active one, plus the other half of a split. */
function termShown() {
  const sp = TERM.split && TERM.split.filter(id => TERM.tabs.some(t => t.id === id));
  if (sp && sp.length === 2) return sp;
  TERM.split = null;
  return TERM.active ? [TERM.active] : [];
}
async function termRename(id) {
  const t = TERM.tabs.find(x => x.id === id), tab = $(`[data-term="${id}"] .term-name`);
  if (!t || !tab) return;
  const inp = document.createElement("input");
  inp.className = "term-rename"; inp.value = t.renamed ? t.name : ""; inp.placeholder = t.name; inp.maxLength = 40;
  inp.setAttribute("aria-label", "Terminal name");
  tab.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = async keep => {
    if (done) return; done = true;
    if (keep) {
      const r = await save("term_rename", { id, name: inp.value });
      if (r.ok) { t.name = r.name; t.renamed = !!r.renamed; }
    }
    termTabs();
  };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); };
  inp.onblur = () => finish(true);
  inp.onclick = e => e.stopPropagation();
}
function termShow(id) {
  // In a split, a tab that isn't on screen replaces the focused half; one that is just takes the focus.
  if (TERM.split && !TERM.split.includes(id)) TERM.split[TERM.split.indexOf(TERM.active) < 0 ? 0 : TERM.split.indexOf(TERM.active)] = id;
  TERM.active = id;
  const shown = termShown();
  TERM.tabs.forEach(t => {
    const k = shown.indexOf(t.id);
    t.el.hidden = k < 0;
    t.el.classList.toggle("half", shown.length === 2);
    t.el.classList.toggle("right", k === 1);
    t.el.classList.toggle("focus", shown.length === 2 && t.id === id);
  });
  $("#term-body").classList.toggle("split", shown.length === 2);
  termTabs();
  requestAnimationFrame(() => shown.forEach(sid => { const x = TERM.tabs.find(t => t.id === sid); if (x) { try { x.fit.fit(); } catch (e) { /* hidden */ } } }));
  const t = TERM.tabs.find(x => x.id === id);
  if (t) requestAnimationFrame(() => t.x.focus());
}
async function termSplit() {
  if (TERM.split) { TERM.split = null; return termShow(TERM.active); }  // unsplit: keep the focused one
  if (!TERM.active) return termNew();
  const left = TERM.active, other = TERM.tabs.find(t => t.id !== left && !t.dead);
  if (other) { TERM.split = [left, other.id]; return termShow(other.id); }
  await termNew(left);  // a new shell on the right
}
function termAttach(info, replay) {
  const el = document.createElement("div"); el.className = "term-pane"; $("#term-body").append(el);
  const x = new window.Terminal({ fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--mono") || "Menlo, monospace", fontSize: 13, lineHeight: 1.25, cursorBlink: true, scrollback: 5000, theme: termTheme(), allowProposedApi: false });
  const fit = new window.FitAddon.FitAddon();
  x.loadAddon(fit); x.open(el);
  const t = { id: info.id, name: info.name, renamed: !!info.renamed, cwd: info.cwd, x, fit, el, since: replay ? 0 : 0, q: Promise.resolve(), dead: !info.alive };
  el.addEventListener("mousedown", () => { if (TERM.split && TERM.active !== t.id) termShow(t.id); });
  TERM.tabs.push(t);
  x.onData(d => { if (!t.dead) t.q = t.q.then(() => save("term_input", { id: t.id, data: d })); });
  x.onResize(({ cols, rows }) => { if (!t.dead) save("term_resize", { id: t.id, cols, rows }); });
  (async function read() {  // output: each request waits until there is some
    while (TERM.tabs.includes(t)) {
      let r;
      try { r = await api("term_poll", { id: t.id, since: t.since }); } catch (e) { await new Promise(ok => setTimeout(ok, 1500)); continue; }
      if (r.available === false) { t.dead = true; x.write(`\r\n\x1b[2m[${r.why}]\x1b[0m\r\n`); termTabs(); return; }
      if (r.data) x.write(Uint8Array.from(atob(r.data), c => c.charCodeAt(0)));
      t.since = r.next;
      if (!r.alive) { t.dead = true; x.write(`\r\n\x1b[2m[process exited${r.code != null ? ` with code ${r.code}` : ""}. Close this tab, or press + for a new terminal]\x1b[0m\r\n`); termTabs(); return; }
    }
  })();
  return t;
}
async function termNew(splitWith) {
  await loadXterm();
  const r = await save("term_open", { repo: state.repo, cols: 100, rows: 24 });
  if (!r.ok) return alert(String(r.why || "Couldn't open a terminal.").replace(/`/g, ""));
  const t = termAttach(r);
  if (typeof splitWith === "string") TERM.split = [splitWith, t.id];
  termShow(t.id);
  requestAnimationFrame(() => { try { t.fit.fit(); save("term_resize", { id: t.id, cols: t.x.cols, rows: t.x.rows }); } catch (e) { /* ok */ } });
}
/* Run a command the user asked for (a button they clicked, e.g. "Sign in to GitHub") in a new terminal tab, where
   they can see it and answer its questions. */
async function termRun(cmd) {
  TERM.open = true; termLayout();
  await termNew();
  const id = TERM.active;
  if (id) setTimeout(() => save("term_input", { id, data: cmd + "\r" }), 350);
}
window.termRun = termRun;
async function termToggle(force) {
  TERM.open = force == null ? !TERM.open : force;
  if (LUXE_EMBED && !LUXE_TERM) { TERM.open = false; return; }
  if (!LUXE_EMBED) localStorage.setItem("lfg.term.open", TERM.open ? "1" : "");  // Luxe keeps its own
  termLayout();
  if (!TERM.open) { const a = document.activeElement; if (a && a.closest("#term-dock")) a.blur(); return; }
  try { await loadXterm(); } catch (e) { alert(e.message); return; }
  if (!TERM.tabs.length) {  // reattach to shells that are still running (after a reload), else start one
    const l = await api("terms", { scope: "repo" }).catch(() => ({ terms: [] }));  // this repo's terminals only
    (l.terms || []).filter(x => x.alive).forEach(x => termAttach(x, true));
    if (TERM.tabs.length) termShow(TERM.tabs[TERM.tabs.length - 1].id); else await termNew();
  } else termShow(TERM.active || TERM.tabs[0].id);
}
/* Switching project switches the terminal dock to that project's shells, like a VS Code window per folder.
   Shells of other projects keep running and come back when you return. */
async function termRepoChanged() {
  if (!TERM.tabs.length && !TERM.open) return;
  TERM.tabs.forEach(t => { try { t.x.dispose(); } catch (e) { /* ok */ } t.el.remove(); });
  TERM.tabs = []; TERM.active = null; TERM.split = null; termTabs();
  if (!TERM.open) return;
  const l = await api("terms", { scope: "repo" }).catch(() => ({ terms: [] }));
  (l.terms || []).filter(x => x.alive).forEach(x => termAttach(x, true));
  if (TERM.tabs.length) termShow(TERM.tabs[TERM.tabs.length - 1].id); else await termNew();
}
async function termClose(id) {
  const t = TERM.tabs.find(x => x.id === id);
  if (!t) return;
  if (!t.dead && !confirm("Close this terminal? Its shell, and anything running in it, ends.")) return;
  const wasActive = TERM.active === id;
  const wasOpen = TERM.open;
  const index = TERM.tabs.findIndex(x => x === t);
  TERM.tabs = TERM.tabs.filter(x => x !== t);
  if (TERM.split && TERM.split.includes(id)) TERM.split = null;  // one half closed: the other fills the panel
  try { t.x.dispose(); } catch (e) { /* the terminal view can throw while closing; the tab goes anyway */ }
  t.el.remove();
  if (!t.dead) save("term_close", { id });
  if (!TERM.tabs.length) {  // the last one: the panel closes with it
    TERM.active = null; $("#term-body").classList.remove("split"); termTabs();
    if (wasOpen) { TERM.open = false; localStorage.setItem("lfg.term.open", ""); termLayout(); }
    return;
  }
  // Closing one tab must leave the panel usable: focus the neighbour, and keep the dock open.
  const next = TERM.tabs[Math.min(TERM.tabs.length - 1, Math.max(0, index))];
  termShow(wasActive || !TERM.tabs.some(x => x.id === TERM.active) ? next.id : TERM.active);
  termLayout();
}
document.addEventListener("keydown", e => {  // ⌘` or Ctrl+`, from anywhere, the terminal included
  if (LUXE_EMBED) return;  // in LFG Luxe, Luxe toggles its one terminal
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === "Backquote" || e.key === "`")) { e.preventDefault(); e.stopPropagation(); termToggle(); }
}, true);
document.addEventListener("click", e => {
  if (e.target.closest("#term-btn")) return termToggle();
  if (e.target.closest("#term-hide")) return termToggle(false);
  if (e.target.closest("#term-new")) return termNew();
  if (e.target.closest("#term-split")) return termSplit();
  if (e.target.closest("#term-max")) { TERM.max = !TERM.max; $("#term-max").classList.toggle("on", TERM.max); $("#term-max").title = TERM.max ? "Restore" : "Maximise"; return termLayout(); }
  const x = e.target.closest("[data-term-x]");
  if (x) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); return termClose(x.dataset.termX); }
  const tab = e.target.closest("[data-term]"); if (tab && !e.target.closest(".term-rename")) { e.preventDefault(); return termShow(tab.dataset.term); }
});
document.addEventListener("dblclick", e => { const tab = e.target.closest("[data-term]"); if (tab && !e.target.closest("[data-term-x], .term-rename")) { e.preventDefault(); termRename(tab.dataset.term); } });
document.addEventListener("contextmenu", e => { const tab = e.target.closest("#term-tabs [data-term]"); if (tab) { e.preventDefault(); termRename(tab.dataset.term); } });
document.addEventListener("mousedown", e => {  // drag the top edge to resize
  if (!e.target.closest("#term-grip")) return;
  e.preventDefault();
  const y0 = e.clientY, h0 = termH(); TERM.max = false;
  const move = ev => { TERM.h = Math.max(140, Math.min(innerHeight - 120, h0 + (y0 - ev.clientY))); termLayout(); };
  const up = () => { removeEventListener("mousemove", move); removeEventListener("mouseup", up); localStorage.setItem("lfg.term.h", TERM.h); };
  addEventListener("mousemove", move); addEventListener("mouseup", up);
});
addEventListener("resize", () => { if (TERM.open) termLayout(); });
if (!LUXE_EMBED && localStorage.getItem("lfg.term.open") === "1") setTimeout(() => termToggle(true), 300);
window.termToggle = termToggle;

/* The setup guide: run `lfg init` in a repo, turn LFG on for it in Settings, hardened mode, and where to find this
   again. The first time, it opens by itself and has to be finished: no close button, Escape and clicks outside do
   nothing. The ⓘ button in the top bar opens it any time. Steps on Settings light up the real controls, which stay
   usable (the dimmed parts around them are not). */
const SG_STEPS = [
  { title: "Set up LFG in three steps", next: "Start", body: () => `<p>Two minutes, once. LFG only works in repos you turn it on for, so let's do that for your first one.</p>
      <ol class="sg-list"><li><div><b>Run <code>lfg init</code></b> in your repo</div><span>builds the code map LFG's agents read</span></li>
        <li><div><b>Turn LFG on</b> for it in Settings</div><span>skills, guard and hooks, in that repo only</span></li>
        <li><div><b>Choose hardened mode</b></div><span>a second lock, enforced by Claude Code itself</span></li></ol>` },
  { title: "1 · Run lfg init in your repo", body: () => `<p>In a terminal, go to the project you want LFG to work on and run:</p>
      <div class="sg-cmd"><pre id="sg-cmd">cd path/to/your-repo
lfg init</pre><button class="btn small" data-copy="sg-cmd">Copy</button></div>
      <p class="muted small">It builds the code map (a minute or two the first time). The repo then shows up in the project picker and in Settings.</p>
      <div class="sg-found" id="sg-found"></div>`,
    live: card => {
      const box = $("#sg-found", card);
      const tick = async () => {
        const r = await api("repos").catch(() => null), n = (r && r.repos) || [];
        if (box.isConnected) box.innerHTML = n.length ? `${dot("ok")}<span>LFG sees ${n.length === 1 ? "" : `${n.length} repos: `}<b>${n.slice(0, 3).map(x => esc(x.name || x.id)).join(", ")}</b>${n.length > 3 ? "…" : ""}</span>`
          : `${dot("warn")}<span>No repo yet. Run <code>lfg init</code> in one and it shows up here.</span>`;
      };
      tick(); return setInterval(tick, 3000);
    } },
  { title: "2 · Turn LFG on for that repo", page: "settings", tab: "claudecode", target: "#cc-where",
    body: () => `<p>Find your repo in this list and press <b>Turn on</b>. Claude Code then gets LFG's skills, guard and hooks in that repo; every other repo stays exactly as it was.</p><p class="muted small">Same as running <code>lfg enable</code> inside the repo.</p>` },
  { title: "3 · Hardened mode", page: "settings", tab: "claudecode", target: "#cc-hardened",
    body: () => `<p>Recommended. On top of LFG's guard, it writes Claude Code's own deny rules (commit and push, secret files) into each LFG repo's <code>.claude/settings.local.json</code>, so Claude Code itself refuses them too.</p><p class="muted small">Never touches your user settings. Same as <code>lfg enable --hardened</code>.</p>` },
  { title: "Find this again any time", target: "#guide-btn", next: "Finish",
    body: () => `<p>This guide lives behind the <b>ⓘ</b> button in the top bar. Every command LFG understands is under <a href="#help">Help</a>, and these switches stay in <b>Settings → Claude Code</b>.</p>` },
];
function setupGuide(first) {
  if ($("#sg")) return;
  const back = location.hash || "#sessions";
  const root = document.createElement("div");
  root.id = "sg"; root.className = "sg";
  root.innerHTML = `${'<div class="sg-m"></div>'.repeat(4)}<div class="sg-ring" hidden></div><div class="sg-card" role="dialog" aria-modal="true" aria-labelledby="sg-t" tabindex="-1"></div>`;
  document.body.append(root); document.body.classList.add("sg-open");
  const card = $(".sg-card", root), masks = $$(".sg-m", root), ring = $(".sg-ring", root);
  let target = null, live = null;  // target: the selector being lit up (pages re-render, so it's found again each time)
  const place = () => {
    const vw = innerWidth, vh = innerHeight, el = target && $(target);
    if (!el) {
      masks[0].style.cssText = "left:0;top:0;width:100%;height:100%"; masks.slice(1).forEach(m => { m.style.cssText = "display:none"; });
      ring.hidden = true; card.classList.add("center"); card.style.cssText = ""; return;
    }
    const r = el.getBoundingClientRect(), p = 8;
    const x = Math.max(0, r.left - p), y = Math.max(0, r.top - p), x2 = Math.min(vw, r.right + p), y2 = Math.min(vh, r.bottom + p);
    masks[0].style.cssText = `left:0;top:0;width:100%;height:${y}px`;
    masks[1].style.cssText = `left:0;top:${y2}px;width:100%;height:${Math.max(0, vh - y2)}px`;
    masks[2].style.cssText = `left:0;top:${y}px;width:${x}px;height:${y2 - y}px`;
    masks[3].style.cssText = `left:${x2}px;top:${y}px;width:${Math.max(0, vw - x2)}px;height:${y2 - y}px`;
    ring.hidden = false; ring.style.cssText = `left:${x}px;top:${y}px;width:${x2 - x}px;height:${y2 - y}px`;
    card.classList.remove("center");
    const cw = card.offsetWidth, ch = card.offsetHeight;
    const top = y2 + 14 + ch <= vh ? y2 + 14 : y - 14 - ch >= 0 ? y - 14 - ch : Math.max(12, vh - ch - 12);
    card.style.cssText = `left:${Math.min(Math.max(12, x2 - cw), vw - cw - 12)}px;top:${top}px`;
  };
  const waitFor = async (sel, tab) => {
    for (let k = 0; k < 300; k++) {  // Settings → Claude Code reads Claude Code's setup first: give it time
      if (tab) { const b = $(`[data-tabs="settings"] .tab[data-k="${tab}"]`); if (b && !b.classList.contains("on")) b.click(); }
      const el = $(sel); if (el) return el;
      await new Promise(r => setTimeout(r, 100));
    }
    return null;
  };
  const keys = e => {  // no way out but through; Tab stays inside the card
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); }
    if (e.key === "Tab") { const f = $$("button, a[href]", card); if (f.length && !card.contains(document.activeElement)) { e.preventDefault(); f[0].focus(); } }
  };
  const timer = setInterval(place, 250);
  addEventListener("resize", place); document.addEventListener("keydown", keys, true);
  let seq = 0;
  const show = async i => {
    const s = SG_STEPS[i], mine = ++seq;
    clearInterval(live); live = null; target = null;
    if (s.page && (location.hash.slice(1).split("/")[0] || "") !== s.page) location.hash = "#" + s.page;
    card.innerHTML = `<div class="sg-dots" aria-hidden="true">${SG_STEPS.map((_, k) => `<i class="${k === i ? "on" : k < i ? "done" : ""}"></i>`).join("")}</div>
      <h2 id="sg-t">${s.title}</h2><div class="sg-b">${s.body()}</div>
      <div class="sg-a">${i ? '<button class="btn" data-sg="back">Back</button>' : ""}<span class="grow"></span><span class="muted small">${i + 1} of ${SG_STEPS.length}</span><button class="btn primary" data-sg="next">${s.next || "Next"}</button></div>`;
    place(); card.focus();
    if (s.live) live = s.live(card);
    const bk = $('[data-sg="back"]', card); if (bk) bk.onclick = () => show(i - 1);
    $('[data-sg="next"]', card).onclick = () => i < SG_STEPS.length - 1 ? show(i + 1) : finish();
    $$("a[href^='#']", card).forEach(a => a.onclick = e => e.preventDefault());  // links are pointers here, not exits
    if (!s.target) return;
    const wait = document.createElement("p"); wait.className = "muted small sg-wait"; wait.textContent = s.page ? "Loading Settings…" : "";
    if (s.page && !$(s.target)) $(".sg-b", card).append(wait);
    const el = await waitFor(s.target, s.tab);
    if (mine !== seq) return;  // moved on meanwhile
    wait.remove();
    if (el) { target = s.target; el.scrollIntoView({ block: "center" }); place(); }
  };
  const finish = () => {
    clearInterval(timer); clearInterval(live); removeEventListener("resize", place); document.removeEventListener("keydown", keys, true);
    root.remove(); document.body.classList.remove("sg-open");
    if (first) save("tour_done", { name: "setup-guide" });
    if (location.hash !== back) location.hash = back;
  };
  show(0);
}
document.addEventListener("click", e => { if (e.target.closest("#guide-btn")) setupGuide(false); });

/* Star buttons: with the GitHub CLI signed in, one click stars it from your account; otherwise they open GitHub */
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-gh-star]");
  if (!b || b.dataset.busy) return;
  const g = state.gh;  // fetched at startup, so this click can decide now
  if (!g || !g.ready) return;  // not signed in: the link opens github.com as usual
  e.preventDefault();
  if (g.starred) { b.textContent = "★ Starred, thank you"; return; }
  b.dataset.busy = "1"; b.textContent = "Starring…";
  const r = await save("github_star", {});
  b.textContent = r.ok && r.starred ? "★ Starred, thank you" : "★ Star on GitHub";
  if (r.ok && r.starred) state.gh = Object.assign({}, g, { starred: true });
  delete b.dataset.busy;
  if (!(r.ok && r.starred)) window.open(r.url || b.href, "_blank", "noopener");
}, true);
/* In-page links on the home page scroll to their section; the hash stays #lfg, so the router never sees them */
document.addEventListener("click", e => {
  const a = e.target.closest("[data-scroll]");
  if (!a) return;
  e.preventDefault();
  const el = a.dataset.scroll === "top" ? null : document.getElementById(a.dataset.scroll);
  if (a.dataset.scroll !== "top" && !el) return;
  const top = el ? Math.max(0, el.getBoundingClientRect().top + scrollY - 68) : 0, from = scrollY;
  const calm = document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  setTimeout(() => { if (scrollY === from && Math.abs(top - from) > 4) window.scrollTo(0, top); }, 350);  // smooth scrolling unsupported
});
/* The first-run intro: one feature per step, each with its snapshot, then pick what to use. */
const JOURNEY = [
  { k: "Welcome", t: "Welcome to LFG", d: "You're about to stop writing code and start directing it. Here's the 60-second version of how.", v: () => `<div class="jv-stack">${MOCK.run()}</div>` },
  { k: "The flow", t: "One sentence in, a checked change out", d: "Say what you want in Claude Code. LFG grills it into a brief, plans small slices, builds them test-first and checks everything before you see it.", v: () => `<ol class="lp-flow mini">${FLOW.map(([t, c], i) => `<li><span class="lp-n">${String(i + 1).padStart(2, "0")}</span><b>${t}</b><code>${esc(c)}</code></li>`).join("")}</ol>` },
  { k: "Reviews", t: "Talk to the diff", d: "Ask about a single line or a single review comment and get an answer from the code. Decide what to fix without opening a file.", v: () => MOCK.diff() },
  { k: "Insights", t: "Know what to ask before you approve", d: "The fragile files a change touches, the tests it skipped and the team decisions it might break, as questions.", v: () => MOCK.questions() },
  { k: "History", t: "Why is this code here?", d: "Every function's story: the commits that shaped it, with the PRs and tickets behind them.", v: () => MOCK.why() },
  { k: "Guard", t: "Agents can't do the scary things", d: "No pushes, no deploys, no reading secrets. Commits ask you first. Enforced on every command.", v: () => MOCK.guard() },
];
const OBS = { step: 0 };
async function journeyPicker() {
  const d = await api("onboarding");
  const unlocked = await isUnlocked();
  const tile = f => {
    const on = d.complete ? f.enabled : f.id === "coding";
    return `<label class="wl-tile"><input type="checkbox" data-feature="${esc(f.id)}" ${on ? "checked" : ""} ${unlocked ? "" : "disabled"}><span class="wl-check" aria-hidden="true"></span>
      <span class="wl-ico">${icon(FEATURE_ICON[f.id] || "home")}</span><b>${esc(f.name)}</b><span class="wl-desc">${esc(f.description)}</span>
      ${(f.page_titles || []).length ? `<span class="wl-pages">${f.page_titles.map(t => `<span class="tag blue">${esc(t)}</span>`).join("")}</span>` : ""}<span class="wl-skills">${(f.skills || []).slice(0, 4).map(k => `<code>${esc(k)}</code>`).join(" ")}</span></label>`;
  };
  return `${unlocked ? "" : `<div class="callout wl-note">Read-only. To change anything, run <code>lfg ui</code> in your own terminal.</div>`}
    <div class="wl-pick-h"><div><h2>What will you use?</h2><p class="muted">The sidebar shows only these pages. Change it any time in Settings.</p></div><span class="tag blue" id="wl-count"></span></div>
    <div class="wl-grid">${(d.features || []).map(tile).join("")}</div>
    <div class="wl-actions"><button class="btn primary big" id="onboard-save" ${unlocked ? "" : "disabled"}>Start with these</button><button class="btn big" id="onboard-skip" ${unlocked ? "" : "disabled"}>Show me everything</button><span class="save-msg" id="onboard-msg"></span><span class="grow"></span><a class="btn big" href="https://github.com/varun-singhh/lfg" target="_blank" rel="noopener noreferrer" data-gh-star>★ Star LFG on GitHub</a></div>`;
}
PAGES.onboarding = async arg => {
  OBS.step = arg === "pick" ? JOURNEY.length : 0;
  return `<div class="ob">
    <header class="lp-nav">${lfgMark()}<span class="grow"></span><a class="ob-skip" href="#onboarding/pick" data-ob-skip>Skip intro</a></header>
    <div id="ob-body"></div></div>`;
};
async function drawJourney(root) {
  const body = $("#ob-body", root);
  if (!body) return;
  const i = OBS.step, last = JOURNEY.length;
  const dots = `<div class="ob-dots">${JOURNEY.concat([{ k: "Pick" }]).map((s, j) => `<button class="ob-dot${j === i ? " on" : j < i ? " done" : ""}" data-ob-go="${j}" aria-label="${esc(s.k)}"><span></span>${esc(s.k)}</button>`).join("")}</div>`;
  if (i >= last) {
    body.innerHTML = `${dots}<section class="wl-pick ob-pick">${await journeyPicker()}</section>`;
    wireOnboarding(root);
  } else {
    const s = JOURNEY[i];
    body.innerHTML = `${dots}<section class="ob-card"><div class="ob-copy"><span class="tag blue">${esc(s.k)}</span><h1>${esc(s.t)}</h1><p>${esc(s.d)}</p>
      <div class="ob-nav">${i ? '<button class="btn big" data-ob="back">Back</button>' : ""}<button class="btn primary big" data-ob="next">${i === last - 1 ? "Pick what you'll use →" : "Next →"}</button></div>
      <div class="muted small">${i + 1} of ${last}</div></div><div class="ob-vis" aria-hidden="true">${s.v()}</div></section>`;
  }
  $$("[data-ob-go]", body).forEach(b => b.onclick = () => { OBS.step = +b.dataset.obGo; drawJourney(root); });
  const nx = $('[data-ob="next"]', body); if (nx) nx.onclick = () => { OBS.step++; drawJourney(root); };
  const bk = $('[data-ob="back"]', body); if (bk) bk.onclick = () => { OBS.step--; drawJourney(root); };
  const sk = $("[data-ob-skip]", root); if (sk) sk.onclick = e => { e.preventDefault(); OBS.step = last; drawJourney(root); };
}

/* A tour for every dashboard page: the Tour button in the top bar starts the one for the page you're on. */
const PAGE_TOURS = {
  sessions: [
    { sel: "#nav", title: "Your dashboard", body: () => "Everything LFG does, by what you're doing: <b>Your work</b> (runs, todos, reviews, checks), <b>This project</b> (code, insights, docs) and <b>LFG</b> itself (usage, skills, settings)." },
    { sel: "#repo", title: "Pick a project", body: () => "Every page shows the project picked here, and the branch below it narrows runs and checks to one branch." },
    { sel: "#ss-comp", title: "Studio", body: () => "Run Claude Code here: describe the task, <code>/</code> for skills, <code>@</code> for files, drop in screenshots. Sessions from your terminal and the desktop app show up too." },
    { sel: "#bell", title: "Notifications", body: () => "When a check finishes, a run needs a decision or a review is ready, it shows up here." },
    { sel: "#tour-btn", title: "A tour on every page", body: () => "Press <b>Tour</b> on any page to see what it's for." },
  ],
  todos: [{ sel: "[data-td-add]", title: "Add a todo", body: () => "Type and press Enter. It's tagged with the project you're in." }, { sel: ".tdr-st", title: "Status", body: () => "Click the circle to change the status. For a Linear ticket, it's the team's own states." }, { sel: ".tdr", title: "Everything about it", body: () => "Click a todo to open it: notes, and for a Linear ticket its status, priority, assignee, estimate, labels, branch and comments, each changed right there." }],
  runs: [{ title: "Runs", body: () => "Every request you give LFG becomes a run: brief, plan, build, checks, review and ship, with each stage's files." }, { sel: ".runs-bar", title: "Find a run", body: () => "Search by what it was for, its branch or its issue." }],
  review: [{ title: "Reviews", body: () => "Review pull requests and AI chats here. Open one to see the diff, the comments and a chat beside it." }, { sel: ".rv-top", title: "Start a review", body: () => "Pick a pull request or a chat. LFG reads the diff and its callers before it says anything." }, { title: "Talk to the diff", body: () => "In a review, click a line number to ask about that line, or <b>Discuss</b> on a comment to argue with it. Mark each comment <b>Will fix</b> or <b>Not now</b>." }],
  checks: [{ sel: ".view .cols", title: "Latest checks", body: () => "The newest code review, security check and ship check for this project, and what they found." }, { sel: ".view .tabs", title: "Findings", body: () => "Every finding with what's wrong, why it matters and what to do, sorted by severity." }],
  code: [{ title: "Code", body: () => "The code map LFG's agents read instead of whole files, and the architecture's health." }],
  insights: [{ sel: '[data-tabs="insights"]', title: "Three questions", body: () => "<b>Your changes</b>: is this safe to approve? <b>Hotspots</b>: where does this code break? <b>Files</b>: what is this and why is it like this?" }, { sel: "#ins-changes", title: "Before you approve", body: () => "The questions a senior engineer would ask, the fragile files you touched and the problems that keep coming back." }],
  docs: [{ sel: ".doc-nav", title: "Docs", body: () => "LFG's wiki for this project and the docs you asked for: project-wide at the top, then one folder per branch." }],
  knowledge: [{ title: "Knowledge", body: () => "Decisions, rules and lessons LFG remembers about this project, and your own notes. Save one with <code>/lfg:note</code>." }],
  usage: [{ title: "Usage", body: () => "What Claude Code cost, by day, model and project, and what Headroom saved." }],
  skills: [{ title: "Skills", body: () => "Every skill Claude Code can load on this computer, yours and every plugin's, with name clashes and how much context they cost." }],
  integrations: [{ sel: ".int-list", title: "Integrations", body: () => "Turn tools on and off: knowledge graphs, Headroom, SonarQube, Dictate, pentests, Linear. Each one installs locally and can be removed." }],
  settings: [{ sel: ".view .tabs", title: "Settings", body: () => "<b>Claude Code</b>: where LFG is on. <b>General</b>: features, updates, models. Every change is backed up and can be undone." }],
  help: [{ title: "Help", body: () => "How LFG works, every command grouped by what it is for, and short answers." }],
};
Object.keys(PAGE_TOURS).forEach(k => Object.defineProperty(TOURS, "page-" + k, { get: () => PAGE_TOURS[k], enumerable: true }));
function wireTourButton(key) {
  const b = $("#tour-btn"); if (b) { b.hidden = true; return; }  // tours live in Help and ⌘K, not on every page
  if (!b) return;
  b.hidden = !PAGE_TOURS[key];
  b.onclick = () => startTour("page-" + key);
}

/* Runs: each with tags (its PR and that PR's state, its issue, a fix run) and whether it still needs anything (done,
   or not needed: its PR merged or closed, its branch merged, or you said so). Search finds runs by meaning: a vector
   search over each run's brief, tasks and notes, on this computer. */
const LIFE = { active: ["Active", "on"], done: ["Done", "ok"], "not-needed": ["Not needed", ""] };
const runTags = r => `${(r.tags || []).map(t => t.href ? `<a class="tg ${t.tone || ""}" href="${esc(t.href)}" target="_blank" rel="noopener noreferrer" title="${esc(t.state ? `${t.text} is ${t.state.toLowerCase()} on GitHub` : t.text)}" data-stop>${esc(t.text)}${t.state === "MERGED" ? " · merged" : t.state === "CLOSED" ? " · closed" : ""}</a>` : `<span class="tg ${t.tone || ""}"${t.title ? ` title="${esc(t.title)}"` : ""}>${esc(t.text)}</span>`).join("")}${r.life && r.life !== "active" ? `<span class="tg${r.life === "done" ? " ok" : " faded"}" title="${esc(r.life_why || "")}">${esc(LIFE[r.life][0])}${r.life_why && r.life === "not-needed" ? ` · ${esc(r.life_why)}` : ""}</span>` : ""}`;
PAGES.runs = async arg => {
  if (arg) return runDetail(arg);
  const d = await cachedRuns();
  if (d.available === false) return unavailable(d);
  const v = state.runsView = Object.assign({ filter: "active", q: "", hits: null, engine: null }, state.runsView || {});
  const count = k => d.runs.filter(r => k === "all" || (r.life || "active") === k).length;
  const chip = (k, label) => `<button class="pill${v.filter === k ? " on" : ""}" data-runs-filter="${k}">${label} <span class="muted">${count(k)}</span></button>`;
  return `${head("Runs", "Each run is one piece of work LFG took from idea to a commit you can review. Click one to see where it is.")}
    <div class="runs-bar"><input type="search" id="runs-q" placeholder="Search runs by what they're about, e.g. &quot;partition id on windows&quot;" value="${esc(v.q)}" autocomplete="off">
      <span class="seg">${chip("active", "Active")}${chip("done", "Done")}${chip("not-needed", "Not needed")}${chip("all", "All")}</span></div>
    <div id="runs-note" class="muted small"></div>
    <div class="box" id="runs-box"></div>`;
};
function runsTable() {
  const d = state.cache["runs:" + state.repo], v = state.runsView, box = $("#runs-box");
  if (!d || !box) return;
  let rows = d.runs.filter(r => v.filter === "all" || (r.life || "active") === v.filter);
  if (v.hits) {  // search: only matches, best first
    const rank = Object.fromEntries(v.hits.map((h, i) => [h.run, [i, h.score]]));
    rows = d.runs.filter(r => rank[r.run] && (v.filter === "all" || (r.life || "active") === v.filter)).sort((x, y) => rank[x.run][0] - rank[y.run][0]);
    rows.forEach(r => { r.match = rank[r.run][1]; });
  }
  box.innerHTML = table(rows, [
    { k: "slug", label: "Work", html: r => `${esc(runName(r))}${r.current ? ' <span class="tag">current</span>' : ""}${v.hits && r.match != null ? ` <span class="tg on" title="How close it is to your search">${Math.round(r.match * 100)}% match</span>` : ""}${r.about ? `<div class="about clamp">${txt(r.about)}</div>` : ""}<div class="sub">${r.owner ? `filed under ${esc(r.owner_name)} · ${plural(r.tasks_here, "task")} for this repo, ${n(r.tasks_here_done)} done` : r.branch ? `<span class="brtag">${esc(r.branch)}</span>` : ""}</div><div class="run-tags">${runTags(r)}</div>`, sort: r => runName(r) },
    { k: "progress", label: "Where it is", html: r => esc(runLine(r, d.stages)), sort: r => r.progress },
    { k: "attn", label: "Status", html: r => { if (r.fix && r.fix.working) return `<span class="st">${dot("on")}AI working</span>`; if (r.life === "not-needed") return `<span class="st">${dot("")}${esc(r.life_why || "Not needed")}</span>`; const a = runAttention(r); return a.length ? `<span class="st">${dot(a[0][0])}${esc(a[0][1])}</span>` : `<span class="st">${dot("ok")}${r.life === "done" ? "Done" : "On track"}</span>`; }, sort: r => runAttention(r).length },
    { k: "created", label: "Started", html: r => `<span class="nowrap">${ago(r.created)}</span>` },
  ], { filter: false, onRow: r => (location.hash = "#runs/" + encodeURIComponent(r.run)), emptyTitle: v.hits ? "No run matches that" : v.filter === "active" ? "Nothing active" : "No runs here", emptyBody: v.hits ? "Try other words, or the All filter." : v.filter === "active" ? "Every run is done or not needed. See Done or All." : "Start one in Claude Code with <code>/lfg:lfg</code> and what you want built." });
  mountTables(box);
}
let runsTimer = null;
function wireRuns(root) {
  if (!$("#runs-box", root)) return;
  const v = state.runsView, note = $("#runs-note", root);
  const engineNote = r => {
    if (!r || !r.engine) { note.innerHTML = ""; return; }
    note.innerHTML = r.engine === "embeddings" ? `Searching by meaning with <code>${esc(r.model)}</code> on your Ollama.`
      : `Word-based vector search (TF-IDF). For search by meaning, install the local embedding model <code>${esc(r.model)}</code> (about 270 MB, from the Ollama library, runs only on your Ollama): <button class="btn small" id="runs-model">Install</button>`;
    const b = $("#runs-model", note);
    if (b) b.onclick = async () => { b.disabled = true; b.textContent = "Installing…"; const s = await save("ollama_pull", { name: r.model }); note.innerHTML = s.ok ? "Downloading the model in the background; search uses it once it's ready." : fmtWhy(s.why || "Couldn't start the download."); };
  };
  const run = async () => {
    const q = $("#runs-q", root).value.trim(); v.q = q;
    if (!q) { v.hits = null; engineNote(null); return runsTable(); }
    note.innerHTML = '<span class="spin"></span> Searching…';
    const r = await api("runs_search", { q });
    if (v.q !== q) return;  // a newer search is on its way
    v.hits = r.results || []; engineNote(r); runsTable();
  };
  $("#runs-q", root).oninput = () => { clearTimeout(runsTimer); runsTimer = setTimeout(run, 350); };
  $$("[data-runs-filter]", root).forEach(b => b.onclick = () => { v.filter = b.dataset.runsFilter; $$("[data-runs-filter]", root).forEach(x => x.classList.toggle("on", x === b)); runsTable(); });
  if (v.q) run(); else runsTable();
}

const FILE_NAMES = { "01-brief.md": "The idea, written up", "02-design.md": "The plan", "tasks.json": "Task list", "04-qa.md": "Test report",
  "ready.json": "Check results", "05-secure.json": "Security check", "05-pentest.json": "Security test", "06-review.json": "Code review",
  "07-shipcheck.json": "Ship check", "COMMIT_MSG.md": "Commit message", "PR_BODY.md": "Pull request text", "progress.md": "Progress notes", "fix-report.md": "What the AI fix run did" };
const fileName = f => FILE_NAMES[f] || (/^03-build-(.+)\.md$/.test(f) ? `Build notes · ${f.slice(9, -3)}` : /^03-fix-(.+)\.md$/.test(f) ? `Fix notes · ${f.slice(7, -3)}` : null);
/* documents in pipeline order: brief, plan, tasks, build notes, tests, checks, security, review, ship, packet, notes */
const FILE_ORDER = ["01-brief.md", "02-design.md", "tasks.json", "03-build-", "04-qa.md", "ready.json", "05-secure.json", "05-pentest.json",
  "06-review.json", "07-shipcheck.json", "COMMIT_MSG.md", "PR_BODY.md", "progress.md"];
const fileRank = f => { const i = FILE_ORDER.findIndex(x => f === x || (x.endsWith("-") && f.startsWith(x))); return i < 0 ? 99 : i; };

const runLifeBar = (d, run) => d.owner_name ? "" : `<div class="run-life"><div class="run-tags">${runTags(d)}</div><span class="grow"></span>${d.archived
  ? `<button class="btn small" data-run-needed="1" data-run="${esc(run)}">Needed again</button>`
  : `<button class="btn small" data-run-needed="0" data-run="${esc(run)}" title="Hide it from Active; nothing is deleted">Mark not needed</button>`}</div>`;
/* A whole run as one document: what it is, its tasks and checks, then every document in pipeline order */
async function runExport(d, run, files) {
  const meta = [d.branch ? `**Branch:** \`${d.branch}\`` : "", d.pr ? `**Pull request:** #${d.pr}${d.pr_url ? ` (${d.pr_url})` : ""}` : "", d.issue ? `**Issue:** ${d.issue}` : "",
    `**Started:** ${new Date(d.created).toLocaleString()}`, d.lane ? `**Lane:** ${d.lane}` : "", `**Run:** \`${run}\``].filter(Boolean).map(x => `- ${x}`).join("\n");
  const parts = [meta];
  if (d.tasks_list.length) parts.push(`## Tasks\n\n${d.tasks_list.map(taskMd).join("\n\n")}`);
  if (d.checks.length) parts.push(`## Checks\n\n${checksMd(d.checks)}`);
  for (const f of files.filter(f => !["tasks.json", "ready.json"].includes(f.name))) {
    const x = await api("file", { run, f: f.name });
    if (x.text && x.text !== "not found") parts.push(`## ${f.label}\n\n${demote(fileMd(f.name, x.text), 2)}`);
  }
  return { title: runName(d).split(/\s{2,}|\n/)[0].trim(), md: parts.filter(Boolean).join("\n\n") };
}
async function runDetail(run) {
  const [d, all] = await Promise.all([api("run", { run }), cachedRuns()]);
  if (d.available === false) return unavailable(d);
  const p = runPlace(all.stages, d.stages, d), attn = runAttention(d);
  const stuck = { "fix-checks": "gate", "fix-review": "review", "fix-block": "review", "fix-security": "secure", "fix-ship": "ship" }[p.next];
  const steps = `<div class="steps">${all.stages.map(([k]) => `<span class="${k === stuck ? "stuck" : d.stages[k] ? "done" : k === p.next ? "next" : ""}">${esc(STEP[k] || k)}</span>`).join("")}</div>`;
  const files = d.files.filter(f => fileName(f.name)).map(f => ({ ...f, run, label: fileName(f.name) }))
    .sort((a, b) => fileRank(a.name) - fileRank(b.name) || a.name.localeCompare(b.name));
  const tasks = d.tasks_list.length ? `<div class="box items">${d.tasks_list.map(taskItem).join("")}</div>` : "";
  const recheck = d.owner_name || !d.current ? "" : d.checking
    ? `<p class="muted small" data-checks-running>Running the checks now (started ${ago(d.checking === true ? "" : d.checking)}). This page updates when they finish; a big project can take several minutes.</p>`
    : `<p><button class="btn small" data-run-checks="${esc(run)}">Run checks again</button> <span class="muted small">lint, types, tests and build, in the background</span></p>`;
  const checks = d.checks.length ? `${recheck}<div class="box items">${readyChecks(d.checks)}</div>` : recheck;
  crumbs("runs", runName(d));
  const docs = files.length ? section("Documents", `<div class="box"><ul class="list">${files.map(f => `<li><a href="#" class="grow" data-run-file='${esc(JSON.stringify([f.run, f.name]))}'>${esc(f.label)}</a><span class="muted small nowrap" title="${esc(f.mtime)}">${ago(f.mtime.replace(" ", "T"))}</span></li>`).join("")}</ul></div>`) : "";
  const xp = `<div class="page-x">${exportBtn(() => runExport(d, run, files))}<span class="muted small">the whole run: details, tasks, checks and every document</span></div>`;
  if (d.fix) return `${xp}${head(runName(d), `On branch <span class="brtag">${esc(d.branch)}</span>${d.session ? ` · <a href="#sessions/${esc(d.session)}">Open its session</a>` : ""}${d.pr ? ` · <a href="#review/yours/${esc(d.pr)}">PR #${esc(d.pr)} in Reviews</a>${d.pr_url ? ` · <a href="${esc(d.pr_url)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>` : ""}` : ""} · started ${ago(d.created)}`, '<a class="back" href="#runs">← All runs</a>')}${runLifeBar(d, run)}
    <div class="panel"${d.fix.working ? " data-run-working" : ""}><div class="row"><b>${d.fix.working ? '<span class="spin"></span> ' : ""}${esc(runLine(d))}</b></div>
      ${d.worktree ? `<p class="muted small">Working in <code>${esc(d.worktree)}</code>. Nothing is committed or pushed; review the changes there with <code>git diff</code>.</p>` : ""}
      ${Object.keys(d.fix.titles || {}).length ? `<div class="box items">${Object.entries(d.fix.titles).map(([i, c]) => [i, c, d.fix.items[i] || (d.fix.working ? { status: "working" } : {})]).map(([i, c, x]) => `<div class="fx-i"><span class="grow fx-t"><span>${esc(c.title || i)}${c.path ? ` <span class="muted small">${esc(c.path.split("/").pop())}${c.line ? ":" + c.line : ""}</span>` : ""}</span>${x.note ? `<span class="fx-note">${esc(x.note)}</span>` : ""}${(x.files || []).length ? `<span class="muted small">${x.files.map(esc).join(", ")}</span>` : ""}</span>${FIX_SAY[x.status] ? tagHtml(...FIX_SAY[x.status]) : ""}</div>`).join("")}</div>` : ""}</div>
    ${docs}`;
  return `${xp}${head(runName(d), `${d.owner_name ? `Filed under ${esc(d.owner_name)} · ` : ""}${d.branch ? `On branch ${esc(d.branch)} · ` : ""}started ${ago(d.created)}`, '<a class="back" href="#runs">← All runs</a>')}${runLifeBar(d, run)}
    ${d.about ? `<p class="about lead">${txt(d.about)}</p>` : ""}
    <div class="panel"><div class="row"><b>${p.finished ? "All steps done" : `${p.done} of ${p.total} steps done`}</b><span class="muted${p.blocked ? " stuck-text" : ""}">${p.finished ? "· the commit message is ready for you to review" : `· next: ${esc(NEXT[p.next])}`}</span></div>
      <div class="progress${p.blocked ? " stuck" : p.finished ? " done" : ""}"><span style="width:${pct(p.done, p.total)}%"></span></div>${steps}</div>
    ${attn.length ? section("Needs your attention", `<div class="callout ${attn.some(a => a[0] === "bad") ? "bad" : "warn"}"><ul class="attn">${attn.map(([tn, text]) => `<li>${dot(tn)}<span class="grow">${esc(text)}</span></li>`).join("")}</ul></div>`) : ""}
    ${tasks ? section("Tasks", tasks, `${d.tasks.done} of ${d.tasks.total} done · click one for its steps`) : ""}
    ${checks ? section("Checks", d.ready === "stale" && d.checks.length ? `<p class="muted small">These ran ${ago(d.checked_at)}, before the latest work on this run, so they may no longer hold. Run <code>/lfg:check</code> for a fresh result.</p>${checks}` : checks, d.ready === "stale" ? "out of date" : "click a failed one to see why") : d.owner_name ? section("Checks", `<p class="muted small">This run's checks run in ${esc(d.owner_name)}, on its code, so they aren't shown here.</p>`) : ""}
    ${docs}`;
}

PAGES.issues = async () => {
  const d = await api("issues");
  if (d.available === false) return `${head("Issues", "Your Linear issues, copied into dev-graph by <code>/lfg:inbox</code>.")}${unavailable(d, "Issues aren't available")}`;
  const ws = d.linear_workspace;
  const key = r => [r.legacyRef, r.slug].find(v => /^[A-Z][A-Z0-9]+-\d+$/.test(v || ""));
  const title = r => {
    const k = key(r), link = k && ws ? ` <a class="small" href="https://linear.app/${encodeURIComponent(ws)}/issue/${encodeURIComponent(k)}" target="_blank" rel="noopener noreferrer">${esc(k)} ↗</a>` : k ? ` <span class="muted small">${esc(k)}</span>` : "";
    const name = !r.title || !/\s/.test(r.title) ? words(String(r.title || r.slug).replace(/^iss-/, "")) : r.title;  // a bare ID reads as words
    return `${esc(name)}${link}`;
  };
  const bySlug = Object.fromEntries(d.issues.map(i => [i.slug, i]));
  const fill = rows => rows.map(r => ({ ...bySlug[r.slug], ...r }));
  const cols = [{ k: "title", label: "Issue", html: title }, { k: "status", label: "Status", html: r => `${st(r.status)}${r.graph_status ? `<div class="sub">finished in its run</div>` : ""}` },
    { k: "branches", label: "Branch", html: r => (r.branches || []).length ? r.branches.map(b => `<code>${esc(b)}</code>`).join(" ") : '<span class="muted">—</span>', sort: r => (r.branches || []).join(" ") },
    { k: "updatedAt", label: "Updated", html: r => `<span class="nowrap">${ago(r.updatedAt)}</span>` }];
  const open = r => openDrawer(r.title || words(r.slug), `<div class="readable"><p>${st(r.status)} <span class="tag">${esc(words(r.issueType || "issue"))}</span>${(r.branches || []).map(b => ` <code>${esc(b)}</code>`).join("")}</p>
    ${r.graph_status ? `<p class="muted small">Its task passed in the run; dev-graph still says ${esc(words(r.graph_status))}.</p>` : ""}
    ${r.text_from ? `<p class="muted small">This text comes from the run's plan (<a href="#runs/${encodeURIComponent(r.text_from)}">${esc(runName({ slug: String(r.text_from).slice(14) }))}</a>); the issue itself was saved without it.</p>` : ""}
    ${r.description ? `<div class="md">${md(r.description)}</div>` : '<p class="muted">No description was written for this issue.</p>'}
    ${r.acceptanceCriteria ? `<h3>Done when</h3><div class="md">${md(r.acceptanceCriteria)}</div>` : ""}</div>`);
  const sub = r => { const t = String(r.description || ""); return (r.title && t.startsWith(r.title) ? t.slice(r.title.length) : t).replace(/^\s*Steps:\s*/, "").trim(); };
  cols[0].html = r => `${title(r)}${sub(r) ? `<div class="sub clamp">${esc(sub(r))}</div>` : ""}`;
  const plain = rows => table(fill(rows), cols, { onRow: open });
  const where = `${esc(repoName())}${state.branch ? ` on <code>${esc(state.branch === "-" ? "no branch recorded" : state.branch)}</code>` : ""}`;
  return `${head("Issues", `Issues for ${where}: ${n(d.ready.length)} ready to start, ${n(d.blocked.length)} waiting on other work.`)}
    ${d.error ? `<div class="callout bad">Couldn't read the issues: ${esc(d.error)}</div>` : ""}
    ${d.hidden ? `<p class="muted small">${plural(d.hidden, "issue")} not shown: ${d.hidden === 1 ? "it belongs" : "they belong"} to another repo or branch, or no run or branch name ties ${d.hidden === 1 ? "it" : "them"} to one.</p>` : ""}
    ${tabs("issues", [
      ["ready", "Ready to start", d.ready.length, () => `<div class="box">${plain(d.ready)}</div>`],
      ["blocked", "Waiting on other work", d.blocked.length, () => `<div class="box">${plain(d.blocked)}</div>`],
      ["stale", "Stale", d.stale.length, () => `<p class="muted small">Still open and not touched for ${n(d.stale_days)} days or more.</p><div class="box">${table(d.stale, cols, { onRow: open, emptyTitle: "Nothing stale", emptyBody: `Every open issue changed in the last ${n(d.stale_days)} days.` })}</div>`],
      ["all", "All", d.issues.length, () => `<div class="box">${table(d.issues, cols, { onRow: open, emptyTitle: "No issues yet", emptyBody: "Run <code>/lfg:inbox</code> in Claude Code to bring in your Linear issues." })}</div>`],
    ])}`;
};

/* Local SonarQube: what SonarCloud would flag, found before you push */
function sonarTab(q) {
  const m = q.measures || {};
  const SEV = { BLOCKER: "bad", CRITICAL: "bad", HIGH: "bad", MAJOR: "warn", MEDIUM: "warn" };
  const KIND = { BUG: "Bug", VULNERABILITY: "Vulnerability", CODE_SMELL: "Code smell", SECURITY_HOTSPOT: "Hotspot" };
  const gate = q.gate === "OK" ? tagHtml("Gate passed", "ok") : q.gate === "ERROR" ? tagHtml("Gate failed", "bad") : q.gate ? tagHtml(q.gate, "warn") : tagHtml("Not scanned yet", "");
  const scan = q.server !== "up" ? "" : q.scanning ? `<span class="rv-note" data-sq-scanning><span class="spin"></span>Scanning · started ${ago(q.scanning)}</span>` : `<button class="btn small" data-sq-scan>${icon("refresh")} Scan now</button>`;
  const what = q.ts ? `scanned <span class="brtag">${esc(q.branch || "?")}</span>${q.head ? ` at <span class="brtag">${esc(q.head)}</span>` : ""}${q.base_name ? ` vs <span class="brtag">${esc(q.base_name)}</span>` : ""} · ${ago(q.ts)}` : "";
  const tile = (k, v) => `<div class="sq-tile"><div class="k">${k}</div><div class="v">${esc(v ?? "–")}</div></div>`;
  const issue = r => `<div class="sq-row">${tagHtml((words(String(r.severity || "").toLowerCase()) || "–").replace(/^./, c => c.toUpperCase()), SEV[r.severity] || "")}${tagHtml(KIND[r.kind] || words(String(r.kind || "").toLowerCase()), "")}<span class="grow"><span class="sq-msg">${esc(r.message || "")}</span><span class="rv-row-m"><span class="brtag" title="${esc(r.path || "")}">${esc((r.path || "").split("/").pop())}${r.line ? ":" + r.line : ""}</span><span class="mono">${esc(r.rule || "")}</span></span></span></div>`;
  const mine = (q.issues || []).filter(i => i.mine), rest = (q.issues || []).filter(i => !i.mine);
  const byKind = Object.entries(q.rest_by_kind || {}).map(([k, v]) => tagHtml(`${KIND[k] || words(k.toLowerCase())} ${v}`, "")).join("");
  return `${q.server !== "up" ? `<div class="callout warn">SonarQube isn't running (${esc(q.server)}). Turn it on in <a href="#integrations">Integrations</a>.</div>` : ""}
    <div class="rv-card sq-head"><div class="sq-line">${gate}<span class="rv-row-m">${what}</span><span class="grow"></span>${scan}</div>
      ${q.ts ? `<div class="sq-tiles">${tile("Bugs", m.bugs)}${tile("Vulnerabilities", m.vulnerabilities)}${tile("Code smells", m.code_smells)}${tile("Hotspots", m.security_hotspots)}${tile("Duplication", m.duplicated_lines_density != null ? m.duplicated_lines_density + "%" : null)}</div>` : ""}
      ${(q.conditions || []).filter(c => c.status === "ERROR").map(c => `<div class="sq-line">${tagHtml("Failed", "bad")}<span>${esc(words(c.metricKey))} is ${esc(c.actualValue)} (limit ${esc(c.comparator)} ${esc(c.errorThreshold)})</span></div>`).join("")}
      <div class="sq-line" id="sq-cloud"><span class="muted small">Checking SonarCloud…</span></div></div>
    ${q.ts ? `<div class="rv-card-h sq-sub">On your branch<span class="muted small">${plural(mine.length, "issue")} on lines it changed</span></div>
      <div class="rv-card sq-list">${mine.length ? mine.map(issue).join("") : '<p class="muted small">Nothing on the lines this branch changed.</p>'}</div>` : ""}
    ${rest.length ? `<details class="rv-card"><summary class="rv-card-h">Rest of the repo · ${plural(rest.length, "issue")}<span class="sq-kinds">${byKind}</span></summary><div class="sq-list">${rest.map(issue).join("")}</div></details>` : ""}
    ${q.url ? `<p class="muted small">Full report in <a href="${esc(q.url)}" target="_blank" rel="noopener noreferrer">SonarQube ↗</a> · sign in as admin, <code>lfg sonar login</code> shows the password</p>` : ""}`;
}
async function wireSonar(root) {
  $$("[data-sq-scan]", root).forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = "Starting…";
    const r = await save("sonar_scan", { repo: state.repo });
    if (!r.ok) { alert(String(r.why || "Couldn't start the scan.").replace(/`/g, "")); b.disabled = false; b.textContent = "Scan now"; return; }
    route({ soft: true });
  });
  if ($("[data-sq-scanning]", root)) setTimeout(() => { if (location.hash.startsWith("#checks") && $("[data-sq-scanning]")) route({ soft: true }); }, 10000);
  const box = $("#sq-cloud", root);
  if (box) {
    const c = await api("sonar_cloud");
    const failed = c && /fail|cancel/i.test(`${c.conclusion} ${c.title}`), crashed = c && /analysis failed/i.test(c.title || c.summary || "");
    box.innerHTML = !c || !c.found ? '<span class="muted small">No SonarCloud check on this commit (not pushed yet, or the repo doesn\'t use SonarCloud)</span>'
      : `${tagHtml(`SonarCloud: ${crashed ? "analysis failed" : c.conclusion || c.status || "?"}`, c.conclusion === "success" ? "ok" : failed ? "bad" : "warn")}<span class="rv-row-m">on <span class="brtag">${esc(String(c.sha).slice(0, 7))}</span>${crashed ? " · their side, not your code" : c.title ? ` · ${esc(c.title)}` : ""}${c.url ? ` · <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">open ↗</a>` : ""}</span>`;
  }
}

PAGES.checks = async () => {
  const [r, s] = await Promise.all([api("reviews"), api("security")]);
  const last = s.secure[0], ship = s.shipcheck[0], rev = r.verdicts[0];
  const open = r.findings.filter(f => !f.feedback);
  const sum = `<div class="cols">${stat("Latest code review", rev ? say(rev.verdict)[0] : "None yet", rev ? plural(rev.findings, "finding") : "run <code>/lfg:review-coach</code>")}${stat("Latest security check", last ? say(last.verdict)[0] : "None yet", last ? (last.blocking ? `${plural(last.blocking, "problem")} to fix` : "nothing blocking") : "run <code>/lfg:secure</code>")}${stat("Latest ship check", ship ? (ship.pass ? "Passed" : "Failed") : "None yet", ship ? `${ship.ok} of ${ship.total} checks passed${(ship.manual || []).length ? ` · ${ship.manual.length} for you to do` : ""}` : "run <code>/lfg:ship</code>")}</div>`;
  const sevSort = { blocker: 0, critical: 0, high: 1, major: 1, medium: 2, minor: 3, low: 3, nit: 4 };
  const secMd = x => [`**Result:** ${x.verdict || "?"}${x.blocking ? ` · ${x.blocking} to fix` : ""}`, x.ts ? `**When:** ${new Date(x.ts).toLocaleString()}` : "", x.scope ? `**Checked:** ${x.scope}` : "",
    Object.entries(x.inventory || {}).some(([, v]) => v) ? `**New things checked:** ${Object.entries(x.inventory).filter(([, v]) => v).map(([k, v]) => `${v} ${words(k)}`).join(", ")}` : "",
    (x.scanners || []).length ? `**Scanners:** ${x.scanners.map(c => typeof c === "string" ? c : c.name || JSON.stringify(c)).join(", ")}` : "", findingsMd(x.findings, "No security problems found.")].filter(Boolean).join("\n\n");
  const shipOne = x => [`**Result:** ${x.pass ? "pass" : "fail"} · ${x.ok} of ${x.total} passed`, x.note || "", shipMd((x.checks || []).map(c => ({ check: c.check || c.name, detail: c.detail, manual: c.manual, status: c.status, ok: c.ok })))].filter(Boolean).join("\n\n");
  const checksExport = () => ({ title: `Checks · ${repoName()}`, md: [
    `## Latest code review\n\n${rev ? `**Verdict:** ${rev.verdict} · ${plural(rev.findings, "finding")} · run \`${rev.run}\`` : "_None yet._"}`,
    `## Review findings\n\n${findingsMd(r.findings.map(f => Object.assign({}, f, { detail: [f.detail || "", f.run ? `From run ${f.run}` : "", f.feedback ? `Your call: ${f.feedback}` : ""].filter(Boolean).join(". ") })), "No findings.")}`,
    `## Latest security check\n\n${last ? secMd(last) : "_None yet._"}`,
    s.pentest[0] ? `## Latest security test\n\n${MD_VIEWS["05-pentest.json"](s.pentest[0])}` : "",
    `## Latest ship check\n\n${ship ? shipOne(ship) : "_None yet._"}`].filter(Boolean).join("\n\n") });
  return `<div class="page-x">${exportBtn(checksExport)}</div>${head("Checks", "What the code reviews and security checks found, and the actions LFG stopped to keep your work safe.")}
    ${sum}
    <div class="section">${tabs("checks", [
      ["review", "Review findings", r.findings.length, () => `<div class="box">${table(r.findings, [
        { k: "severity", label: "How serious", html: x => st(x.severity), sort: x => -(sevSort[String(x.severity).toLowerCase()] ?? 5) },
        { k: "message", label: "Finding", html: x => `${txt(x.title || x.finding || x.message || x.id)}${x.fix ? `<div class="sub clamp">What to do: ${txt(x.fix)}</div>` : ""}${x.file ? `<div class="sub mono">${esc(x.file)}${x.line ? ":" + esc(x.line) : ""}</div>` : ""}<div class="sub">from <a href="#runs/${encodeURIComponent(x.run)}">${esc(runName({ slug: String(x.run || "").slice(14) }))}</a></div>` },
        { k: "feedback", label: "Your call", html: x => st(x.feedback, "not decided") }], { onRow: x => openDrawer("Review finding", `<div class="readable">${findingCard(x)}</div>`, { title: "Review finding", md: findingMd(x).replace(/^### /, "## ") }), emptyTitle: "No findings", emptyBody: "Run <code>/lfg:review-coach</code> on a change." })}</div>${open.length ? `<p class="muted small">Record your call with <code>lfg feedback add &lt;id&gt; accept|reject</code>.</p>` : ""}`],
      ["security", "Security checks", s.secure.length, () => `<div class="box">${table(s.secure, [
        { k: "verdict", label: "Result", html: x => st(x.verdict) },
        { k: "blocking", label: "Problems to fix", num: true },
        { k: "inventory", label: "New things checked", html: x => esc(Object.entries(x.inventory).filter(([, v]) => v).map(([k, v]) => `${v} ${words(k)}`).join(", ") || "none") },
        { k: "ts", label: "When", html: x => `<span class="nowrap">${ago(x.ts)}</span>` }],
        { onRow: x => openDrawer("Security check", `<div class="readable"><p>${st(x.verdict)}</p>${x.scope ? `<p class="muted">Checked: ${txt(x.scope)}</p>` : ""}${findingList(x.findings, "No security problems found.")}</div>`, { title: `Security check · ${x.run || ""}`, md: secMd(x) }) })}</div>`],
      ["pentest", "Security tests", s.pentest.length, () => `<div class="box">${table(s.pentest, [{ k: "status", label: "Result", html: x => st(x.status) }, { k: "summary", label: "What happened", html: x => `<div class="clamp">${txt(x.summary)}</div>` }, { k: "model", label: "Local model" }],
        { onRow: x => openDrawer("Security test", `<div class="readable">${JSON_VIEWS["05-pentest.json"](x)}</div>`, { title: `Security test · ${x.run || ""}`, md: MD_VIEWS["05-pentest.json"](x) }) })}</div>`],
      ["ship", "Ship checks", s.shipcheck.length, () => `<div class="box">${table(s.shipcheck, [{ k: "pass", label: "Result", html: x => st(x.pass ? "pass" : "fail") }, { k: "ok", label: "Passed", html: x => `${x.ok} of ${x.total}` }, { k: "failed", label: "What failed", html: x => esc((x.failed || []).join(", ") || "—") }, { k: "ts", label: "When", html: x => `<span class="nowrap">${ago(x.ts)}</span>` }],
        { onRow: x => openDrawer("Ship check", `<div class="readable"><p>${st(x.pass ? "pass" : "fail")}</p>${x.note ? `<p class="muted">${txt(x.note)}</p>` : ""}<div class="items">${shipChecks(x.checks)}</div></div>`, { title: `Ship check · ${x.run || ""}`, md: shipOne(x) }) })}</div>`],
      ...(s.sonar ? [["sonar", "SonarQube", s.sonar.mine || null, () => sonarTab(s.sonar)]] : []),
      ["stopped", "Stopped actions", r.blocked.length, () => `<p class="muted">Actions an agent tried that break a rule, so LFG stopped them. Nothing here needs you; it shows the guard working.</p><div class="box">${table(r.blocked, [{ k: "why", label: "What was stopped", html: x => esc(x.why || x.tool) }, { k: "rule", label: "Rule", html: x => `rule ${esc(x.rule)}` }, { k: "ts", label: "When", html: x => `<span class="nowrap">${ago(x.ts)}</span>` }])}</div>`],
    ])}</div>`;
};

PAGES.code = async () => {
  const [c, a] = await Promise.all([api("code"), api("architecture")]);
  const g = await api("graphs");
  const [gText, gTone] = say(g.status);
  const mapRow = `<div class="box pad row">${dot(gTone)}<div class="grow"><b>Code map: ${esc((gText || "unknown").toLowerCase())}</b><div class="meta">${g.status === "syncing" ? "Building in the background. This page updates when it's done." : g.synced_at ? `Updated ${ago(g.synced_at)}${g.seconds ? ` in ${Math.round(g.seconds)}s` : ""}.` : "Not built yet."}${g.error ? ` Last error: ${esc(String(g.error).slice(0, 200))}` : ""}</div></div>
    ${mapBtn(g.status)}${g.status !== "missing" && g.status !== "syncing" ? '<button class="btn small" data-map-build="rebuild">Rebuild from scratch</button><button class="btn small" data-map-build="docs" title="Wikis, call flows and playbooks">Refresh docs</button>' : ""}</div>`;
  if (c.available === false && a.available === false) return `${head("Code", "LFG keeps a map of this project so agents read only the parts that matter.")}${mapRow}
    ${g.status === "syncing" ? "" : empty("No code map yet", "Build it now. It runs in the background on this computer and usually takes a minute or two.")}`;
  let summary = "";
  if (c.available !== false) {
    const cov = pct(c.coverage.tested, c.coverage.tested + c.coverage.untested);
    summary = `${n(c.nodes.File)} code files, ${n((c.nodes.Function || 0) + (c.nodes.Class || 0))} functions and classes; code-review-graph links ${cov}% of them to a test.`;
  }
  const risky = c.available !== false ? (c.hotspots || []).slice(0, 10) : [];
  const notes = a.available !== false ? a.rationale : [];
  return `${head("Code", `LFG keeps a map of this project so agents read only the parts that matter. ${summary}`)}
    ${mapRow}
    ${risky.length ? section("Where changes are riskiest", `<div class="box">${table(risky, [
      { k: "symbol", label: "Code", html: r => `${esc(r.symbol)}<div class="sub">${esc(r.file)}</div>` },
      { k: "callers", label: "Used by", num: true, html: r => plural(r.callers, "place") },
      { k: "coverage", label: "Tested", html: r => (r.coverage === "tested" ? `${dot("ok")} Yes` : `${dot("warn")} No`) }], { filter: false })}</div>`, "used in many places, so a change here reaches far") : ""}
    ${notes.length ? section("Why the code is the way it is", `<div class="box">${table(notes, [{ k: "note", label: "Explanation" }, { k: "file", label: "Where", html: r => `<span class="small muted mono nowrap">${esc(r.file + (r.line ? ":" + r.line : ""))}</span>` }])}</div>`, `docstrings and WHY / NOTE / HACK comments${a.rationale_total > notes.length ? `, first ${notes.length} of ${n(a.rationale_total)}` : ""}`) : ""}`;
};

/* Docs: a tree. Project docs (LFG's wiki, glossary, decisions, guides you asked for) at the root, then one folder
   per branch for docs about that branch's work. */
PAGES.docs = async arg => {
  const d = await api("docs");
  if (d.available === false) return unavailable(d);
  const parts = (arg || "").split("/");
  let src = parts[0], path = decodeURIComponent(parts.slice(1).join("/"));
  const all = t => t.items.concat(...t.folders.map(f => f.items));
  if (!src) { const pick = (d.intro || [])[0] || (d.views || [])[0] || all(d.root)[0]; if (pick) { src = pick.src; path = pick.path; } }
  const on = it => it.src === src && it.path === path;
  const link = (it, ico) => `<a href="#docs/${esc(it.src)}/${encodeURIComponent(it.path)}" class="${on(it) ? "on" : ""}" title="${esc(it.title)}">${ico ? icon(ico) : ""}${esc(it.title)}</a>`;
  const folder = (name, items, tag, open) => `<details class="doc-folder"${open || items.some(on) ? " open" : ""}><summary>${icon("folder")}<span class="grow">${esc(name)}</span>${tag || ""}<span class="count">${items.length}</span></summary>${items.map(x => link(x)).join("")}</details>`;
  const STATE = { current: "current", default: "default", merged: "merged", deleted: "deleted" };
  const mine = all(d.root).length + d.branches.reduce((n, b) => n + all(b).length, 0);
  const grp = (t, extra) => `<div class="grp"><span>${t}</span>${extra || ""}</div>`;
  const nav = `${grp("Getting started")}${(d.intro || []).map(x => link(x, "docs")).join("")}
    ${grp("Your docs")}${mine ? d.root.items.map(x => link(x)).join("") + d.root.folders.map(f => folder(f.name, f.items)).join("") : '<p class="meta small pad">None yet. Write one with <b>New doc</b>.</p>'}
    ${d.branches.length ? grp("Branches") + d.branches.map(b => folder(b.name, all(b), b.state ? `<span class="tag${b.state === "current" ? " blue" : ""}">${STATE[b.state]}</span>` : "", b.name === state.branch || b.state === "current")).join("") : ""}`;
  let body;
  if (src === "new" || src === "edit") body = await docEditor(src === "edit" ? path : "");
  else if (src === "view") {
    const v = await api("view", { kind: path });
    body = v.src ? `<iframe class="viewer tall" src="${esc(v.src)}" title="${esc(path)}" referrerpolicy="no-referrer"></iframe>` : empty("Not built yet", fmtWhy(v.message || ""));
  } else if (src && path) {
    const doc = await api("doc", { src, path });
    const text = frontMatter(doc.text).body, h1 = /^#\s+(.+)$/m.exec(text);
    const xp = exportBtn(() => ({ title: h1 ? h1[1].trim() : path.split("/").pop().replace(/\.md$/, ""), md: h1 ? text.replace(h1[0], "").trim() : text }));
    body = doc.text === "not found" ? empty("Document not found", "") : `${src === "repo" ? `<div class="doc-bar"><span class="tag">${path.startsWith("branches/") ? "Branch doc" : "Project doc"}</span><span class="grow"></span>${xp}<a class="btn small" href="#docs/edit/${encodeURIComponent(path)}">Edit</a></div>` : src === "gwiki" ? `<div class="doc-bar"><span class="tag">graphify</span><span class="muted small grow">Written from the code graph; it updates when the code map does.</span>${xp}</div>` : `<div class="doc-bar"><span class="grow"></span>${xp}</div>`}<div class="md">${md(doc.text, true)}</div>`;
  } else body = empty("No docs yet", "Write one with New doc.");
  return `${head("Docs", "Your docs in Markdown: a project wiki, decisions, guides and branch docs. LFG keeps them local and your agents read them.")}
    <div class="docs"><div class="box doc-nav"><div class="doc-tools"><input type="search" id="doc-filter" placeholder="Search docs…"><a class="btn primary small" href="#docs/new">New doc</a></div>${nav}</div>
    <div class="box" id="doc-body" data-src="${esc(src || "")}" data-path="${esc(path || "")}">${body}</div></div>`;
};
async function docEditor(path) {
  let title = "", text = "";
  if (path) {
    const doc = await api("doc", { src: "repo", path });
    text = doc.text === "not found" ? "" : doc.text;
    const m = /^# (.+)\n+/.exec(text); if (m) { title = m[1]; text = text.slice(m[0].length); }
  }
  const br = state.branch && state.branch !== "-" ? state.branch : "";
  return `<div class="doc-edit"><input type="text" id="de-title" placeholder="Title" value="${esc(title)}" maxlength="140">
    ${path ? `<p class="muted small">Editing <code>${esc(path)}</code></p>` : `<div class="row"><span class="muted small">Save it to</span><div class="seg" id="de-where"><button class="pill on" data-w="project">Project</button>${br ? `<button class="pill" data-w="branch" title="Docs about the work on this branch">Branch ${esc(br)}</button>` : ""}</div></div>`}
    <div class="seg de-mode"><button class="pill on" data-m="write">Write</button><button class="pill" data-m="preview">Preview</button></div>
    <textarea class="editor" id="de-text" placeholder="Write or paste Markdown: # headings, - lists, - [ ] checklists, \`code\`, tables…">${esc(text)}</textarea>
    <div class="md de-preview" id="de-preview" hidden></div>
    <div class="set-actions"><button class="btn primary" id="de-save" data-path="${esc(path)}">Save</button><a class="btn" href="#docs${path ? `/repo/${encodeURIComponent(path)}` : ""}">Cancel</a><span class="save-msg" id="de-msg"></span></div></div>`;
}
function wireKnowledgeAdd(root) {
  const b = $("#kn-save", root);
  if (!b) return;
  let kind = "note";
  $$("#kn-kind .pill", root).forEach(p => p.onclick = () => { kind = p.dataset.k; $$("#kn-kind .pill", root).forEach(x => x.classList.toggle("on", x === p)); });
  b.onclick = async () => {
    b.disabled = true;
    const r = await save("knowledge_add", { repo: state.repo, title: $("#kn-title", root).value, text: $("#kn-text", root).value, kind });
    b.disabled = false;
    if (r.ok) { sessionStorage.setItem("lfg.tab.know", "mine"); route(); } else saidMsg($("#kn-msg", root), r);
  };
}
function wireDocEditor(root) {
  const save$ = $("#de-save", root);
  if (!save$) return;
  let where = "project";
  $$("#de-where .pill", root).forEach(b => b.onclick = () => { where = b.dataset.w; $$("#de-where .pill", root).forEach(x => x.classList.toggle("on", x === b)); });
  $$(".de-mode .pill", root).forEach(b => b.onclick = () => {
    $$(".de-mode .pill", root).forEach(x => x.classList.toggle("on", x === b));
    const pv = b.dataset.m === "preview";
    $("#de-text", root).hidden = pv; $("#de-preview", root).hidden = !pv;
    if (pv) $("#de-preview", root).innerHTML = md(`# ${$("#de-title", root).value || "Untitled"}\n\n${$("#de-text", root).value}`);
  });
  save$.onclick = async () => {
    save$.disabled = true;
    const r = await save("doc_save", { repo: state.repo, title: $("#de-title", root).value, text: $("#de-text", root).value, where, branch: state.branch, path: save$.dataset.path });
    save$.disabled = false;
    if (r.ok) location.hash = `#docs/repo/${encodeURIComponent(r.path)}`; else saidMsg($("#de-msg", root), r);
  };
}

PAGES.knowledge = async () => {
  const [k, b, loc] = await Promise.all([api("knowledge"), api("brain"), api("knowledge_local").catch(() => ({ items: [] }))]);
  const L = (loc && loc.items) || [];
  const K = k.available === false ? { decisions: [], principles: [], invariants: [], unheld: [], gaps: [], learnings: [] } : k;
  const B = b.available === false ? { notes: [], preferences: [] } : b;
  const unheld = new Set((K.unheld || []).map(r => r.slug));
  const KN = state.know = [];
  const part = (label, v) => v ? `<h3>${label}</h3><div class="md">${md(String(v))}</div>` : "";
  const listOf = (rows, fn, detail) => rows.length ? `<div class="box"><ul class="list">${rows.map(r => {
    KN.push(() => detail(r));
    return fn(r).replace(/^<li>/, `<li class="click" data-kn="${KN.length - 1}" tabindex="0">`);
  }).join("")}</ul></div>` : empty("Nothing saved yet", "Tell Claude Code what to remember, or use <code>/lfg:note</code>.");
  const sheet = (title, tags, body, m) => [title, `<div class="readable"><p>${tags}</p>${body}</div>`, m != null ? { title, md: m } : undefined];
  const mdParts = (...ps) => ps.filter(([, v]) => v).map(([l, v]) => `## ${l}\n\n${v}`).join("\n\n");
  const when = v => v ? new Date(v).toLocaleDateString() : "";
  const noteMd = r => [r.content || "_No text was saved with this note._", r.tags && String(r.tags) !== "[]" ? `_Tags: ${String(r.tags).replace(/[[\]']/g, "")}_` : ""].filter(Boolean).join("\n\n");
  const decMd = r => [`**Status:** ${r.status || "?"}${r.createdAt ? ` · ${when(r.createdAt)}` : ""}`, mdParts(["Why it came up", r.context], ["What was decided", r.decision], ["What follows from it", r.consequences])].join("\n\n");
  const ruleMd = r => [`**${r.kind}**${r.s ? ` · ${r.s}` : ""}`, mdParts(["Why", r.why], ["Do this instead", r.alt], ["Checked by", r.guard], ["Where it comes from", r.spec])].filter(Boolean).join("\n\n");
  const gapMd = r => [`**State:** ${r.state || "?"}`, mdParts(["What happens today", r.currentBehavior], ["What it should do", r.targetBehavior])].join("\n\n");
  const rules = K.principles.map(p => ({ text: p.statement, why: p.rationale, s: p.status, kind: p.polarity === "forbids" ? "Never" : "Always", alt: p.correctAlternative, spec: p.specRef }))
    .concat(K.invariants.map(i => ({ text: i.statement, s: unheld.has(i.slug) ? "unheld" : i.status, kind: "Must stay true", guard: i.guardRef, spec: i.specRef })));
  const note = r => sheet(r.name || words(r.slug), `${r.kind ? `<span class="tag">${esc(words(r.kind))}</span>` : ""} ${r.when ? `<span class="muted small">${ago(r.when)}</span>` : ""}`,
    `${r.content ? `<div class="md">${md(String(r.content))}</div>` : '<p class="muted">No text was saved with this note.</p>'}${r.tags && String(r.tags) !== "[]" ? `<p class="muted small">Tags: ${esc(String(r.tags).replace(/[[\]']/g, ""))}</p>` : ""}`, noteMd(r));
  const dec = r => sheet(r.title, `${st(r.status)} <span class="muted small">${ago(r.createdAt)}</span>`, `${part("Why it came up", r.context)}${part("What was decided", r.decision)}${part("What follows from it", r.consequences)}`, decMd(r));
  const lrn = r => sheet(r.title, `${r.learningKind ? `<span class="tag">${esc(words(r.learningKind))}</span>` : ""} <span class="muted small">${ago(r.createdAt)}</span>`, r.body ? `<div class="md">${md(String(r.body))}</div>` : '<p class="muted">No text was saved with this lesson.</p>', [r.learningKind ? `**${words(r.learningKind)}**` : "", r.body || ""].filter(Boolean).join("\n\n"));
  const rule = r => sheet(r.text, `<span class="tag">${esc(r.kind)}</span> ${st(r.s)}`, `${part("Why", r.why)}${part("Do this instead", r.alt)}${part("Checked by", r.guard)}${part("Where it comes from", r.spec)}`, ruleMd(r));
  const gap = r => sheet(r.title, `${st(r.state)}${r.updatedAt ? ` <span class="muted small">${ago(r.updatedAt)}</span>` : ""}`, `${part("What happens today", r.currentBehavior)}${part("What it should do", r.targetBehavior)}`, gapMd(r));
  const missing = [k, b].filter(x => x.available === false).map(x => `<div class="callout warn">${fmtWhy(x.why)}</div>`).join("");
  const KIND = { note: ["Note", ""], decision: ["Decision", "blue"], lesson: ["Lesson", "ok"], rule: ["Rule", "warn"] };
  const mineRow = r => `<li><span class="tag ${KIND[r.kind] ? KIND[r.kind][1] : ""}">${esc((KIND[r.kind] || ["Note"])[0])}</span><div class="grow"><div class="title">${esc(r.title)}</div><div class="meta clamp">${esc(r.text.replace(/^# .*\n+(> .*\n+)?/, "").replace(/[*_`#>]|^\s*[-+] (\[[ x]\] )?/gm, "").slice(0, 240))}</div></div><span class="muted small nowrap">${esc(r.date)}</span></li>`;
  const mine = r => sheet(r.title, `<span class="tag ${KIND[r.kind] ? KIND[r.kind][1] : ""}">${esc((KIND[r.kind] || ["Note"])[0])}</span> <span class="muted small">${esc(r.date)} · ${esc(r.file)}</span>`, `<div class="md">${md(r.text.replace(/^# .*\n+(> .*\n+)?/, ""))}</div>`, r.text.replace(/^# .*\n+/, ""));
  const addForm = `<details class="kn-add box pad"><summary><b>Add knowledge</b><span class="muted small">Paste Markdown: a decision, a lesson, a rule or a note. Claude reads it in this project.</span></summary>
    <div class="kn-form"><input type="text" id="kn-title" placeholder="Title, e.g. Money is integer cents" maxlength="140">
      <div class="seg" id="kn-kind">${Object.entries(KIND).map(([k2, [t]], n) => `<button class="pill${n ? "" : " on"}" data-k="${k2}">${t}</button>`).join("")}</div>
      <textarea class="editor" id="kn-text" placeholder="Paste or write Markdown…"></textarea>
      <div class="set-actions"><button class="btn primary" id="kn-save">Save to knowledge</button><span class="save-msg" id="kn-msg"></span><span class="grow"></span><span class="muted small">Saved in <code>${esc((loc && loc.dir) || "")}</code></span></div></div></details>`;
  const allKnow = () => {
    const sec = (t, xs, title, body) => xs.length ? `## ${t}\n\n${xs.map(r => `### ${title(r)}\n\n${demote(body(r), 2)}`).join("\n\n")}` : "";
    return { title: `Knowledge · ${repoName()}`, md: [
      sec("Decisions", K.decisions, r => r.title, decMd), sec("Lessons learned", K.learnings, r => r.title, r => r.body || ""),
      sec("Code rules", rules, r => r.text, ruleMd), sec("Known gaps", K.gaps, r => r.title, gapMd),
      sec("Your preferences", B.preferences, r => r.name || words(r.slug), noteMd), sec("Your notes", B.notes, r => r.name || words(r.slug), noteMd),
      sec("Added by you", L, r => r.title, r => r.text.replace(/^# .*\n+/, ""))].filter(Boolean).join("\n\n") || "_Nothing saved yet._" };
  };
  return `<div class="page-x">${exportBtn(allKnow)}</div>${head("Knowledge", "What LFG remembers between sessions: decisions and lessons about this project, and your own preferences. Agents read these before they work.")}
    ${addForm}
    ${missing}
    ${tabs("know", [
      ["dec", "Decisions", K.decisions.length, () => listOf(K.decisions, r => `<li><div class="grow"><div class="title">${esc(r.title)}</div><div class="meta clamp">${esc(r.decision)}</div></div><span class="muted small nowrap">${ago(r.createdAt)}</span></li>`, dec)],
      ["lrn", "Lessons learned", K.learnings.length, () => listOf(K.learnings, r => `<li><div class="grow"><div class="title">${esc(r.title)}</div><div class="meta clamp">${esc(r.body || "")}</div></div><span class="muted small nowrap">${ago(r.createdAt)}</span></li>`, lrn)],
      ["rules", "Code rules", rules.length, () => listOf(rules, r => `<li><span class="tag">${esc(r.kind)}</span><div class="grow"><div class="title">${esc(r.text)}</div>${r.why ? `<div class="meta clamp">${esc(r.why)}</div>` : ""}</div>${st(r.s)}</li>`, rule)],
      ["gaps", "Known gaps", K.gaps.length, () => listOf(K.gaps, r => `<li><div class="grow"><div class="title">${esc(r.title)}</div><div class="meta clamp">${r.currentBehavior ? `Today: ${esc(r.currentBehavior)}` : ""}${r.targetBehavior ? ` · Goal: ${esc(r.targetBehavior)}` : ""}</div></div>${st(r.state)}</li>`, gap)],
      ["pref", "Your preferences", B.preferences.length, () => listOf(B.preferences, r => `<li><div class="grow"><div class="title">${esc(r.name || words(r.slug))}</div>${r.content ? `<div class="meta clamp">${esc(String(r.content))}</div>` : ""}</div></li>`, note)],
      ["notes", "Your notes", B.notes.length, () => listOf(B.notes, r => `<li><div class="grow"><div class="title">${esc(r.name || words(r.slug))}</div>${r.content ? `<div class="meta clamp">${esc(String(r.content))}</div>` : ""}</div><span class="muted small nowrap">${esc(words(r.kind))}</span></li>`, note)],
      ["mine", "Added by you", L.length || null, () => L.length ? listOf(L, mineRow, mine) : empty("Nothing added yet", "Use Add knowledge above, or tell Claude what to remember with <code>/lfg:note</code>.")],
    ])}
    <p class="muted small mt">To add something, tell Claude Code what to remember, or use <code>/lfg:note</code>.</p>`;
};

/* Usage: range and measure in one row above everything they scope; each chart says what it counts. */
const UR = { days: 30, by: "day", measure: "usd" };  // by-day only: the curve reads well at 90 days
function weekOf(day) { const d = new Date(day + "T00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
function bucket(rows, by, sum) {
  if (by === "day") return rows.map(r => ({ ...r, key: r.day, label: r.day, short: r.day.slice(5) }));
  const m = new Map();
  for (const r of rows) { const k = weekOf(r.day); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m].map(([k, rs]) => ({ ...sum(rs), key: k, days: rs, label: "Week of " + k, short: k.slice(5) }));
}
function addRows(rs, keys) {
  const o = {};
  for (const k of keys) o[k] = rs.reduce((a, r) => a + (r[k] || 0), 0);
  const models = {};
  for (const r of rs) for (const [m, v] of Object.entries(r.models || {})) { const t = models[m] || (models[m] = {}); for (const [k2, x] of Object.entries(v)) t[k2] = (t[k2] || 0) + x; }
  return { ...o, models };
}
// ------------------------------------------------------------------ reviews (other people's pull requests)
const RV_SAY = { new: ["Not started", ""], working: ["AI is working", "warn"], ready: ["Ready for you", "ok"], posted: ["Posted", "ok"], closed: ["Closed", ""] };
const tagHtml = (t, tone) => `<span class="tg ${tone || ""}">${esc(t)}</span>`;
const initials = name => (String(name || "?").replace(/[-_.\d]+/g, " ").trim().split(/\s+|(?=[A-Z])/).filter(Boolean).slice(0, 2).map(x => x[0]).join("") || "?").toUpperCase();
const RV_TAG = { new: ["Not started", ""], working: ["AI working", "on"], ready: ["Ready for you", "ok"], posted: ["Posted", "ok"], closed: ["Closed", ""] };
const rvTag = rv => { const [t, tone] = RV_TAG[(rv || {}).status] || [(rv || {}).status || "", ""]; return `${tagHtml(t, tone)}${rv && rv.new_commits ? tagHtml("New commits", "warn") : ""}`; };
/* one pull request row: who, which branch into which, size, and where it stands */
/* People on pull requests: a tag with their initials and @login (you're "You"), and on your own PRs each reviewer
   with where they stand: approved, changes requested, commented, or asked and not yet reviewed. */
function userTag(login, extra) {
  if (!login) return '<span class="who-tag"><b>someone</b></span>';
  const me = state.ghLogin && login === state.ghLogin;
  return `<span class="who-tag${me ? " me" : ""}" title="@${esc(login)}">${avatar(login, "av xs")}<b>${me ? "You" : "@" + esc(login)}</b>${extra || ""}</span>`;
}
const REVIEW_SAY = { APPROVED: ["Approved", "ok", "✓"], CHANGES_REQUESTED: ["Changes requested", "bad", "!"], COMMENTED: ["Commented", "", "…"], DISMISSED: ["Dismissed", "", "–"] };
function reviewerTag(r) {
  const [say, tone, mark] = r.requested && (!r.state || r.state === "COMMENTED") ? ["Asked, not reviewed yet", "warn", "?"] : REVIEW_SAY[r.state] || ["Asked", "warn", "?"];
  if (r.team) return `<span class="who-tag ${tone}" title="Team ${esc(r.team)}: ${esc(say)}"><b>${esc(r.team)}</b><i>${mark}</i></span>`;
  return `<span class="who-tag ${tone}" title="@${esc(r.login)}: ${esc(say)}${r.requested && r.state ? ` (reviewed: ${esc(words(r.state).toLowerCase())}, asked again)` : ""}">${avatar(r.login, "av xs")}<b>@${esc(r.login)}</b><i>${mark}</i></span>`;
}
function prRow(p, href, who, side) {
  const size = p.changedFiles ? `${plural(p.changedFiles, "file")} <span class="add">+${n(p.additions || 0)}</span> <span class="del">−${n(p.deletions || 0)}</span>` : "";
  const av = String(who || "").includes("who-tag") ? "" : `<span class="av" title="${esc(p.author || "")}">${esc(initials(p.author))}</span>`;  // a person tag already says who
  return `<a class="rv-row" href="${href}">${av}<span class="grow"><span class="rv-row-t">${esc(p.title || "#" + p.number)} <span class="muted">#${p.number}</span></span>
    <span class="rv-row-m">${who ? `${who} · ` : ""}${p.stack ? `<span class="tg stk" title="Stacked pull request: ${p.stack.pos} of ${p.stack.size} from the bottom">${icon("stack")}Stack ${p.stack.pos}/${p.stack.size}</span> ` : ""}<span class="brtag" title="${esc(p.headRefName || "")}">${esc(p.headRefName || "?")}</span><span class="arrow">→</span><span class="brtag">${esc(p.baseRefName || "?")}</span>${size ? ` · ${size}` : ""}${p.updatedAt ? ` · ${ago(p.updatedAt)}` : ""}</span></span>${side}</a>`;
}
const pill = (t, tone) => `<span class="st"><span class="dot ${tone}"></span>${esc(t)}</span>`;
const rvChip = rv => { const [t, tone] = RV_SAY[(rv || {}).status] || [rv && rv.status || "", ""]; return `<span class="rv-chips">${pill(t, tone)}${rv && rv.new_commits ? pill("New commits", "warn") : ""}</span>`; };
/* A stacked PR's stack, newest on top as the branches pile up; the trunk at the bottom. Each opens its own review. */
function stackCard(s) {
  if (!s || !s.prs || s.prs.length < 2) return "";
  const cur = s.prs.find(p => p.current) || {};
  const row = p => { const [t, tone] = p.status ? RV_SAY[p.status] || [p.status, ""] : ["Not started", ""];
    const inner = `<span class="stk-dot"></span><span class="grow stk-t"><span>${esc(p.title || "#" + p.number)} <span class="muted">#${p.number}</span></span><span class="rv-row-m">${esc(p.mine ? "you" : p.author || "?")}${p.draft ? " · draft" : ""} · <span class="brtag" title="${esc(p.head || "")}">${esc(p.head || "?")}</span></span></span>${p.current ? tagHtml("this one", "on") : pill(t, tone)}`;
    return p.current ? `<div class="stk-i on" aria-current="true">${inner}</div>` : `<a class="stk-i" href="#review/${p.mine ? "yours/" : ""}${p.number}">${inner}</a>`; };
  return `<details class="rv-card stk" open><summary class="rv-card-h">${icon("stack")}Stack · ${plural(s.size, "pull request")}<span class="muted small">this is ${cur.pos} of ${s.size} from the bottom</span></summary>
    <div class="stk-list">${s.prs.slice().reverse().map(row).join("")}<div class="stk-i trunk"><span class="stk-dot"></span><span class="brtag">${esc(s.trunk || "main")}</span><span class="muted small">trunk</span></div></div></details>`;
}
const EVENT_SAY = { COMMENT: "Comment", REQUEST_CHANGES: "Request changes", APPROVE: "Approve" };

PAGES.review = async arg => {
  const dm = /^(yours\/)?(\d+)\/diff$/.exec(arg);
  if (dm) return diffPage(parseInt(dm[2], 10), !!dm[1]);
  const n = parseInt(arg, 10);
  const unlocked = await isUnlocked();
  if (/^yours\//.test(arg)) return triagePage(parseInt(arg.slice(6), 10), unlocked);
  if (!n) {
    const fresh = state.prFresh ? { fresh: "1" } : {};
    const [d, y] = await Promise.all([api("prs", fresh), api("mine", fresh)]);
    state.prFresh = false;
    const top = `<div class="rv-top"><span class="muted small">${d.fetched_at ? `checked ${ago(d.fetched_at)}` : ""}</span><button class="btn small" data-rv-refresh>Refresh</button></div>`;
    if (d.available === false) return `${head("Reviews")}${top}${unavailable(d, "Couldn't read your review requests")}`;
    const bl = (d.backlog || []).map(x => x.number), inBl = new Set(bl), byN = Object.fromEntries(d.prs.map(p => [p.number, p]));
    const waitSide = p => `<span class="rv-side">${inBl.has(p.number) ? `<span class="tag on" title="In your review backlog, #${bl.indexOf(p.number) + 1}">${icon("stack")}Backlog ${bl.indexOf(p.number) + 1}</span>` : ""}${rvTag(p.review)}${p.review && p.review.worktree_name ? `<span class="brtag">${icon("folder")}${esc(p.review.worktree_name)}</span>` : ""}</span>`;
    const waitWho = p => `${userTag(p.author)}${p.requested === false ? ` <span class="muted">· no longer asks you</span>` : ""}`;
    const waitRow = p => `<div class="rv-pick" data-pr="${p.number}"><label class="rv-check" title="Select"><input type="checkbox" data-bl-pick="${p.number}"></label>${prRow(p, `#review/${p.number}`, waitWho(p), waitSide(p))}</div>`;
    const queued = bl.filter(k => byN[k]), rest = d.prs.filter(p => !inBl.has(p.number));  // a PR in your backlog shows only there
    const waiting = d.prs.length ? `<div class="rv-bulk" data-bl-bar><label class="rv-check"><input type="checkbox" data-bl-all aria-label="Select all not in your backlog"${rest.length ? "" : " disabled"}></label><span class="muted small" data-bl-count>${rest.length ? "Select pull requests to add them to your backlog" : "Everything waiting on you is in your backlog"}</span><span class="grow"></span><button class="btn small primary" data-bl-add disabled>${icon("plus")}Add to backlog</button></div>
      ${rest.length ? `<div class="box rv-list">${rest.map(waitRow).join("")}</div>` : `<p class="muted small">All ${plural(queued.length, "pull request")} waiting on you ${queued.length === 1 ? "is" : "are"} in your backlog.</p>`}`
      : empty("Nothing waiting on you", "No open pull request in this repo asks for your review.");
    const blRow = (k, i) => { const p = byN[k];
      const moves = `<span class="rv-bl-a"><button class="icon-btn" data-bl-up="${k}" title="Move up" aria-label="Move up"${i ? "" : " disabled"}>↑</button><button class="icon-btn" data-bl-down="${k}" title="Move down" aria-label="Move down"${i < bl.length - 1 ? "" : " disabled"}>↓</button><button class="icon-btn" data-bl-rm="${k}" title="Take off the backlog" aria-label="Take off the backlog">×</button></span>`;
      return `<div class="rv-pick rv-bl" data-pr="${k}"><span class="rv-bl-n">${i + 1}</span>${p ? prRow(p, `#review/${k}`, waitWho(p), waitSide(p)) : `<a class="rv-row" href="#review/${k}"><span class="grow"><span class="rv-row-t">#${k}</span><span class="rv-row-m">No longer waiting on you (merged, closed or not asking you any more)</span></span></a>`}${moves}</div>`; };
    const backlogTab = bl.length ? `<div class="rv-bulk"><span class="muted small">Your order to review them in. Kept on this computer.</span><span class="grow"></span>${byN[bl[0]] ? `<a class="btn small primary" href="#review/${bl[0]}">Review next: #${bl[0]}</a>` : ""}</div><div class="box rv-list">${bl.map(blRow).join("")}</div>`
      : empty("Your backlog is empty", "On Waiting on me, tick the pull requests you'll review and press Add to backlog. They line up here in the order you want.");
    const DEC = { APPROVED: ["Approved", "ok"], CHANGES_REQUESTED: ["Changes requested", "warn"], REVIEW_REQUIRED: ["Review required", ""] };
    const people = p => (p.reviewers || []).filter(r => !r.bot).map(reviewerTag).join("") || '<span class="muted">no reviewers yet</span>';
    const yours = y.available === false ? unavailable(y, "Couldn't read your pull requests") : y.prs.length ? `<div class="box rv-list">${y.prs.map(p => `<div class="rv-pick" data-pr="${p.number}">${prRow(p, `#review/yours/${p.number}`,
      `${p.reviewDecision ? tagHtml(...(DEC[p.reviewDecision] || [words(p.reviewDecision), ""])) + " " : ""}${people(p)}`,
      `<span class="rv-side">${p.review && p.review.status === "working" ? tagHtml("AI reading", "on") : p.review && p.review.status !== "new" ? `${p.worth_open ? tagHtml(`${p.worth_open} worth fixing`, "bad") : tagHtml("Nothing to fix", "ok")}${p.low_open ? tagHtml(`${p.low_open} low`, "") : ""}${p.decided ? tagHtml(`${p.decided} ready to send`, "on") : ""}` : tagHtml("Not read yet", "")}</span>`)}<span class="rv-bl-a"><button class="btn small" data-rq="${p.number}"${(p.reviewers || []).some(r => !r.bot) ? "" : " disabled title=\"Nobody to ask yet: add reviewers on GitHub\""}>Request review</button></span></div>`).join("")}</div>` : empty("No open pull requests", "You have no open pull request in this repo.");
    state.rvMine = y.prs || [];
    if (!state.ghLogin && (y.prs || [])[0]) state.ghLogin = y.prs[0].author;  // your own PRs are yours
    const closedList = (d.closed || []).length ? `<details class="rv-closed"><summary class="muted small">Closed · ${d.closed.length} <span class="muted">(merged or closed on GitHub)</span></summary><div class="box rv-list">${d.closed.map(c => `<a class="rv-row" href="#review/${c.mine ? "yours/" : ""}${c.number}"><span class="grow"><span class="rv-row-t">${esc(c.title || "#" + c.number)} <span class="muted">#${c.number}</span></span><span class="rv-row-m">${c.mine ? "your pull request" : esc(c.author || "?")}${c.ended_at ? ` · ${ago(c.ended_at)}` : ""}${c.worktree ? ` · <span class="brtag">${icon("folder")}${esc(c.worktree)}</span>` : ""}</span></span><span class="rv-side">${prEnd(c.state)}</span></a>`).join("")}</div></details>` : "";
    return `${head("Reviews", `Pull requests in ${esc(repoName())}. Each one is read in its own worktree, so your checkout stays as it is, and nothing goes to GitHub until you post.`)}${top}
      ${tabs("rvl", [["waiting", "Waiting on me", rest.length, () => waiting], ["backlog", "Backlog", bl.length || null, () => backlogTab],
        ["yours", "My PRs", y.available === false ? null : y.prs.length, () => yours]])}${closedList}`;
  }
  const d = await api("pr", { n });
  if (d.available === false) return unavailable(d);
  state.pr = d;
  const p = d.pr || {}, rv = d.review || {}, dr = d.draft || {}, working = rv.status === "working";
  crumbs("review", `#${n}`);
  const header = rvHeader(d, n, p, rv, `@${esc(p.author || "?")} · ${esc(p.baseRefName || "")} ← ${esc(p.headRefName || "")}`,
    `${exportBtn(() => reviewMd(d))}${rv.new_commits ? `<button class="btn small" data-rv-update${working || !unlocked ? " disabled" : ""}>Pull new commits</button>` : ""}${rv.status === "new" || rv.pr_state ? "" : `<button class="btn small" data-rv-rerun${working || !unlocked ? " disabled" : ""}${working ? ' title="The AI is still working"' : ""}>Re-run review</button><button class="btn small" data-rv-fresh${working || !unlocked ? " disabled" : ""}${working ? ' title="The AI is still working"' : ' title="Clear this review and its fix runs, and start over"'}>Start fresh</button>`}`, "data-rv-refresh");
  if (rv.status === "new") return `${header}${stackCard(d.stack)}${rvStart("Start review", "data-rv-start", unlocked, "An AI reviewer reads it in its own worktree with LFG's code review skill, the code graphs and the brains. You talk it through and post when you're happy.")}`;
  const dis = working || rv.status === "posted" || rv.pr_state || !unlocked ? " disabled" : "";
  const comments = dr.comments || [], questions = dr.questions || [];
  const where = c => `${esc((c.path || "general").split("/").pop())}${c.line ? `:${c.start_line && c.start_line !== c.line ? `${c.start_line}–` : ""}${c.line}${c.side === "LEFT" ? " (old)" : ""}` : ""}`;
  const marks = c => `${c.origin === "you" ? tagHtml("Yours", "on") : ""}${c.dropped ? tagHtml("Dropped", "") : c.changed_by ? `<span class="tag warn" title="${esc(c.note || "")}">Updated${/^Q\d+/.test(c.changed_by) ? ` after ${esc(c.changed_by)}` : " by the AI"}</span>` : ""}`;
  const comment = c => `<div class="rv-c${c.dropped ? " dropped" : ""}" data-c="${esc(c.id)}" data-path="${esc(c.path || "")}" data-line="${c.line || ""}" data-sev="${esc(c.severity || "")}" data-src="${esc(c.source || "")}"><input type="checkbox" aria-label="Include this comment"${c.include !== false ? " checked" : ""}${dis}><div class="grow"><div class="rv-c-m">${marks(c)}<span title="${esc(c.path || "")}">${where(c)}</span> · <select class="rv-sev" aria-label="Severity, posted as the comment's first line"${dis}>${[["", "No label"], ["blocker", "Blocker"], ["major", "Major"], ["minor", "Minor"], ["nit", "Nitpick"]].map(([v, l]) => `<option value="${v}"${sevKey(c.severity) === v ? " selected" : ""}>${l}</option>`).join("")}</select> · ${c.inline ? (c.start_line && c.start_line !== c.line ? "on the lines" : "on the line") : "in the summary"}</div>${c.dropped || c.note ? `<div class="rv-c-note">${c.dropped ? `Left out: ${txt(c.dropped)}` : txt(c.note)}</div>` : ""}<textarea class="inline-edit" rows="1"${dis}>${esc(c.body || "")}</textarea></div><button class="icon-btn" data-rv-drop title="Remove" aria-label="Remove"${dis}>&times;</button></div>`;
  const more = (items, keep, fn, what) => items.slice(0, keep).map(fn).join("") + (items.length > keep ? `<div class="rv-more" hidden>${items.slice(keep).map(fn).join("")}</div><a href="#" class="rv-more-link small" data-more>+${items.length - keep} more ${what}</a>` : "");
  const kept = comments.filter(c => c.include !== false).length;
  const live = comments.filter(c => !c.dropped), dropped = comments.filter(c => c.dropped);
  // Two steps: questions (only when the AI asked some) then comments. Skip is remembered in the draft.
  const hasQ = questions.length > 0, skipped = !!dr.questions_skipped;
  state.rvStep = state.rvStep || {};
  const step = (rv.posted || rv.pr_state) ? 2 : hasQ && !skipped && state.rvStep[n] !== 2 ? 1 : 2;
  const steps = hasQ ? `<div class="rv-steps" aria-label="Review steps"><span class="${step === 1 ? "on" : ""}">1 Questions</span><span class="rv-steps-dot">·</span><span class="${step === 2 ? "on" : ""}">2 Comments</span></div>` : "";
  const note = `<div class="rv-card"><div class="rv-card-h">Note<span class="muted small">optional · posted as the review body</span></div><textarea id="rv-note" class="inline-edit" rows="2" maxlength="2000" placeholder="Anything to say with the review (optional)"${dis}>${esc(dr.note || "")}</textarea></div>`;
  const refs = (dr.references || []).filter(r => r && r.title);
  const refCard = refs.length ? `<div class="rv-card"><div class="rv-card-h">References<span class="muted small">what the AI used from the brains</span></div><ul class="rv-refs">${refs.map(r => `<li><div><b>${esc(r.title)}</b>${r.source ? ` <span class="tag">${esc(r.source)}</span>` : ""}</div>${r.why ? `<div class="muted small">${esc(r.why)}</div>` : ""}</li>`).join("")}</ul></div>` : "";
  const qStep = step === 1 ? rvQuestions(questions, d, rv, dis, comments)
    : `<div class="rv-card"><div class="rv-card-h">Review comments<span class="muted small">${kept} to post${dr.ai_verdict ? ` · AI's call: ${esc(dr.ai_verdict)}` : ""}</span></div>
      ${hasQ ? `<div class="rv-qback"><a href="#" data-rvq-show>${skipped ? "Questions skipped" : "Questions"} · show</a></div>` : ""}
      ${live.length ? more(live, 3, comment, "comments") : '<p class="muted small">No comments yet. Add your own from the <a href="#review/' + n + '/diff">Diff</a>.</p>'}
      ${dropped.length ? `<details class="rv-dropped"><summary class="muted small">${plural(dropped.length, "comment")} left out after questions were settled</summary>${dropped.map(comment).join("")}</details>` : ""}</div>
      ${note}`;
  const main = `<div class="rv-main"><input type="hidden" id="rv-qskip" value="${skipped ? "1" : ""}">${rvEnded(rv, unlocked)}${stackCard(d.stack)}${steps}
    ${working ? `<p class="rv-note" data-rv-working><span class="spin"></span>The AI is ${rv.job === "review" ? "reviewing the pull request" : "answering"} · started ${ago(d.working_since)}</p>` : ""}
    ${!working && ((d.chat || []).slice(-1)[0] || {}).error ? `<p class="rv-note bad">The last AI run failed (details on the right).<button class="btn small" data-rv-start${unlocked ? "" : " disabled"}>Try again</button></p>` : ""}
    ${rv.posted ? `<p class="rv-note ok">Posted ${ago(rv.posted.at)} as ${esc((EVENT_SAY[rv.posted.event] || rv.posted.event).toLowerCase())}${rv.posted.url ? ` · <a href="${esc(rv.posted.url)}" target="_blank" rel="noopener noreferrer">see it on GitHub</a>` : ""}${(rv.posted.notes || []).length ? `<br><span class="muted small">${esc(rv.posted.notes.join("; "))}.</span>` : ""}</p>` : ""}
    ${qStep}
    ${refCard}
    ${rv.posted ? `<div class="rv-bar"><span class="grow"></span><button class="btn small" data-rv-close${!unlocked || working ? " disabled" : ""}>Done: remove the worktree</button></div>`
      : `<div class="rv-bar"><input type="hidden" id="rv-event" value="${esc(dr.event || "COMMENT")}"><span class="seg">${Object.entries(EVENT_SAY).map(([k, v]) => `<button class="pill wide${(dr.event || "COMMENT") === k ? " on" : ""}" data-ev="${k}"${dis}>${v}</button>`).join("")}</span><span class="grow"></span><span class="muted small" id="rv-saved"></span><button class="btn primary" data-rv-preview${dis}>Post review</button></div>`}
  </div>`;
  return `${header}<div class="rv">${main}${rvTalk(d, dis)}</div>`;
};

const prEnd = st => st === "MERGED" ? `<span class="tg merged">Merged</span>` : tagHtml("Closed", "bad");
/* A review whose PR was merged or closed on GitHub: say so at the top, and offer to free its worktree */
function rvEnded(rv, unlocked) {
  if (!rv || !rv.pr_state) return "";
  return `<div class="rv-note rv-ended">${prEnd(rv.pr_state)}<span class="grow">This pull request was ${rv.pr_state === "MERGED" ? "merged" : "closed"} on GitHub${rv.ended_at ? ` ${ago(rv.ended_at)}` : ""}, so this review is closed. You can still read it${rv.worktree_name ? " and its diff" : ""}.</span>${rv.worktree_name ? `<button class="btn small" data-rv-close${unlocked ? "" : " disabled"}>Remove the worktree</button>` : ""}</div>`;
}
const sevKey = v => { const k = String(v || "").toLowerCase(); return k === "nitpick" ? "nit" : k === "critical" ? "blocker" : ["blocker", "major", "minor", "nit"].includes(k) ? k : ""; };
/* A review, as a document to share: the optional note, every comment and where it goes, each question with how
   it was settled and its discussion, and the references the AI used. */
const aiText = t => String(t || "").replace(/^\s*\*\*LFG:\*\*[^\n]*\n+/, "");
function reviewMd(d) {
  const p = d.pr || {}, dr = d.draft || {}, n = d.number, chat = rvThreads(d.chat);
  const where = c => c.path ? `\`${c.path}${c.line ? `:${c.start_line && c.start_line !== c.line ? `${c.start_line}-` : ""}${c.line}` : ""}\`${c.side === "LEFT" ? " (old side)" : ""}` : "General";
  const cmt = c => [`### ${where(c)}${c.severity ? ` · ${sevWord(SEV_SAY[sevKey(c.severity)] || c.severity)}` : ""}${c.origin === "you" ? " · yours" : ""}`,
    c.changed_by && !c.dropped ? `_Updated ${/^Q\d+/.test(c.changed_by) ? `after ${c.changed_by}` : "by the AI"}${c.note ? `: ${c.note}` : ""}_` : "", c.dropped ? `_Left out: ${c.dropped}_` : "", c.body].filter(Boolean).join("\n\n");
  const say = m => `**${m.role === "me" ? "You" : "LFG (AI)"}**${m.ts ? ` · ${new Date(m.ts).toLocaleString()}` : ""}\n\n${demote(m.role === "me" ? m.text : aiText(m.text), 3)}`;
  const comments = dr.comments || [], live = comments.filter(c => !c.dropped && c.include !== false), out = comments.filter(c => c.dropped || c.include === false);
  const refs = (dr.references || []).filter(r => r && r.title);
  return { title: `Review of #${n}: ${p.title || "pull request"}`, md: [
    [p.url ? `**Pull request:** ${p.url}` : "", p.author ? `**Author:** @${p.author}` : "", p.baseRefName ? `**Branch:** ${p.headRefName} → ${p.baseRefName}` : "",
      dr.ai_verdict ? `**AI's call:** ${dr.ai_verdict}` : "", `**Posts as:** ${EVENT_SAY[dr.event || "COMMENT"]}`, (d.review || {}).posted ? `**Posted:** ${new Date(d.review.posted.at).toLocaleString()}` : ""].filter(Boolean).map(x => `- ${x}`).join("\n"),
    dr.note ? `## Note\n\n${dr.note}` : "",
    `## Comments to post (${live.length})\n\n${live.map(cmt).join("\n\n") || "_None._"}`,
    out.length ? `## Left out (${out.length})\n\n${out.map(cmt).join("\n\n")}` : "",
    (dr.questions || []).length ? `## Questions to settle\n\n${dr.questions.map(q => [`### ${q.id} · ${q.status === "settled" ? "Settled" : q.answer ? "Answered" : "Open"}`, q.ask, q.why ? `_Why it matters: ${q.why}_` : "",
      q.answer ? `**Your answer:** ${q.answer}` : "", q.resolution ? `**Resolution:** ${q.resolution}` : "", ...chat.filter(m => m.q === q.id).map(say)].filter(Boolean).join("\n\n")).join("\n\n")}` : "",
    chat.some(m => !m.q) ? `## Discussion\n\n${chat.filter(m => !m.q).map(say).join("\n\n")}` : "",
    refs.length ? `## References\n\n${refs.map(r => `- ${r.title}${r.source ? ` (${r.source})` : ""}${r.why ? ` — ${r.why}` : ""}`).join("\n")}` : ""].filter(Boolean).join("\n\n") };
}
function triageMd(d) {
  const p = d.pr || {}, all = Object.values((d.triage || {}).threads || {}).sort((a, b) => (b.worth ?? -1) - (a.worth ?? -1));
  const one = t => [`### ${t.author || "?"}${t.bot ? " (bot)" : ""}${t.path ? ` · \`${t.path}${t.line ? ":" + t.line : ""}\`` : ""}${t.worth != null ? ` · ${t.worth}% worth fixing` : ""}`,
    `> ${botComment(t.body).body.replace(/\n/g, "\n> ")}`, t.why ? `**AI's read:** ${t.why}` : "", t.fix ? `**Suggested fix:** ${t.fix}` : "",
    t.decision ? `**Decision:** ${t.decision === "fix" ? "Fix" : "Won't fix"}` : "", t.reply || (t.decision === "fix" ? t.reply_fix : t.decision === "wont" ? t.reply_wont : "") ? `**Reply:** ${t.reply || (t.decision === "fix" ? t.reply_fix : t.reply_wont)}` : "",
    t.note ? `**My note for the AI:** ${t.note}` : "", t.posted ? "_Replied on GitHub._" : t.resolved ? "_Resolved._" : ""].filter(Boolean).join("\n\n");
  return { title: `Comments on #${d.number}: ${p.title || "pull request"}`, md: [p.url ? `**Pull request:** ${p.url}` : "", `${all.length} comment threads.`, all.map(one).join("\n\n")].filter(Boolean).join("\n\n") };
}
function rvTabs(n) {
  const mine = /^#review\/yours\//.test(location.hash), diff = /\/diff$/.test(location.hash), base = `#review/${mine ? "yours/" : ""}${n}`;
  return `<nav class="rv-tabs"><a href="${base}"${diff ? "" : ' class="on" aria-current="page"'}>${mine ? "Comments" : "Review"}</a><a href="${base}/diff"${diff ? ' class="on" aria-current="page"' : ""}>Diff</a></nav>`;
}
function rvHeader(d, n, p, rv, meta, extra, refresh) {
  const wt = rv.worktree_name || (d.worktree_to_be || "").split("/").pop();
  return `${rvTabsWrap(n, `<div class="rvh" data-model="${esc((d.meta || {}).model || "")}"><div class="grow"><h1>${esc(p.title || "Pull request")} <span class="muted">#${n}</span></h1>
    <div class="rvh-m">${meta} · <span class="wtchip" title="${esc((d.meta || {}).worktree || d.worktree_to_be || "")}">${icon("folder")}${esc(wt)}</span>${(d.meta || {}).model && rv.status !== "new" ? ` · <span class="tg" title="The model this review's AI runs on (its chat too). Pick another when you re-run it.">${esc(modelName(d.meta.model))}</span>` : ""}${p.url ? ` · <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>` : ""}</div></div>
    <div class="rvh-a">${(d.meta || {}).session ? `<a class="btn small" href="#sessions/${esc(d.meta.session)}" title="Open the Claude Code session the review's AI works in: everything it read and did">${icon("sessions")}AI session</a>` : ""}${extra}${rv.status === "new" ? "" : `<button class="icon-btn" ${refresh} title="Refresh" aria-label="Refresh">${icon("refresh")}</button>`}</div></div>`)}`;
}
const rvTabsWrap = (n, header) => `${header}${rvTabs(n)}`;
const FOCUS_HINT = "Anything specific for the AI? e.g. focus on the migration and auth, ignore the generated client, check it against ATO-123 (optional)";
function rvStart(label, attr, unlocked, text) {
  return `<div class="rv-empty"><p>${text}</p><textarea class="rv-focus" rows="3" placeholder="${esc(FOCUS_HINT)}"></textarea>${rvAttachHtml()}<div class="rv-start-a">${modelPicker("", { def: "review", key: "lfg.rv.model", title: "The model the review's AI runs on. Its chat uses the same one." })}<button class="btn primary" ${attr}${unlocked ? "" : ' disabled title="Run lfg ui in your terminal to unlock"'}>${label}</button></div></div>`;
}
/* Which model a review runs on: the models your Claude Code sign-in offers (as its /model shows them), or LFG's
   setting. Filled in once the list arrives; your last pick is remembered. */
const modelName = v => { const m = ((state.models || {}).models || []).find(x => x.value === v); return m ? m.label : String(v || "").replace(/^claude-/, ""); };
/* Supporting files for a review (designs, specs, screenshots, documents): the paperclip, dropping them on the
   instructions, or pasting a screenshot there. Uploaded as Studio's attachments are; the AI reads each one. */
function rvAttachHtml() {
  return `<div class="rv-att" data-rv-att><button type="button" class="btn small" data-rv-att-add title="Add designs, specs, screenshots or documents for the AI to read first. You can also drop files on the instructions or paste a screenshot there.">${icon("clip")}Add files</button><input type="file" multiple hidden><span class="rv-att-list"></span></div>`;
}
function wireAttach(root) {
  $$("[data-rv-att]", root).forEach(box => {
    if (box.__att) return;
    const att = box.__att = [], list = $(".rv-att-list", box), input = $("input[type=file]", box);
    const ta = $(".rv-focus, #fx-focus", box.parentElement);
    const paint = () => {
      list.innerHTML = att.map((a, i) => `<span class="ss-chip${a.path ? "" : " up"}" title="${esc(a.name)}${a.path ? "" : " (adding…)"}">${a.thumb ? `<img src="${a.thumb}" alt="">` : icon("docs")}<span>${esc(a.name)}</span><button type="button" data-att-x="${i}" aria-label="Remove ${esc(a.name)}">&times;</button></span>`).join("");
      $$("[data-att-x]", list).forEach(b => b.onclick = () => { att.splice(+b.dataset.attX, 1); paint(); });
    };
    const add = async files => {
      for (const f of Array.from(files || [])) {
        if (att.length >= 10) { alert("Attach up to 10 files at a time."); break; }
        const a = { name: f.name || "pasted-image.png" }; att.push(a); paint();
        try {
          const x = await ssPrepFile(f); a.thumb = x.thumb; paint();
          const r = await save("pr_upload", { repo: state.repo, name: a.name, type: x.type, data: x.data });
          if (!r.ok) throw new Error(r.why || "couldn't attach it");
          Object.assign(a, { path: r.path, type: r.type });
        } catch (e) { att.splice(att.indexOf(a), 1); alert(`${a.name}: ${String(e.message || e).replace(/`/g, "")}`); }
        paint();
      }
    };
    $("[data-rv-att-add]", box).onclick = () => input.click();
    input.onchange = () => { add(input.files); input.value = ""; };
    if (ta) {
      const hasFiles = e => Array.from((e.dataTransfer || {}).types || []).includes("Files");
      ta.addEventListener("dragover", e => { if (hasFiles(e)) { e.preventDefault(); ta.classList.add("drop"); } });
      ta.addEventListener("dragleave", () => ta.classList.remove("drop"));
      ta.addEventListener("drop", e => { if (!hasFiles(e)) return; e.preventDefault(); ta.classList.remove("drop"); add(e.dataTransfer.files); });
      ta.addEventListener("paste", e => { const fs = Array.from((e.clipboardData || {}).files || []); if (fs.length) { e.preventDefault(); add(fs); } });
    }
  });
}
/* the files attached in a start box or dialog: null while one is still uploading */
function attachedIn(root) {
  const box = $("[data-rv-att]", root), att = (box && box.__att) || [];
  if (att.some(a => !a.path)) { alert("A file is still being added: wait a moment."); return null; }
  return att.map(a => ({ path: a.path, type: a.type || "" }));
}
/* The one model picker, used everywhere LFG lets you choose a model (Reviews, Studio, Settings → Agent models).
   It lists every model by family and version and leaves out the ones your Claude Code can't run, once you've
   checked (Check which models work: one tiny request per model). ✓ marks a model known to work on your account:
   checked, offered by your account, or run before here.
   opts.def: "review" (LFG's setting for reviews), "claude" (Claude Code's own default), or "" (no default: pick one)
   opts.key: where the last pick is remembered (localStorage); opts.attr: extra attributes for the <select> */
function modelPicker(cur, opts) {
  const o = opts || {};
  return `<span class="model-pick"${o.title ? ` title="${esc(o.title)}"` : ""}>${o.label === false ? "" : `<span class="muted small">${esc(o.label || "Model")}</span>`}<select class="model-sel" data-model-sel data-cur="${esc(cur || "")}" data-def="${esc(o.def || "")}" data-key="${esc(o.key || "")}" ${o.attr || ""}>${cur ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : `<option value="">${o.def === "claude" ? "Claude Code's default" : o.def === "review" ? "LFG's setting" : "Loading…"}</option>`}</select><span class="model-key muted small"><span title="Known to work on your Claude account: checked, offered to your account, or run before here. Unmarked models haven't been checked yet.">✓ works</span> · <a href="#" data-model-check>Check which models work</a></span></span>`;
}
const modelWorks = m => m.access === "yes" || (m.access !== "no" && (m.account || m.used));
async function loadModels(fresh) {
  if (!state.models || fresh) state.models = await api("models").catch(() => ({ models: [], review_default: "opus", check: {} }));
  return state.models;
}
async function fillModels(root) {
  const sels = $$("[data-model-sel]", root);
  if (!sels.length) return;
  const M = await loadModels();
  const fams = []; (M.models || []).forEach(m => { let g = fams.find(f => f[0] === m.family); if (!g) fams.push(g = [m.family, []]); g[1].push(m); });
  sels.forEach(sel => {
    const key = sel.dataset.key, def = sel.dataset.def;
    const want = sel.dataset.cur || (key && localStorage.getItem(key)) || "";
    const opt = m => `<option value="${esc(m.value)}" title="${esc([m.value, m.description, modelWorks(m) ? "Works on your account" : m.access === "no" ? `Your Claude Code can't run it${m.why ? ": " + m.why : ""}` : "Not checked yet"].filter(Boolean).join(" · "))}">${esc(m.label)}${m.description ? ` · ${esc(m.description.replace(/^[^·]*·\s*/, ""))}` : ""}${modelWorks(m) ? " ✓" : ""}${m.access === "no" ? " (not available)" : ""}</option>`;
    // a model your Claude Code can't run is left out, unless it's the one already chosen
    const show = m => m.access !== "no" || m.value === want;
    const defOpt = def === "review" ? `<option value="">LFG's setting (${esc(modelName(M.review_default) || M.review_default)})</option>`
      : def === "claude" ? `<option value="">Claude Code's default</option>` : "";
    const known = (M.models || []).some(m => m.value === want);
    sel.innerHTML = defOpt + fams.map(([f, ms]) => { const v = ms.filter(show); return v.length ? `<optgroup label="${esc(f)}">${v.map(opt).join("")}</optgroup>` : ""; }).join("") +
      (want && !known ? `<option value="${esc(want)}">${esc(want)}</option>` : "");
    sel.value = want || (def ? "" : sel.options[0] ? sel.options[0].value : "");
    if (key) sel.onchange = () => localStorage.setItem(key, sel.value);
    const key2 = sel.parentElement.querySelector("[data-model-check]");
    if (key2) modelCheckLink(key2, M.check || {});
  });
  $$(".set-model-key [data-model-check]", root).forEach(a => modelCheckLink(a, M.check || {}));
}
/* Check which models work: after you confirm, one tiny request per model; the pickers update as results arrive */
function modelCheckLink(a, c) {
  a.textContent = c.running ? `Checking… ${c.done || 0} of ${c.total || "?"}` : c.checked_at ? `Checked ${ago(c.checked_at)} · check again` : "Check which models work";
  a.onclick = async e => {
    e.preventDefault();
    const n = ((state.models || {}).models || []).filter(m => m.family !== "Your account" && m.family !== "Latest of each" && m.family !== "Other").length;
    if ((state.models.check || {}).running) return;
    if (!confirm(`Check which models your Claude Code can run?\n\nLFG sends one tiny request ("Reply OK") to each of the ${n} models, a few at a time, from an empty folder with no tools. It uses a small amount of your Claude usage and takes a minute or two. Models that don't work are then left out of every model picker.`)) return;
    const r = await save("models_check", {});
    if (!r.ok) return alert(String(r.why || "Couldn't start the check.").replace(/`/g, ""));
    pollModelCheck();
  };
}
async function pollModelCheck() {
  const M = await loadModels(true);
  fillModels(document);
  if ((M.check || {}).running) setTimeout(pollModelCheck, 3000);
  else toastText("Model check finished");
}
/* Start or redo an AI pass with optional instructions: the box on the start screen, else a small sheet */
function withFocus(b, title, explain, label, go) {
  const empty = b.closest(".rv-empty"), box = empty && $(".rv-focus", empty);
  if (box) { const sel = $("[data-model-sel]", empty), files = attachedIn(empty); if (!files) return; return go(box.value.trim(), sel ? sel.value : "", files); }
  const cur = ($(".rvh") || { dataset: {} }).dataset.model || "";
  openDrawer(title, `<div class="readable td-sheet"><p class="muted small">${explain}</p>
    <label>Instructions for the AI<textarea id="fx-focus" rows="5" placeholder="${esc(FOCUS_HINT)}"></textarea></label>
    ${rvAttachHtml()}
    <div class="rv-start-a">${modelPicker(cur, { def: "review", key: "lfg.rv.model", title: "The model the review's AI runs on. Its chat uses the same one." })}</div>
    <p class="row"><button class="btn primary" id="fx-go">${esc(label)}</button><button class="btn" id="fx-cancel">Cancel</button></p></div>`);
  fillModels($("#drawer-body")); wireAttach($("#drawer-body"));
  $("#fx-focus").focus();
  $("#fx-cancel").onclick = closeDrawer;
  $("#fx-focus").onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $("#fx-go").click(); };
  $("#fx-go").onclick = () => { const f = $("#fx-focus").value.trim(), sel = $("#drawer-body [data-model-sel]"), files = attachedIn($("#drawer-body")); if (!files) return; const m = sel ? sel.value : ""; closeDrawer(); go(f, m, files); };
}
const VIA_SAY = { headroom: "via Headroom", direct: "not through Headroom" };
/* Which question each chat message belongs to: tagged ones, and (from before tagging) a message starting
   "About Q2" with the AI's answer after it. The rest is the general chat. */
function rvThreads(chat) {
  let cur = null;
  return (chat || []).map(m => {
    if (m.role === "me") cur = m.q || (/^About (Q\d+)\b/.exec(m.text || "") || [])[1] || null;
    return Object.assign({}, m, { q: m.q || cur });
  });
}
function rvMsg(m) {
  const who = m.role === "me" ? `<b>You</b>` : `<b>LFG</b><span class="tag blue">AI</span>${m.error ? '<span class="tag bad">didn\'t finish</span>' : ""}`;
  const meta = [m.fix ? "asked for a fix" : "", m.fix_run ? `<a href="#runs/${esc(m.fix_run)}">fix run</a>` : "", m.session ? `<a href="#sessions/${esc(m.session)}">its session</a>` : "", m.changed && m.changed.length ? `updated ${esc(m.changed.join(", "))}` : "", m.cost ? usd(m.cost) : "", VIA_SAY[m.via] || ""].filter(Boolean).join(" · ");
  return `<div class="th-m${m.error ? " bad" : ""}">${m.role === "me" ? avMe() : avAi()}<div class="th-c"><div class="th-who">${who}${m.ts ? `<span>${ago(m.ts)}</span>` : ""}</div>
    ${m.role === "me" ? `<div class="th-text">${esc(m.text)}</div>${(m.files || []).length ? `<div class="rv-att-list">${m.files.map(f => `<span class="ss-chip" title="Attached for the AI to read">${icon(f.image ? "review" : "docs")}<span>${esc(f.name)}</span></span>`).join("")}</div>` : ""}` : `<div class="th-text md">${md(String(m.text || "").replace(/^\s*\*\*LFG:\*\*[^\n]*\n+/, ""))}</div>`}${meta ? `<div class="th-meta">${meta}</div>` : ""}</div></div>`;
}
const thinking = what => `<div class="th-m">${avAi()}<div class="th-c"><div class="th-who"><b>LFG</b><span class="tag blue">AI</span></div><div class="th-text muted"><span class="spin"></span> ${what}</div></div></div>`;
/* Questions to settle (step 1): each one folds open to its own discussion with the AI. Settling one (your answer, or
   the AI's once the discussion decides it) brings the comments it decides in line: changed or left out, with why.
   Skip goes straight to the comments and is remembered on the draft. */
function rvQuestions(questions, d, rv, dis, comments) {
  const msgs = rvThreads(d.chat), open = (state.rvQOpen || {})[d.number] || new Set();
  const settled = questions.filter(q => q.status === "settled").length;
  const one = q => {
    const th = msgs.filter(m => m.q === q.id), busy = rv.status === "working" && rv.job_q === q.id;
    const st = q.status === "settled" ? tagHtml("Settled", "ok") : q.answer ? tagHtml("Answered", "on") : tagHtml("Open", "");
    const hit = comments.filter(c => c.changed_by === q.id);
    const opts = (q.options || []).slice(0, 3);
    return `<details class="rvq${q.status === "settled" ? " settled" : ""}" data-qd="${esc(q.id)}"${open.has(q.id) || busy ? " open" : ""}>
      <summary><span class="rvq-id">${esc(q.id)}</span><span class="grow rvq-ask">${txt(q.ask)}</span>${st}${th.length ? `<span class="rvq-n" title="Messages">${icon("review")}${th.length}</span>` : ""}${busy ? '<span class="spin"></span>' : ""}<span class="df-chev">${icon("chev")}</span></summary>
      <div class="rvq-b">${q.why ? `<p class="rvq-why">${txt(q.why)}</p>` : ""}
        ${q.status === "settled" ? `<div class="rvq-res">${icon("checks")}<div class="grow"><b>Settled${q.settled_by === "you" ? " by you" : " in the discussion"}</b>${q.resolution ? `<div>${txt(q.resolution)}</div>` : ""}${hit.length ? `<div class="muted small">Changed ${hit.map(c => `${esc(c.id)}${c.dropped ? " (left out)" : ""}`).join(", ")}</div>` : ""}</div><button class="btn small" data-rvq-mark="open"${dis}>Reopen</button></div>` : ""}
        <div class="rv-q" data-q="${esc(q.id)}" data-status="${esc(q.status || "open")}"><label class="rvq-ans"><span>Your answer</span><textarea class="inline-edit" rows="1" placeholder="What you know or decided"${dis}>${esc(q.answer || "")}</textarea></label>
          ${opts.length ? `<div class="rvq-opts">${opts.map(o => `<button type="button" class="chip" data-rvq-opt="${esc(o)}"${dis}>${esc(o)}</button>`).join("")}</div>` : ""}</div>
        <div class="th-list">${th.map(rvMsg).join("")}${busy ? thinking("Thinking it through…") : ""}</div>
        <div class="rvq-reply"><textarea rows="2" placeholder="Ask about this question, or push back"${dis}></textarea>
          <div class="rvq-acts">${q.status === "settled" ? "" : `<button class="btn small" data-rvq-settle title="Send your answer: the AI settles the question and updates the comments it decides"${dis}>Settle with my answer</button><button class="btn small" data-rvq-mark="settled" title="Mark it settled yourself; nothing is sent"${dis}>Mark settled</button>`}<span class="grow"></span><button class="btn small primary" data-rvq-ask${dis}>Send</button></div></div>
      </div></details>`;
  };
  return `<div class="rv-card rvq-card"><div class="rv-card-h">Questions to settle<span class="muted small">${settled} of ${questions.length} settled</span></div>${questions.map(one).join("")}
    <div class="rvq-skip"><button class="btn small" data-rvq-skip${dis}>Skip questions</button><span class="muted small">Go straight to the comments. You can come back.</span></div></div>`;
}
/* Talk it through = a real LFG Claude Code session scoped to this PR: permissions, skills, slash commands and
   edits when allowed, like any session. It opens in Sessions; the first message starts it. */
function rvTalk(d, dis) {
  const ts = (d.meta || {}).talk_session;
  return `<aside class="rv-chat rv-talk"><div class="rv-chat-head"><b>Talk it through</b><span class="muted small">a session about this PR</span></div>
    <div class="rv-talk-b"><p class="muted small">Opens a Claude Code session in this review's worktree, scoped to the PR. Ask questions, use skills and slash commands, or let it edit when you allow it.</p>
    <textarea id="rv-talk-text" rows="3" placeholder="Ask about this PR…"${dis}></textarea>
    <div class="rv-talk-a"><span class="muted small">⌘↵</span><span class="grow"></span>${ts ? `<a class="btn small" href="#sessions/${esc(ts)}">Open the conversation</a>` : ""}<button class="btn small primary" data-rv-talk${dis}>${ts ? "Open" : "Start talking"}</button></div></div></aside>`;
}
function rvChat(d, working, dis) {
  const general = rvThreads(d.chat).filter(m => !m.q), jq = (d.review || {}).job_q;
  const msgsNew = general.map(rvMsg).join("");
  const asked = (d.chat || []).length - general.length;
  const fixing = (d.fixes || []).some(f => f.working), branch = (d.pr || {}).headRefName;
  return `<aside class="rv-chat"><div class="rv-chat-head"><b>Talk it through</b>${asked ? `<span class="muted small">Question discussions are under each question</span>` : ""}</div>
    <div class="rv-msgs th-list" id="rv-msgs">${msgsNew || '<p class="muted small">The AI\'s read lands here. Push back or ask for changes. Discuss a question under the question itself.</p>'}${working && !jq ? thinking("Thinking…") : ""}${fixing ? `<span data-fx-working hidden></span>${thinking("Fixing it on the PR's branch…")}` : ""}</div>
    <div class="rv-send"><textarea id="rv-text" rows="2" placeholder="${d.mode === "triage" ? "Why only 30% on the null check? Or: fix the null check" : "Ask, push back, or say what to fix"}"${dis}></textarea><div class="rv-send-a"><span class="muted small">⌘↵ to send</span><span class="grow"></span><button class="btn small" data-rv-fix="${esc(branch || "the PR's branch")}"${dis || fixing ? " disabled" : ""} title="${fixing ? "A fix run for this pull request is still going" : `A fix run makes the change you wrote on ${esc(branch || "the PR's branch")}, with the AI's last answer here as context. Changes stay uncommitted for you; the result comes back here.`}">Fix it</button><button class="btn small primary" data-rv-ask${dis}>Send</button></div></div></aside>`;
}
/* Review bots (CodeRabbit, Devin and the like) open with a label line ("Stability | Major | Quick win") and wrap
   parts in HTML: the label becomes tags, the AI-agent prompt goes, <summary> becomes a bold line. */
function botComment(body) {
  let b = String(body || "").replace(/<details>\s*<summary>[^<]*Prompt for AI[^<]*<\/summary>[\s\S]*?<\/details>/gi, "")
    .replace(/<summary>\s*([\s\S]*?)\s*<\/summary>/gi, "\n**$1**\n").replace(/<\/?details>/gi, "").replace(/<picture>[\s\S]*?<\/picture>/gi, "").replace(/<\/?(br|p|div|span|b|i|em|strong|a|img|source|sup|sub)\b[^>]*>/gi, "");
  const lines = b.split("\n"), i0 = lines.findIndex(l => l.trim());
  let tags = [];
  if (i0 >= 0 && lines[i0].includes("|") && lines[i0].length < 160) {
    tags = lines[i0].split("|").map(x => x.replace(/[*_`]/g, "").replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").trim()).filter(Boolean);
    lines.splice(i0, 1);
  }
  return { tags, body: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() };
}
const TAG_TONE = { critical: "bad", major: "warn" };

const firstSentence = x => { const s = String(x || "").replace(/\s+/g, " ").trim(), m = s.match(/^.{20,}?[.!?](?=\s|$)/); const f = m ? m[0] : s; return f.length > 150 ? f.slice(0, 148) + "…" : f; };
const FIX_SAY = { working: ["AI fixing", "on"], fixed: ["Fixed", "ok"], skipped: ["AI skipped it", ""], failed: ["Fix failed", "bad"] };
const fixTag = t => t.fix_run && FIX_SAY[t.fix_status] ? ` ${tagHtml(...FIX_SAY[t.fix_status])}` : t.fix_queued ? ` ${tagHtml("on the fix list", "on")}` : "";

/* The fix list: comments you pressed Fix on, until Fix all hands them to an AI /lfg:fix run on the PR's branch */
function fixCard(all, d, title, score, unlocked) {
  const waiting = all.filter(t => t.fix_queued && !t.resolved && (!t.fix_run || t.fix_status === "failed")).sort((a, b) => (b.worth ?? -1) - (a.worth ?? -1));
  const runs = d.fixes || [], w = d.fix_where, busy = runs.some(r => r.working);
  if (!waiting.length && !runs.length) return "";
  const where = t => t.path ? `<span class="muted small" title="${esc(t.path)}">${esc(t.path.split("/").pop())}${t.line ? ":" + t.line : ""}</span>` : "";
  const item = (t, extra) => `<div class="fx-i">${score(t)}<span class="grow fx-t">${esc(title(Object.assign({}, t, { body: botComment(t.body).body })))} ${where(t)}${extra || ""}</span>`;
  const byId = Object.fromEntries(all.map(t => [t.id, t]));
  const runHtml = r => {
    const ids = Object.keys(r.items).length ? Object.keys(r.items) : all.filter(t => t.fix_run === r.run).map(t => t.id);
    const head = r.working ? `<span class="spin"></span>AI fixing ${plural(ids.length, "comment")} · started ${ago(r.working === true ? "" : r.working)}`
      : r.ok ? `Fix run finished ${ago(r.at)}${r.cost ? ` · ${usd(r.cost)}` : ""}${VIA_SAY[r.via] ? ` · ${VIA_SAY[r.via]}` : ""}` : `The fix run didn't finish ${ago(r.at)}`;
    return `<div class="fx-run"${r.working ? " data-fx-working" : ""}><div class="fx-run-h"><span class="grow">${head}</span>${r.session ? `<a class="small" href="#sessions/${esc(r.session)}" title="The Claude Code session this fix run ran in">Open session →</a>` : ""}<a class="small" href="#runs/${encodeURIComponent(r.run)}">Open the run →</a></div>
      ${ids.map(i => { const t = byId[i], x = r.items[i]; if (!t) return ""; const st = x ? FIX_SAY[x.status] : r.working ? FIX_SAY.working : null;
        return `${item(t, x && x.note ? `<span class="fx-note">${esc(x.note)}</span>` : "")}${st ? tagHtml(...st) : ""}</div>`; }).join("")}</div>`;
  };
  return `<div class="rv-card fx-card"><div class="fx-h"><b>Fix list</b><span class="muted small">${waiting.length ? `${plural(waiting.length, "comment")} to fix` : "nothing waiting"}${w ? ` · on <span class="brtag">${esc(w.branch)}</span>` : ""}</span><span class="grow"></span>
      <button class="btn primary small" data-fx-all${waiting.length && !busy && unlocked && w ? "" : " disabled"}${busy ? ' title="A fix run is still going"' : ""}>Fix all${waiting.length ? ` (${waiting.length})` : ""}</button></div>
    ${waiting.map(t => `${item(t, t.note ? `<span class="fx-note" title="Your note for the AI">Your note: ${esc(t.note)}</span>` : "")}<button class="x" data-fx-rm="${esc(t.id)}" title="Take it off the fix list" aria-label="Remove from the fix list"${unlocked ? "" : " disabled"}>×</button></div>`).join("")}
    ${waiting.length && w ? `<p class="muted small fx-foot">Fix all runs <code>/lfg:fix</code> in ${w.exists ? "the checkout that has this branch" : "a new worktree"}, <code title="${esc(w.path)}">${esc(w.path.split("/").slice(-2).join("/"))}</code>, as a run you can follow on the Runs page. Changes stay unstaged; you commit.</p>` : ""}
    ${runs.map(runHtml).join("")}</div>`;
}

/* Your own PR: every comment thread, the AI's read on it, and the reply you'll send */
async function triagePage(n, unlocked) {
  const d = await api("triage", { n });
  if (d.available === false) return unavailable(d);
  state.pr = d;
  const p = d.pr || {}, rv = d.review || {}, working = rv.status === "working";
  crumbs("review", `Yours #${n}`, `#review/yours/${n}`);
  const all = Object.values((d.triage || {}).threads || {});
  const open = all.filter(t => !t.resolved && !t.posted).sort((a, b) => (b.worth ?? -1) - (a.worth ?? -1));
  const closed = all.filter(t => t.resolved || t.posted);
  const header = rvHeader(d, n, p, rv, `your pull request · ${esc(p.baseRefName || "")} ← ${esc(p.headRefName || "")}`, rv.status === "new" && !(d.fixes || []).length ? "" : `${rv.status === "new" ? "" : exportBtn(() => triageMd(d))}<button class="btn small" data-rv-fresh${working || !unlocked ? " disabled" : ""}${working ? ' title="The AI is still working"' : ' title="Clear this review and its fix runs, and start over"'}>Start fresh</button>`,
    `data-tr-start${working || !unlocked ? " disabled" : ""}`);
  if (rv.status === "new") return `${header}${stackCard(d.stack)}${rvStart("Read the comments", "data-tr-start", unlocked, "An AI reads every comment on this pull request against your code, the code graphs and the brains, says how likely each is worth fixing, and drafts your reply either way. Nothing is sent until you send it.")}`;
  const dis = working || rv.pr_state || !unlocked ? " disabled" : "";
  const title = t => {  // a comment's first line, as a person would summarise it: no markup, no emoji
    const unlink = l => { let p; do { p = l; l = l.replace(/!?\[([^[\]]*)\]\([^)]*\)/g, "$1"); } while (l !== p); return l; };
    const lines = (t.body || "").replace(/<[^>]*>?/g, " ").split("\n").map(l => unlink(l).replace(/[#*`>|\[\]]/g, "").replace(/(^|\s)_+|_+(?=\s|$|[.,;:])/g, "$1").replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").replace(/\s+/g, " ").trim()).filter(Boolean);
    const first = lines[0] || "";
    const x = first.length >= 12 ? first : lines.slice(0, 2).join(" ");
    return x.length > 110 ? x.slice(0, 108) + "…" : x;
  };
  const score = t => t.worth == null ? `<span class="score">${working ? "…" : "–"}</span>` : `<span class="score ${t.worth >= 70 ? "hi" : t.worth >= 40 ? "mid" : "lo"}" title="How likely it's worth fixing">${t.worth}%</span>`;
  const row = t => {
    const reasons = [t.reply_wont].concat(t.wont_reasons || []).filter(Boolean);
    const reply = t.reply != null && t.reply !== "" ? t.reply : t.decision === "fix" ? t.reply_fix || "" : t.decision === "wont" ? t.reply_wont || "" : "";
    const bc = botComment(t.body);
    return `<div class="rv-t" data-t="${esc(t.id)}"><div class="rv-t-row">${score(t)}<details class="grow rv-t-d"><summary><span class="rv-t-title">${esc(title({ body: bc.body }))}</span><span class="rv-t-m">${bc.tags.map(x => tagHtml(x, TAG_TONE[x.toLowerCase()] || "")).join("")}${esc(t.author || "?")}${t.bot ? " (bot)" : ""}${t.path ? ` · <span title="${esc(t.path)}">${esc(t.path.split("/").pop())}${t.line ? ":" + t.line : ""}</span>` : ""}${t.outdated ? " · outdated" : ""}${t.from_summary ? ` ${tagHtml("in the review summary", "")}` : ""}${fixTag(t)}</span>${t.why ? `<span class="ai-line"><b>AI</b>${esc(firstSentence(t.why))}</span>` : ""}</summary>
        <div class="rv-t-x">${t.why || t.fix ? `<div class="ai-take"><div class="ai-h"><span class="ai-badge">AI</span>${t.worth != null ? `${t.worth}% worth fixing` : "The AI's read"}</div>${t.why ? `<p>${txt(t.why)}</p>` : ""}${t.fix ? `<p class="ai-fix"><b>Suggested fix</b>${txt(t.fix)}</p>` : ""}</div>` : ""}${t.path ? rvCode(t) : ""}<div class="rv-src">${esc(t.author || "?")}${t.bot ? " (bot)" : ""} wrote</div><div class="md">${md(bc.body)}</div>${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" class="small">Open on GitHub ↗</a>` : ""}</div></details>
      <span class="seg">${[["fix", "Fix"], ["wont", "Won't fix"]].map(([k, l]) => `<button class="pill wide${t.decision === k ? " on" : ""}" data-dec="${k}"${k === "fix" ? ' title="Fix it, and put it on the fix list"' : ""}${dis}>${l}</button>`).join("")}</span></div>
      ${t.decision === "fix" || t.decision === "wont" ? `<div class="rv-reply"><span class="rv-lbl" title="Posted on GitHub as your reply to this comment">Reply on GitHub</span><textarea class="inline-edit" rows="1" data-reply${dis}>${esc(reply)}</textarea></div>
      <div class="rv-note${t.note ? " on" : ""}"><span class="rv-lbl ai" title="Only the AI sees this; it's never posted">Note for the AI</span>${t.note ? "" : `<button class="linkish" data-note-open${dis}>+ Add a note${t.decision === "fix" ? " for the fix" : ""}</button>`}<textarea class="inline-edit" rows="2" data-note${t.note ? "" : " hidden"} placeholder="${t.decision === "fix" ? "What the fix should do or watch out for, e.g. keep the old API working, add a test for the empty case. The fix run follows this." : "Why you're not fixing it, or anything the AI should keep in mind for this comment."} Only the AI sees it; never posted."${dis}>${esc(t.note || "")}</textarea></div>` : ""}
      ${t.decision === "wont" && reasons.length > 1 ? `<div class="reasons">${reasons.map((r, i) => `<button class="chip${reply === r ? " on" : ""}" data-reason="${i}" title="${esc(r)}"${dis}>${esc(r.length > 48 ? r.slice(0, 46) + "…" : r)}</button>`).join("")}</div>` : ""}</div>`;
  };
  state.trReasons = Object.fromEntries(all.map(t => [t.id, [t.reply_wont].concat(t.wont_reasons || []).filter(Boolean)]));
  const top = open.filter(t => t.worth == null || t.worth >= 30 || t.decision), low = open.filter(t => !top.includes(t));
  const ready = open.filter(t => t.decision === "fix" || t.decision === "wont").length;
  const main = `<div class="rv-main">${rvEnded(rv, unlocked)}${stackCard(d.stack)}
    ${working ? `<p class="rv-note" data-rv-working><span class="spin"></span>The AI is ${rv.job === "triage" ? "reading the comments" : "answering"} · started ${ago(d.working_since)}</p>` : ""}
    ${!working && ((d.chat || []).slice(-1)[0] || {}).error ? `<p class="rv-note bad">The last AI run failed (details on the right).<button class="btn small" data-tr-start${unlocked ? "" : " disabled"}>Try again</button></p>` : ""}
    ${fixCard(all, d, title, score, unlocked)}
    <div class="rv-card rv-list-card">${top.map(row).join("") || (low.length ? "" : '<p class="muted small">No unresolved comments.</p>')}${low.length ? `<div class="rv-divider">${low.length} under 30% · probably not worth fixing</div>${low.map(row).join("")}` : ""}</div>
    ${closed.length ? `<details class="rv-card"><summary class="rv-card-h">${closed.length} resolved or answered</summary>${closed.map(t => `<div class="meta">${esc(t.author || "?")}${t.path ? ` · ${esc(t.path.split("/").pop())}` : ""} · ${t.posted ? `replied (${t.posted.decision === "fix" ? "fixing" : "won't fix"})` : "resolved"}</div>`).join("")}</details>` : ""}
    <div class="rv-bar"><span class="muted small">${open.length} unresolved · ${ready} ${ready === 1 ? "reply" : "replies"} ready</span><span class="grow"></span><span class="muted small" id="rv-saved"></span><button class="btn primary" data-tr-preview${ready && !working && unlocked ? "" : " disabled"}>Send replies</button></div></div>`;
  return `${header}<div class="rv">${main}${rvChat(Object.assign({ mode: "triage" }, d), working, dis)}</div>`;
}

function rvDraft(root) {
  const g = s => $(s, root);
  return {
    note: g("#rv-note") ? g("#rv-note").value : undefined,
    event: g("#rv-event") ? g("#rv-event").value : undefined,
    questions_skipped: g("#rv-qskip") ? g("#rv-qskip").value === "1" : undefined,
    questions: $$(".rv-q", root).map(q => ({ id: q.dataset.q, answer: $("textarea", q).value, status: q.dataset.status })),
    comments: $$(".rv-c", root).map(c => ({ id: c.dataset.c, path: c.dataset.path, line: c.dataset.line ? +c.dataset.line : null, severity: $(".rv-sev", c) ? $(".rv-sev", c).value : c.dataset.sev, source: c.dataset.src, body: $("textarea", c).value, include: $("input[type=checkbox]", c).checked })),
  };
}
let rvTimer = null, rvPoll = null;
/* The Reviews list: pick PRs that wait on you into your backlog, order it, and ask the people on your PRs for a review. */
function wireReviewList(root) {
  if (root.__rvList) return;  // one set of listeners on the page: the tabs draw their rows later, on click
  root.__rvList = true;
  const listing = () => /^#review\/?$/.test(location.hash);
  const bl = async (body, msg) => { const r = await save("pr_backlog", Object.assign({ repo: state.repo }, body)); if (!r.ok) return alert(String(r.why || "Not saved.")); if (msg) toastText(msg); route({ soft: true }); };
  const picks = () => $$("[data-bl-pick]", root).filter(x => x.checked).map(x => +x.dataset.blPick);
  const paint = () => {
    const k = picks().length, all = $("[data-bl-all]", root), add = $("[data-bl-add]", root), c = $("[data-bl-count]", root), open = $$("[data-bl-pick]:not([disabled])", root).length;
    if (add) add.disabled = !k;
    if (c && open) c.textContent = k ? `${k} selected` : "Select pull requests to add them to your backlog";
    if (all) { all.checked = !!k && k === open; all.indeterminate = k > 0 && k < open; }
    $$("[data-bl-pick]", root).forEach(x => x.closest(".rv-pick").classList.toggle("on", x.checked));
  };
  root.addEventListener("change", e => {
    if (!listing()) return;
    if (e.target.matches("[data-bl-all]")) { $$("[data-bl-pick]:not([disabled])", root).forEach(x => { x.checked = e.target.checked; }); paint(); }
    else if (e.target.matches("[data-bl-pick]")) paint();
  });
  root.addEventListener("click", e => {
    if (!listing()) return;
    const t = e.target.closest("[data-bl-add], [data-bl-up], [data-bl-down], [data-bl-rm], [data-rq]");
    if (!t || t.disabled) return;
    e.preventDefault();
    if (t.matches("[data-bl-add]")) { const k = picks(); bl({ add: k }, `${plural(k.length, "pull request")} added to your backlog`); }
    else if (t.matches("[data-bl-rm]")) bl({ remove: +t.dataset.blRm }, `#${t.dataset.blRm} taken off your backlog`);
    else if (t.matches("[data-rq]")) requestReviews(+t.dataset.rq);
    else {
      const o = $$(".rv-bl", root).map(x => +x.dataset.pr), k = +(t.dataset.blUp || t.dataset.blDown), i = o.indexOf(k), j = i + (t.dataset.blUp ? -1 : 1);
      if (j >= 0 && j < o.length) { [o[i], o[j]] = [o[j], o[i]]; bl({ order: o }); }
    }
  });
}
/* Ask the people on your PR for a review: everyone ticked to start with; bots can't be asked. */
function requestReviews(n) {
  const p = (state.rvMine || []).find(x => x.number === n); if (!p) return;
  const ppl = (p.reviewers || []).filter(r => !r.bot), bots = (p.reviewers || []).filter(r => r.bot);
  const key = r => r.login || "team:" + r.team;
  const row = r => { const [say] = r.requested && (!r.state || r.state === "COMMENTED") ? ["asked, hasn't reviewed yet"] : [(REVIEW_SAY[r.state] || ["asked"])[0].toLowerCase() + (r.at ? ` ${ago(r.at)}` : "")];
    return `<label class="rq-row"><input type="checkbox" value="${esc(key(r))}" checked>${reviewerTag(r)}<span class="muted small">${esc(say)}${r.state && r.state !== "COMMENTED" ? " · asks them to look again" : ""}</span></label>`; };
  openDrawer(`Request review on #${n}`, `<div class="readable rq">
    <p class="muted small">${esc(p.title || "")}</p>
    <p>Everyone who reviewed or was asked to review this pull request. GitHub notifies each one; people who already reviewed are asked to look again.</p>
    <div class="rq-list">${ppl.map(row).join("")}</div>
    ${bots.length ? `<p class="muted small">Not asked (bots can't be): ${bots.map(r => "@" + esc(r.login)).join(", ")}</p>` : ""}
    <p class="row"><button class="btn primary" id="rq-go">Request review</button><span class="muted small" id="rq-msg"></span></p></div>`);
  const go = $("#rq-go"), boxes = () => $$("#drawer-body .rq-list input").filter(x => x.checked).map(x => x.value);
  const label = () => { const k = boxes().length; go.disabled = !k; go.textContent = k ? `Request review from ${(k === 1 ? "1 person" : `${k} people`)}` : "Pick someone"; };
  $$("#drawer-body .rq-list input").forEach(x => x.onchange = label); label();
  go.onclick = async () => {
    const who = boxes(); if (!who.length) return;
    if (!confirm(`Ask ${who.map(x => x.startsWith("team:") ? x.slice(5) : "@" + x).join(", ")} to review #${n} on GitHub?`)) return;
    go.disabled = true; go.textContent = "Asking…";
    const r = await save("pr_request_reviews", { repo: state.repo, n, people: who });
    if (!r.ok) { $("#rq-msg").innerHTML = `<span class="td-err">${fmtWhy(r.why || "Not sent.")}</span>`; label(); return; }
    closeDrawer(); toastText(`Review requested from ${(who.length === 1 ? "1 person" : `${who.length} people`)} on #${n}`); state.prFresh = true; route({ soft: true });
  };
}
/* Start fresh: clear this PR's review (analysis, chat, decisions, worktree; kept in an archive folder) and its fix
   runs, and keep the fixes they made or put them aside in a git stash. Nothing on GitHub changes. */
async function startFresh(n, mine) {
  openDrawer(`Start fresh on #${n}`, `<div class="readable"><p class="muted small"><span class="spin"></span> Looking at this review and its fixes…</p></div>`);
  const f = await api("pr_fresh", { n });
  if (f.available === false) { $("#drawer-body").innerHTML = `<div class="readable">${unavailable(f)}</div>`; return; }
  const files = f.changes.reduce((a, c) => a + c.files.length, 0);
  const fixes = f.changes.length ? `<div class="fr-fixes"><b>The fixes still uncommitted</b>
      ${f.changes.map(c => `<p class="muted small">${plural(c.files.length, "file")} on <span class="brtag">${esc(c.branch || "?")}</span> in <code title="${esc(c.checkout)}">${esc(c.checkout.split("/").slice(-2).join("/"))}</code></p><details class="fr-files"><summary class="small">Show the files</summary><ul class="small">${c.files.map(x => `<li><code>${esc(x)}</code></li>`).join("")}</ul></details>`).join("")}
      <label class="fr-opt"><input type="radio" name="fr-fixes" value="keep" checked><span><b>Keep the fixes</b><span class="muted small">They stay in the checkout as they are. The fresh review reads the code as it is now.</span></span></label>
      <label class="fr-opt"><input type="radio" name="fr-fixes" value="stash"><span><b>Remove the fixes</b><span class="muted small">They're put aside in a git stash, not deleted: <code>git stash pop</code> in that checkout brings them back. Your own edits to these files are put aside with them.</span></span></label></div>`
    : f.fix_runs.length ? `<p class="muted small">Its fix runs left no uncommitted changes (they were committed or undone), so there are no fixes to keep or remove.</p>` : "";
  $("#drawer-body").innerHTML = `<div class="readable fr">
    <p>This clears everything LFG has for this pull request and starts it like the first time:</p>
    <ul class="small">
      ${f.has_review ? `<li>the AI's analysis, ${mine ? "the comment threads' reads, your Fix / Won't fix decisions and notes" : "the draft review and questions"}, and the chat</li>` : ""}
      ${f.worktree ? `<li>the review worktree <code>${esc(f.worktree.split("/").pop())}</code></li>` : ""}
      ${f.fix_runs.length ? `<li>${plural(f.fix_runs.length, "fix run")} (shown as no longer needed on the Runs page)</li>` : ""}
    </ul>
    <p class="muted small">The old review is moved to an archive folder, not deleted. Nothing on GitHub changes${f.posted ? " (the review you posted stays there)" : ""}.</p>
    ${fixes}
    <p class="row"><button class="btn primary" id="fr-go"${f.working ? " disabled" : ""}>Start fresh</button>${f.working ? '<span class="muted small">The AI is still working; wait for it to finish.</span>' : ""}<span class="muted small" id="fr-msg"></span></p></div>`;
  const go = $("#fr-go");
  if (go) go.onclick = async () => {
    const pick = ($('input[name="fr-fixes"]:checked') || { value: "keep" }).value;
    if (!confirm(pick === "stash" ? `Start #${n} fresh and put ${plural(files, "fixed file")} aside in a git stash?` : `Start #${n} fresh${files ? `, keeping the ${plural(files, "fixed file")}` : ""}?`)) return;
    go.disabled = true; go.textContent = "Clearing…";
    const r = await save("pr_start_fresh", { repo: state.repo, n, fixes: pick });
    if (!r.ok) { go.disabled = false; go.textContent = "Start fresh"; $("#fr-msg").innerHTML = `<span class="td-err">${fmtWhy(r.why || "Not done.")}</span>`; return; }
    closeDrawer();
    toastText(r.stashed.length ? "Started fresh; the fixes are in a git stash" : "Started fresh");
    state.prFresh = true; route();
  };
}
function wireReview(root) {
  fillModels(root); wireAttach(root);
  const fr = $("[data-rv-fresh]", root);
  if (fr) fr.onclick = () => { const m = /^#review\/(yours\/)?(\d+)/.exec(location.hash); if (m) startFresh(+m[2], !!m[1]); };
  if (/^#review\/(yours\/)?\d+\/diff$/.test(location.hash)) return wireDiff(root);
  const d = state.pr, n = d && d.number;
  clearTimeout(rvPoll);
  $$("[data-rv-refresh]", root).forEach(b => b.onclick = () => { state.prFresh = true; if (n) api("prs", { fresh: "1" }).then(() => route({ soft: true })); else route(); });
  if (!/^#review\/(yours\/)?\d+/.test(location.hash)) wireReviewList(root);
  if (!n || !/^#review\/(yours\/)?\d+/.test(location.hash)) return;
  const act = async (what, extra, btn, label) => {
    if (btn) { btn.disabled = true; btn.textContent = label || "Working…"; }
    const r = await save(what, Object.assign({ repo: state.repo, n }, extra || {}));
    if (!r.ok) { alert(String(r.why || "That didn't work.").replace(/`/g, "")); if (btn) btn.disabled = false; }
    route({ soft: true });
    return r;
  };
  const msgs = $("#rv-msgs", root);
  if (msgs) msgs.scrollTop = msgs.scrollHeight;
  $$("[data-rv-start]", root).forEach(b => b.onclick = () => withFocus(b, "Try the review again", "The AI starts the review over in a fresh session.", "Start review", (focus, model, attachments) => act("pr_start", { focus, model, attachments }, b, "Setting up the worktree…")));
  $$("[data-rv-update]", root).forEach(b => b.onclick = () => act("pr_update", {}, b, "Pulling…"));
  $$("[data-rv-rerun]", root).forEach(b => b.onclick = () => withFocus(b, "Re-run the review", "The AI reviews this pull request again from the top and rewrites the questions and comments. Your own answers and comments are kept.", "Re-run review", (focus, model, attachments) => act("pr_start", { focus, model, attachments }, b, "Starting…")));
  $$("[data-rv-close]", root).forEach(b => b.onclick = () => confirm("Remove this review's worktree? The chat and draft are kept.") && act("pr_close", {}, b));
  const send = $("[data-rv-ask]", root), box = $("#rv-text", root);
  if (send) send.onclick = () => box.value.trim() && act("pr_ask", { text: box.value }, send, "Sending…");
  if (box) box.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send.click(); };
  const fixBtn = $("[data-rv-fix]", root);
  if (fixBtn) fixBtn.onclick = () => {
    if (!box.value.trim()) { box.focus(); box.placeholder = "Say what to fix, e.g. \"do what you suggested for the null check\""; return; }
    if (confirm(`Start a fix run on ${fixBtn.dataset.rvFix}? It edits files there and leaves the changes uncommitted.`)) act("pr_chat_fix", { text: box.value }, fixBtn, "Starting…");
  };
  // the two steps: Skip remembers questions_skipped; the link in step 2 brings the questions back
  const showQs = $("[data-rvq-show]", root);
  if (showQs) showQs.onclick = async e => {
    e.preventDefault();
    state.rvStep[n] = 1; clearTimeout(rvTimer);
    await save("pr_draft", { repo: state.repo, n, draft: Object.assign(rvDraft(root), { questions_skipped: false }) });
    route({ soft: true });
  };
  const skipQs = $("[data-rvq-skip]", root);
  if (skipQs) skipQs.onclick = async () => {
    state.rvStep[n] = 2; clearTimeout(rvTimer);
    const r = await save("pr_draft", { repo: state.repo, n, draft: Object.assign(rvDraft(root), { questions_skipped: true }) });
    if (!r.ok) return alert(r.why || "Not saved.");
    route({ soft: true });
  };
  $$("[data-rvq-opt]", root).forEach(b => b.onclick = () => {
    const q = b.closest(".rv-q"), ta = q && $("textarea", q); if (!ta) return;
    ta.value = b.dataset.rvqOpt; ta.dispatchEvent(new Event("input", { bubbles: true })); ta.focus();
  });
  // Talk it through: start (or reuse) the PR's real Claude Code session, then open it
  const talkBtn = $("[data-rv-talk]", root), talkBox = $("#rv-talk-text", root);
  const openTalk = async () => {
    if (!talkBtn || talkBtn.disabled) return;
    const text = talkBox ? talkBox.value.trim() : "";
    const hadTalk = !!((state.pr || {}).meta || {}).talk_session;
    talkBtn.disabled = true;
    const r = await save("review_talk", { repo: state.repo, n, text });
    if (!r.ok) { alert(String(r.why || "Couldn't start the conversation.").replace(/`/g, "")); talkBtn.disabled = false; return; }
    if (hadTalk && text) await save("sess_say", { repo: state.repo, id: r.id, text });
    location.hash = `#sessions/${r.id}`;
  };
  if (talkBtn) talkBtn.onclick = openTalk;
  if (talkBox) talkBox.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) openTalk(); };
  state.rvQOpen = state.rvQOpen || {}; const qOpen = state.rvQOpen[n] = state.rvQOpen[n] || new Set();
  $$("[data-qd]", root).forEach(det => {
    const id = det.dataset.qd, ta = $(".rvq-reply textarea", det), ans = $(".rv-q textarea", det);
    det.addEventListener("toggle", () => { det.open ? qOpen.add(id) : qOpen.delete(id); });
    const ask = $("[data-rvq-ask]", det); if (ask) ask.onclick = () => ta.value.trim() ? act("pr_ask", { text: ta.value, q: id }, ask, "Sending…") : ta.focus();
    if (ta) ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask.click(); };
    const settle = $("[data-rvq-settle]", det); if (settle) settle.onclick = async () => {
      const a = ans.value.trim(); if (!a) { ans.focus(); ans.placeholder = "Write your answer first"; return; }
      clearTimeout(rvTimer); await save("pr_draft", { repo: state.repo, n, draft: rvDraft(root) });
      act("pr_ask", { text: `My answer: ${a}\n\nSettle this question with it, and bring any comment it decides in line.`, q: id }, settle, "Settling…");
    };
    $$("[data-rvq-mark]", det).forEach(b => b.onclick = async () => { $(".rv-q", det).dataset.status = b.dataset.rvqMark; clearTimeout(rvTimer); const r = await save("pr_draft", { repo: state.repo, n, draft: rvDraft(root) }); if (!r.ok) alert(r.why || "Not saved."); route({ soft: true }); });
  });
  const CAP = 66;  // comments show three lines until you click into them
  const grow = t => { t.style.height = "auto"; const full = t.scrollHeight + 2, cap = t.closest(".rv-c, .rv-reply") && document.activeElement !== t;
    t.style.height = (cap ? Math.min(full, CAP) : full) + "px"; t.classList.toggle("clipped", cap && full > CAP); };
  $$(".inline-edit", root).forEach(t => { grow(t); ["input", "focus", "blur"].forEach(ev => t.addEventListener(ev, () => grow(t))); });
  $$("[data-more]", root).forEach(a => a.onclick = e => { e.preventDefault(); const m = a.previousElementSibling; m.hidden = false; $$(".inline-edit", m).forEach(grow); a.remove(); });
  const saved = $("#rv-saved", root);
  const persist = () => { clearTimeout(rvTimer); if (saved) saved.textContent = "…"; rvTimer = setTimeout(async () => { const r = await save("pr_draft", { repo: state.repo, n, draft: rvDraft(root) }); if (saved) saved.textContent = r.ok ? "saved" : (r.why || "not saved"); }, 700); };
  $$(".rv-main textarea, .rv-main select, .rv-main input", root).filter(el => !el.closest(".rv-t")).forEach(el => el.addEventListener(el.tagName === "TEXTAREA" ? "input" : "change", persist));
  $$("[data-ev]", root).forEach(b => b.onclick = () => { $$("[data-ev]", root).forEach(x => x.classList.toggle("on", x === b)); $("#rv-event", root).value = b.dataset.ev; persist(); });
  $$(".pills .pill", root).forEach(b => b.onclick = () => { const on = b.classList.contains("on"); $$(".pill", b.parentNode).forEach(x => x.classList.remove("on")); if (!on) b.classList.add("on"); persist(); });
  $$("[data-rv-drop]", root).forEach(b => b.onclick = () => { b.closest(".rv-c").remove(); persist(); });
  $$("[data-rv-preview]", root).forEach(b => b.onclick = async () => {
    clearTimeout(rvTimer);
    await save("pr_draft", { repo: state.repo, n, draft: rvDraft(root) });
    const o = await api("pr_outgoing", { n });
    if (o.available === false) return alert(o.why);
    openDrawer(`Post to #${n}?`, `<div class="readable"><p><b>${esc(EVENT_SAY[o.event] || o.event)}</b> · ${plural(o.comments.length, "comment")} on lines${o.in_body ? ` · ${o.in_body} in the summary` : ""}</p>
      <div class="md box pad">${md(o.body || "_No summary._")}</div>
      ${o.comments.map(c => `<div class="box pad mt"><code>${esc(c.path)}:${c.start_line ? `${c.start_line}–` : ""}${c.line}${c.side === "LEFT" ? " (old)" : ""}</code><div class="md">${md(c.body)}</div></div>`).join("")}
      <p class="mt"><button class="btn primary" id="rv-post-go">Post to GitHub</button> <span class="muted small">as you, on commit ${esc(o.commit_id.slice(0, 7))}</span></p></div>`);
    $("#rv-post-go").onclick = async e => { if (!confirm("Post this review to GitHub now?")) return; const r = await act("pr_post", {}, e.target, "Posting…"); if (r.ok) closeDrawer(); };
  });
  wireTriage(root, n, act);
  if ($("[data-rv-working], [data-fx-working]", root)) rvPoll = setTimeout(() => { if (/^#review\/(yours\/)?\d+/.test(location.hash) && !document.activeElement.closest(".rv-send, .rv-t, .rv-card textarea, .rvq-reply")) route({ soft: true }); }, $("[data-rv-working]", root) ? 4000 : 8000);
}

function wireTriage(root, n, act) {
  $$("[data-tr-start]", root).forEach(b => b.onclick = () => withFocus(b, "Read the comments", "The AI reads the comments it hasn't scored yet. With instructions, it reads every open comment again with them.", "Read the comments", (focus, model, attachments) => act("pr_triage", { focus, model, attachments }, b, "Reading…")));
  $$("[data-fx-rm]", root).forEach(b => b.onclick = () => act("pr_fixlist", { remove: b.dataset.fxRm }, b, "…"));
  const fixAll = b => async () => {
    const w = state.pr.fix_where || {}, k = $$("[data-fx-rm]", root).length;
    if (!confirm(`Start an AI fix run for ${k} ${k === 1 ? "comment" : "comments"} on ${w.branch}?\n\nIt runs /lfg:fix in ${w.path}${w.exists ? "" : " (a new worktree)"} and leaves the changes unstaged for you to review and commit.`)) return;
    clearTimeout(rvTimer);
    await save("pr_decide", { repo: state.repo, n, decisions: decisions() });
    act("pr_fixall", {}, b, "Starting…");
  };
  const saved = $("#rv-saved", root);
  const decisions = () => Object.fromEntries($$(".rv-t", root).map(c => [c.dataset.t, { decision: ($(".seg .pill.on", c) || { dataset: {} }).dataset.dec || null, reply: $("textarea[data-reply]", c) ? $("textarea[data-reply]", c).value : undefined, note: $("textarea[data-note]", c) ? $("textarea[data-note]", c).value : undefined }]));
  const persist = (rerender) => { clearTimeout(rvTimer); if (saved) saved.textContent = "…"; rvTimer = setTimeout(async () => { const r = await save("pr_decide", { repo: state.repo, n, decisions: decisions() }); if (saved) saved.textContent = r.ok ? "saved" : (r.why || "not saved"); if (rerender) route({ soft: true }); }, rerender ? 0 : 700); };
  $$(".rv-t .seg .pill", root).forEach(b => b.onclick = () => { const c = b.closest(".rv-t"), on = b.classList.contains("on"); $$(".seg .pill", c).forEach(x => x.classList.remove("on")); if (!on) b.classList.add("on"); const ta = $("textarea[data-reply]", c); if (ta) ta.value = ""; persist(true); });
  $$(".rv-t [data-note-open]", root).forEach(b => b.onclick = () => { const w = b.closest(".rv-note"), ta = $("textarea[data-note]", w); b.remove(); w.classList.add("on"); ta.hidden = false; ta.focus(); });
  $$(".rv-t [data-reason]", root).forEach(b => b.onclick = () => { const c = b.closest(".rv-t"); $("textarea[data-reply]", c).value = state.trReasons[c.dataset.t][+b.dataset.reason]; $$("[data-reason]", c).forEach(x => x.classList.toggle("on", x === b)); persist(); });
  $$(".rv-t textarea", root).forEach(t => t.addEventListener("input", () => persist()));
  $$("[data-fx-all]", root).forEach(b => b.onclick = fixAll(b));
  $$("[data-tr-preview]", root).forEach(b => b.onclick = async () => {
    clearTimeout(rvTimer);
    await save("pr_decide", { repo: state.repo, n, decisions: decisions() });
    const o = await api("triage_out", { n });
    openDrawer(`Post ${o.replies.length} ${o.replies.length === 1 ? "reply" : "replies"} to #${n}?`, `<div class="readable">${o.replies.map(r => `<div class="box pad mt"><div class="meta">to @${esc(r.author || "?")}${r.path ? ` · <code>${esc(r.path)}${r.line ? ":" + r.line : ""}</code>` : ""} · ${r.decision === "fix" ? "fixing" : "won't fix"}</div><div class="md">${md(r.body)}</div></div>`).join("")}
      <p class="mt"><button class="btn primary" id="tr-post-go">Post to GitHub</button> <span class="muted small">as you, each under its comment</span></p></div>`);
    $("#tr-post-go").onclick = async e => { if (!confirm("Post these replies to GitHub now?")) return; const r = await act("pr_replies", {}, e.target, "Posting…"); if (r.ok) closeDrawer(); };
  });
}

/* The Diff tab: the pull request's diff, GitHub style. Drag down the line numbers (or click one, then shift-click
   another) to select lines, even across removed and added ones, and ask the AI about them; it answers in a thread
   under them and you go back and forth. All local: nothing goes to GitHub. */
const DF_ICON = { added: ["+", "add"], deleted: ["−", "del"], renamed: ["→", "ren"], modified: ["•", "mod"] };
const rowKey = l => l.new != null ? `R${l.new}` : `L${l.old}`;
/* Row keys (R131 new side, L88 old side) as people say them: "line 131", "lines 413–415", "old line 88" */
const keyOne = k => /^[LR]\d+$/.test(k || "") ? `${k[0] === "L" ? "old " : ""}${k.slice(1)}` : String(k);
const keyLabel = (a, b) => a === b ? `${/^L/.test(a || "") ? "old line " + a.slice(1) : "line " + keyOne(a)}`
  : a && b && a[0] === b[0] && /^[LR]\d+$/.test(a) && /^[LR]\d+$/.test(b) ? `${a[0] === "L" ? "old lines" : "lines"} ${a.slice(1)}–${b.slice(1)}` : `lines ${keyOne(a)} to ${keyOne(b)}`;
let dfPoll = null;

async function diffPage(n, mine) {
  const [d, info] = await Promise.all([api("pr_diff", { n }), api(mine ? "triage" : "pr", { n })]);
  state.diff = d; state.pr = Object.assign({ number: n }, info && info.available !== false ? info : {});
  crumbs("review", mine ? `Yours #${n}` : `#${n}`, `#review/${mine ? "yours/" : ""}${n}`);
  const p = (info && info.pr) || {}, rv = (info && info.review) || {};
  const header = rvHeader(info || {}, n, p, rv, `${mine ? "your pull request" : `@${esc(p.author || "?")}`} · ${esc(p.baseRefName || d.base || "")} ← ${esc(p.headRefName || "")}`, "", "data-df-refresh");
  if (d.available === false) return `${header}${unavailable(d, "Couldn't load the diff")}`;
  const total = d.files.reduce((a, f) => a + f.hunks.reduce((b, h) => b + h.lines.length, 0), 0);
  const adds = d.files.reduce((a, f) => a + f.additions, 0), dels = d.files.reduce((a, f) => a + f.deletions, 0);
  const byFile = {};
  d.threads.forEach(t => (byFile[t.path] = byFile[t.path] || []).push(t));
  const keep = state.dfOpen && state.dfOpen.n === n;
  const open = new Set(keep ? state.dfOpen.paths : d.files.filter((f, i) => total <= 3000 || i < 3 || byFile[f.path]).map(f => f.path));
  state.dfOpen = { n, paths: [...open], shut: keep ? state.dfOpen.shut : [], filter: keep ? state.dfOpen.filter : "" };
  const draft = (state.pr.draft || {}).comments || [], cByFile = {};
  draft.filter(c => c.path && c.line && !c.dropped).forEach(c => (cByFile[c.path] = cByFile[c.path] || []).push(c));
  state.dfCanComment = !mine && rv.status && rv.status !== "new" && !rv.posted && !rv.pr_state;
  const files = d.files.map((f, i) => diffFile(f, i, byFile[f.path] || [], open.has(f.path), cByFile[f.path] || [])).join("");
  return `${header}<div class="df">
    <aside class="df-side"><div class="df-filter"><input type="search" id="df-filter" placeholder="Filter files…" value="${esc(state.dfOpen.filter)}" aria-label="Filter files"></div>
      <div class="df-sum">${plural(d.files.length, "file")} · <span class="add">+${n_(adds)}</span> <span class="del">−${n_(dels)}</span></div>
      <div class="df-tree" id="df-tree">${diffTree(d.files, byFile)}</div></aside>
    <div class="df-main"><p class="muted small df-note">Drag down the line numbers, or click one and shift-click another, to pick lines. ${state.dfCanComment ? "Add a review comment on them (posted to GitHub with your review, as a comment or a request for changes) or ask the AI about them (stays on this computer)." : mine ? "Ask the AI about them: its answers stay on this computer." : "Ask the AI about them (stays on this computer). Start the review on the Review tab to add comments that are posted to GitHub."}</p>${files || empty("No changes", "This pull request doesn't change any file.")}</div></div>`;
}
const n_ = v => Number(v || 0).toLocaleString();

/* The file list as folders, single-child folders joined into one path the way GitHub shows them */
function diffTree(files, byFile) {
  const root = { dirs: {}, files: [] };
  files.forEach((f, i) => { let node = root; const parts = f.path.split("/"); parts.slice(0, -1).forEach(p => { node = node.dirs[p] = node.dirs[p] || { dirs: {}, files: [] }; }); node.files.push([parts[parts.length - 1], f, i]); });
  const shut = new Set(state.dfOpen.shut || []);
  const walk = (node, depth, prefix) => Object.keys(node.dirs).sort().map(name => {
    let label = name, cur = node.dirs[name], path = prefix + name;
    while (!cur.files.length && Object.keys(cur.dirs).length === 1) { const k = Object.keys(cur.dirs)[0]; label += "/" + k; path += "/" + k; cur = cur.dirs[k]; }
    return `<div class="df-dir${shut.has(path) ? " shut" : ""}" data-dir="${esc(path)}"><a href="#" class="df-row" style="--d:${depth}" data-df-dir><span class="df-chev">${icon("chev")}</span>${icon("folder")}<span class="df-name">${esc(label)}</span></a><div class="df-kids">${walk(cur, depth + 1, path + "/")}${leaves(cur, depth + 1)}</div></div>`;
  }).join("");
  const leaves = (node, depth) => node.files.sort((a, b) => a[0].localeCompare(b[0])).map(([name, f, i]) => {
    const [g, cls] = DF_ICON[f.status] || DF_ICON.modified, th = byFile[f.path] || [];
    return `<a href="#" class="df-row df-leaf" style="--d:${depth}" data-df-goto="${i}" data-name="${esc(f.path.toLowerCase())}" title="${esc(f.path)}"><span class="df-st ${cls}">${g}</span><span class="df-name">${esc(name)}</span>${th.length ? `<span class="df-cnt" title="${plural(th.length, "thread")}">${icon("review")}${th.length}</span>` : ""}</a>`;
  }).join("");
  return walk(root, 0, "") + leaves(root, 0);
}

/* Light syntax colouring for the Diff tab, like GitHub's: comments in a lighter grey, strings in blue. Comment
   syntax comes from the file's extension; strings are read so a "//" inside "http://..." isn't taken for a comment.
   `st` carries an open block comment from one line to the next. */
const HL_LANG = (() => {
  const c = { line: ["//"], block: [["/*", "*/"]], q: "\"'`" }, hash = { line: ["#"], block: [], q: "\"'" }, sql = { line: ["--"], block: [["/*", "*/"]], q: "'\"" };
  const xml = { line: [], block: [["<!--", "-->"]], q: "\"" }, prose = { line: [], block: [["<!--", "-->"]], q: "" };
  const ps = { line: ["#"], block: [["<#", "#>"]], q: "\"'" }, lua = { line: ["--"], block: [], q: "\"'" };
  const m = {};
  "js jsx ts tsx mjs cjs go java kt kts c h cc cpp hpp cs swift rs scala dart php css scss less proto groovy gradle".split(" ").forEach(e => m[e] = c);
  "py sh bash zsh rb yml yaml toml r pl conf ini env tf hcl dockerfile makefile mk cmake nix".split(" ").forEach(e => m[e] = hash);
  "sql".split(" ").forEach(e => m[e] = sql); "lua".split(" ").forEach(e => m[e] = lua);
  "html htm xml wxs wxi svg vue xaml csproj props targets".split(" ").forEach(e => m[e] = xml);
  "md mdx markdown txt".split(" ").forEach(e => m[e] = prose);  // prose: an apostrophe isn't a string
  "ps1 psm1 psd1".split(" ").forEach(e => m[e] = ps);
  return m;
})();
const hlLang = path => { const base = path.split("/").pop().toLowerCase(), ext = base.includes(".") ? base.split(".").pop() : base; return HL_LANG[ext] || null; };
function hlLine(text, lang, st) {
  if (!lang) return esc(text);
  let out = "", i = 0, buf = "";
  const flush = () => { if (buf) { out += esc(buf); buf = ""; } };
  const span = (cls, s) => { flush(); out += `<span class="${cls}">${esc(s)}</span>`; };
  while (i < text.length) {
    if (st.block) {  // inside a comment that started on an earlier line
      const end = text.indexOf(st.block, i);
      if (end < 0) { span("tk-c", text.slice(i)); return out; }
      span("tk-c", text.slice(i, end + st.block.length)); i = end + st.block.length; st.block = null; continue;
    }
    const ch = text[i];
    if (lang.q.includes(ch)) {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === "\\" ? 2 : 1;
      span("tk-s", text.slice(i, j + 1)); i = j + 1; continue;
    }
    const lc = lang.line.find(t => text.startsWith(t, i) && (t !== "#" || !/[\w$]/.test(text[i - 1] || "")));
    const bc = lang.block.find(([a]) => text.startsWith(a, i));
    if (bc) { st.block = bc[1]; span("tk-c", bc[0]); i += bc[0].length; continue; }
    if (lc) { span("tk-c", text.slice(i)); return out; }
    buf += ch; i++;
  }
  flush();
  return out;
}

/* The lines a comment on your PR is about: GitHub's diff hunk for it (old and new line numbers, the commented
   lines marked), else the lines read from the PR's head. */
function rvCode(t) {
  const lang = t.path ? hlLang(t.path) : null, st = {}, end = t.line, start = t.start_line && t.start_line <= t.line ? t.start_line : t.line;
  let rows = [];
  if (t.hunk) {
    const L = t.hunk.split("\n"), m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(L[0] || "");
    if (!m) return "";
    let o = +m[1], nw = +m[2];
    for (const l of L.slice(1)) {
      if (l[0] === "\\") continue;  // "\ No newline at end of file"
      const s = l[0] === "+" || l[0] === "-" ? l[0] : " ";
      rows.push({ o: s === "+" ? null : o, n: s === "-" ? null : nw, s, html: hlLine(l.slice(1), lang, st) });
      if (s !== "+") o++; if (s !== "-") nw++;
    }
    const at = r => (t.side === "LEFT" ? r.o : r.n);
    rows.forEach(r => { r.hit = at(r) != null && at(r) >= start && at(r) <= end; });
    if (!rows.some(r => r.hit)) rows.slice(-Math.min(rows.length, end - start + 1 || 1)).forEach(r => { r.hit = true; });  // the hunk ends on the commented line
    const first = rows.findIndex(r => r.hit);
    rows = rows.slice(Math.max(0, first - 3));
  } else if (t.code) {
    rows = t.code.lines.map((x, k) => { const n = t.code.from + k; return { o: null, n, s: " ", html: hlLine(x, lang, st), hit: n >= t.code.start && n <= t.code.line }; });
  } else return "";
  const where = `${start !== end ? `lines ${start}–${end}` : `line ${end}`}${t.side === "LEFT" ? " (old side)" : ""}`;
  return `<div class="rv-code"><div class="rv-code-h">${icon("docs")}<code title="${esc(t.path)}">${esc(t.path)}</code><span class="muted small">${where}${t.outdated ? " · outdated: the code has changed since" : ""}${!t.hunk ? " · at the PR's head" : ""}</span></div>
    <div class="rv-code-b"><table class="df-t">${rows.map(r => `<tr class="df-l ${r.s === "+" ? "add" : r.s === "-" ? "del" : ""}${r.hit ? " hit" : ""}">${t.hunk ? `<td class="df-n">${r.o ?? ""}</td>` : ""}<td class="df-n">${r.n ?? ""}</td><td class="df-s">${r.s === " " ? "" : r.s}</td><td class="df-c">${r.html || " "}</td></tr>`).join("")}</table></div></div>`;
}

/* A review comment on its lines in the Diff tab: what will be posted with the review */
function diffComment(c) {
  const sev = SEV_SAY[sevKey(c.severity)] || "";
  return `<div class="th rc${c.include === false ? " off" : ""}" data-rc="${esc(c.id)}"><div class="th-h"><span class="th-lines">${icon("review")}Review comment${c.start_line && c.start_line !== c.line ? ` · lines ${c.start_line}–${c.line}` : ""}</span>${sev ? tagHtml(sev, sevKey(c.severity) === "blocker" ? "bad" : sevKey(c.severity) === "major" ? "warn" : "") : ""}${c.origin === "you" ? tagHtml("Yours", "on") : tagHtml("AI draft", "")}${c.include === false ? tagHtml("left out", "") : ""}<span class="grow"></span>
    <a class="small" href="#review/${state.pr.number}">Edit in Review</a>${c.origin === "you" ? `<button class="btn small" data-rc-rm>Remove</button>` : ""}</div><div class="th-text md">${md(c.body)}</div><div class="muted small">Posted to GitHub with your review.</div></div>`;
}
const SEV_SAY = { blocker: "Blocker", major: "Major", minor: "Minor", nit: "Nitpick" };
function diffFile(f, i, threads, open, cmts) {
  const [g, cls] = DF_ICON[f.status] || DF_ICON.modified;
  const keys = new Set(f.hunks.flatMap(h => h.lines.map(rowKey)));
  const at = {}, loose = [];
  threads.forEach(t => t.outdated || !keys.has(t.end) ? loose.push(t) : (at[t.end] = at[t.end] || []).push(t));
  const lang = hlLang(f.path);
  const cAt = {};
  (cmts || []).forEach(c => { const k = (c.side === "LEFT" ? "L" : "R") + c.line; (cAt[k] = cAt[k] || []).push(c); });
  let st = { block: null };  // block comments carry over within a hunk
  const row = l => {
    const k = rowKey(l);
    return `<tr class="df-l ${l.t === "+" ? "add" : l.t === "-" ? "del" : ""}" data-k="${k}"><td class="df-n" data-df-pick>${l.old ?? ""}</td><td class="df-n" data-df-pick>${l.new ?? ""}<button class="df-plus" data-df-pick tabindex="-1" aria-label="Ask the AI about this line">+</button></td><td class="df-s">${l.t === " " ? "" : l.t}</td><td class="df-c">${hlLine(l.text, lang, st) || " "}</td></tr>${(cAt[k] || []).map(c => `<tr class="df-trow"><td colspan="4">${diffComment(c)}</td></tr>`).join("")}${(at[k] || []).map(t => `<tr class="df-trow"><td colspan="4">${diffThread(t)}</td></tr>`).join("")}`;
  };
  const body = f.binary ? `<p class="muted small df-pad">Binary file: no lines to show.</p>` : f.too_big ? `<p class="muted small df-pad">This file's diff is too big to show here (${n_(f.additions)} added, ${n_(f.deletions)} removed).</p>`
    : `<table class="df-t" data-path="${esc(f.path)}"><colgroup><col class="c-n"><col class="c-n"><col class="c-s"><col></colgroup><tbody>${f.hunks.map(h => { st = { block: null }; return `<tr class="df-h"><td colspan="2"></td><td colspan="2">${esc(h.header)}</td></tr>${h.lines.map(row).join("")}`; }).join("")}</tbody></table>`;
  return `<details class="df-file" id="df-f${i}" data-path="${esc(f.path)}"${open ? " open" : ""}><summary><span class="df-chev">${icon("chev")}</span><span class="df-st ${cls}">${g}</span><span class="df-path">${esc(f.status === "renamed" && f.old_path ? `${f.old_path} → ${f.path}` : f.path)}</span>${threads.length ? `<span class="df-cnt">${icon("review")}${threads.length}</span>` : ""}<span class="grow"></span><span class="small"><span class="add">+${f.additions}</span> <span class="del">−${f.deletions}</span></span></summary>
    ${loose.length ? `<div class="df-loose">${loose.map(diffThread).join("")}</div>` : ""}${body}</details>`;
}

/* An AI thread on some diff lines: a review conversation, one row per message (avatar, who and when, then the text) */
const avMe = () => `<span class="th-av me" aria-hidden="true">You</span>`;
const avAi = () => `<span class="th-av ai" aria-hidden="true">${logoSvg(28)}</span>`;
function diffThread(t) {
  const where = keyLabel(t.start, t.end);
  if (t.resolved) return `<div class="th resolved" data-th="${esc(t.id)}"><span class="tag ok">Resolved</span><span class="muted small">${esc(where)} · ${plural(t.messages.length, "message")}</span><span class="grow"></span><button class="btn small" data-th-act="reopen">Show</button></div>`;
  const answers = t.messages.filter(m => m.role === "ai" && !m.error), spent = answers.reduce((a, m) => a + (m.cost || 0), 0);
  const cost = c => c ? `<span class="th-cost" title="What this answer cost">${c < 0.01 ? "&lt;$0.01" : usd(c)}</span>` : "";
  const msgs = t.messages.map(m => m.role === "me"
    ? `<div class="th-m">${avMe()}<div class="th-c"><div class="th-who"><b>You</b>${m.ts ? `<span>${ago(m.ts)}</span>` : ""}</div><div class="th-text">${esc(m.text)}</div></div></div>`
    : `<div class="th-m${m.error ? " bad" : ""}">${avAi()}<div class="th-c"><div class="th-who"><b>LFG</b><span class="tag blue">AI</span>${m.error ? '<span class="tag bad">didn\'t answer</span>' : ""}${m.ts ? `<span>${ago(m.ts)}</span>` : ""}${VIA_SAY[m.via] ? `<span>${VIA_SAY[m.via]}</span>` : ""}${cost(m.cost)}</div><div class="md th-text">${md(m.text)}</div></div></div>`).join("");
  return `<div class="th" data-th="${esc(t.id)}"><div class="th-h"><span class="th-lines">${icon("review")}${esc(where.charAt(0).toUpperCase() + where.slice(1))}</span>${t.outdated ? tagHtml("outdated", "warn") : ""}${answers.length ? `<span class="muted small">${plural(answers.length, "answer")}${spent ? ` · ${usd(spent)}` : ""}</span>` : ""}<span class="grow"></span><button class="btn small" data-th-act="resolve"${t.job ? " disabled" : ""}>Resolve</button><button class="icon-btn" data-th-act="delete" title="Delete this thread" aria-label="Delete this thread">&times;</button></div>
    <div class="th-list">${msgs}${t.job ? `<div class="th-m" data-df-working>${avAi()}<div class="th-c"><div class="th-who"><b>LFG</b><span class="tag blue">AI</span></div><div class="th-text muted"><span class="spin"></span> Reading the diff and its callers…</div></div></div>` : ""}</div>
    <div class="th-reply df-reply"><textarea rows="1" placeholder="${t.job ? "Wait for the answer…" : "Reply or ask a follow-up"}"${t.job ? " disabled" : ""}></textarea><button class="btn primary small" data-th-reply${t.job ? " disabled" : ""}>Reply</button></div></div>`;
}

function wireDiff(root) {
  const d = state.diff, n = state.pr && state.pr.number;
  clearTimeout(dfPoll);
  if (!d || d.available === false || !n) return;
  const refresh = () => route({ soft: true });
  $$("[data-df-refresh]", root).forEach(b => b.onclick = async () => { b.disabled = true; await api("pr_diff", { n, fresh: "1" }); refresh(); });
  $$(".df-file", root).forEach(det => det.addEventListener("toggle", () => {
    const s = new Set(state.dfOpen.paths); det.open ? s.add(det.dataset.path) : s.delete(det.dataset.path); state.dfOpen.paths = [...s];
  }));
  // the tree: folders fold, files jump to their diff, the filter narrows the list
  $$("[data-df-dir]", root).forEach(a => a.onclick = e => { e.preventDefault(); const dir = a.parentNode; dir.classList.toggle("shut"); const s = new Set(state.dfOpen.shut); dir.classList.contains("shut") ? s.add(dir.dataset.dir) : s.delete(dir.dataset.dir); state.dfOpen.shut = [...s]; });
  $$("[data-df-goto]", root).forEach(a => a.onclick = e => { e.preventDefault(); $$(".df-leaf.on", root).forEach(x => x.classList.remove("on")); a.classList.add("on"); const f = $(`#df-f${a.dataset.dfGoto}`, root); f.open = true; f.scrollIntoView({ block: "start", behavior: "smooth" }); });
  const filt = $("#df-filter", root);
  const applyFilter = () => {
    const q = filt.value.trim().toLowerCase(); state.dfOpen.filter = filt.value;
    $$(".df-leaf", root).forEach(a => { a.hidden = !!q && !a.dataset.name.includes(q); });
    $$(".df-dir", root).slice().reverse().forEach(dir => { dir.hidden = !!q && !$$(".df-leaf", dir).some(a => !a.hidden); if (q) dir.classList.remove("shut"); });
  };
  if (filt) { filt.oninput = applyFilter; if (filt.value) applyFilter(); }

  // selecting lines: drag down the numbers, or click then shift-click; one file at a time, across - and + rows
  let sel = null, dragging = false;
  const rowsOf = table => $$(".df-l", table);
  const range = () => { const rows = rowsOf(sel.table), i = rows.indexOf(sel.a), j = rows.indexOf(sel.b); return rows.slice(Math.min(i, j), Math.max(i, j) + 1); };
  const clear = () => { $$(".df-l.sel", root).forEach(r => r.classList.remove("sel")); };
  const mark = () => { clear(); if (sel) range().forEach(r => r.classList.add("sel")); };
  const compose = () => {
    $$(".df-compose", root).forEach(r => r.remove());
    if (!sel) return;
    const rows = range(), first = rows[0].dataset.k, last = rows[rows.length - 1].dataset.k;
    const tr = document.createElement("tr");
    tr.className = "df-compose";
    const can = state.dfCanComment;
    tr.innerHTML = `<td colspan="4"><div class="th th-ask"><div class="th-h"><span class="th-lines">${icon("review")}${esc(keyLabel(first, last).replace(/^./, c => c.toUpperCase()))}</span>${can ? `<span class="seg df-mode" role="tablist"><button class="pill on" data-df-mode="comment">Review comment</button><button class="pill" data-df-mode="ask">Ask AI</button></span>` : ""}</div>
      <textarea rows="4" placeholder="${can ? "Your comment for the author: what, why, and the fix" : "What does this do? Is it safe when the list is empty? Why was the label removed?"}"></textarea>
      <div class="df-reply">${can ? `<select class="df-sev" aria-label="Severity">${[["", "No label"], ["blocker", "Blocker"], ["major", "Major"], ["minor", "Minor"], ["nit", "Nitpick"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>` : ""}<span class="muted small grow df-hint">${can ? "Posted to GitHub with your review (Comment or Request changes, picked when you post). ⌘↵ to add." : "Stays on this computer: nothing goes to GitHub. ⌘↵ to ask."}</span><button class="btn small" data-df-cancel>Cancel</button><button class="btn primary small" data-df-go>${can ? "Add review comment" : "Ask AI"}</button></div></div></td>`;
    rows[rows.length - 1].after(tr);
    const ta = $("textarea", tr); ta.focus();
    const cancel = () => { sel = null; clear(); tr.remove(); };
    let mode = state.dfCanComment ? "comment" : "ask";
    const go = $("[data-df-go]", tr), hint = $(".df-hint", tr), sev = $(".df-sev", tr);
    $$("[data-df-mode]", tr).forEach(b => b.onclick = () => {
      mode = b.dataset.dfMode; $$("[data-df-mode]", tr).forEach(x => x.classList.toggle("on", x === b));
      go.textContent = mode === "comment" ? "Add review comment" : "Ask AI"; if (sev) sev.hidden = mode !== "comment";
      ta.placeholder = mode === "comment" ? "Your comment for the author: what, why, and the fix" : "What does this do? Is it safe when the list is empty? Why was the label removed?";
      hint.textContent = mode === "comment" ? "Posted to GitHub with your review (Comment or Request changes, picked when you post). ⌘↵ to add." : "Stays on this computer: nothing goes to GitHub. ⌘↵ to ask.";
      ta.focus();
    });
    ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go.click(); if (e.key === "Escape") cancel(); };
    $("[data-df-cancel]", tr).onclick = cancel;
    go.onclick = async () => {
      if (!ta.value.trim()) return ta.focus();
      const label = go.textContent; go.disabled = true; go.textContent = mode === "comment" ? "Adding…" : "Asking…";
      const r = mode === "comment"
        ? await save("pr_comment_add", { repo: state.repo, n, path: sel.table.dataset.path, start: first, end: last, body: ta.value, severity: sev ? sev.value : "" })
        : await save("pr_diff_ask", { repo: state.repo, n, text: ta.value, path: sel.table.dataset.path, start: first, end: last });
      if (!r.ok) { go.disabled = false; go.textContent = label; return alert(String(r.why || "That didn't work.").replace(/`/g, "")); }
      sel = null;
      refresh();
    };
  };
  $$("[data-df-pick]", root).forEach(el => el.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const tr = el.closest(".df-l"), table = el.closest(".df-t");
    if (e.shiftKey && sel && sel.table === table) sel.b = tr; else sel = { table, a: tr, b: tr };
    dragging = true; mark();
  }));
  $$(".df-t", root).forEach(table => table.addEventListener("mouseover", e => {
    if (!dragging || !sel || sel.table !== table) return;
    const tr = e.target.closest(".df-l");
    if (tr && tr !== sel.b) { sel.b = tr; mark(); }
  }));
  const up = () => { if (!dragging) return; dragging = false; compose(); };
  document.removeEventListener("mouseup", state.dfUp || (() => {}));
  state.dfUp = up; document.addEventListener("mouseup", up);

  $$("[data-rc] [data-rc-rm]", root).forEach(b => b.onclick = async () => {
    if (!confirm("Remove this comment from your review?")) return;
    const r = await save("pr_comment_remove", { repo: state.repo, n, id: b.closest("[data-rc]").dataset.rc });
    if (!r.ok) return alert(String(r.why || "That didn't work."));
    refresh();
  });
  $$(".th[data-th]", root).forEach(box => {
    const id = box.dataset.th;
    $$("[data-th-act]", box).forEach(b => b.onclick = async () => {
      if (b.dataset.thAct === "delete" && !confirm("Delete this thread? Its questions and answers go too.")) return;
      const r = await save("pr_diff_thread", { repo: state.repo, n, thread: id, action: b.dataset.thAct });
      if (!r.ok) return alert(String(r.why || "That didn't work."));
      refresh();
    });
    const rb = $("[data-th-reply]", box), ta = $(".df-reply textarea", box);
    if (rb && ta) {
      ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) rb.click(); };
      rb.onclick = async () => {
        if (!ta.value.trim()) return ta.focus();
        rb.disabled = true; rb.textContent = "Sending…";
        const r = await save("pr_diff_ask", { repo: state.repo, n, thread: id, text: ta.value });
        if (!r.ok) { rb.disabled = false; rb.textContent = "Reply"; return alert(String(r.why || "Couldn't send.").replace(/`/g, "")); }
        refresh();
      };
    }
  });
  if ($("[data-df-working]", root)) dfPoll = setTimeout(function again() {
    if (!/\/diff$/.test(location.hash)) return;
    const busy = (document.activeElement && document.activeElement.closest(".df textarea, .df-compose, #df-filter")) || $(".df-compose", root) || dragging;
    if (busy) { dfPoll = setTimeout(again, 3000); return; }
    const y = window.scrollY; route({ soft: true }).then(() => window.scrollTo(0, y));
  }, 4000);
}

/* Did Claude use LFG in this repo's replies? From each reply's **LFG:** line, recorded by the Stop hook. */
function lfgReplies(r) {
  const c = (r || {}).counts || {}, total = Object.values(c).reduce((a, x) => a + x, 0);
  if (!total) return "";
  const why = x => x.kind === "missing" ? '<span class="muted">The reply didn\'t say whether it used LFG</span>' : txt(x.detail || "no reason given");
  return section(`${repoName()}: did Claude use LFG?`, `<div class="cols">${stat("Used an LFG skill", n(c.skill || 0), `of ${n(total)} ${total === 1 ? "reply" : "replies"}`)}${stat("Used LFG's tools", n(c.tools || 0), "graphs, dev-graph, lfg commands")}${stat("Didn't use LFG", n(c["not-used"] || 0), "each with its reason, below")}${stat("Didn't say", n(c.missing || 0), c.missing ? "replies without the LFG line" : "every reply said")}</div>
    ${(r.recent || []).length ? `<div class="box mt">${table(r.recent, [{ k: "ts", label: "When", html: x => `<span class="nowrap">${ago(x.ts)}</span>` }, { k: "detail", label: "Why not", html: why }], { filter: false })}</div>` : ""}`, "last 30 days");
}

PAGES.integrations = async () => {
  const [cfg, unlocked] = await Promise.all([api("settings"), isUnlocked()]);
  state.settings = Object.assign(state.settings || {}, { cfg, unlocked });
  return `${head("Integrations", "Feature packs and the tools LFG works with. Everything installs locally, and every external write asks first.")}
    ${unlocked ? "" : `<div class="callout">Read-only. To change anything, run <code>lfg ui</code> in your own terminal; it opens this page unlocked.</div>`}
    <span class="save-msg" id="int-msg"></span>
    <div class="section">${tabs("integrations", [
      ["packs", "Feature packs", null, () => '<div id="int-box"><div class="loading">Checking each integration…</div></div>'],
      ["connect", window.connectionsTitle || "Tools & connections", null, () => '<div id="conn-box"><div class="loading">Checking connections…</div></div>'],
    ])}</div>`;
};

/* Todos: one list across every project, each todo to do, in progress, cancelled or done. A todo becomes a Linear
   ticket only from its Create Linear ticket button, after you confirm the exact text; it is then tagged with the
   issue's id, linked to Linear. Click a row and its sheet slides in: the todo, and for a Linear ticket everything
   Linear has on it, each field changed in place from a picker. */
const TD_SAY = { todo: "To do", in_progress: "In progress", cancelled: "Cancelled", done: "Done" };
const TD_TYPE = { todo: "unstarted", in_progress: "started", done: "completed", cancelled: "canceled" };
const TD_TABS = [["active", "Active", ["in_progress", "todo"]], ["done", "Done", ["done"]], ["cancelled", "Cancelled", ["cancelled"]], ["all", "All", ["in_progress", "todo", "done", "cancelled"]]];
const PRIO = [[0, "No priority"], [1, "Urgent"], [2, "High"], [3, "Medium"], [4, "Low"]];
const ESTIMATES = [0, 1, 2, 3, 5, 8, 13, 21];
const ST_ORDER = ["triage", "backlog", "unstarted", "started", "completed", "canceled", "duplicate"];
let tdPoll = null;

/* Linear's own little marks: the state circle, the priority bars, a person's initials. */
function stIcon(type, name) {
  const review = type === "started" && /review|qa/i.test(name || "");
  const c = { backlog: "var(--faint)", unstarted: "var(--muted)", triage: "#f2994a", started: review ? "var(--green)" : "#f2c94c", completed: "#5e6ad2", canceled: "var(--faint)", duplicate: "var(--faint)" }[type] || "var(--muted)";
  const ring = dash => `<circle cx="7" cy="7" r="5.6" fill="none" stroke="${c}" stroke-width="1.5"${dash ? ' stroke-dasharray="1.6 1.7"' : ""}/>`;
  const inner = { started: `${ring()}<circle cx="7" cy="7" r="2" fill="none" stroke="${c}" stroke-width="4" stroke-dasharray="${(review ? .75 : .5) * 12.57} 13" transform="rotate(-90 7 7)"/>`,
    completed: `<circle cx="7" cy="7" r="6.4" fill="${c}"/><path d="M4.3 7.3l1.8 1.8 3.6-3.9" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    canceled: `<circle cx="7" cy="7" r="6.4" fill="${c}"/><path d="M5 5l4 4M9 5l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>`,
    triage: `${ring()}<path d="M4.6 7h4.8M7.6 5.2 9.4 7 7.6 8.8" fill="none" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/>`,
    backlog: ring(true) }[type === "duplicate" ? "canceled" : type] || ring();
  return `<svg class="st-ico" viewBox="0 0 14 14" aria-hidden="true">${inner}</svg>`;
}
function prIcon(p) {
  if (p === 1) return `<svg class="pr-ico" viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="3" fill="#f2994a"/><path d="M7 3.8v4M7 10.2v.1" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  if (!p) return `<svg class="pr-ico" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7h2M6 7h2M10 7h2" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  const on = { 2: 3, 3: 2, 4: 1 }[p];
  return `<svg class="pr-ico" viewBox="0 0 14 14" aria-hidden="true">${[[1.5, 8, 4], [5.5, 5, 7], [9.5, 2, 10]].map(([x, y, h], k) => `<rect x="${x}" y="${y}" width="3" height="${h}" rx="1" fill="var(--text-2)"${k < on ? "" : ' opacity=".28"'}/>`).join("")}</svg>`;
}
function avatar(name, cls = "av") {
  if (!name) return `<span class="${cls} none" title="Unassigned"><svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.8" fill="none" stroke="var(--faint)" stroke-width="1.3" stroke-dasharray="1.6 1.6"/></svg></span>`;
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const ini = name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  return `<span class="${cls}" style="--av:${h}" title="${esc(name)}">${esc(ini)}</span>`;
}
const tdShort = ts => { const d = new Date(ts); if (isNaN(d)) return ""; const s = (Date.now() - d) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m` : s < 86400 ? `${Math.round(s / 3600)}h` : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }); };

/* A change sent to Linear shows at once; it stays shown until Linear's copy agrees (or two minutes pass). */
function tdIssue(t) {
  const i = t.ticket && t.ticket.issue;
  if (!i) return null;
  const out = Object.assign({}, i), P = state.tdPend || {};
  for (const kind of ["state", "priority", "estimate", "assignee", "labels"]) {
    const p = P[t.id + ":" + kind]; if (!p) continue;
    const field = { state: "status", priority: "priority", estimate: "estimate", assignee: "assignee", labels: "labels" }[kind];
    const settled = !t.ticket.writes.some(w => w.kind === kind) && !t.ticket.reading && Date.now() - p.at > 8000;
    const same = kind === "assignee" && p.v === "me" ? settled && !!i.assignee
      : JSON.stringify(kind === "labels" ? [...(i.labels || [])].sort() : i[field] ?? null) === JSON.stringify(kind === "labels" ? [...p.v].sort() : p.v);
    if (same || Date.now() - p.at > 120000 || t.ticket.error) { delete P[t.id + ":" + kind]; continue; }
    out[field] = p.v === "me" && kind === "assignee" ? "me" : p.v;
    if (kind === "state") out.status_type = (tdTeam(t).statuses.find(s => s.name === p.v) || {}).type || out.status_type;
    out.pending = Object.assign(out.pending || {}, { [kind]: true });
  }
  return out;
}
const tdTeam = t => ((state.todos.linear || {}).teams || {})[((t.linear || {}).key || "").split("-")[0]] || { statuses: [], labels: [] };
const tdLabelColor = (t, name) => ((tdTeam(t).labels || []).find(l => l.name === name) || {}).color || "var(--faint)";
const tdSaving = (t, kind) => !!(t.ticket && t.ticket.writes.some(w => w.kind === kind)) || !!((state.tdPend || {})[t.id + ":" + kind]);

PAGES.todos = async arg => {
  if (arg) { state.tdOpenNext = arg; history.replaceState(null, "", "#todos"); }
  const d = await api("todos");
  if (d.available === false) return unavailable(d);
  state.todos = d; state.tdPend = state.tdPend || {};
  const tab = TD_TABS.find(x => x[0] === state.tdTab) || TD_TABS[0], repo = state.tdRepo || "";
  const mine = d.todos.filter(t => !repo || t.repo === repo);
  const count = sts => mine.filter(t => sts.includes(t.status)).length;
  const tabs = `<div class="tabs td-tabs" role="tablist">${TD_TABS.map(([k, label, sts]) => `<button class="tab${k === tab[0] ? " on" : ""}" role="tab" aria-selected="${k === tab[0]}" data-td-tab="${k}">${label}<span class="n">${count(sts)}</span></button>`).join("")}</div>`;
  const filter = `<button class="btn small td-filter${repo ? " on" : ""}" data-td-repo>${icon("folder")}${repo ? esc(repoName(repo)) : "All projects"}${icon("chev")}</button>`;
  const inTab = tab[2].flatMap(st => mine.filter(t => t.status === st));
  const pages = Math.max(1, Math.ceil(inTab.length / PAGE_SIZE));
  state.tdPage = Math.min(state.tdPage || 0, pages - 1);
  const pageRows = inTab.slice(state.tdPage * PAGE_SIZE, state.tdPage * PAGE_SIZE + PAGE_SIZE);
  const groups = tab[2].map(st => [st, pageRows.filter(t => t.status === st)]).filter(([, xs]) => xs.length);
  const body = (groups.length ? groups.map(([st, xs]) => `<div class="tdg"><span class="tdg-ico">${stIcon(TD_TYPE[st])}</span>${TD_SAY[st]}<span class="tdg-n">${count([st])}</span></div>${xs.map(tdRow).join("")}`).join("")
    : `<div class="td-empty">${tab[0] === "active" ? "Nothing to do. Add one above; it's tagged with the project you're in." : `No ${tab[1].toLowerCase()} todos${repo ? " in this project" : ""}.`}</div>`) + pagerHtml("todos", state.tdPage, pages, inTab.length);
  return `${head("Todos", "Things to do, across all your projects. Click one to see everything about it; make it a Linear ticket when it needs one.")}
    <form class="td-add" data-td-add><span class="td-add-ico">${icon("plus")}</span><input type="text" id="td-new" placeholder="Add a todo and press Enter" maxlength="300" autocomplete="off"><button class="btn primary">Add</button></form>
    <div class="td-bar">${tabs}<span class="grow"></span>${filter}</div>
    <div class="box tdl">${body}</div>`;
};
function tdRow(t) {
  const i = tdIssue(t), lin = t.linear && t.linear.key, k = t.ticket;
  const stType = i ? i.status_type : TD_TYPE[t.status], stName = i ? i.status : TD_SAY[t.status];
  const labels = i ? (i.labels || []) : [], n = k ? (k.comments || []).length : 0;
  const busy = k && (k.writes.length || (i && i.pending)) ? `<span class="tdr-busy" title="Saving to Linear"><span class="spin"></span></span>` : "";
  const status = t.linear_job ? `<span class="tg" data-td-creating><span class="spin"></span>Creating Linear ticket…</span>`
    : t.linear_error ? `<span class="tdr-err" title="${esc(t.linear_error)}">Linear ticket not created</span>` : "";
  return `<div class="tdr st-${t.status}${state.tdSel === t.id ? " sel" : ""}" data-td="${esc(t.id)}" tabindex="0" role="button" aria-label="${esc(t.text)}">
    <button class="tdr-st" data-td-st title="Status: ${esc(stName || "")}" aria-label="Status: ${esc(stName || "")}">${stIcon(stType, stName)}</button>
    <span class="tdr-t">${esc(t.text)}</span>${t.notes && !lin ? `<span class="tdr-note" title="Has notes">${icon("docs")}</span>` : ""}
    <span class="tdr-m">${status}${busy}
      ${labels.slice(0, 2).map(l => `<span class="lbl"><i style="background:${esc(tdLabelColor(t, l))}"></i>${esc(l)}</span>`).join("")}${labels.length > 2 ? `<span class="lbl more" title="${esc(labels.slice(2).join(", "))}">+${labels.length - 2}</span>` : ""}
      ${n ? `<span class="tdr-c" title="${n} comment${n === 1 ? "" : "s"}">${icon("review")}${n}</span>` : ""}
      ${i && i.estimate != null ? `<span class="tdr-est" title="Estimate">${esc(String(i.estimate))}</span>` : ""}
      ${i && i.priority ? `<span class="tdr-p" title="Priority: ${esc(PRIO[i.priority][1])}">${prIcon(i.priority)}</span>` : ""}
      ${lin ? `<span class="tdr-key">${esc(t.linear.key)}</span>` : ""}
      ${t.repo ? `<span class="tdr-repo">${esc(repoName(t.repo))}</span>` : ""}
      ${i ? avatar(i.assignee === "me" ? "me" : i.assignee) : ""}
      <span class="tdr-when" title="${esc(new Date(t.status_at || t.created).toLocaleString())}">${tdShort(t.status_at || t.created)}</span></span></div>`;
}

function wireTodos(root) {
  const d = state.todos;
  clearTimeout(tdPoll);
  if (!d || !d.todos) return;
  const byId = Object.fromEntries(d.todos.map(t => [t.id, t]));
  const form = $("[data-td-add]", root);
  if (form) form.onsubmit = async e => { e.preventDefault(); const i = $("#td-new", root); if (!i.value.trim()) return; const r = await tdAct("todo_add", { text: i.value, repo: state.repo }); if (r.ok) { i.value = ""; if (!["active", "all"].includes(state.tdTab || "active")) state.tdTab = "active"; await tdReload(); const n = $("#td-new"); if (n) n.focus(); } };
  $$("[data-td-tab]", root).forEach(b => b.onclick = () => { state.tdTab = b.dataset.tdTab; state.tdPage = 0; tdReload(); });
  $$(".pager [data-page]", root).forEach(b => b.onclick = () => {
    state.tdPage = b.dataset.go === "next" ? (state.tdPage || 0) + 1 : Math.max(0, (state.tdPage || 0) - 1); tdReload();
  });
  const rf = $("[data-td-repo]", root);
  if (rf) rf.onclick = () => {
    const repos = [...new Set(d.todos.map(t => t.repo).filter(Boolean))];
    tdPick(rf, { items: [{ v: "", label: "All projects", on: !state.tdRepo }].concat(repos.map(r => ({ v: r, label: repoName(r), html: icon("folder"), on: state.tdRepo === r }))), search: repos.length > 6, onPick: v => { state.tdRepo = v; tdReload(); } });
  };
  $$(".tdr", root).forEach(el => {
    const t = byId[el.dataset.td];
    el.onclick = e => { if (!e.target.closest("button, a")) tdOpen(t.id); };
    el.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); tdOpen(t.id); } };
    $("[data-td-st]", el).onclick = e => { e.stopPropagation(); tdStatusPick(t, e.currentTarget); };
  });
  if (state.tdOpenNext) { const id = state.tdOpenNext; state.tdOpenNext = null; if (byId[id]) tdOpen(id); }
  if (tdSheetOpen()) { const t = byId[state.tdSel]; if (!t) closeDrawer(); else if (!$("#drawer-body").contains(document.activeElement) || !document.activeElement.matches("textarea, input")) { if (!$(".tdp")) tdPaintSheet(t); } }
  const working = $("[data-td-creating]", root) || d.todos.some(t => t.ticket && (t.ticket.reading || t.ticket.writes.length)) || Object.keys(state.tdPend || {}).length;
  if (working) tdPoll = setTimeout(function again() {
    if ((location.hash.slice(1) || "").split("/")[0] !== "todos") return;
    if ($(".tdp") || document.activeElement.closest(".td-add") || (tdSheetOpen() && document.activeElement.matches("#drawer-body textarea, #drawer-body input"))) { tdPoll = setTimeout(again, 3000); return; }  // you're typing or picking
    tdReload();
  }, 4000);
}
const tdReload = () => route({ soft: true });
async function tdAct(what, body) {
  const r = await save(what, body);
  if (!r.ok) alert(String(r.why || "That didn't work.").replace(/`/g, ""));
  return r;
}
async function tdSet(t, kind, value, parent) {
  const r = await tdAct("todo_linear_set", { id: t.id, kind, value, parent });
  if (r.ok && kind !== "comment") { state.tdPend[t.id + ":" + kind] = { v: value, at: Date.now() }; if (kind === "state") toastText(`Status → ${value}`); }
  await tdReload();
  return r;
}

/* The status picker, from the row or the sheet: a ticket's team's own states, else the todo's four. */
function tdStatusPick(t, anchor) {
  const team = tdTeam(t), i = tdIssue(t);
  if (t.linear && t.linear.key && i && team.statuses.length) {
    const items = ST_ORDER.flatMap(ty => team.statuses.filter(s => s.type === ty)).map(s => ({ v: s.name, label: s.name, html: stIcon(s.type, s.name), on: s.name === i.status }));
    return tdPick(anchor, { items, search: true, placeholder: "Change status…", onPick: v => v !== i.status && tdSet(t, "state", v) });
  }
  tdPick(anchor, { items: ["todo", "in_progress", "done", "cancelled"].map(k => ({ v: k, label: TD_SAY[k], html: stIcon(TD_TYPE[k]), on: k === t.status })),
    onPick: async v => { if (v === t.status) return; const r = await tdAct("todo_update", { id: t.id, status: v }); if (r.ok) toastText(`Moved to ${TD_SAY[v]}`); tdReload(); } });
}

/* A small menu under a button: type to find, ↑↓ and Enter to pick, Escape to close. With multi, ticks are kept
   until Done or a click outside, then handed over at once (one change, not one per tick). */
function tdPick(anchor, o) {
  if (anchor.dataset.tdpShut) return;  // this click closed its own menu
  const old = $(".tdp"); if (old) old.dispatchEvent(new Event("tdp-close"));
  const m = document.createElement("div");
  m.className = "tdp"; m.setAttribute("role", "dialog");
  m.innerHTML = `${o.search ? `<input class="tdp-q" type="text" placeholder="${esc(o.placeholder || "Find…")}" autocomplete="off" aria-label="Find">` : ""}<div class="tdp-list" role="listbox"${o.multi ? ' aria-multiselectable="true"' : ""}></div>${o.multi ? '<div class="tdp-foot"><span class="tdp-count"></span><button class="btn small primary" data-tdp-done>Done</button></div>' : ""}`;
  document.body.append(m);
  const on = new Set(o.items.filter(x => x.on).map(x => x.v)), start = [...on].sort().join("\n");
  const list = $(".tdp-list", m), q = $(".tdp-q", m);
  let shown = [], cur = 0;
  const paint = () => {
    const f = q ? q.value.trim().toLowerCase() : "";
    shown = o.items.filter(x => !f || x.label.toLowerCase().includes(f));
    let g = null;
    list.innerHTML = shown.map((x, k) => { const head = x.group !== undefined && x.group !== g ? `<div class="tdp-g">${esc(x.group || "Labels")}${x.single ? " · one of" : ""}</div>` : ""; g = x.group;
      return `${head}<button type="button" class="tdp-i${k === cur ? " cur" : ""}${on.has(x.v) ? " on" : ""}" role="option" aria-selected="${on.has(x.v)}" data-k="${k}">${o.multi ? `<span class="tdp-box">${on.has(x.v) ? "✓" : ""}</span>` : ""}${x.html ? `<span class="tdp-ic">${x.html}</span>` : ""}<span class="tdp-l">${esc(x.label)}</span>${!o.multi && on.has(x.v) ? '<span class="tdp-ck">✓</span>' : ""}${x.hint ? `<span class="tdp-h">${esc(x.hint)}</span>` : ""}</button>`; }).join("") || '<div class="tdp-none">No matches</div>';
    const c = $(".tdp-count", m); if (c) c.textContent = on.size ? `${on.size} selected` : "None selected";
    const el = $(".tdp-i.cur", list); if (el) el.scrollIntoView({ block: "nearest" });
  };
  const place = () => {
    const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    m.style.top = (r.bottom + 4 + h > innerHeight - 8 && r.top - 4 - h > 8 ? r.top - 4 - h : r.bottom + 4) + "px";
  };
  const close = apply => {
    m.remove(); document.removeEventListener("mousedown", outside, true); removeEventListener("resize", gone); anchor.focus({ preventScroll: true });
    if (apply && o.multi && [...on].sort().join("\n") !== start) o.onDone([...on]);
  };
  const choose = x => {
    if (!x) return;
    if (!o.multi) { close(false); o.onPick(x.v); return; }
    if (on.has(x.v)) on.delete(x.v);
    else { if (x.single) o.items.filter(y => y.group === x.group && y !== x).forEach(y => on.delete(y.v)); on.add(x.v); }
    paint();
  };
  const outside = e => { if (m.contains(e.target)) return; if (anchor.contains(e.target)) { anchor.dataset.tdpShut = "1"; setTimeout(() => delete anchor.dataset.tdpShut, 400); } close(true); };
  const gone = () => close(false);
  list.onclick = e => { const b = e.target.closest(".tdp-i"); if (b) { cur = +b.dataset.k; choose(shown[cur]); } };
  list.onmousemove = e => { const b = e.target.closest(".tdp-i"); if (b && +b.dataset.k !== cur) { $$(".tdp-i.cur", list).forEach(x => x.classList.remove("cur")); cur = +b.dataset.k; b.classList.add("cur"); } };
  m.onkeydown = e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(o.multi); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); cur = (cur + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(1, shown.length); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); if (e.target.matches("[data-tdp-done]")) close(true); else choose(shown[cur]); }
  };
  if (q) q.oninput = () => { cur = 0; paint(); };
  const done = $("[data-tdp-done]", m); if (done) done.onclick = () => close(true);
  m.addEventListener("tdp-close", () => close(true));
  cur = Math.max(0, o.items.findIndex(x => on.has(x.v)));
  paint(); place();
  setTimeout(() => { document.addEventListener("mousedown", outside, true); addEventListener("resize", gone); }, 0);
  (q || $(".tdp-i", list) || m).focus();
}

/* The sheet: the todo on the left (title, notes, Linear's description and comments), its properties on the right. */
const tdSheetOpen = () => !$("#drawer").hidden && !!$("#drawer-body [data-tds]");
function tdOpen(id) {
  const t = (state.todos.todos || []).find(x => x.id === id); if (!t) return;
  state.tdSel = id;
  $$(".tdr.sel").forEach(x => x.classList.remove("sel")); const row = $(`.tdr[data-td="${CSS.escape(id)}"]`); if (row) row.classList.add("sel");
  openDrawer(t.linear && t.linear.key ? t.linear.key : "Todo", "");
  $("#drawer").classList.add("td-x");
  tdPaintSheet(t);
  if (t.ticket && !((state.todos.linear || {}).users || []).length) api("linear_options").catch(() => null);  // the people list, for Assignee
}
function tdPaintSheet(t) {
  const body = $("#drawer-body"), y = body.scrollTop;
  body.innerHTML = tdSheet(t);
  body.scrollTop = y;
  mountTables(body);
  tdWireSheet(t);
}
function tdSheet(t) {
  const k = t.ticket, i = tdIssue(t), lin = t.linear && t.linear.key, draft = (state.tdDraft = state.tdDraft || {})[t.id] || {};
  const spin = kind => tdSaving(t, kind) ? '<span class="spin" title="Saving to Linear"></span>' : "";
  const prop = (label, html, kind) => `<div class="tdp-row"><span class="tdp-k">${label}</span>${kind ? `<button class="tdp-v" data-p="${kind}">${html}${spin(kind)}</button>` : `<span class="tdp-ro">${html}</span>`}</div>`;
  const stType = i ? i.status_type : TD_TYPE[t.status], stName = i ? i.status : TD_SAY[t.status];
  const users = (state.todos.linear || {}).users || [];
  const people = c => `${avatar(c.author, "av sm")}<b>${esc(c.author)}</b><span class="muted small" title="${esc(new Date(c.created).toLocaleString())}">${ago(c.created)}${c.edited ? " · edited" : ""}${c.resolved ? " · resolved" : ""}</span>`;
  const byParent = {}; ((k && k.comments) || []).forEach(c => (byParent[c.parent || ""] = byParent[c.parent || ""] || []).push(c));
  const cmt = c => `<div class="tdc${c.resolved ? " resolved" : ""}"><div class="tdc-h">${people(c)}</div>${c.quote ? `<blockquote class="tk-q">${esc(c.quote)}</blockquote>` : ""}<div class="md">${md(c.body)}</div>
    ${(byParent[c.id] || []).map(r => `<div class="tdc reply"><div class="tdc-h">${people(r)}</div><div class="md">${md(r.body)}</div></div>`).join("")}
    <div class="tdc-reply" data-tk-reply="${esc(c.id)}"><button class="linkish" data-tk-reply-open>Reply</button></div></div>`;
  const rel = (i && i.relations) || {}, ws = ((i && i.url) || (t.linear && t.linear.url) || "").split("/")[3] || "";
  const relHtml = [["Blocked by", rel.blockedBy], ["Blocks", rel.blocks], ["Related", rel.relatedTo]].filter(([, xs]) => xs && xs.length)
    .map(([l, xs]) => prop(l, xs.map(x => `<a class="tdr-key" href="https://linear.app/${esc(ws)}/issue/${esc(x)}" target="_blank" rel="noopener noreferrer">${esc(x)}</a>`).join(" "))).join("");
  const sameText = i && (i.description || "").trim() === (t.notes || "").trim();
  const main = `<div class="tds-main">
    <textarea class="tds-title" data-tds-title rows="1" maxlength="300" aria-label="Title">${esc(t.text)}</textarea>
    ${i && i.title && i.title !== t.text ? `<p class="muted small tds-sub">Title in Linear: ${esc(i.title)}</p>` : ""}
    ${k && k.error ? `<div class="callout bad small">${fmtWhy(k.error)}</div>` : ""}
    ${i && i.description ? `<div class="tds-sec"><h4>Description <span>from Linear</span></h4><div class="md tds-desc">${md(i.description)}</div></div>` : ""}
    ${sameText && t.notes ? "" : `<div class="tds-sec"><h4>Notes${lin ? " <span>only here, not in Linear</span>" : ""}</h4><textarea class="tds-notes" data-tds-notes rows="3" placeholder="Add notes…">${esc(t.notes || "")}</textarea></div>`}
    ${lin ? `<div class="tds-sec"><h4>Comments <span>${(k && k.comments || []).length || ""}</span></h4>
      ${i ? `${(byParent[""] || []).map(cmt).join("") || '<p class="muted small">No comments yet.</p>'}
      <div class="tdc-new"><textarea rows="2" data-tk-new placeholder="Leave a comment… (Markdown, @name to mention)">${esc(draft.comment || "")}</textarea><div class="row"><span class="muted small">⌘↵ to send</span><button class="btn small primary" data-tk-send>Comment</button></div></div>`
      : `<p class="muted small">${k && k.reading ? '<span class="spin"></span> Reading the ticket from Linear…' : "Not read from Linear yet."}</p>`}</div>`
    : t.linear_job ? `<div class="tds-cta"><span class="spin"></span> Creating the Linear ticket…</div>`
    : `<div class="tds-cta"><div><b>Make it a Linear ticket</b><p class="muted small">You check the title and description and pick the team, project and assignee first.${t.linear_error ? ` Last try: ${fmtWhy(t.linear_error)}` : ""}</p></div><button class="btn primary" data-td-linear>${t.linear_error ? "Try again" : "Create Linear ticket"}</button></div>`}
  </div>`;
  const labels = i ? (i.labels || []) : [];
  const side = `<aside class="tds-side">
    <div class="tds-props">
    ${prop("Status", `${stIcon(stType, stName)}<span>${esc(stName || "")}</span>`, "state")}
    ${i ? `${prop("Priority", `${prIcon(i.priority || 0)}<span>${esc(PRIO[i.priority || 0][1])}</span>`, "priority")}
      ${prop("Assignee", `${avatar(i.assignee)}<span>${i.assignee ? esc(i.assignee === "me" ? "Me" : i.assignee) : "Unassigned"}</span>`, "assignee")}
      ${prop("Estimate", i.estimate != null ? `<span class="tdp-est">${esc(String(i.estimate))}</span><span>${i.estimate === 1 ? "point" : "points"}</span>` : '<span class="muted">No estimate</span>', "estimate")}
      <div class="tdp-row top"><span class="tdp-k">Labels</span><div class="tdp-labels" >${labels.map(l => `<span class="lbl"><i style="background:${esc(tdLabelColor(t, l))}"></i>${esc(l)}</span>`).join("")}<button class="tdp-add" data-p="labels" title="Change labels">${labels.length ? "Edit" : "+ Add label"}</button>${spin("labels")}</div></div>
      ${prop("Project", i.project ? `${icon("box")}<span>${esc(i.project)}</span>` : '<span class="muted">None</span>')}
      ${i.milestone ? prop("Milestone", esc(i.milestone)) : ""}
      ${i.due ? prop("Due", esc(i.due)) : ""}
      ${i.cycle ? prop("Cycle", "In the current cycle") : ""}
      ${relHtml}` : ""}
    ${prop("Repo", t.repo ? `${icon("folder")}<span>${esc(repoName(t.repo))}</span>` : '<span class="muted">None</span>')}
    </div>
    ${i && i.branch ? `<div class="tds-branch"><span class="tdp-k">Branch</span><code id="tk-br-${esc(t.id)}" title="${esc(i.branch)}">${esc(i.branch)}</code><span class="row"><button class="btn small" data-copy="tk-br-${esc(t.id)}">Copy name</button><code class="sr" id="tk-co-${esc(t.id)}">git checkout -b ${esc(i.branch)}</code><button class="btn small" data-copy="tk-co-${esc(t.id)}" title="git checkout -b ${esc(i.branch)}">Copy checkout</button></span></div>` : ""}
    <div class="tds-foot">
      ${lin ? `<a class="btn small" href="${esc((i && i.url) || t.linear.url)}" target="_blank" rel="noopener noreferrer">Open in Linear ↗</a><button class="btn small" data-tk-refresh${k && k.reading ? " disabled" : ""}>${k && k.reading ? '<span class="spin"></span> Reading…' : "Refresh"}</button>` : ""}
      <p class="muted small">${lin && k && k.synced_at ? `From Linear ${ago(new Date(k.synced_at * 1000).toISOString())}. ` : ""}${i && i.creator ? `Created by ${esc(i.creator)} ${ago(i.created)}` : `Added ${ago(t.created)}`}${i ? `, updated ${ago(i.updated)}` : ""}.</p>
      <button class="linkish bad" data-td-del>Delete todo</button>
    </div>
  </aside>`;
  return `<div class="tds" data-tds="${esc(t.id)}">${main}${side}</div>`;
}
function tdWireSheet(t) {
  const p = $("#drawer-body"), i = tdIssue(t), team = tdTeam(t);
  const grow = ta => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };
  const title = $("[data-tds-title]", p);
  grow(title); title.oninput = () => grow(title);
  title.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); title.blur(); } if (e.key === "Escape") { e.stopPropagation(); title.value = t.text; title.blur(); } };
  title.onblur = async () => { const v = title.value.replace(/\s+/g, " ").trim(); if (!v) { title.value = t.text; return; } if (v === t.text) return; const r = await tdAct("todo_update", { id: t.id, text: v }); if (r.ok) { t.text = v; toastText("Saved"); tdReload(); } else title.value = t.text; };
  const notes = $("[data-tds-notes]", p);
  if (notes) { grow(notes); notes.oninput = () => grow(notes); notes.onblur = async () => { if (notes.value === (t.notes || "")) return; const r = await tdAct("todo_update", { id: t.id, notes: notes.value }); if (r.ok) { t.notes = notes.value; toastText("Notes saved"); } }; }
  const btn = kind => $(`[data-p="${kind}"]`, p);
  btn("state").onclick = e => tdStatusPick(t, e.currentTarget);
  if (i) {
    btn("priority").onclick = e => tdPick(e.currentTarget, { items: PRIO.map(([v, l]) => ({ v, label: l, html: prIcon(v), on: v === (i.priority || 0) })), onPick: v => v !== (i.priority || 0) && tdSet(t, "priority", v) });
    btn("estimate").onclick = e => tdPick(e.currentTarget, { items: [{ v: null, label: "No estimate", on: i.estimate == null }].concat((ESTIMATES.includes(i.estimate) || i.estimate == null ? ESTIMATES : ESTIMATES.concat([i.estimate]).sort((a, b) => a - b)).map(v => ({ v, label: `${v} point${v === 1 ? "" : "s"}`, html: `<span class="tdp-est">${v}</span>`, on: v === i.estimate }))), onPick: v => v !== i.estimate && tdSet(t, "estimate", v) });
    btn("assignee").onclick = e => {
      const users = (state.todos.linear || {}).users || [];
      const items = [{ v: null, label: "Unassigned", html: avatar(""), on: !i.assignee }, { v: "me", label: "Assign to me", html: avatar("Me"), on: i.assignee === "me" }]
        .concat((i.assignee && i.assignee !== "me" && !users.includes(i.assignee) ? [i.assignee] : []).concat(users).map(u => ({ v: u, label: u, html: avatar(u), on: u === i.assignee })));
      tdPick(e.currentTarget, { items, search: true, placeholder: users.length ? "Assign to…" : "Assign to… (people still loading)", onPick: v => v !== i.assignee && tdSet(t, "assignee", v) });
    };
    btn("labels").onclick = e => {
      if (!team.labels.length) { toastText("Reading the team's labels…"); tdAct("todo_linear_refresh", { id: t.id, team: 1 }).then(tdReload); return; }
      const have = new Set(i.labels || []), groups = [...new Set(team.labels.map(l => l.group || ""))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
      const items = groups.flatMap(g => team.labels.filter(l => (l.group || "") === g).sort((a, b) => a.name.localeCompare(b.name))
        .map(l => ({ v: l.name, label: l.name, group: g, single: l.single, html: `<i class="lbl-dot" style="background:${esc(l.color || "#888")}"></i>`, on: have.has(l.name) })));
      tdPick(e.currentTarget, { items, multi: true, search: true, placeholder: "Find a label…", onDone: v => tdSet(t, "labels", v) });
    };
  }
  const ln = $("[data-td-linear]", p); if (ln) ln.onclick = () => { const lin = state.todos.linear; closeDrawer(); todoToLinear(t, lin); };
  const ref = $("[data-tk-refresh]", p); if (ref) ref.onclick = async () => { ref.disabled = true; await tdAct("todo_linear_refresh", { id: t.id, team: 1 }); tdReload(); };
  $("[data-td-del]", p).onclick = async () => { if (!confirm(`Delete this todo?\n\n${t.text}${t.linear && t.linear.key ? `\n\n(${t.linear.key} stays in Linear.)` : ""}`)) return; const r = await tdAct("todo_delete", { id: t.id }); if (r.ok) { closeDrawer(); tdReload(); } };
  const box = $("[data-tk-new]", p), send = $("[data-tk-send]", p);
  if (box) {
    grow(box);
    box.oninput = () => { grow(box); (state.tdDraft[t.id] = state.tdDraft[t.id] || {}).comment = box.value; };
    box.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send.click(); } };
    send.onclick = async () => { if (!box.value.trim()) return box.focus(); send.disabled = true; send.textContent = "Sending…"; const r = await tdSet(t, "comment", box.value); if (r.ok) { state.tdDraft[t.id].comment = ""; toastText("Comment sent to Linear"); } else { send.disabled = false; send.textContent = "Comment"; } };
  }
  $$("[data-tk-reply]", p).forEach(w => { $("[data-tk-reply-open]", w).onclick = () => {
    w.innerHTML = `<textarea rows="2" placeholder="Reply…"></textarea><div class="row"><span class="muted small">⌘↵ to send</span><button class="btn small">Cancel</button><button class="btn small primary">Reply</button></div>`;
    const ta = $("textarea", w), [no, go] = $$("button", w); ta.focus();
    ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go.click(); if (e.key === "Escape") { e.stopPropagation(); no.click(); } };
    no.onclick = () => tdPaintSheet(t);
    go.onclick = async () => { if (!ta.value.trim()) return ta.focus(); go.disabled = true; go.textContent = "Sending…"; const r = await tdSet(t, "comment", ta.value, w.dataset.tkReply); if (r.ok) toastText("Reply sent to Linear"); else { go.disabled = false; go.textContent = "Reply"; } };
  }; });
}

const IN_ICON = { claude: "sessions", conflicts: "conflicts", review: "review", mine: "branch", runs: "runs", todos: "todos", failed: "issues", waiting: "chev" };
const IN_TONE = { bad: "Needs a fix", warn: "Your move", ok: "Ready", on: "In progress" };
let inPoll = null;
PAGES.inbox = async () => {
  const [d, ib] = await Promise.all([api("desktop_overview"), api("inbox").catch(() => ({ items: [], count: 0 }))]);
  state.inbox = d;
  state.inboxItems = (ib.items || []).filter(x => x.section !== "waiting" && (x.tone === "bad" || x.tone === "warn"));
  const repos = d.repos || [], t = d.totals || {};
  if (!repos.length) {
    return `${head("Overview", "Every repo and branch LFG knows, with what needs you first.")}
      <div class="box">${empty("No projects yet", "Run <code>lfg enable</code> in a repo, or turn LFG on in <a href=\"#settings/claudecode\">Settings → Claude Code</a>.")}</div>`;
  }
  const tile = (k, v, s) => `<div class="stat"><div class="k">${k}</div><div class="v">${v || 0}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
  const need = state.inboxItems;
  const needs = need.length ? `<div class="box ov-needs">${need.slice(0, 6).map((x, i) => `<button class="ov-need" data-ov-need="${i}">
      <span class="in-dot ${x.tone}"></span><span class="grow"><b>${esc(x.title)}</b><span>${esc(x.why)}</span></span>
      ${x.repo_name ? `<span class="muted small">${esc(x.repo_name)}</span>` : ""}${icon("chev")}</button>`).join("")}
      ${need.length > 6 ? `<p class="muted small ov-more">and ${need.length - 6} more</p>` : ""}</div>` : "";
  const what = b => {
    const c = b.counts || {}, bits = [];
    if (c.sessions) bits.push(plural(c.sessions, "session"));
    if (c.prs) bits.push(plural(c.prs, "PR"));
    if (c.runs) bits.push(plural(c.runs, "run"));
    if (c.worktrees) bits.push(plural(c.worktrees, "worktree"));
    return bits.join(" · ") || "Nothing yet";
  };
  const card = (r, b, i) => `<button class="ov-branch tone-${b.tone || "quiet"}" data-ov-repo="${esc(r.id)}" data-ov-i="${i}" title="Open ${esc(b.branch || "this work")}">
      <span class="ov-branch-name">${icon("branch")}<b>${esc(b.branch || "No branch recorded")}</b>${b.branch === r.branch ? '<span class="ov-here">checked out</span>' : ""}</span>
      <span class="ov-branch-meta"><span class="st"><span class="dot ${b.tone}"></span>${esc(b.status)}</span><span>${esc(what(b))}</span>${(b.issue_keys || []).slice(0, 2).map(k => `<span class="work-key">${esc(k)}</span>`).join("")}</span>
    </button>`;
  return `${head("Overview", "Every repo and branch LFG knows, with what needs you first.")}
    <div class="cols u-tiles">
      ${tile("Needs you", need.length, need.length ? "below" : "all clear")}
      ${tile("Repos", t.repos)}
      ${tile("Branches", t.branches, t.worktrees ? plural(t.worktrees, "worktree") : "")}
      ${tile("Pull requests", t.prs, t.failing ? `${t.failing} failing` : "")}
    </div>
    ${needs}
    ${repos.map(r => `<section class="section ov-repo">
      <div class="ov-repo-h"><button class="ov-repo-name" data-ov-repo-open="${esc(r.id)}" title="Switch to ${esc(r.name)}">${icon("folder")}${esc(r.name)}</button>
        <span class="muted small">${r.branch ? `on ${esc(r.branch)}` : ""}</span><span class="grow"></span>
        ${window.__LFG_DESKTOP__ ? `<button class="linkish" data-ov-new="${esc(r.id)}" title="Open ${esc(r.name)} in its own tab (⌘T)">Open in new tab</button>` : ""}</div>
      <div class="ov-grid">${r.branches.map((b, i) => card(r, b, i)).join("")}</div>
    </section>`).join("")}`;
};
function wireInbox(root) {
  const d = state.inbox;
  if (!d) return;
  const goRepo = async (rid, href, branch) => {
    const tabRepo = (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo;
    if (tabRepo && rid && rid !== tabRepo && await goOtherRepoTab(rid, href, branch)) return;  // that repo's own tab
    if (rid && rid !== state.repo && state.repos.some(r => r.id === rid)) {
      state.repo = rid; rememberRepo(rid);
      const sel = $("#repo"); if (sel) sel.value = rid;
      state.navSess = []; await loadBranches(); loadNavSessions();
    }
    if (branch !== undefined) {
      const sel = $("#branch");
      if (sel && [...sel.options].some(o => o.value === branch)) { state.branch = branch; localStorage.setItem(branchPref(), branch); sel.value = branch; }
    }
    if (href) { if (location.hash === href) route(); else location.hash = href; }
  };
  $$("[data-ov-need]", root).forEach(b => b.onclick = () => inboxGo(state.inboxItems[+b.dataset.ovNeed]));
  $$("[data-ov-repo-open]", root).forEach(b => b.onclick = () => goRepo(b.dataset.ovRepoOpen, "#sessions"));
  $$("[data-ov-new]", root).forEach(b => b.onclick = () => window.openWorkspaceDialog && window.openWorkspaceDialog(b.dataset.ovNew, ""));
  $$("[data-ov-i]", root).forEach(b => b.onclick = () => {
    const repo = (d.repos || []).find(r => r.id === b.dataset.ovRepo);
    const it = repo && repo.branches[+b.dataset.ovI];
    if (!it) return;
    // The most useful place for this branch: a session waiting on you, else its latest session, its PR, its run.
    const waiting = (it.sessions || []).find(x => x.state === "needs-you");
    const pick = waiting || (it.sessions || [])[0] || (it.prs || [])[0] || (it.runs || [])[0];
    goRepo(repo.id, pick ? pick.href : "#runs", it.branch);
  });
}
async function inboxGo(x) {
  if (!x.href) { if (x.url) window.open(x.url, "_blank", "noopener,noreferrer"); return; }
  if (await goOtherRepoTab(x.repo, x.href, x.branch)) return;
  if (x.repo && x.repo !== state.repo && state.repos.some(r => r.id === x.repo)) {
    state.repo = x.repo; rememberRepo(x.repo);
    const sel = $("#repo"); if (sel) sel.value = x.repo;
    state.navSess = []; await loadBranches(); loadNavSessions();
  }
  if (location.hash !== x.href) location.hash = x.href; else route();
}
function paintInboxCount(n) {
  state.inCount = n;
  const b = $("#nav-inbox-n"); if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n || ""); }
}
async function pollInbox() {
  try { const d = await api("inbox", { count: "1" }); if (d && typeof d.count === "number") paintInboxCount(d.count); } catch (e) { /* the next try */ }
}

/* Resolve conflicts: every checkout of this project stopped on conflicts (a merge, rebase, cherry-pick or revert),
   and your pull requests GitHub can't merge. One file at a time, only the conflicting parts, both sides next to each
   other, each with a plain summary from the AI and what keeping one side, the other or both would do. Saving writes
   the file; you stage and commit (the page gives the command). */
let cfPoll = null;
PAGES.conflicts = async arg => {
  if (arg) return conflictPage(arg);
  const d = await api("conflicts");
  if (d.available === false) return unavailable(d);
  state.cfList = d;
  const kind = k => ({ merge: "Merge", rebase: "Rebase", "cherry-pick": "Cherry-pick", revert: "Revert" })[k] || "Conflicts";
  const co = c => `<a class="cf-co" href="#conflicts/${esc(c.id)}"><span class="cf-ic">${icon("branch")}</span><span class="grow"><b>${esc(c.left.name)} <span class="muted">←</span> ${esc(c.right.name)}</b>
      <span class="muted small">${kind(c.kind)} · ${c.saved}/${c.files} ${c.files === 1 ? "file" : "files"} resolved · <span title="${esc(c.path)}">${esc(c.path.split("/").slice(-2).join("/"))}</span></span></span><span class="btn small primary">Resolve</span></a>`;
  const pick = state.cfPair = state.cfPair && d.branches.some(b => b.name === state.cfPair.base) ? state.cfPair
    : { base: d.default || (d.branches[0] || {}).name || "", other: d.current && d.current !== d.default ? d.current : ((d.branches.find(b => b.name !== d.default) || {}).name || "") };
  const checker = `<div class="box cf-pick"><div class="cf-pick-h"><b>Check two branches</b><span class="muted small">See whether merging one into the other would conflict, and what each conflicting part does, before you merge. Nothing is checked out or changed.</span></div>
    <div class="cf-pick-row"><span class="cf-pick-l">Merge</span><button class="btn cf-br" data-cf-br="other">${icon("branch")}<span>${esc(pick.other || "Pick a branch")}</span>${icon("chev")}</button>
      <span class="cf-pick-l">into</span><button class="btn cf-br" data-cf-br="base">${icon("branch")}<span>${esc(pick.base || "Pick a branch")}</span>${icon("chev")}</button>
      <button class="btn primary" data-cf-check${pick.base && pick.other && pick.base !== pick.other ? "" : " disabled"}>Check for conflicts</button></div>
    <div class="cf-pick-out" id="cf-pick-out"></div></div>`;
  const done = state.cfDone; state.cfDone = null;
  const doneBox = done ? `<div class="callout ${done.applied ? "ok" : "warn"} cf-done"><b>${esc(done.other)} merged into ${esc(done.base)}</b> as <code>${esc(done.sha)}</code>${done.applied ? `, and ${esc(done.base)} now points at it${done.where ? ` (its checkout was fast-forwarded)` : ""}.` : "."} Not pushed.${done.why ? `<div class="small">${esc(done.why)}</div>` : ""}</div>` : "";
  return `${doneBox}${head("Resolve conflicts", "Check two branches for conflicts before you merge, or resolve a merge, rebase or cherry-pick that stopped on them. Each conflicting part side by side, with what each side does and what each choice means.")}
    ${checker}
    ${d.checkouts.length ? section("Waiting for you", `<div class="box cf-list">${d.checkouts.map(co).join("")}</div>`) : ""}
    ${d.checkouts.length ? "" : `<p class="muted small cf-none">Nothing in this project is stopped on a conflict right now.</p>`}
    ${cfStackBanner()}
    <div class="section"><h2>Your pull requests<span class="sub"><button class="btn small" data-cf-prs-refresh>${icon("refresh")}Fetch and check again</button></span></h2>
      <p class="muted small cf-prs-note">Each of your open PRs (and stacks: PRs built on each other) against the branch it sits on. Updating merges that branch into the PR's branch, bottom of the stack first, so each fix carries up to the next. Clean steps are merged for you; a step with conflicts stops here for you to pick sides, then the stack carries on. Nothing is pushed.</p>
      <div id="cf-prs"><div class="skeleton" style="height:90px"></div></div></div>`;
};


/* Your pull requests and stacks on the Conflicts page, and updating them bottom first: each step merges the branch a
   PR sits on into it (checked first); clean ones are merged for you, one with conflicts stops on its page and the
   stack carries on after you merge it. The run is kept in this tab (sessionStorage) across those pages. */
const CF_SAY = { ok: ["Up to date", "ok"], behind: ["Behind: merges cleanly", "warn"], conflicts: ["Conflicts", "bad"], missing: ["Not here", ""] };
function cfStackGet() { try { return JSON.parse(sessionStorage.getItem("lfg.cf.stack") || "null"); } catch (e) { return null; } }
function cfStackSet(v) { try { if (v) sessionStorage.setItem("lfg.cf.stack", JSON.stringify(v)); else sessionStorage.removeItem("lfg.cf.stack"); } catch (e) { /* ignore */ } }
function cfStackBanner() {
  const r = cfStackGet();
  if (!r) return "";
  const heads = [...new Set(r.pushed || [])];
  if (r.finished) return `<div class="callout ok cf-run"><b>${r.steps.length > 1 ? "Stack updated" : `#${r.steps[0].number} updated`}.</b> ${r.steps.map(x => `#${x.number}`).join(" → ")} ${r.steps.length > 1 ? "each include the branch below them" : "includes its base branch"}. Nothing was pushed${heads.length ? ":" : "."}
    ${heads.length ? `<div class="cf-cmd"><code id="cf-push">git push origin ${esc(heads.join(" "))}</code><button class="btn small" data-copy="cf-push">Copy</button></div>` : ""}<button class="linkish" data-cf-run-close>Close</button></div>`;
  return `<div class="callout ${r.error ? "bad" : ""} cf-run"><b>Updating ${r.steps.length > 1 ? "the stack" : `#${r.steps[0].number}`}</b> · step ${Math.min(r.i + 1, r.steps.length)} of ${r.steps.length}: #${esc(String(r.steps[Math.min(r.i, r.steps.length - 1)].number))}
    ${r.error ? `<div class="small">${fmtWhy(r.error)}</div>` : r.busy ? `<div class="small"><span class="spin"></span> ${esc(r.busy)}</div>` : ""}
    <span class="cf-run-a">${r.error ? '<button class="btn small" data-cf-run-go>Try this step again</button>' : ""}<button class="linkish" data-cf-run-close>Stop</button></span></div>`;
}
async function cfRun() {
  let r = cfStackGet(); if (!r) return;
  const paint = () => { cfStackSet(r); const b = $(".cf-run"); if (b) b.outerHTML = cfStackBanner(); else route({ soft: true }); wireRun(); };
  for (; r.i < r.steps.length; r.i++) {
    const st = r.steps[r.i];
    r.error = null; r.busy = `Checking #${st.number}: ${st.base} into ${st.head}…`; paint();
    const c = await save("conflict_pr_check", { repo: state.repo, n: st.number });
    if (!c.ok) { r.error = c.why || "The check didn't work."; r.busy = null; return paint(); }
    if (c.up_to_date) continue;
    if (!c.clean) { r.busy = null; r.waiting = c.id; cfStackSet(r); location.hash = "#conflicts/" + c.id; return; }
    r.busy = `Merging ${st.base} into ${st.head} (no conflicts)…`; paint();
    const a = await save("conflict_apply", { repo: state.repo, id: c.id, picks: {} });
    if (!a.ok) { r.error = a.why || "The merge didn't work."; r.busy = null; return paint(); }
    if (a.applied === false) { r.error = a.why; r.busy = null; return paint(); }
    r.pushed = (r.pushed || []).concat([a.base]);
  }
  r.finished = true; r.busy = null; paint(); cfLoadPrs(true);
}
function wireRun() {
  const go = $("[data-cf-run-go]"); if (go) go.onclick = () => cfRun();
  const x = $("[data-cf-run-close]"); if (x) x.onclick = () => { cfStackSet(null); const b = $(".cf-run"); if (b) b.remove(); };
}
async function cfLoadPrs(fresh) {
  const box = $("#cf-prs"); if (!box) return;
  const d = await api("conflict_prs", fresh ? { fresh: "1" } : {});
  if (!$("#cf-prs")) return;
  if (d.available === false) { box.innerHTML = unavailable(d); return; }
  if (!d.groups.length) { box.innerHTML = `<div class="box">${empty("No open pull requests of yours", "Your open PRs in this project, and stacks of them, show up here.")}</div>`; return; }
  state.cfPrs = d;
  const step = s => { const [label, tone] = CF_SAY[s.state] || ["", ""];
    return `<div class="cf-step st-${s.state}"><span class="cf-step-dot"></span><span class="grow"><b>#${s.number} ${esc(s.title || "")}</b>${s.draft ? ` ${tagHtml("Draft", "")}` : ""}
      <span class="muted small"><span class="brtag">${esc(s.head)}</span> ← <span class="brtag">${esc(s.base)}</span>${s.mine ? "" : ` · by ${esc(s.author || "someone")}`}</span></span>
      ${tagHtml(s.state === "conflicts" ? `Conflicts in ${s.files} ${s.files === 1 ? "file" : "files"}` : s.state === "missing" ? s.why : label, tone)}${s.url ? `<a class="icon-btn" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="Open on GitHub">↗</a>` : ""}</div>`; };
  box.innerHTML = d.groups.map((g, gi) => `<div class="box cf-group">
      <div class="cf-group-h"><b>${g.stacked ? `Stack of ${g.steps.length} on <span class="brtag">${esc(g.trunk)}</span>` : `On <span class="brtag">${esc(g.trunk)}</span>`}</b><span class="grow"></span>
        ${g.needs ? `<button class="btn small primary" data-cf-update="${gi}">${g.stacked ? "Update the stack" : `Update from ${esc(g.trunk)}`}</button>` : tagHtml("Up to date", "ok")}</div>
      <div class="cf-steps">${g.steps.map(step).join("")}</div></div>`).join("");
  $$("[data-cf-update]", box).forEach(b => b.onclick = () => {
    const g = d.groups[+b.dataset.cfUpdate], first = g.steps.findIndex(s => s.state !== "ok");
    if (!confirm(`${g.stacked ? `Update the stack of ${g.steps.length}, bottom first` : `Update #${g.steps[0].number} from ${g.trunk}`}?\n\nFor each PR, the branch it sits on is merged into its branch, starting at #${g.steps[first].number}. Steps with no conflicts are merged and committed for you; a step with conflicts stops on its page for you to pick sides, then this carries on.\n\nEach merge happens in a worktree of its own; a checkout that has the branch is fast-forwarded only if it has no uncommitted changes. Nothing is pushed.`)) return;
    cfStackSet({ steps: g.steps.map(s => ({ number: s.number, head: s.head, base: s.base, title: s.title })), i: Math.max(0, first), pushed: [] });
    cfRun();
  });
}

async function conflictPage(cid) {
  const d = await api("conflict", { id: cid });
  if (d.available === false) return `${head("Resolve conflicts")}${unavailable(d)}`;
  crumbs("conflicts", `${d.check ? "Check: " : ""}${d.op.left.name} ← ${d.op.right.name}`, `#conflicts/${cid}`);
  state.cf = d;  // picks are kept by the conflict's content: a check's carry over to the real merge, and a reload keeps them
  if (!state.cfPicks) { try { state.cfPicks = JSON.parse(localStorage.getItem("lfg.cf.picks") || "{}"); } catch (e) { state.cfPicks = {}; } }
  if (!d.files.some(f => f.path === state.cfFile)) state.cfFile = (d.files.find(f => !f.saved) || d.files[0] || {}).path;
  const f = d.files.find(x => x.path === state.cfFile), op = d.op;
  const kind = { merge: "Merging", rebase: "Rebasing", "cherry-pick": "Cherry-picking", revert: "Reverting" }[op.kind] || "Resolving";
  const ai = d.ai || {};
  const aiLine = ai.working ? `<span class="spin"></span> The AI is reading the conflicts to explain each part…` : ai.error ? `<span class="td-err">${fmtWhy(ai.error)}</span> <button class="linkish" data-cf-explain>Try again</button>` : "";
  const files = `<nav class="cf-files">${d.files.map(x => `<button class="cf-file${x.path === state.cfFile ? " on" : ""}${x.saved ? " done" : ""}" data-cf-file="${esc(x.path)}" title="${esc(x.path)}"><span class="cf-file-n">${x.saved ? "✓" : x.conflicts.length}</span><span class="cf-file-p"><b>${esc(x.path.split("/").pop())}</b><span>${esc(x.path.includes("/") ? x.path.slice(0, x.path.lastIndexOf("/")) : "")}</span></span></button>`).join("")}</nav>`;
  const done = !d.left.length && d.files.length;
  const finish = `<div class="callout ok cf-finish"><b>All ${d.files.length} ${d.files.length === 1 ? "file is" : "files are"} resolved.</b> Finish the ${esc(op.kind || "merge")} in <code title="${esc(d.path)}">${esc(d.path.split("/").slice(-2).join("/"))}</code>:
      <div class="cf-cmd"><code id="cf-cmd">${esc(d.finish)}</code><button class="btn small" data-copy="cf-cmd">Copy</button></div><span class="muted small">Look over the result first (git diff --cached shows what's staged). Nothing has been staged or committed for you.</span></div>`;
  const all = d.files.flatMap(x => x.conflicts), total = all.length, picked = all.filter(c => state.cfPicks[c.key] != null).length, allPicked = total && picked === total;
  const run = cfStackGet(), inRun = run && run.waiting === cid;
  const runBox = inRun ? `<div class="callout cf-run"><b>Updating ${run.steps.length > 1 ? "the stack" : `#${run.steps[0].number}`}</b> · step ${run.i + 1} of ${run.steps.length}: #${run.steps[run.i].number}. Pick a side for each part, then <b>Merge into ${esc(d.check.into)}</b>; ${run.i + 1 < run.steps.length ? `the stack carries on with #${run.steps[run.i + 1].number}.` : "that's the last step."} <button class="linkish" data-cf-run-close>Stop</button></div>` : "";
  const ck = d.check, checkBox = ck ? `<div class="callout cf-check"><div class="grow"><b>A check: nothing has been merged or changed yet.</b> This is what merging <b>${esc(ck.other)}</b> into <b>${esc(ck.base)}</b> would stop on, as of ${ago(ck.at)}. Pick a side for each part, then <b>Merge into ${esc(ck.into)}</b> does the rest.</div>
      <span class="cf-check-a"><button class="btn small" data-cf-recheck>Check again</button>${ck.can_merge ? `<button class="btn small" data-cf-merge title="${esc(ck.where.path)}">Resolve in a checkout instead</button><button class="btn small primary" data-cf-apply${allPicked ? "" : " disabled"} title="${allPicked ? "" : "Pick a side for every part first"}">Merge into ${esc(ck.into)}</button>` : ""}</span>
      ${ck.can_merge ? `<span class="muted small cf-check-w">${picked} of ${total} ${total === 1 ? "part" : "parts"} picked${d.files.length > 1 ? ` across ${d.files.length} files` : ""}. <b>Merge into ${esc(ck.into)}</b> merges in a new worktree of its own with your picks, makes one merge commit and ${ck.new_branch ? `makes a local ${esc(ck.into)} at it (tracking ${esc(ck.base)})` : `moves ${esc(ck.into)} to it${ck.where.exists ? ` (fast-forwarding <code>${esc(ck.where.path.split("/").slice(-2).join("/"))}</code>)` : ""}`}. Never pushed.</span>` : `<span class="muted small cf-check-w">${esc(ck.base)} can't be merged into here.</span>`}</div>` : "";
  return `${head(ck ? "Check for conflicts" : "Resolve conflicts", ck ? `Merging <b>${esc(ck.other)}</b> into <b>${esc(ck.base)}</b>` : `${kind} <b>${esc(op.right.name)}</b> into <b>${esc(op.left.name)}</b> · <span class="muted" title="${esc(d.path)}">${esc(d.path)}</span>`)}
    ${runBox}${checkBox}
    <div class="cf-bar"><span class="muted small">${aiLine}</span><span class="grow"></span>${op.abort ? `<button class="btn small bad" data-cf-abort>Abort the ${esc(op.kind)}</button>` : ""}</div>
    ${done && !ck ? finish : ""}
    <div class="cf-wrap">${files}<div class="cf-main">${f ? cfFileView(f, op, state.cfPicks, !!d.check) : ""}</div></div>`;
}

function cfFileView(f, op, picks, checking) {
  const lang = hlLang(f.path);
  const code = (text, from, ctxA, ctxB) => { const st = {}; const lines = (text || "").replace(/\n$/, "").split("\n"); const a = ctxA ? ctxA.replace(/\n$/, "").split("\n") : [], b = ctxB ? ctxB.replace(/\n$/, "").split("\n") : [];
    const row = (n, l, cls) => `<div class="cf-l${cls}"><span class="cf-n">${n ?? ""}</span><code>${hlLine(l, lang, st) || " "}</code></div>`;
    return `<div class="cf-code">${a.map((l, i) => row(from - a.length + i, l, " ctx")).join("")}${text ? lines.map((l, i) => row(from + i, l, " hit")).join("") : '<div class="cf-l empty"><span class="cf-n"></span><code>(nothing here: this side removed these lines)</code></div>'}${b.map((l, i) => row(from + (text ? lines.length : 0) + i, l, " ctx")).join("")}</div>`; };
  const SAY = { left: `Keep ${op.left.name}`, right: `Keep ${op.right.name}`, both: "Keep both", edit: "Edit by hand", none: "Your call" };
  const part = (c, i, n) => {
    const a = c.ai || {}, pick = picks[c.key], pk = pick && typeof pick === "object" ? "edit" : pick;
    const opt = (v, label, says) => `<button class="cf-opt${pk === v ? " on" : ""}" data-cf-pick="${v}"><span class="cf-radio"></span><span class="grow"><b>${label}</b>${says ? `<span>${esc(says)}</span>` : ""}</span></button>`;
    const whole = c.whole ? `<p class="muted small">${esc(c.why)}: pick which version of the file to keep.</p>` : "";
    const sideBody = (which, text, from, gone) => c.whole ? (gone ? `<div class="cf-gone">Deleted on this side</div>` : text != null ? code(text.split("\n").slice(0, 80).join("\n"), 1) : `<div class="cf-gone">${esc(c.why)}</div>`) : code(text, from, c.before, c.after);
    const sug = a.suggest ? `<div class="cf-sug"><span class="ai-badge">AI</span><span><b>${a.suggest === "none" ? "Your call" : `Suggests: ${esc(SAY[a.suggest])}`}</b>${a.why ? ` · ${esc(a.why)}` : ""}</span></div>` : "";
    return `<section class="cf-part${pick ? " picked" : ""}" data-cf-part="${c.id}">
      <div class="cf-part-h"><b>Part ${i + 1} of ${n}</b><span class="muted small">${c.whole ? "the whole file" : `line ${c.line}`}</span></div>${sug}${whole}
      <div class="cf-sides">
        ${[["ours", "left", op.left, c.ours, c.line, c.ours_gone], ["theirs", "right", op.right, c.theirs, c.theirs_line, c.theirs_gone]].map(([k, side, who, text, from, gone]) => `<div class="cf-side ${side}${pk === side ? " on" : ""}">
          <div class="cf-side-h"><span class="cf-dot"></span><span class="grow"><b>${esc(who.role)}</b> <span class="muted">${esc(who.name)}</span></span><button class="btn small" data-cf-pick="${side}">Use this</button></div>
          <p class="cf-say">${a[side] ? esc(a[side]) : c.whole ? "" : '<span class="muted">…</span>'}</p>
          ${sideBody(k, text, from, gone)}</div>`).join("")}
      </div>
      ${!c.whole && c.base ? `<details class="cf-base"><summary>What it was before either change</summary>${code(c.base, c.line)}</details>` : ""}
      <div class="cf-opts"><div class="cf-opts-h">What happens if you…</div>
        ${opt("left", `Keep ${esc(op.left.name)} <span class="muted">(${esc(op.left.role.toLowerCase())})</span>`, a.pick_left)}
        ${opt("right", `Keep ${esc(op.right.name)} <span class="muted">(${esc(op.right.role.toLowerCase())})</span>`, a.pick_right)}
        ${c.whole ? "" : opt("both", "Keep both", a.pick_both)}
        ${c.whole ? "" : opt("edit", "Edit by hand", "Write the result yourself.")}
        ${pk === "edit" ? `<textarea class="cf-edit" data-cf-edit spellcheck="false" rows="${Math.min(24, Math.max(4, (pick.text || "").split("\n").length + 1))}">${esc(pick.text)}</textarea>` : ""}
      </div></section>`;
  };
  const n = f.conflicts.length, picked = f.conflicts.filter(c => picks[c.key] != null).length;
  return `<div class="cf-file-h"><div class="grow"><b>${esc(f.path)}</b>${f.summary ? `<p class="cf-sum">${esc(f.summary)}</p>` : ""}</div>${f.saved ? tagHtml("Resolved", "ok") : ""}</div>
    ${f.conflicts.map((c, i) => part(c, i, n)).join("")}
    <div class="cf-save"><span class="muted small">${picked} of ${n} ${n === 1 ? "part" : "parts"} picked${f.saved ? " · saved" : ""}${checking ? " in this file" : ""}</span><span class="grow"></span>${checking ? "" : `<button class="btn primary" data-cf-save${picked === n ? "" : " disabled"}>${f.saved ? "Save again" : `Save ${esc(f.path.split("/").pop())}`}</button>`}</div>`;
}

function wireConflicts(root) {
  clearTimeout(cfPoll);
  const L = state.cfList;
  $$("[data-cf-br]", root).forEach(b => b.onclick = () => {
    const which = b.dataset.cfBr, list = L.branches.filter(x => which === "other" || x.local);
    tdPick(b, { items: list.map(x => ({ v: x.name, label: x.name, html: icon("branch"), hint: x.local ? "" : "origin", on: state.cfPair[which] === x.name })), search: true, placeholder: which === "base" ? "Merge into… (a local branch)" : "Branch to merge in…",
      onPick: v => { state.cfPair[which] = v; route({ soft: true }); } });
  });
  const ck = $("[data-cf-check]", root);
  if (ck) ck.onclick = async () => {
    const out = $("#cf-pick-out", root), { base, other } = state.cfPair;
    ck.disabled = true; out.innerHTML = '<span class="spin"></span> Fetching and working out the merge…';
    const r = await save("conflict_check", { repo: state.repo, base, other });
    ck.disabled = false;
    if (!r.ok) { out.innerHTML = `<span class="td-err">${fmtWhy(r.why || "That didn't work.")}</span>`; return; }
    if (r.clean) { out.innerHTML = `<span class="cf-clean">✓ No conflicts: <b>${esc(other)}</b> merges cleanly into <b>${esc(base)}</b>.</span>`; return; }
    location.hash = "#conflicts/" + r.id;
  };
  if (!(location.hash.split("/")[1])) {
    wireRun();
    const run = cfStackGet();
    if (run && !run.finished && !run.error && run.resume) { run.resume = false; cfStackSet(run); cfLoadPrs(false).then(() => cfRun()); }
    else cfLoadPrs(false);
    const rf = $("[data-cf-prs-refresh]", root); if (rf) rf.onclick = () => { $("#cf-prs").innerHTML = '<div class="muted small"><span class="spin"></span> Fetching from origin and checking each PR…</div>'; cfLoadPrs(true); };
  }
  const d = state.cf;
  if (!d || !(location.hash.split("/")[1])) return;
  const rc = $("[data-cf-recheck]", root);
  if (rc) rc.onclick = async () => { rc.disabled = true; const r = await save("conflict_check", { repo: state.repo, base: d.check.base, other: d.check.other }); if (!r.ok) { rc.disabled = false; return alert(String(r.why)); } if (r.clean) { toastText(`No conflicts any more: ${d.check.other} merges cleanly into ${d.check.base}`); location.hash = "#conflicts"; return; } route({ soft: true }); };
  const ap = $("[data-cf-apply]", root);
  if (ap) ap.onclick = async () => {
    const ck = d.check, w = ck.where;
    if (!confirm(`Merge ${ck.other} into ${ck.into} with the sides you picked?\n\n• In a new worktree of its own (removed afterwards), so none of your checkouts is used for the merge.\n• One merge commit: "Merge branch '${ck.other}' into ${ck.into}".\n• ${ck.into} is moved to it${w.exists ? `: ${w.path} is fast-forwarded if it has no uncommitted changes (else the merge waits on a branch of its own)` : ""}.\n• Nothing is pushed.`)) return;
    const keys = d.files.flatMap(x => x.conflicts.map(c => c.key)), picks = Object.fromEntries(keys.map(k => { const p = state.cfPicks[k]; return [k, p === "left" ? "ours" : p === "right" ? "theirs" : p]; }));
    ap.disabled = true; ap.textContent = "Merging…";
    const r = await save("conflict_apply", { repo: state.repo, id: d.id, picks });
    if (!r.ok) { ap.disabled = false; ap.textContent = `Merge into ${ck.into}`; return alert(String(r.why || "That didn't work.")); }
    keys.forEach(k => delete state.cfPicks[k]); try { localStorage.setItem("lfg.cf.picks", JSON.stringify(state.cfPicks)); } catch (e) { /* ignore */ }
    const run = cfStackGet();
    if (run && run.waiting === d.id) {  // a stack step: on to the next PR
      if (r.applied === false) { run.error = r.why; } else { run.pushed = (run.pushed || []).concat([r.base]); run.i += 1; run.resume = true; }
      run.waiting = null; cfStackSet(run);
    } else state.cfDone = r;
    location.hash = "#conflicts";
  };
  const mg = $("[data-cf-merge]", root);
  if (mg) mg.onclick = async () => {
    const w = d.check.where;
    if (!confirm(`Merge ${d.check.other} into ${d.check.base} now, to resolve the conflicts here?\n\nIt runs in ${w.exists ? "the checkout that has " + d.check.base : "a new worktree"}:\n${w.path}\n\nOnly if that checkout has no uncommitted changes. It stops on the conflicts; nothing is committed or pushed.`)) return;
    mg.disabled = true; mg.textContent = "Merging…";
    const r = await save("conflict_merge", { repo: state.repo, id: d.id });
    if (!r.ok) { mg.disabled = false; mg.textContent = "Start this merge to resolve it"; return alert(String(r.why || "That didn't work.")); }
    if (r.clean) { toastText("It merged with no conflicts: commit it in " + r.path); location.hash = "#conflicts"; return; }
    location.hash = "#conflicts/" + r.id;
  };
  const f = d.files.find(x => x.path === state.cfFile);
  $$("[data-cf-file]", root).forEach(b => b.onclick = () => { state.cfFile = b.dataset.cfFile; route({ soft: true }).then(() => window.scrollTo(0, 0)); });
  const ex = $("[data-cf-explain]", root); if (ex) ex.onclick = async () => { ex.disabled = true; const r = await save("conflict_explain", { repo: state.repo, id: d.id }); if (!r.ok) alert(String(r.why)); route({ soft: true }); };
  const ab = $("[data-cf-abort]", root); if (ab) ab.onclick = async () => {
    if (!confirm(`Abort the ${d.op.kind}?\n\nThe checkout goes back to how it was before it started, and the sides you picked here are dropped.\n\n${d.path}`)) return;
    const r = await save("conflict_abort", { repo: state.repo, id: d.id });
    if (!r.ok) return alert(String(r.why || "Not aborted."));
    toastText(`The ${d.op.kind} was aborted`); location.hash = "#conflicts";
  };
  if (!f) return;
  const picks = state.cfPicks;
  const keep = () => { const ks = Object.keys(picks); ks.slice(0, Math.max(0, ks.length - 300)).forEach(k => delete picks[k]); try { localStorage.setItem("lfg.cf.picks", JSON.stringify(picks)); } catch (e) { /* full: kept for this tab */ } };
  $$(".cf-part", root).forEach(el => {
    const c = f.conflicts.find(x => String(x.id) === el.dataset.cfPart);
    $$("[data-cf-pick]", el).forEach(b => b.onclick = () => {
      const v = b.dataset.cfPick;
      picks[c.key] = v === "edit" ? { text: typeof picks[c.key] === "object" ? picks[c.key].text : (c.ours || "") + (c.theirs || "") } : v;
      keep();
      const y = window.scrollY; route({ soft: true }).then(() => { window.scrollTo(0, y); if (v === "edit") { const t = $(`[data-cf-part="${c.id}"] [data-cf-edit]`); if (t) t.focus(); } });
    });
    const ed = $("[data-cf-edit]", el); if (ed) ed.oninput = () => { picks[c.key] = { text: ed.value }; keep(); };
  });
  const sv = $("[data-cf-save]", root);
  if (sv) sv.onclick = async () => {
    const choices = Object.fromEntries(f.conflicts.map(c => { const p = picks[c.key]; return [c.id, p === "left" ? "ours" : p === "right" ? "theirs" : p === "both" ? "both" : p]; }));
    sv.disabled = true; sv.textContent = "Saving…";
    const r = await save("conflict_save", { repo: state.repo, id: d.id, file: f.path, digest: f.digest, choices });
    if (!r.ok) { sv.disabled = false; sv.textContent = `Save ${f.path.split("/").pop()}`; return alert(String(r.why || "Not saved.")); }
    toastText(r.deleted ? `${f.path} deleted, as picked` : `${f.path} saved`);
    const next = d.files.find(x => !x.saved && x.path !== f.path); if (next) state.cfFile = next.path;
    route({ soft: true }).then(() => window.scrollTo(0, 0));
  };
  if (d.ai && d.ai.working) cfPoll = setTimeout(function again() {
    if (!location.hash.startsWith("#conflicts/")) return;
    if (document.activeElement && document.activeElement.matches("[data-cf-edit]")) { cfPoll = setTimeout(again, 3000); return; }
    const y = window.scrollY; route({ soft: true }).then(() => window.scrollTo(0, y));
  }, 4000);
}

/* Create Linear ticket: you check the exact title and description and pick the team, project and assignee from
   Linear's own lists (fetched read-only, kept a day); only then is one issue created, and the todo is tagged with
   its id and linked to it. */
let tlPoll = null;
async function todoToLinear(t, lin) {
  const desc = [t.notes || "", t.repo ? `Repo: ${repoName(t.repo)}` : ""].filter(Boolean).join("\n\n");
  openDrawer("Create Linear ticket", `<div class="readable td-sheet">
    <label>Title<input type="text" id="tl-t" maxlength="300" value="${esc(t.text)}"></label>
    <label>Description<textarea id="tl-d" rows="6" placeholder="Optional">${esc(desc)}</textarea></label>
    <div id="tl-opts"><p class="muted small"><span class="spin"></span> Getting your Linear teams, projects and people…</p></div>
    ${t.linear_error ? `<p class="td-err small">Last try: ${fmtWhy(t.linear_error)}</p>` : ""}
    <p class="muted small">Creates this one issue in Linear, exactly as written and picked here. Nothing else in Linear changes.</p>
    <p class="row"><button class="btn primary" id="tl-go" disabled>Create Linear ticket</button><span class="muted small" id="tl-msg"></span></p></div>`);
  const box = $("#tl-opts"), go = $("#tl-go");
  const pick = { team: lin.team || "", project: "", assignee: "" };
  const paint = o => {
    if (!document.body.contains(box)) return;
    if (!o.teams.length) {
      box.innerHTML = o.loading ? `<p class="muted small"><span class="spin"></span> Getting your Linear teams, projects and people…</p>`
        : `<p class="td-err small">${fmtWhy(o.error || o.why || "Couldn't read Linear.")}</p><p><a href="#" class="small" data-tl-refresh>Try again</a></p>`;
    } else {
      if (!o.teams.some(x => x.key === pick.team)) pick.team = (o.teams.find(x => x.key === o.default_team) || o.teams.find(x => !x.retired) || o.teams[0]).key;
      const projects = o.projects.filter(p => !p.teams.length || p.teams.includes(pick.team));
      if (!projects.some(p => p.name === pick.project)) pick.project = "";
      const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
      box.innerHTML = `<label>Team<select id="tl-team">${o.teams.map(x => opt(x.key, `${x.name} (${x.key})${x.retired ? " · retired" : ""}`, pick.team)).join("")}</select></label>
        <label>Project<select id="tl-project">${opt("", "No project", pick.project)}${projects.map(p => opt(p.name, p.name, pick.project)).join("")}</select></label>
        <label>Assignee<select id="tl-who">${opt("", "Unassigned", pick.assignee)}${opt("me", "Me", pick.assignee)}${o.users.map(u => opt(u.name, u.display && u.display !== u.name ? `${u.name} (${u.display})` : u.name, pick.assignee)).join("")}</select></label>
        <p class="muted small">${o.loading ? '<span class="spin"></span> Updating from Linear… · ' : o.at ? `From Linear ${ago(new Date(o.at * 1000).toISOString())} · ` : ""}<a href="#" data-tl-refresh>Refresh</a></p>`;
      $("#tl-team").onchange = e => { pick.team = e.target.value; paint(o); };
      $("#tl-project").onchange = e => { pick.project = e.target.value; };
      $("#tl-who").onchange = e => { pick.assignee = e.target.value; };
    }
    go.disabled = !o.teams.length;
    const r = $("[data-tl-refresh]", box); if (r) r.onclick = e => { e.preventDefault(); load(true); };
    clearTimeout(tlPoll);
    if (o.loading) tlPoll = setTimeout(() => load(false), 3000);
  };
  const load = async fresh => paint(await api("linear_options", fresh ? { fresh: "1" } : {}).then(o => Object.assign({ teams: [], projects: [], users: [] }, o)));
  load(false);
  go.onclick = async () => {
    const who = pick.assignee === "me" ? "you" : pick.assignee || "nobody";
    if (!confirm(`Create this ticket in Linear?\n\n${$("#tl-t").value}\n\nTeam ${pick.team}${pick.project ? ` · project ${pick.project}` : ""} · assigned to ${who}`)) return;
    go.disabled = true; go.textContent = "Starting…";
    const r = await save("todo_linear", { id: t.id, title: $("#tl-t").value, description: $("#tl-d").value, team: pick.team, project: pick.project, assignee: pick.assignee });
    if (!r.ok) { go.disabled = false; go.textContent = "Create Linear ticket"; $("#tl-msg").innerHTML = fmtWhy(r.why || "Not started."); return; }
    clearTimeout(tlPoll); closeDrawer(); route({ soft: true });
  };
}

PAGES.usage = async () => {
  const [d, H] = await Promise.all([api("usage", { days: UR.days > 30 ? 90 : 30 }), api("headroom", { days: UR.days > 30 ? 90 : 30 })]);
  const hrDay = Object.fromEntries((((H || {}).when || {}).days || []).map(x => [x.day, x]));
  const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  // Every day in the range, quiet days as zero, so the curve is honest about gaps.
  const byDay = Object.fromEntries((d.days || []).map(x => [x.day, x]));
  const days = Array.from({ length: UR.days }, (_, i) => dayKey(Date.now() - (UR.days - 1 - i) * 864e5)).map(day => {
    const x = byDay[day] || { day, models: {} };
    return { ...x, day, hr_saved: (hrDay[day] || {}).saved || 0, hr_usd: (hrDay[day] || {}).usd || 0 };
  });
  const hrPending = H && H.pending;
  const sum = k => days.reduce((a, x) => a + (x[k] || 0), 0);
  const rangeUsd = sum("usd"), hrUsd = sum("hr_usd"), hrTokens = sum("hr_saved");
  const sent = sum("input") + sum("cache_read") + sum("cache_write"), hit = pct(sum("cache_read"), sent);
  const sp = d.spend || {};
  const pending = !(d.days || []).length && sp.pending;
  if (pending || hrPending) setTimeout(() => { if ((location.hash.slice(1) || "").startsWith("usage")) softRoute(); }, 2500);
  const seg = (key, opts) => `<div class="seg inline">${opts.map(([v, l]) => `<label class="${UR[key] === v ? "on" : ""}"><input type="radio" name="ur-${key}" data-ur="${key}" value="${v}" ${UR[key] === v ? "checked" : ""}>${l}</label>`).join("")}</div>`;
  state.usageRows = days.map(x => ({ ...x, label: x.day }));
  state.usageChart = { days, hrTokens };
  const tile = (k, v, s) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
  const more = [
    `<div id="hr-detail"><div class="loading">Reading Headroom's logs…</div></div>`,
    lfgReplies(d.replies),
    (d.runs || []).length ? section(`${repoName()}, by run`, `<div class="box">${table(d.runs, [{ k: "run", label: "Run", html: r => r.run && r.run !== "(no run)" ? `<a href="#runs/${encodeURIComponent(r.run)}">${esc(runName({ slug: r.run.slice(14) }))}</a>` : '<span class="muted">Outside a run</span>' }, { k: "input", label: "Sent", num: true, html: r => compact((r.input || 0) + (r.cache_read || 0)) }, { k: "output", label: "Written", num: true, html: r => compact(r.output) }], { filter: false })}</div>`, "this project only, all time") : "",
  ].join("");
  return `<div class="u-head">${head("Usage", "Claude Code across every session on this Mac, priced at Anthropic's API rates.")}
      <div class="u-controls">${seg("days", [[7, "7D"], [30, "30D"], [90, "90D"]])}${seg("measure", [["usd", "Cost"], ["tokens", "Tokens"]])}</div></div>
    <div class="cols u-tiles">
      ${tile(`Cost · ${UR.days} days`, pending ? "…" : usd(rangeUsd), "at API rates; a subscription pays its plan")}
      ${tile("Today", usd(sp.today || 0))}
      ${tile("Tokens sent", compact(sent), `${hit}% from cache`)}
      ${tile("Saved by Headroom", hrTokens ? usd(hrUsd) : "—", hrTokens ? `${compact(hrTokens)} tokens` : hrPending ? "checking…" : "")}
    </div>
    <div class="box pad u-chart-card"><div class="u-chart-h"><b>${UR.measure === "usd" ? "Cost per day" : "Tokens per day"}</b><span class="muted small">Hover for the day · click for its models</span></div>
      <div id="usage-chart" class="lc"></div><div id="usage-detail"></div></div>
    ${(d.models || []).length ? section("By model", `<div class="box">${table(d.models, [{ k: "model", label: "Model" }, { k: "input", label: "Sent", num: true, html: r => compact((r.input || 0) + (r.cache_read || 0) + (r.cache_write || 0)) }, { k: "output", label: "Written", num: true, html: r => compact(r.output) }, { k: "usd", label: "Cost", num: true, html: r => r.usd != null ? usd(r.usd) : "—" }], { filter: false })}</div>`) : ""}
    ${(d.unpriced || []).length ? `<p class="muted small">No price on file for ${d.unpriced.map(esc).join(", ")}; its tokens are counted at $0.00.</p>` : ""}
    <details class="u-more"><summary>More detail: Headroom, LFG replies, runs</summary>${more}</details>`;
};
function usageDetail(rows, i) {
  const box = $("#usage-detail");
  if (!box) return;
  if (i == null) { box.innerHTML = ""; return; }
  const r = rows[i], ms = Object.entries(r.models || {}).map(([m, v]) => ({ model: m, ...v })).sort((a, b) => (b.usd || 0) - (a.usd || 0));
  box.innerHTML = `<div class="k">${esc(r.label)}: ${usd(r.usd || 0)}, ${compact((r.input || 0) + (r.cache_read || 0) + (r.cache_write || 0))} tokens sent, ${compact(r.output || 0)} written</div>
    <div class="box">${table(ms, [{ k: "model", label: "Model" }, { k: "usd", label: "Cost", num: true, html: x => usd(x.usd || 0) }, { k: "input", label: "Sent new", num: true, html: x => compact((x.input || 0) + (x.cache_write_5m || 0) + (x.cache_write_1h || 0)) }, { k: "cache_read", label: "Reused", num: true, html: x => compact(x.cache_read || 0) }, { k: "output", label: "Written", num: true, html: x => compact(x.output || 0) }], { filter: false, sort: "usd" })}</div>`;
  mountTables(box);
}
function wireUsage(root) {
  $$("[data-ur]", root).forEach(el => el.onchange = () => {
    const k = el.dataset.ur; UR[k] = k === "days" ? +el.value : el.value;
    softRoute();
  });
  const box = $("#usage-chart", root), c = state.usageChart;
  if (!box || !c || !window.lfgChart) return;
  const short = day => new Date(day + "T00:00").toLocaleDateString([], { month: "short", day: "numeric" });
  const series = UR.measure === "usd"
    ? [{ name: "Cost", values: c.days.map(x => x.usd || 0), fmt: v => usd(v) }]
      .concat(c.hrTokens ? [{ name: "Without Headroom", values: c.days.map(x => (x.usd || 0) + (x.hr_usd || 0)), dashed: true, fmt: v => usd(v) }] : [])
    : [{ name: "Sent new", values: c.days.map(x => (x.input || 0) + (x.cache_write || 0)), fmt: compact },
       { name: "From cache", values: c.days.map(x => x.cache_read || 0), fmt: compact },
       { name: "Written", values: c.days.map(x => x.output || 0), fmt: compact }];
  window.lfgChart.render(box, {
    label: UR.measure === "usd" ? "Cost per day" : "Tokens per day",
    labels: c.days.map(x => x.day), xfmt: short, tipTitle: i => new Date(c.days[i].day + "T00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }),
    series, yfmt: UR.measure === "usd" ? (v => v >= 100 ? "$" + Math.round(v) : "$" + v.toFixed(v < 10 ? 2 : 0)) : compact,
    hidden: UR.measure === "usd" ? [] : ["From cache"], height: 240,
    onPick: i => usageDetail(state.usageRows, i),
  });
}

async function loadHeadroom() {
  const box = $("#hr-detail");
  if (!box) return;
  const d = await api("headroom", { days: UR.days > 30 ? 90 : 30 });
  if (d.pending) { setTimeout(loadHeadroom, 2000); return; }
  if (d.available === false) { box.innerHTML = ""; return; }
  const W = d.when || {};
  const since = (() => { const x = new Date(); x.setDate(x.getDate() - (UR.days - 1)); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; })();
  const days = (W.days || []).filter(x => x.day >= since);
  const rows = bucket(days, UR.by, rs => addRows(rs, ["saved", "calls", "usd", "before"]));
  const status = d.routed ? `<span class="row" style="gap:8px">${dot(d.live ? "ok" : "bad")}<span>${d.live ? "On: every Claude Code session goes through it." : "Every session goes through it, but it isn't running right now, so sessions can't reach Claude."}</span></span>` : d.live ? `<span class="row" style="gap:8px">${dot("warn")}<span>Running, but Claude Code doesn't go through it.</span></span>` : `<span class="row" style="gap:8px">${dot("")}<span>Off.</span></span>`;
  const hours = (W.today_by_hour || []).filter(h => h.calls).sort((a, b) => b.calls - a.calls).slice(0, 3);
  box.innerHTML = section("Saved by Headroom", `<p class="muted">Headroom is a small program on this computer that every request from Claude Code passes through on its way to Anthropic. It removes repeated and unneeded text first, so less is sent and billed.</p>
    <p>${status}</p>
    ${rows.length ? `<p class="muted small">In this range: ${compact(rows.reduce((a, x) => a + (x.saved || 0), 0))} tokens removed from ${n(rows.reduce((a, x) => a + (x.calls || 0), 0))} requests, about ${usd(rows.reduce((a, x) => a + (x.usd || 0), 0))} by Headroom's count. It's the dashed part of the chart above.${hours.length ? ` Busiest today: ${hours.map(h => `${h.hour}:00 (${n(h.calls)} requests)`).join(", ")}.` : ""}</p>` : ""}`);
  mountTables(box);
  wireICharts(box);
}

PAGES.settings = async arg => {
  if (arg) { try { sessionStorage.setItem("lfg.tab.settings", String(arg).split("/")[0]); } catch (e) { /* ignore */ } }
  const [cfg, sk, cm, unlocked] = await Promise.all([api("settings"), api("skills"), api("claudemd"), isUnlocked()]);
  state.settings = { cfg, sk, cm, unlocked };
  return `${head("Settings", unlocked ? "Changes are checked, refused if they look like a password or key, and backed up." : "")}
    ${unlocked ? "" : `<div class="callout">Read-only. To make changes, run <code>lfg ui</code> in your own terminal; it opens this page unlocked.</div>`}
    <div class="section">${tabs("settings", [["claudecode", "Claude Code", null, settingsClaudeCode], ["general", "General", null, settingsGeneral], ["storage", "Disk space", null, settingsStorage], ["rules", "Rules", null, settingsRules], ["claudemd", "Your instructions", null, settingsClaude], ["appearance", "Appearance", null, settingsAppearance]])}</div>`;
};

// ------------------------------------------------------------------ skills: every skill Claude Code loads, from every source
const SRC_LABEL = { personal: "Yours", "personal command": "Your command", project: "This project", plugin: "Plugin" };
PAGES.skills = async () => {
  const [sk, cm, unlocked] = await Promise.all([api("skills"), api("claudemd"), isUnlocked()]);
  state.settings = Object.assign(state.settings || {}, { sk, cm, unlocked, cfg: (state.settings || {}).cfg });
  return `${head("Skills", "Everything Claude Code can load as a skill on this computer: yours, this project's and every plugin's, LFG's included.")}
    ${unlocked ? "" : `<div class="callout">Read-only. To change skills, run <code>lfg ui</code> in your own terminal; it opens this page unlocked.</div>`}
    <div class="section">${tabs("skillspage", [["all", "All skills", null, () => '<div id="skills-box"><div class="loading">Reading skills…</div></div>'], ["lfgedit", "Edit LFG skills", null, settingsSkills]])}</div>`;
};
async function loadFeatures() {
  const box = $("#features-section");
  if (!box) return;
  const d = await api("onboarding");
  state.onboardData = d;
  state.pages = d.pages || NAV.map(p => p[0]);
  const unlocked = state.settings?.unlocked;
  const showAllCb = $("#show-all-pages");
  // Wire show-all-pages toggle
  if (showAllCb) {
    showAllCb.checked = d.show_all || false;
    showAllCb.onchange = async () => {
      showAllCb.disabled = true;
      const r = await save("pages_show_all", { on: showAllCb.checked });
      if (r.ok) applyPages(r);
      showAllCb.disabled = false;
    };
  }
  // Render all 5 feature toggles, none disabled
  box.innerHTML = (d.features || []).map(f =>
    `<label class="row"><input type="checkbox" data-feat="${esc(f.id)}" ${f.enabled ? "checked" : ""} ${!unlocked ? "disabled" : ""}> <div><b>${esc(f.name)}</b><div class="muted small">${esc(f.description)}</div></div></label>`
  ).join("") + '<span class="save-msg ml" id="feat-msg"></span>';
  // Wire feature toggles: save immediately on change
  $$("[data-feat]", box).forEach(cb => {
    cb.onchange = async () => {
      cb.disabled = true;
      const r = await save("feature_toggle", { feature: cb.dataset.feat, enabled: cb.checked });
      saidMsg($("#feat-msg"), r, r.ok ? "Saved." : "");
      if (r.ok) applyPages(r);
      cb.disabled = false;
    };
  });
}

async function loadSkills() {
  const box = $("#skills-box");
  if (!box) return;
  const d = await api("allskills"), un = state.settings.unlocked, S = d.summary;
  const filt = sessionStorage.getItem("lfg.skills.filter") || "all";
  const rows = d.skills.filter(r => filt === "all" || (filt === "collisions" ? r.collides_with.length : filt === "auto" ? r.auto : r.source === filt));
  box.innerHTML = `<div class="cols">${stat("Skills", n(S.total))}${stat("Claude may use on its own", n(S.auto), `about ${compact(S.approx_tokens)} tokens of descriptions in every session`)}${stat("Name clashes", n(S.collisions), "the short name goes to your own skill first")}</div>
    <div class="row mt"><label class="muted small" for="sk-filter">Show</label><select id="sk-filter">${[["all", "All"], ["auto", "Used on its own"], ["collisions", "Name clashes"], ...S.sources.map(x => [x, SRC_LABEL[x] || x])].map(([v, l]) => `<option value="${esc(v)}" ${v === filt ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><span class="save-msg" id="sk-msg"></span></div>
    <div class="box mt">${table(rows, [
      { k: "invoke", label: "Type", html: r => `<code class="nowrap">${esc(r.invoke)}</code>${r.shadowed ? ' <span class="tag" title="A skill of yours has the same short name">use full name</span>' : ""}` },
      { k: "source", label: "From", html: r => `${esc(SRC_LABEL[r.source] || r.source)}${r.plugin ? `<div class="sub">${esc(r.plugin)}${r.enabled === false ? " · off" : ""}</div>` : ""}` },
      { k: "auto", label: "Claude uses it on its own", sort: r => (r.auto ? 1 : 0), html: r => r.editable ? `<label class="row"><input type="checkbox" data-sk-auto="${esc(r.id)}" ${r.auto ? "checked" : ""} ${un ? "" : "disabled"}> ${r.auto ? "yes" : "only when typed"}</label>` : (r.auto ? "yes" : "only when typed") },
      { k: "description", label: "What it does", html: r => `<span title="${esc(r.description)}">${esc(r.description.slice(0, 140))}${r.description.length > 140 ? "…" : ""}</span>${r.collides_with.length ? `<div class="sub">same name as ${r.collides_with.map(x => `<code>${esc(x)}</code>`).join(", ")}</div>` : ""}` },
      { k: "chars", label: "Size", num: true },
    ], { onRow: r => showSkillText(r.id), emptyTitle: "No skills here" })}</div>`;
  mountTables(box);
  $("#sk-filter", box).onchange = e => { sessionStorage.setItem("lfg.skills.filter", e.target.value); loadSkills(); };
  $$("[data-sk-auto]", box).forEach(c => {
    c.onclick = e => e.stopPropagation();
    c.onchange = async () => {
      const r = await save("skill_auto", { id: c.dataset.skAuto, auto: c.checked });
      saidMsg($("#sk-msg"), r, r.ok ? "Saved." : "");
      if (!r.ok) c.checked = !c.checked;
    };
  });
}
async function showSkillText(id) {
  const d = await api("skilltext", { id });
  if (d.available === false) return;
  const fm = frontMatter(d.text);
  openDrawer(d.invoke, `${fm.meta.description ? `<p class="muted">${txt(fm.meta.description)}</p>` : ""}${d.lfg_name ? '<p class="small">Change it under <b>Edit LFG skills</b>.</p>' : ""}<div class="md">${md(fm.body)}</div>`);
};

/* Help: how LFG works in three steps, every command grouped by what it's for (read from the plugin, so it's
   always current), and a few answers. */
const HELP_GROUPS = [["Build something", ["lfg", "plan", "build", "spike", "wizard"]], ["Fix a problem", ["fix", "why", "health"]],
  ["Understand the code", ["explain", "explain5", "impact", "map", "research"]], ["Review and ship", ["review-coach", "check", "secure", "pentest", "suggest-tests", "grill", "ship"]],
  ["Remember and hand off", ["note", "learn", "handoff", "inbox"]], ["Not sure", ["which"]]];
PAGES.help = async () => {
  const d = await api("guide");
  const first = t => { const x = String(t || "").replace(/\s+/g, " ").trim(), m = /^(.{20,220}?[.!?])(\s|$)/.exec(x); return m ? m[1] : x.length <= 200 ? x : x.slice(0, x.lastIndexOf(" ", 190)) + "…"; };
  const all = (d.skills || []).map(x => ({ cmd: x.name, key: x.name.replace(/^\/lfg:/, ""), what: first(x.description) }));
  const placed = new Set(), groups = HELP_GROUPS.map(([g, ks]) => [g, ks.map(k => all.find(x => x.key === k)).filter(Boolean)]);
  groups.forEach(([, xs]) => xs.forEach(x => placed.add(x.key)));
  const rest = all.filter(x => !placed.has(x.key)); if (rest.length) groups.push(["More", rest]);
  const step = (n, ico, title, body) => `<div class="box hp-step"><span class="hp-n">${n}</span>${icon(ico)}<b>${title}</b><p>${body}</p></div>`;
  const qa = (q, a) => `<details class="hp-q"><summary>${q}</summary><p>${a}</p></details>`;
  return `${head("Help", "LFG takes a change from idea to pull request inside Claude Code. You describe it, review what comes back, and ship.")}
    ${section("Get started", `<div class="hp-steps">
      ${step(1, "sessions", "Describe the change", `Open <a href="#sessions">Studio</a> and write what you want, or type <code>/lfg:lfg</code> and a sentence in Claude Code.`)}
      ${step(2, "review", "Review the result", `LFG plans, builds, tests and reviews it, and stops to ask you at each checkpoint. Follow along in <a href="#runs">Runs</a>.`)}
      ${step(3, "runs", "Ship it", `<code>/lfg:ship</code> gets the pull request ready. LFG never commits, pushes or merges; you do.`)}</div>`)}
    ${section("What you can ask for", `<input type="search" id="hp-find" class="hp-find" placeholder="Search commands" autocomplete="off">
      ${groups.filter(([, xs]) => xs.length).map(([g, xs]) => `<div class="hp-grp"><h3>${esc(g)}</h3><div class="box"><ul class="list">${xs.map(x => `<li class="click hp-sk" tabindex="0" data-copy-cmd="${esc(x.cmd)}" data-find="${esc((x.cmd + " " + x.what).toLowerCase())}" title="Click to copy"><code>${esc(x.cmd)}</code><span class="grow">${esc(x.what)}</span></li>`).join("")}</ul></div></div>`).join("")}`, "click one to copy it")}
    ${section("Questions", `<div class="box pad">
      ${qa("Which command should I use?", "Type <code>/lfg:which</code> and describe your situation; it picks one for you. For a guided first run, use <code>/lfg:wizard</code>.")}
      ${qa("Where does my work go?", "Everything stays on this computer: LFG keeps its notes in <code>~/.lfg</code> and changes files only in your project. It never commits, pushes, merges or deploys.")}
      ${qa("How much does it cost?", `<a href="#usage">Usage</a> shows what Claude Code spent, by day, model and project, and what Headroom saved.`)}
      ${qa("Can I hide pages I don't use?", `Yes: <a href="#onboarding">choose which pages you see</a>.`)}
      ${qa("How do I get updates?", `The bottom of the sidebar shows your LFG version and tells you when a new one is out; <a href="#settings">Settings</a> can check now.`)}</div>`)}`;
};
function wireHelp(root) {
  const f = $("#hp-find", root);
  if (f) f.oninput = () => { const q = f.value.trim().toLowerCase(); $$(".hp-sk", root).forEach(li => { li.hidden = !!q && !q.split(/\s+/).every(w => li.dataset.find.includes(w)); }); $$(".hp-grp", root).forEach(g => { g.hidden = !$$(".hp-sk", g).some(li => !li.hidden); }); };
  $$("[data-copy-cmd]", root).forEach(li => li.onclick = async () => { await navigator.clipboard.writeText(li.dataset.copyCmd + " "); const c = $("code", li), t = c.textContent; c.textContent = "Copied"; setTimeout(() => { c.textContent = t; }, 1000); });
}

// ------------------------------------------------------------------ shell
/* Group labels are for the all-pages view; the default order is the user's own list. */
const NAV_GROUPS = [["Work", ["sessions", "work", "inbox", "runs", "review", "checks", "todos", "issues", "conflicts"]], ["Project", ["editor", "docs", "code", "insights", "knowledge", "brainpage"]], ["LFG", ["integrations", "usage", "power", "skills", "settings", "help"]]];
/* 24px line icons, drawn for these pages (stroke = currentColor) */
const ICON = {
  home: "M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9",
  runs: "M5 4l14 8-14 8z",
  conflicts: "M6 3v6M6 15v6M18 3v6M18 15v6M6 9a6 6 0 0 0 6 6 6 6 0 0 1 6-6M6 15h0",
  inbox: "M3 13h5l1.5 3h5l1.5-3h5M5.5 5h13L21 13v6H3v-6z",
  todos: "M4 6.5l1.5 1.5L8 5.5M4 12.5l1.5 1.5L8 11.5M4 18.5l1.5 1.5L8 17.5M11 7h9M11 13h9M11 19h9",
  sessions: "M4 5h16v14H4zM7.5 10l2.5 2-2.5 2M12 15h4",
  work: "M4 5h16v14H4zM8 9h8M8 13h5M8 17h3",
  brainpage: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3z",
  connections: "M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v3",
  issues: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  checks: "M12 3l8 3v6c0 5-3.4 8.3-8 9-4.6-.7-8-4-8-9V6zM9 12l2 2 4-4",
  review: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14",
  back: "M15 6l-6 6 6 6",
  diff: "M6 4v10M12 4v4M9 8h6M17 10v10M14 16h6M6 18h.01",
  docs: "M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6",
  plus: "M12 5v14M5 12h14",
  insights: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3z",
  stack: "M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5",
  chev: "M6 9l6 6 6-6",
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z",
  knowledge: "M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5zM12 6v13.5",
  usage: "M4 20V10M10 20V4M16 20v-6M2 20h20",
  skills: "M13 2 4 14h7l-1 8 9-12h-7z",
  integrations: "M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v3",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  compress: "M4 9h16M4 15h16M10 4l2 3 2-3M10 20l2-3 2 3",
  mic: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  box: "M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10",
  branch: "M6 3v12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-up": "M6 15l6-6 6 6",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  pin: "M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7",
  tag: "M3 12V4h8l9 9-8 8-9-9zM7.5 7.5h.01",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.4v.3M12 17h.01",
  panel: "M4 4h16v16H4zM9.5 4v16",
  clip: "M20.5 11.5l-8.3 8.3a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8",
  rewind: "M3 12a9 9 0 1 0 2.6-6.4M3 4v5h5",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  terminal: "M4 5h16v14H4zM7.5 10l2.5 2-2.5 2M12 15h4",
  agent: "M12 3v3M7 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9.5 11.5v1M14.5 11.5v1M9.5 15.5h5",
};
const icon = (k, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k] || ""}"/></svg>`;
/* The pages in the sidebar, in the user's order: what ⌘1…⌘9 open. */
function sidebarOrder() {
  const lay = state.navLayout || (state.navLayout = sidebarLayout());
  const visible = sidebarVisible();
  const order = lay.showAll ? NAV_GROUPS.flatMap(([, ks]) => ks) : lay.items.map(it => it.k);
  return [...new Set(order)].filter(k => visible.has(k) && TITLES[k] && PAGES[k]);
}
window.sidebarOrder = sidebarOrder;
const MOD = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";
function renderNav(active) {
  // The user's sidebar, in their order. Drag to reorder; right-click to hide (it moves under More) or show.
  const lay = state.navLayout || (state.navLayout = sidebarLayout());
  const shown = sidebarOrder();
  const slot = k => shown.indexOf(k);
  const hint = k => slot(k) >= 0 && slot(k) < 9 ? `${MOD}${slot(k) + 1}` : "";
  const link = k => `<a class="${k === active ? "on" : ""}" href="#${k}" data-nav-k="${k}" draggable="false" title="${esc(TITLES[k])}${hint(k) ? ` (${hint(k)})` : ""}"${k === active ? ' aria-current="page"' : ""}>${icon(k)}<span>${esc(TITLES[k])}</span>${k === "inbox" ? `<span class="nav-n" id="nav-inbox-n"${state.inCount ? "" : " hidden"}>${state.inCount > 99 ? "99+" : state.inCount || ""}</span>` : hint(k) ? `<kbd class="nav-kbd">${hint(k)}</kbd>` : ""}</a>`;
  const main = shown.filter(k => k !== "sessions");  // Studio is the sessions panel above
  const more = ALL_PAGES.filter(k => !shown.includes(k) && TITLES[k] && PAGES[k] && (k !== "power" || window.__LFG_DESKTOP__));
  const open = localStorage.getItem("lfg.nav.more") === "1" || more.includes(active);
  $("#nav").innerHTML = navSessions(active) + `<div class="nav-list" data-nav-zone="shown">${main.map(link).join("")}</div>
    <details class="nav-more"${open ? " open" : ""}><summary>${icon("chev")}<span>More</span>${more.length ? `<span class="nav-n">${more.length}</span>` : ""}</summary>
      <div class="nav-list nav-hidden" data-nav-zone="hidden">${more.map(link).join("") || '<p class="nav-empty">Right-click a page to hide it here</p>'}</div></details>`;
  const det = $("#nav .nav-more");
  if (det) det.addEventListener("toggle", () => { try { localStorage.setItem("lfg.nav.more", det.open ? "1" : "0"); } catch (e) { /* ignore */ } });
  wireNavDrag(active);
}
/* Save a new sidebar: `order` is the shown pages in order; everything else is hidden under More. */
function setSidebar(order, active) {
  const lay = state.navLayout || (state.navLayout = sidebarLayout());
  const seen = new Set(["sessions", ...order]);
  lay.items = [{ k: "sessions", on: true }].concat(order.filter(k => k !== "sessions").map(k => ({ k, on: true })),
    ALL_PAGES.filter(k => !seen.has(k)).map(k => ({ k, on: false })));
  lay.showAll = false;
  saveSidebarLayout(lay);
  renderNav(active || (location.hash.slice(1) || "sessions").split("/")[0]);
}
function shownOrder() { return $$('#nav [data-nav-zone="shown"] [data-nav-k]').map(a => a.dataset.navK); }
/* Drag within the list to reorder; drag into More to hide; drag out of More to show. A pointer-driven drag
   (not the browser's drag-and-drop): the row lifts and follows the pointer, a placeholder shows where it lands,
   and nothing else in the sidebar moves until you let go. */
function wireNavDrag(active) {
  $$("#nav [data-nav-k]").forEach(el => el.addEventListener("pointerdown", e => navDragStart(e, el, active)));
}
let NAV_DRAG = null;
function navDragStart(e, el, active) {
  if (e.button !== 0 || document.body.classList.contains("rail")) return;
  const start = { x: e.clientX, y: e.clientY };
  const move = ev => {
    if (!NAV_DRAG) {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;  // a click, not a drag
      const r = el.getBoundingClientRect();
      const ph = document.createElement("div");
      ph.className = "nav-ph"; ph.style.height = r.height + "px";
      el.parentNode.insertBefore(ph, el);
      el.classList.add("nav-lift");
      Object.assign(el.style, { width: r.width + "px", left: r.left + "px", top: r.top + "px" });
      document.body.appendChild(el);
      document.body.classList.add("nav-dragging");
      NAV_DRAG = { el, ph, dy: start.y - r.top, x: r.left };
      const m = $("#nav .nav-more"); if (m && !m.open) { m.open = true; NAV_DRAG.opened = m; }
    }
    ev.preventDefault();
    const d = NAV_DRAG;
    d.el.style.top = (ev.clientY - d.dy) + "px";
    const zones = $$("#nav .nav-list");
    const zone = zones.find(z => { const r = z.getBoundingClientRect(); return ev.clientY >= r.top - 14 && ev.clientY <= r.bottom + 14; })
      || (ev.clientY < zones[0].getBoundingClientRect().top ? zones[0] : zones[zones.length - 1]);
    zones.forEach(z => z.classList.toggle("over", z === zone));
    const empty = $(".nav-empty", zone); if (empty) empty.remove();
    const before = $$("[data-nav-k]", zone).find(x => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
    if (before) { if (before.previousSibling !== d.ph) zone.insertBefore(d.ph, before); }
    else if (zone.lastElementChild !== d.ph) zone.appendChild(d.ph);
  };
  const up = () => {
    removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", up, true);
    const d = NAV_DRAG; NAV_DRAG = null;
    if (!d) return;
    // Swallow the click that ends a drag, so dropping a page doesn't also open it.
    const eat = ev => { ev.preventDefault(); ev.stopPropagation(); };
    addEventListener("click", eat, true); setTimeout(() => removeEventListener("click", eat, true), 0);
    d.ph.parentNode.insertBefore(d.el, d.ph); d.ph.remove();
    d.el.classList.remove("nav-lift"); d.el.removeAttribute("style");
    document.body.classList.remove("nav-dragging");
    $$("#nav .nav-list").forEach(z => z.classList.remove("over"));
    if (d.opened) d.opened.open = false;
    setSidebar(shownOrder(), active);
  };
  addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
}
/* Right-click a sidebar page: hide it (it moves under More), show it again, or move it. */
function navMenu(e, k) {
  e.preventDefault();
  $$(".nav-ctx").forEach(m => m.remove());
  const order = sidebarOrder().filter(x => x !== "sessions"), shownNow = order.includes(k), i = order.indexOf(k);
  const items = shownNow
    ? [["hide", "Hide from sidebar"], i > 0 && ["up", "Move up"], i >= 0 && i < order.length - 1 && ["down", "Move down"]]
    : [["show", "Show in sidebar"]];
  items.push(null, ["open", `Open ${TITLES[k] || k}`], ["reset", "Reset sidebar"]);
  const m = document.createElement("div");
  m.className = "nav-ctx"; m.setAttribute("role", "menu");
  m.innerHTML = items.filter(x => x !== false && x !== undefined).map(x => x ? `<button type="button" role="menuitem" data-ctx="${x[0]}">${esc(x[1])}</button>` : '<hr>').join("");
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + "px";
  m.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + "px";
  const close = () => { m.remove(); removeEventListener("mousedown", away, true); removeEventListener("keydown", esc_, true); };
  const away = ev => { if (!m.contains(ev.target)) close(); };
  const esc_ = ev => { if (ev.key === "Escape") close(); };
  addEventListener("mousedown", away, true); addEventListener("keydown", esc_, true);
  m.addEventListener("click", ev => {
    const b = ev.target.closest("[data-ctx]"); if (!b) return;
    const a = b.dataset.ctx; close();
    if (a === "hide") return setSidebar(order.filter(x => x !== k));
    if (a === "show") return setSidebar(order.concat(k));
    if (a === "up" || a === "down") { const o = order.slice(), j = i + (a === "up" ? -1 : 1); [o[i], o[j]] = [o[j], o[i]]; return setSidebar(o); }
    if (a === "open") { location.hash = "#" + k; return; }
    if (a === "reset") { try { localStorage.removeItem("lfg.nav.order"); } catch (err) { /* ignore */ } state.navLayout = sidebarLayout(); saveSidebarLayout(state.navLayout); renderNav((location.hash.slice(1) || "sessions").split("/")[0]); }
  });
}
document.addEventListener("contextmenu", e => {
  const a = e.target.closest && e.target.closest("#nav [data-nav-k]");
  if (a) navMenu(e, a.dataset.navK);
});
/* The Sessions accordion at the top of the sidebar: new session, the ones live here (and whether they need you),
   your recent ones, and the full list. Open or closed is remembered. */
/* a session's worktree in the sidebar: the one it works in, or the one it made */
function ssNavWt(x) {
  const w = (x.worktrees || []).find(w => w.exists) || (x.worktree_name ? { name: x.worktree_name } : null);
  return w ? `<span class="ns-wt" title="${w.made ? "Made and works in" : "Works in"} the worktree ${esc(w.name)}">${icon("folder")}${esc(w.name)}</span>` : "";
}
/* Side chats: the short conversations started from inside a page (the Editor's Ask LFG and Fix with LFG). They
   are grouped together, out of the way of your Studio sessions, until you delete them. */
const ssSide = s => /^(Ask|Fix) · /.test((s && s.title) || "");
const SS_STALE_DAYS = 7;
const ssStale = s => !ssLive(s.state) && s.updated && (Date.now() - new Date(s.updated)) / 864e5 > SS_STALE_DAYS;
function navSessions(active) {
  const open = localStorage.getItem("lfg.nav.sessions") !== "0";
  const all = (state.navSess || []).filter(x => x.source !== "background");
  const side = all.filter(ssSide), list = all.filter(x => !ssSide(x));
  const cur = active === "sessions" ? (location.hash.split("/")[1] || "") : "";  // "" = new, "all" = the list
  const pinned = list.filter(x => x.pinned), rest = list.filter(x => !x.pinned);
  const live = rest.filter(x => ssLive(x.state)).slice(0, 5), recent = rest.filter(x => !ssLive(x.state)).slice(0, Math.max(0, 5 - live.length));
  const dot = st => st === "needs-you" ? '<span class="ns-dot warn" title="Needs you"></span>' : ssLive(st) ? `<span class="ns-dot${st === "idle" ? "" : " on"}" title="${st === "idle" ? "Waiting for you" : "Working"}"></span>` : "";
  const when = t => { const m = (Date.now() - new Date(t || 0)) / 6e4; return m < 60 ? `${Math.max(1, Math.round(m))}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  const row = x => `<a class="ns-item${x.id === cur ? " on" : ""}" href="#sessions/${esc(x.id)}" title="${esc(x.title)}">${dot(x.state)}${ssLabels(x)}<span class="ns-t" data-ss-name>${esc(x.title)}</span>${ssNavWt(x)}<span class="ns-w">${ssLive(x.state) ? "" : when(x.updated)}</span><button class="ss-dots" data-ss-menu="${esc(x.id)}" title="Pin, tag, rename or delete" aria-label="More for ${esc(x.title)}">⋮</button></a>`;
  return `<div class="ns${open ? " open" : ""}"><div class="ns-head"><a class="${active === "sessions" && !cur ? "on" : ""}" href="#sessions" title="Studio: Claude Code sessions, here">${icon("sessions")}<span>Studio</span>${live.length ? `<span class="ns-n${live.some(x => x.state === "needs-you") ? " warn" : ""}">${live.length}</span>` : ""}</a>
    <button class="ns-btn" data-ns-new title="New session" aria-label="New session">+</button><button class="ns-btn ns-tog" data-ns-toggle aria-expanded="${open}" aria-label="Show Studio sessions">${icon("chev")}</button></div>
    <div class="ns-body">${pinned.length ? `<div class="ns-sub">Pinned</div>${pinned.map(row).join("")}<div class="ns-sub">Recent</div>` : ""}${live.map(row).join("")}${recent.map(row).join("")}${side.length ? `<a class="ns-all ns-side" href="#sessions/all" data-ss-side title="Conversations from Ask LFG and Fix with LFG">Side chats <span class="muted">${side.length}</span></a>` : ""}${list.length ? `<a class="ns-all${cur === "all" ? " on" : ""}" href="#sessions/all">All sessions</a>` : '<span class="ns-empty">No sessions yet</span>'}</div></div>`;
}
/* Renaming a session, in place: the name becomes a box (Enter or clicking away saves, Escape cancels). Saved as
   Claude Code's /rename is, so `claude --resume` and the desktop app show the new name too. */
function renameInPlace(el, id, current) {
  if (el.querySelector("input")) return;
  const was = el.innerHTML, box = document.createElement("input");
  box.type = "text"; box.className = "ss-ren-box"; box.value = current || el.textContent.trim(); box.maxLength = 90;
  box.setAttribute("aria-label", "Session name");
  el.innerHTML = ""; el.append(box); el.classList.add("renaming"); box.focus(); box.select();
  let done = false;
  const end = async keep => {
    if (done) return; done = true;
    const name = box.value.replace(/\s+/g, " ").trim();
    el.classList.remove("renaming");
    if (!keep || !name || name === current) { el.innerHTML = was; return; }
    el.textContent = name;
    const r = await save("sess_rename", { repo: state.repo, id, title: name });
    if (!r.ok) { el.innerHTML = was; return alert(String(r.why || "Not renamed.")); }
    (state.navSess || []).forEach(x => { if (x.id === id) x.title = name; });
    toastText(r.everywhere ? "Renamed (in Claude Code too)" : "Renamed");
    renderNav((location.hash.slice(1) || "").split("/")[0] || "sessions");
    if (location.hash.startsWith("#sessions")) route({ soft: true });
  };
  box.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); end(true); } if (e.key === "Escape") { e.preventDefault(); end(false); } };
  box.onblur = () => end(true);
  box.onclick = e => { e.preventDefault(); e.stopPropagation(); };  // inside a link: don't open the session
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-ss-ren]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const row = b.closest("a"), name = row && $("[data-ss-name]", row), s = (state.navSess || []).find(x => x.id === b.dataset.ssRen);
  if (name) renameInPlace(name, b.dataset.ssRen, s ? s.title : name.textContent.trim());
}, true);
/* Deleting sessions: their transcripts move to ~/.lfg/trash/sessions (Claude Code no longer lists or resumes them),
   after you confirm. Returns true when something was deleted. */
async function ssDelete(ids, title) {
  const one = ids.length === 1, what = one ? `the session “${title || "this session"}”` : plural(ids.length, "session");
  if (!confirm(`Delete ${what}?\n\nClaude Code won't list or resume ${one ? "it" : "them"} any more. The transcript${one ? " is" : "s are"} moved to ~/.lfg/trash/sessions, so ${one ? "it" : "they"} can still be put back by hand.`)) return false;
  const r = await save("sess_delete", { repo: state.repo, ids });
  if (!r.ok) { alert(String(r.why || "Not deleted.").replace(/`/g, "")); return false; }
  const why = (r.skipped || []).map(x => `${x.id.slice(0, 8)}: ${x.why}`).join("\n");
  if (why) alert(`Deleted ${plural(r.deleted, "session")}. Not deleted:\n${why}`); else toastText(`Deleted ${plural(r.deleted, "session")}`);
  loadNavSessions();
  return r.deleted > 0;
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-ss-del]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const row = b.closest("a"), name = row && $("[data-ss-name]", row);
  if (await ssDelete([b.dataset.ssDel], name ? name.textContent.trim() : "")) route({ soft: true });
}, true);
document.addEventListener("click", async e => {
  if (e.target.closest("[data-ss-side]")) { state.ssFilter = "side"; return; }  // the link then routes to the list
  const b = e.target.closest("[data-ss-delside]");
  if (!b) return;
  e.preventDefault();
  const ids = (state.navSess || []).filter(s => ssSide(s) && !ssLive(s.state)).map(s => s.id);
  if (!ids.length) return toast("Nothing to delete: these conversations are still running");
  if (await ssDelete(ids, ids.length + " side chats")) route({ soft: true });
});
/* A session's menu, from the ⋮ that shows on hover or a right-click on its row: Pin, Add tag, Rename, Delete. */
/* Your tags, shown in front of a session's name (the first two in tight rows, then +n). */
function ssLabels(x) {
  const l = (x && x.labels) || [];
  if (!l.length) return "";
  const shown = l.slice(0, 2).map(t => `<span class="ss-lbl" title="Tag">${esc(t)}</span>`).join("");
  return `<span class="ss-lbls">${shown}${l.length > 2 ? `<span class="ss-lbl more" title="${esc(l.slice(2).join(", "))}">+${l.length - 2}</span>` : ""}</span>`;
}
function ssFind(id) { return (state.navSess || []).find(x => x.id === id) || (state.ssAllList || []).find(x => x.id === id); }
async function ssMeta(id, patch) {
  const r = await save("session_meta", Object.assign({ id }, patch));
  if (r && r.ok === false) { toast(r.why || "Not saved"); return; }
  const s = ssFind(id); if (s) Object.assign(s, patch);
  await loadNavSessions();
  if ((location.hash.slice(1) || "").startsWith("sessions")) route({ soft: true });
}
/* Tag a session in place: a tag-shaped box appears in front of its name; Enter adds it, Esc cancels. */
function ssTagInPlace(id, s, row) {
  const name = row && row.querySelector("[data-ss-name]");
  const add = t => { t = (t || "").trim(); if (t) ssMeta(id, { labels: (s.labels || []).concat(t.split(",").map(v => v.trim()).filter(Boolean)) }); };
  if (!name) { add(prompt("Tag this session:", "")); return; }
  row.querySelector(".ss-lbl-in")?.remove();
  const box = document.createElement("input");
  box.className = "ss-lbl ss-lbl-in"; box.placeholder = "tag"; box.maxLength = 24; box.setAttribute("aria-label", "New tag");
  name.before(box);
  const size = () => { box.style.width = Math.max(4, box.value.length + 1) + "ch"; };
  size(); box.focus();
  let done = false;
  const end = save => { if (done) return; done = true; const v = box.value; box.remove(); if (save) add(v); };
  box.oninput = size;
  box.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); end(true); } if (e.key === "Escape") { e.preventDefault(); end(false); } };
  box.onblur = () => end(true);
  box.onclick = e => { e.preventDefault(); e.stopPropagation(); };  // inside a link: don't open the session
}
function ssMenu(id, x, y, anchorRow) {
  document.querySelector(".ss-cmenu")?.remove();
  const s = ssFind(id) || { id, title: "", labels: [] };
  const m = document.createElement("div");
  m.className = "ss-cmenu nav-ctx"; m.setAttribute("role", "menu");
  m.innerHTML = `<div class="ss-cmenu-row"><button role="menuitem" data-a="pin">${s.pinned ? "Unpin" : "Pin"}</button>
    <button role="menuitem" data-a="tag">Tag</button>
    <button role="menuitem" data-a="rename">Edit</button>
    ${ssLive(s.state) ? "" : `<button role="menuitem" class="danger" data-a="delete">Delete</button>`}</div>
    ${(s.labels || []).length ? `<div class="ss-cmenu-tags">${s.labels.map(l => `<button class="ss-lbl" data-a="untag" data-l="${esc(l)}" title="Remove this tag">${esc(l)} ×</button>`).join("")}</div>` : ""}`;
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  const close = () => { m.remove(); document.removeEventListener("mousedown", away, true); };
  const away = e => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener("mousedown", away, true), 0);
  m.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  m.querySelector("button")?.focus();
  m.addEventListener("click", async e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const a = b.dataset.a; close();
    if (a === "pin") return ssMeta(id, { pinned: !s.pinned });
    if (a === "tag") return ssTagInPlace(id, s, anchorRow);
    if (a === "untag") return ssMeta(id, { labels: (s.labels || []).filter(l => l !== b.dataset.l) });
    if (a === "rename") {
      const name = anchorRow && anchorRow.querySelector("[data-ss-name]");
      if (name) return renameInPlace(name, id, s.title || name.textContent.trim());
      const n = prompt("Rename the session:", s.title || ""); if (n && n.trim()) { const r = await save("sess_rename", { repo: state.repo, id, title: n.trim() }); if (r.ok !== false) { loadNavSessions(); route({ soft: true }); } }
      return;
    }
    if (a === "delete" && await ssDelete([id], s.title)) route({ soft: true });
  });
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-ss-menu]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const r = b.getBoundingClientRect();
  ssMenu(b.dataset.ssMenu, r.right - 4, r.bottom + 4, b.closest("a"));
}, true);
document.addEventListener("contextmenu", e => {
  const row = e.target.closest(".ns-item, .ss-row");
  if (!row) return;
  const b = row.querySelector("[data-ss-menu]"); if (!b) return;
  e.preventDefault();
  ssMenu(b.dataset.ssMenu, e.clientX, e.clientY, row);
});
async function loadNavSessions() {
  if (!state.repo) return;
  try { const d = await api("sessions"); state.navSess = d.sessions || []; } catch (e) { return; }
  renderNav((location.hash.slice(1) || "home").split("/")[0]);  // the sessions first: Linear can be slow
  if (state.linearWs === undefined) {  // for links on issue tags; asked once, in the background
    state.linearWs = "";
    api("todos").then(t => { state.linearWs = (t.linear || {}).workspace || ""; }).catch(() => {});
  }
}
/* the sidebar folds to an icon rail (the button left of the breadcrumb, or Cmd/Ctrl+\\); remembered */
function setRail(on) {
  document.body.classList.toggle("rail", on); localStorage.setItem("lfg.side", on ? "rail" : "");
  const b = $("#side-tog"); if (b) { b.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar"); b.title = `${on ? "Expand" : "Collapse"} sidebar (${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl+"}\\)`; b.setAttribute("aria-expanded", String(!on)); }
}
setRail(localStorage.getItem("lfg.side") === "rail");
/* A narrow window folds the sidebar to its icon rail by itself, and unfolds it again when there's room. Your own
   choice (the toggle, ⌘\\) is what comes back on a wide window; resizing never changes it. */
(function autoRail() {
  const NARROW = 1080;
  let auto = false;
  const fit = () => {
    const mine = localStorage.getItem("lfg.side") === "rail";
    if (innerWidth < NARROW && !document.body.classList.contains("rail")) { auto = true; document.body.classList.add("rail"); }
    else if (innerWidth >= NARROW && auto) { auto = false; document.body.classList.toggle("rail", mine); }
  };
  let t = null;
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(fit, 60); });
  fit();
})();
document.addEventListener("click", e => { if (e.target.closest("#side-tog")) setRail(!document.body.classList.contains("rail")); });
document.addEventListener("keydown", e => { if (e.key === "\\" && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); setRail(!document.body.classList.contains("rail")); } });
document.addEventListener("click", e => { if (e.target.closest("[data-stop]")) e.stopPropagation(); }, true);  // a link in a clickable row opens only itself
document.addEventListener("click", e => {
  const t = e.target.closest("[data-ns-toggle], [data-ns-new]");
  if (!t) return;
  e.preventDefault();
  if (t.hasAttribute("data-ns-new")) { state.ssFresh = true; if (location.hash === "#sessions") route(); else location.hash = "#sessions"; return; }
  const box = t.closest(".ns"), open = !box.classList.contains("open");
  box.classList.toggle("open", open); t.setAttribute("aria-expanded", open); localStorage.setItem("lfg.nav.sessions", open ? "1" : "0");
});
function applyPages(d) {
  state.pages = d.pages || NAV.map(p => p[0]);
  const current = (location.hash.slice(1) || "home").split("/")[0];
  renderNav(current);
}
/* Breadcrumb in the top bar: project / page / item. Pages that open an item call crumbs() again with it. */
function crumbs(page, item, itemHref) {
  const parts = [`<span class="crumb-proj">${esc(repoName() || "LFG")}</span>`, `<a href="#${page}">${icon(page)}${esc(TITLES[page] || page)}</a>`];
  if (item) parts.push(itemHref ? `<a href="${itemHref}">${esc(item)}</a>` : `<span>${esc(item)}</span>`);
  $("#crumbs").innerHTML = parts.join('<span class="sep">/</span>');
}
/* code map: build/update from the dashboard (the same background job the hooks start) */
const mapBtn = (st, cls = "btn small") => st === "syncing" ? "" : st === "missing" ? `<button class="${cls} primary" data-map-build="update">Build now</button>`
  : st === "fresh" ? `<button class="${cls}" data-map-build="update" title="Re-check the code for changes">Refresh</button>` : `<button class="${cls}" data-map-build="update">Update now</button>`;
let mapTimer = null, mapWatching = false;
async function buildMap(what, btn) {
  if (btn) { btn.disabled = true; btn.textContent = "Starting…"; }
  const r = await save("graphs_build", { repo: state.repo, what });
  if (!r.ok) { if (btn) { btn.disabled = false; btn.textContent = "Try again"; btn.title = r.why || ""; } alert(r.why || "Couldn't start it."); return; }
  if (what === "docs") { if (btn) btn.textContent = "Started: docs update in the background"; return; }
  mapWatching = true;
  setTimeout(mapStatus, 1500);
}
function wireMap(root) {
  $$("[data-map-build]", root).forEach(b => b.onclick = e => {
    e.preventDefault();
    if (b.dataset.mapBuild === "rebuild" && !confirm("Rebuild the code map from scratch? It runs in the background and can take a few minutes on a big project.")) return;
    buildMap(b.dataset.mapBuild, b);
  });
}
async function mapStatus() {
  const el = $("#map-status");
  clearTimeout(mapTimer);
  if (!state.repo) { el.innerHTML = ""; return; }
  try {
    const g = await api("graphs");
    const [text, t] = say(g.status);
    el.innerHTML = `<span class="map-line">${dot(t)}<span class="label">Code map: ${esc((text || "unknown").toLowerCase())}</span></span>${mapBtn(g.status, "btn tiny")}`;
    el.title = `Code map: ${(text || "unknown").toLowerCase()}. Agents read this map instead of whole files.`;
    wireMap(el);
    if (g.status === "syncing") { mapWatching = true; mapTimer = setTimeout(mapStatus, 4000); }
    else if (mapWatching) {
      mapWatching = false;
      if ((location.hash.slice(1) || "").split("/")[0] === "code") { state.cache = {}; route(); }
    }
  } catch (e) { el.innerHTML = ""; }
}
let renderSeq = 0;
/* Re-draw the current page in place: no loading placeholder, same scroll position, open sections stay open. For
   controls that change one thing on the page (the Usage range); route() is for going to a page. */
function softRoute() { return route({ soft: true }); }
async function route(opts) {
  const soft = !!(opts && opts.soft);
  Object.keys(EXPORTS).forEach(k => { if (k !== "drawer") delete EXPORTS[k]; });
  let [page, ...rest] = (location.hash.slice(1) || "sessions").split("/");
  page = { home: "sessions", lfg: "sessions", overview: "sessions", reviews: "checks", security: "checks", architecture: "code", health: "code", brain: "knowledge", tools: "settings" }[page] || page;
  const key = PAGES[page] ? page : "sessions";
  document.body.classList.toggle("bare", BARE.includes(key));
  wireTourButton(key);
  const arg = rest.join("/");
  renderNav(key);
  crumbs(key);
  document.title = `${TITLES[key]} · LFG`;
  const seq = ++renderSeq, view = $("#view"), y = window.scrollY;
  view.classList.toggle("wide", (key === "review" && !!arg) || key === "sessions");
  view.classList.toggle("studio", key === "sessions");
  view.classList.toggle("ed-full", key === "editor");
  $("#update-banner").hidden = key === "help";  // Help has no update banner; the sidebar shows the version  // fills the window; its own parts scroll
  view.classList.toggle("welcome", key === "onboarding");  // the review screens are two panes: use the width
  const open = soft ? $$("details[open]", view).map((d, i) => d.id || "i" + i) : [];
  if (!soft) view.innerHTML = '<div class="lfg-page-loading" role="status" aria-label="Loading"><span class="lfg-loader lg"></span></div>';
  let html;
  try { html = await PAGES[key](decodeURIComponent(arg)); } catch (e) { html = unavailable({ why: "Couldn't load this page: " + e.message }); }
  if (seq !== renderSeq) return;
  view.innerHTML = html;
  mountTables(view); mountTabs(view); wire(view);
  $$("[data-href]", view).forEach(li => li.onclick = () => (location.hash = li.dataset.href));
  if (key === "onboarding") drawJourney(view);
  if (state.gh && state.gh.starred) $$("[data-gh-star]", view).forEach(b => (b.textContent = "★ Starred, thank you"));
  if (state.pendingTour && state.pendingTour.startsWith("page-")) { const t = state.pendingTour; state.pendingTour = null; setTimeout(() => startTour(t), 400); }
  if (key === "insights") wireInsights(view);
  if (key === "knowledge") wireKnowledgeAdd(view);
  if (key === "docs") wireDocs();
  if (key === "review") wireReview(view);
  if (key === "todos") wireTodos(view);
  if (key === "inbox") wireInbox(view);
  if (key === "conflicts") wireConflicts(view);
  if (key === "lfg") wireLanding(view);
  if (key === "help") wireHelp(view);
  if (key === "sessions") wireSessions(view);
  if (key === "work" && window.wireWork) wireWork(view);
  if (key === "brainpage" && window.wireBrain) wireBrain(view);
  if (key === "connections") { const box = $("#conn-box", view) || view; if (window.wireConnections) wireConnections(box); }
  if (key === "power" && window.wirePower) wirePower(view);
  if (key === "editor" && window.wireEditor) wireEditor(view);
  if (key === "settings") wireSidebarSettings(view);
  if (key === "integrations") {
    const conn = $("#conn-box", view);
    if (conn && window.connectionsBody) window.connectionsBody().then(html => { conn.innerHTML = html; if (window.wireConnections) wireConnections(conn); });
    $$('[data-tabs="integrations"] .tab', view).forEach(t => t.addEventListener("click", () => setTimeout(() => {
      const box = $("#conn-box", view);
      if (box && !box.dataset.loaded && window.connectionsBody) {
        box.dataset.loaded = "1";
        window.connectionsBody().then(html => { box.innerHTML = html; if (window.wireConnections) wireConnections(box); });
      }
    }, 0)));
  }
  if (key === "runs" && !arg) wireRuns(view);
  if (key === "checks") { $$('[data-tabs="checks"] .tab', view).forEach(t => t.addEventListener("click", () => setTimeout(() => wireSonar(view), 0))); wireSonar(view); }
  if (key === "usage") { wireUsage(view); loadHeadroom(); }
  if (soft) {
    $$("details", view).forEach((d, i) => { if (open.includes(d.id || "i" + i)) d.open = true; });
    window.scrollTo(0, y);
  } else if (!arg) window.scrollTo(0, 0);
}
function wireDocs() {
  const body = $("#doc-body");
  wireDocEditor(body);
  $$("[data-doclink]", body).forEach(a => a.onclick = e => {
    e.preventDefault();
    const base = body.dataset.path.split("/").slice(0, -1);
    const target = a.dataset.doclink.split("#")[0];
    const parts = [...base];
    for (const p of target.split("/")) { if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p); }
    location.hash = `#docs/${body.dataset.src}/${encodeURIComponent(parts.join("/"))}`;
  });
  const f = $("#doc-filter");
  if (f) f.oninput = () => {
    const q = f.value.toLowerCase();
    $$(".doc-nav a").forEach(a => (a.style.display = !q || a.textContent.toLowerCase().includes(q) ? "" : "none"));
    $$(".doc-folder").forEach(dt => {
      const hit = $$("a", dt).some(a => a.style.display !== "none") || dt.querySelector("summary").textContent.toLowerCase().includes(q);
      dt.style.display = !q || hit ? "" : "none";
      if (q && hit) { dt.dataset.wasOpen ??= dt.open ? "1" : ""; dt.open = true; } else if (!q && "wasOpen" in dt.dataset) { dt.open = !!dt.dataset.wasOpen; delete dt.dataset.wasOpen; }
    });
  };
  const on = $(".doc-nav a.on");
  if (on) on.scrollIntoView({ block: "nearest" });
}
/* Sessions: Claude Code, run from here. Every session for the project, wherever it was started (here, a terminal,
   the desktop app, LFG's own background runs), read from Claude Code's own transcripts; any of them can be continued
   here. A live session shows what Claude does as readable cards, and asks for your OK with buttons. */
const SS_SRC = { lfg: ["LFG", "on"], terminal: ["Terminal", ""], desktop: ["Desktop app", ""], background: ["Background", "faded"] };
const SS_STATE = { "needs-you": ["Needs you", "warn"], working: ["Working", "ok"], starting: ["Starting", "ok"], idle: ["Waiting for you", "on"], ended: ["Ended", ""], saved: ["", ""] };
const SS_MODES = [["default", "Ask first", "Asks before edits and commands"], ["acceptEdits", "Accept edits", "Edits files, asks before commands"], ["plan", "Plan only", "Reads and plans, changes nothing"]];
const ssLive = st => ["working", "needs-you", "starting", "idle"].includes(st);
const money = v => v == null ? "" : v < 0.01 ? "<$0.01" : usd(v);
let ssPoll = null;

PAGES.sessions = async arg => {
  if (arg === "all") {  // every session for the project, and the worktrees they work in
    const [list, where] = await Promise.all([api("sessions"), api("session_where")]);
    state.sess = { list, d: null, id: null, where };
    state.navSess = list.sessions || [];
    crumbs("sessions", "All sessions", "#sessions/all");
    return `<div class="ss-page">${ssWorktrees(where)}${ssAll(list)}</div>`;
  }
  if (!arg) {  // a new session: the same screen as any session, empty, with the composer at the bottom
    const [sug, where] = await Promise.all([api("session_suggest"), api("session_where")]);
    state.sess = { d: null, id: null, sug, where };
    crumbs("sessions", "New session", "#sessions");
    return `<div class="ss-one">${ssNew(sug)}</div>`;
  }
  const ch = arg.match(/^([0-9a-f-]{36})\/changes$/);
  if (ch) return ssChanges(ch[1]);
  const d = await api("session", { id: arg });
  state.sess = { d, id: arg };
  crumbs("sessions", d && d.available !== false ? d.title : null, `#sessions/${arg}`);
  return d.available === false ? unavailable(d) : `<div class="ss-one${(d.activity || []).length ? " has-act" : ""}">${ssDetail(d)}</div>`;
};

/* tags: one look tells you what a session is about and where it stands */
function ssTagList(x, full) {  // full: the session's own header, where tags can be links (a row is already one)
  const out = [], link = (cls, href, text, title) => full && href ? `<a class="tg ${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer"${title ? ` title="${esc(title)}"` : ""}>${text}</a>` : `<span class="tg ${cls}"${title ? ` title="${esc(title)}"` : ""}>${text}</span>`;
  const [st, tone] = SS_STATE[x.state] || ["", ""]; if (st) out.push(`<span class="tg ${tone}">${st}</span>`);
  if (x.pr) out.push(link(x.pr.state === "MERGED" ? "merged" : x.pr.state === "CLOSED" ? "bad" : "on", x.pr.url, `PR #${x.pr.number}${x.pr.state === "MERGED" ? " · merged" : x.pr.state === "CLOSED" ? " · closed" : ""}`, "Pull request for this branch"));
  (x.issues || []).forEach(k => out.push(link("", state.linearWs ? `https://linear.app/${state.linearWs}/issue/${k}` : "", esc(k), "Linear issue")));
  if (x.branch && x.branch !== "HEAD") out.push(`<span class="brtag" title="Branch">${esc(x.branch)}</span>`);
  if (!full) (x.skills || []).slice(0, 2).forEach(k => out.push(`<span class="tg sk">/${esc(k.replace(/^\//, ""))}</span>`));  // the header keeps to what matters
  const files = Array.isArray(x.files) ? x.files.length : x.files;
  if (files) out.push(full && x.id ? `<a class="ss-chg" href="#sessions/${esc(x.id)}/changes" title="Open every change this session made, as diffs. Select lines there to ask about them or ask for a change.">${icon("diff")}<span>${plural(files, "file")} changed</span>${x.additions || x.deletions ? `<span class="add">+${n_(x.additions)}</span><span class="del">−${n_(x.deletions)}</span>` : ""}<span class="ss-chg-go">View changes${icon("chev")}</span></a>`
    : `<span class="tg" title="${Array.isArray(x.files) ? esc(x.files.join("\n")) : "Files Claude changed"}">${plural(files, "file")} changed</span>`);
  const wts = (x.worktrees || []).length ? x.worktrees : x.worktree_name ? [{ name: x.worktree_name, made: false, exists: true }] : [];
  wts.forEach(w => out.push(`<span class="tg wt${w.exists ? "" : " gone"}" title="${w.made ? "This session made this worktree" : "This session works in this worktree"}${w.exists ? "" : " (since removed)"}">${icon("folder")}${w.made ? "made " : ""}${esc(w.name)}</span>`));
  const [src, stone] = SS_SRC[x.source] || ["", ""]; if (src && !full) out.push(`<span class="tg ${stone}">${src}</span>`);
  return out.join("");
}

function ssNew(sug) {
  const list = (sug && sug.suggestions || []).slice(0, 4);
  return `<header class="ss-head"><div class="grow"><h1 class="ss-title">New session</h1>
      <div class="ss-tags"><span class="tg">${esc(repoName())}</span><span class="brtag" id="ss-branch" title="The branch Claude will work on"></span><span class="tg wt" id="ss-wt-tag" hidden></span></div></div>
      <button class="linkish small" data-ss-resume title="Continue a session from the terminal, the desktop app or an earlier one, by its ID">Resume a session…</button></header>

    <div class="ss-conv ss-empty"><form class="ss-resume" data-ss-resume-form hidden><label for="ss-resume-id">Resume a session instead</label>
      <div class="ss-resume-row"><input type="text" id="ss-resume-id" placeholder="Paste a session ID, or claude --resume …" autocomplete="off" spellcheck="false"><button class="btn small primary">Open</button><button type="button" class="btn small" data-ss-resume-x>Cancel</button></div>
      <p class="muted small">Find it with <code>/status</code> in Claude Code, or in a session's header here. It continues where it left off, in its own folder.</p>
      <div class="ss-resume-out" aria-live="polite"></div></form>${list.length ? `<div class="ss-quick"><span class="muted small">Suggestions</span>${list.map((x, i) => `<button class="chip ss-sug ${x.tone || ""}" data-sug="${i}" title="${esc(x.title)}"><span class="ss-sug-k">${esc(x.skill)}</span>${esc(x.title.length > 56 ? x.title.slice(0, 54) + "…" : x.title)}</button>`).join("")}</div>` : ""}</div>
    ${ssComposer({ isNew: true })}`;
}

function ssAll(list) {
  const f = state.ssFilter || "mine", all = list.sessions || [];
  const stale = all.filter(ssStale), picking = f === "stale";
  const picked = picking ? stale : all.filter(s => f === "all" || (f === "side" ? ssSide(s) : f === "background" ? s.source === "background" : s.source !== "background" && !ssSide(s)));
  const ssPages = Math.max(1, Math.ceil(picked.length / PAGE_SIZE));
  state.ssPage = Math.min(state.ssPage || 0, ssPages - 1);
  const pick = picked.slice(state.ssPage * PAGE_SIZE, state.ssPage * PAGE_SIZE + PAGE_SIZE);
  const day = t => { const d = (Date.now() - new Date(t || 0)) / 864e5; return d < 1 ? "Today" : d < 7 ? "This week" : d < 31 ? "This month" : "Earlier"; };
  const old = pick.filter(ssStale);  // older than a week: these can be picked and deleted together, in any tab
  const gOf = s => s.pinned ? "Pinned" : ssSide(s) && f !== "side" ? "Side chats" : ssLive(s.state) ? "Live here" : day(s.updated);
  const groups = {}; pick.forEach(s => (groups[gOf(s)] = groups[gOf(s)] || []).push(s));
  const del = s => ssLive(s.state) ? "" : `<button class="ss-ren ss-del" data-ss-del="${esc(s.id)}" title="Delete this session" aria-label="Delete ${esc(s.title)}">${icon("trash")}</button>`;
  const box = s => ssStale(s) ? `<label class="rv-check" title="Select to delete (not used for more than ${SS_STALE_DAYS} days)"><input type="checkbox" data-ss-pick="${esc(s.id)}"></label>` : `<span class="rv-check ss-nopick" title="Used in the last ${SS_STALE_DAYS} days"></span>`;
  const row = s => `${old.length ? `<div class="ss-pickrow">${box(s)}` : ""}<a class="ss-row" href="#sessions/${esc(s.id)}" data-title="${esc((s.title + " " + (s.branch || "") + " " + (s.skills || []).join(" ") + " " + (s.issues || []).join(" ")).toLowerCase())}">
      <span class="grow"><span class="ss-row-t">${ssLabels(s)}<span data-ss-name>${esc(s.title)}</span><button class="ss-dots" data-ss-menu="${esc(s.id)}" title="Pin, tag, rename or delete" aria-label="More for ${esc(s.title)}">⋮</button></span><span class="ss-tags">${ssTagList(s)}</span></span>
      <span class="ss-row-m"><span>${ago(s.updated)}</span>${s.cost ? `<span class="ss-row-c">${money(s.cost)}</span>` : ""}</span></a>${old.length ? "</div>" : ""}`;
  const chip = (k, l, n) => `<button class="pill${f === k ? " on" : ""}" data-ss-filter="${k}">${l} <span class="muted">${n}</span></button>`;
  return `<section class="ss-allbox"><div class="ss-all-h"><h1>All sessions</h1><a class="btn primary small" href="#sessions" data-ss-newbtn>New session</a><input type="search" id="ss-find" placeholder="Search by title, branch, skill or issue" autocomplete="off">
      <span class="seg">${chip("mine", "Yours", all.filter(s => s.source !== "background").length)}${chip("background", "Background", all.filter(s => s.source === "background").length)}${all.some(ssSide) ? chip("side", "Side chats", all.filter(ssSide).length) : ""}${chip("all", "All", all.length)}${stale.length || picking ? chip("stale", "Stale", stale.length) : ""}</span></div>
    ${old.length ? `<div class="rv-bulk ss-stalebar"><label class="rv-check"><input type="checkbox" data-ss-all aria-label="Select every session older than a week"></label><span class="muted small">${picking ? `Not touched for more than ${SS_STALE_DAYS} days. Select the ones to delete.` : `${plural(old.length, "session")} here ${old.length === 1 ? "is" : "are"} older than a week: tick them, or the box to select them all, and delete them together.`}</span><span class="grow"></span><button class="btn small danger" data-ss-delsel disabled>${icon("trash")}Delete selected</button></div>`
      : picking ? `<div class="rv-bulk ss-stalebar"><span class="muted small">No session has gone more than ${SS_STALE_DAYS} days without use.</span></div>` : ""}
    <div class="ss-scrollarea">${picking && !stale.length ? "" : ["Pinned", "Live here", "Today", "This week", "This month", "Earlier", "Side chats"].filter(g => groups[g]).map(g => `<div class="ss-grp">${g}${g === "Side chats" || f === "side" && g !== "Live here" ? ` <button class="btn tiny danger" data-ss-delside>${icon("trash")}Delete these</button>` : ""}</div><div class="box ss-list">${groups[g].map(row).join("")}</div>`).join("") || empty("No sessions yet", "Start one from New session. Sessions from your terminal and the desktop app show up here too.")}${pagerHtml("sessions", state.ssPage, ssPages, picked.length)}</div></section>`;
}

function ssComposer(o) {
  const mode = o.mode || localStorage.getItem("lfg.ss.mode") || "default";
  const seg = (name, opts, cur) => `<span class="seg" role="radiogroup" data-seg="${name}">${opts.map(([k, l, tip]) => `<button type="button" role="radio" aria-checked="${k === cur}" class="pill${k === cur ? " on" : ""}" data-v="${k}" title="${esc(tip)}">${l}</button>`).join("")}</span>`;
  const fork = o.fork ? `<div class="ss-forking">${icon("branch")}<span class="grow">New session from ${o.fork.at ? `before <b>“${esc(o.fork.label)}”</b>` : "this whole conversation"}. This one stays as it is.</span><button class="btn small" data-fork-x>Cancel</button></div>` : "";
  return `<div class="ss-comp" id="ss-comp">
    <div class="ss-ac" id="ss-ac" hidden></div>${fork}
    <div class="ss-att" id="ss-att" hidden></div>
    <textarea id="ss-text" rows="1" placeholder="${o.fork ? "What should the new session do?" : o.isNew ? "Describe the task. / for skills, @ for files and folders" : o.saved ? "Write to continue this session here" : "Reply to Claude. / for skills, @ for files"}"></textarea>
    <div class="ss-comp-b"><button type="button" class="icon-btn ss-clip" id="ss-attach" title="Attach files or images. You can also drop them here or paste a screenshot.">${icon("clip")}</button><input type="file" id="ss-file" multiple hidden>
      ${o.isNew ? ssWherePicker() : ""}${o.isNew || o.live ? seg("mode", SS_MODES, mode) : ""}${o.isNew ? modelPicker("", { def: "claude", key: "lfg.ss.model", label: false, title: "The model this session runs on" }) : ""}
      <span class="grow"></span><button class="btn primary small" id="ss-send">${o.fork ? "Start fork" : o.isNew ? "Start" : o.saved ? "Continue here" : "Send"}</button></div></div>`;
}

/* Where a new session works: this checkout, a worktree, an existing branch in a worktree of its own, or a new
   worktree forked from a branch. The dashboard's branch picker chooses the default. */
function ssWherePicker() {
  const w = state.sess.where || {}, cur = w.branch || "", picked = state.branch && state.branch !== "-" ? state.branch : "";
  const wts = (w.worktrees || []).filter(x => x.kind === "lfg" || x.kind === "yours");
  const mainWt = (w.worktrees || []).find(x => x.kind === "main");
  const opts = [["here", `Here · ${cur}${mainWt ? wtPrLabel(mainWt) : ""}`]];
  wts.forEach(x => opts.push([`wt:${x.path}`, `Worktree · ${x.branch || x.name}${wtPrLabel(x)}`]));
  if (picked && picked !== cur && !wts.some(x => x.branch === picked)) opts.push([`br:${picked}`, `New worktree · ${picked}`]);
  opts.push(["new", "New worktree, new branch…"]);
  const pw = wts.find(x => x.branch === picked), def = picked && picked !== cur ? (pw ? `wt:${pw.path}` : `br:${picked}`) : "here";
  const branches = (w.branches || []).slice().sort((a, b) => (b === cur) - (a === cur) || (b === w.default) - (a === w.default) || a.localeCompare(b));
  return `<select id="ss-where" class="ss-sel" aria-label="Where Claude works" title="Where Claude works: this checkout, a worktree, or a new one">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === def ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>
    <span class="ss-newwt" hidden><input type="text" id="ss-wt-name" placeholder="lfg/short-name" autocomplete="off" aria-label="New branch name"><select id="ss-wt-base" class="ss-sel" aria-label="Fork it from" title="Fork it from">${branches.map(b => `<option value="${esc(b)}"${b === (picked || cur) ? " selected" : ""}>from ${esc(b)}</option>`).join("")}</select></span>`;
}
/* the branch the new session will work on, as the picker and the sidebar's branch say */
function ssTarget(root) {
  const w = state.sess.where || {}, v = ($("#ss-where", root) || {}).value || "here";
  if (v === "here") return [w.branch || "", ""];
  if (v.startsWith("wt:")) { const x = (w.worktrees || []).find(t => t.path === v.slice(3)); return [x ? x.branch : "", x ? `worktree ${x.name}` : "worktree"]; }
  if (v.startsWith("br:")) return [v.slice(3), "new worktree"];
  const n = ($("#ss-wt-name", root) || {}).value || "";
  return [n.trim() || "new branch", `new worktree, from ${($("#ss-wt-base", root) || {}).value || ""}`];
}
function ssWhereValue(root) {
  const v = ($("#ss-where", root) || {}).value || "here";
  if (v === "here") return { kind: "here" };
  if (v.startsWith("wt:")) return { kind: "worktree", path: v.slice(3) };
  if (v.startsWith("br:")) return { kind: "branch", branch: v.slice(3) };
  return { kind: "new", branch: $("#ss-wt-name", root).value.trim(), base: $("#ss-wt-base", root).value };
}

/* Worktrees: where each stands against the branch it was forked from, and merging it back (committed work only) */
/* which pull request a worktree works for: a PR review's worktree, or the checkout a PR fix run edited */
function wtPrTags(x) {
  return (x.prs || []).map(p => `<a class="tg ${p.role === "review" ? "on" : "warn"}" href="${esc(p.href)}" title="${p.role === "review" ? `The worktree LFG reviews pull request #${p.n} in` : `${plural(p.runs, "fix run")} for the comments on pull request #${p.n} edited this checkout`}">${p.role === "review" ? `Review of #${p.n}` : `Fixes for #${p.n}`}</a>`).join("");
}
const wtPrLabel = x => (x.prs || []).map(p => p.role === "review" ? ` · review of #${p.n}` : ` · fixes for #${p.n}`).join("");
function ssWorktrees(w) {
  const rows = (w && w.worktrees || []).filter(x => x.kind === "lfg" || x.kind === "yours" || (x.prs || []).length);
  if (!rows.length) return "";
  const byBase = {}; rows.forEach(x => { if (x.base) (byBase[x.base] = byBase[x.base] || []).push(x); });
  const row = x => {
    const can = !x.dirty && x.ahead > 0, why = x.dirty ? `${plural(x.dirty, "uncommitted change")}: commit them in the worktree first` : !x.ahead ? `Nothing to merge into ${x.base}` : `Merge ${plural(x.ahead, "commit")} into ${x.base}`;
    return `<div class="wt-row" data-wt="${esc(x.name)}"><span class="wt-ic">${icon("folder")}</span><span class="grow"><span class="wt-t"><b>${esc(x.name)}</b>${{ lfg: '<span class="tg on">LFG</span>', yours: '<span class="tg">yours</span>', main: '<span class="tg">main checkout</span>', review: '<span class="tg">PR review</span>' }[x.kind] || ""}${wtPrTags(x)}</span>
      <span class="ss-tags"><span class="brtag">${esc(x.branch || "detached")}</span>${x.base ? `<span class="muted small">→ ${esc(x.base)}</span>` : ""}${x.ahead ? `<span class="tg ok">${x.ahead} ahead</span>` : ""}${x.behind ? `<span class="tg">${x.behind} behind</span>` : ""}${x.dirty ? `<span class="tg warn">${x.dirty} uncommitted</span>` : ""}${x.sessions ? `<span class="tg">${plural(x.sessions, "session")}</span>` : ""}</span></span>
      <span class="wt-a">${x.kind === "review" ? "" : `<button class="btn small" data-wt-session="${esc(x.path)}">New session here</button>`}${x.base ? `<button class="btn small" data-wt-merge${can ? "" : " disabled"} title="${esc(why)}">Merge into ${esc(x.base)}</button>` : ""}${x.kind === "lfg" && x.base ? `<button class="btn small" data-wt-merge data-remove${can || (!x.dirty && !x.ahead) ? "" : " disabled"} title="${esc(can ? `Merge into ${x.base}, then remove the worktree and its branch` : !x.dirty ? "Nothing to merge: remove the worktree and its branch" : why)}">${can ? "Merge and remove" : "Remove"}</button>` : ""}</span></div>`;
  };
  const bulk = Object.entries(byBase).filter(([, xs]) => xs.filter(x => x.kind === "lfg").length > 1).map(([b, xs]) => `<div class="wt-bulk"><span class="grow">${plural(xs.filter(x => x.kind === "lfg").length, "LFG worktree")} forked from <b>${esc(b)}</b>. Merge them all back and remove them, here or in a terminal: <code>lfg worktree merge --all --into ${esc(b)} --remove</code></span><button class="btn small" data-wt-all="${esc(b)}">Merge all into ${esc(b)}</button></div>`).join("");
  return `<section class="wt-box"><div class="ss-all-h"><h1>Worktrees</h1><span class="muted small">Branches checked out in their own folders. Only committed work is merged; LFG never commits for you.</span></div>
    <div class="wt-scroll"><div class="box wt-list">${rows.map(row).join("")}</div>${bulk}</div></section>`;
}

/* tools as one readable line each; the input and output open on click */
const TOOL_ICON = { Bash: "code", Read: "docs", Edit: "docs", MultiEdit: "docs", Write: "docs", Grep: "code", Glob: "code", Skill: "skills", Agent: "runs", Task: "runs", WebFetch: "issues", WebSearch: "issues", TodoWrite: "todos", AskUserQuestion: "review" };
const base = p => String(p || "").split("/").pop();
const mcpName = n => { const [, srv, tool] = String(n).split("__"); return [String(srv || "").replace(/^plugin_[^_]+_/, ""), String(tool || "").replace(/_tool$/, "").replace(/_/g, " ")]; };
function toolLine(t) {
  const i = t.input || {}, n = t.name || "?";
  if (n === "Bash") return [`Ran`, `<code>${esc(String(i.command || "").split("\n")[0].slice(0, 140))}</code>`, i.description];
  if (n === "Read") return ["Read", `<code>${esc(base(i.file_path))}</code>`, i.offset ? `from line ${i.offset}` : ""];
  if (n === "Edit" || n === "MultiEdit") return ["Edited", `<code>${esc(base(i.file_path))}</code>`, ""];
  if (n === "Write") return ["Wrote", `<code>${esc(base(i.file_path))}</code>`, `${String(i.content || "").split("\n").length} lines`];
  if (n === "Grep") return ["Searched for", `<code>${esc(i.pattern || "")}</code>`, i.path ? `in ${base(i.path)}` : ""];
  if (n === "Glob") return ["Listed", `<code>${esc(i.pattern || "")}</code>`, ""];
  if (n === "Skill") return ["Used skill", `<b>${esc(i.skill || i.name || "")}</b>`, ""];
  if (n === "Agent" || n === "Task") return ["Sent a subagent", esc(i.description || i.subagent_type || ""), ""];
  if (n === "WebFetch") return ["Fetched", `<code>${esc(i.url || "")}</code>`, ""];
  if (n === "WebSearch") return ["Searched the web for", esc(i.query || ""), ""];
  if (n === "TodoWrite") return ["Updated its to-do list", "", `${(i.todos || []).length} items`];
  if (n === "AskUserQuestion") { const qs = i.questions || []; return ["Asked you", esc(((qs[0] || {}).header || (qs[0] || {}).question || "").slice(0, 120)), qs.length > 1 ? `${qs.length} questions` : ""]; }
  if (n === "ExitPlanMode") return ["Presented a plan", "", t.error ? "you asked for changes" : t.result != null ? "approved" : ""];
  if (/^mcp__/.test(n)) { const [srv, tool] = mcpName(n); return ["Asked", `<b>${esc(srv)}</b>: ${esc(tool)}`, ""]; }
  return [esc(n), "", ""];
}
function toolBody(t) {
  const i = t.input || {};
  let inp = "";
  if ((t.name === "Edit" || t.name === "MultiEdit") && (i.old_string != null || i.edits)) {
    const edits = i.edits || [{ old_string: i.old_string, new_string: i.new_string }];
    inp = `<div class="muted small">${esc(i.file_path || "")}</div>` + edits.slice(0, 4).map(e => `<div class="ss-diff">${String(e.old_string || "").split("\n").slice(0, 12).map(l => `<div class="d-del">- ${esc(l)}</div>`).join("")}${String(e.new_string || "").split("\n").slice(0, 12).map(l => `<div class="d-add">+ ${esc(l)}</div>`).join("")}</div>`).join("");
  } else if (t.name === "Bash") inp = `<pre class="ss-pre">$ ${esc(i.command || "")}</pre>`;
  else if (t.name === "AskUserQuestion") {  // each question with what you picked (Claude Code's result: "Q"="A")
    const got = {}; String(t.result || "").replace(/"([^"]+)"="([^"]*)"/g, (_m, q, a) => { got[q] = a; return ""; });
    return `<div class="ss-qa">${(i.questions || []).map(q => `<div><span class="muted small">${esc(q.header || "")}</span><b>${esc(q.question || "")}</b><span>${got[q.question] != null ? `→ ${esc(got[q.question])}` : t.error ? '<span class="muted">skipped</span>' : '<span class="muted">waiting for you</span>'}</span></div>`).join("")}</div>`;
  } else if (t.name === "ExitPlanMode") return `<div class="md">${md(String(i.plan || ""))}</div>${t.error && t.result ? `<pre class="ss-pre bad">${esc(String(t.result).slice(0, 2000))}</pre>` : ""}`;
  else if (Object.keys(i).length) inp = `<pre class="ss-pre">${esc(JSON.stringify(i, null, 2).slice(0, 4000))}</pre>`;
  const out = t.result != null && t.result !== "" ? `<pre class="ss-pre${t.error ? " bad" : ""}">${esc(String(t.result).slice(0, 6000))}${String(t.result).length > 6000 ? "\n…" : ""}</pre>` : "";
  return inp + out;
}
function ssItems(items, live) {
  let html = "", group = [];
  const flush = last => {
    if (!group.length) return;
    const names = {}; group.forEach(t => { const k = /^mcp__/.test(t.name) ? mcpName(t.name)[0] : t.name; names[k] = (names[k] || 0) + 1; });
    const running = live && last && group.some(t => t.result == null);
    const one = t => { const [verb, what, note] = toolLine(t); return `<details class="ss-tool${t.error ? " bad" : ""}"><summary>${icon(TOOL_ICON[t.name] || (/^mcp__/.test(t.name) ? "integrations" : "code"))}<span class="grow"><span class="ss-verb">${verb}</span> ${what}${note ? ` <span class="muted small">${esc(note)}</span>` : ""}</span>${t.result == null ? (running ? '<span class="spin"></span>' : "") : t.error ? '<span class="tg bad">error</span>' : ""}</summary><div class="ss-tool-b">${toolBody(t)}</div></details>`; };
    html += group.length <= 3 ? `<div class="ss-tools">${group.map(one).join("")}</div>`
      : `<details class="ss-steps"${running ? " open" : ""}><summary><span class="grow">${plural(group.length, "step")} · ${Object.entries(names).map(([k, v]) => `${esc(k)}${v > 1 ? ` ×${v}` : ""}`).join(", ")}</span>${running ? '<span class="spin"></span>' : ""}</summary><div class="ss-tools">${group.map(one).join("")}</div></details>`;
    group = [];
  };
  items.forEach((it, i) => {
    if (it.k === "tool") { group.push(it); return; }
    flush(false);
    if (it.k === "me") html += `<div class="ss-me" data-i="${i}">${(it.images || []).length ? `<div class="ss-imgs">${it.images.map(m => `<button class="ss-img" data-img="${esc(m.u)}:${m.i}" title="Show larger"></button>`).join("")}</div>` : ""}${ssMeText(it) ? `<div class="ss-bub">${ssMeText(it)}</div>` : ""}${ssMsgActions(it, i)}</div>`;
    else if (it.k === "skill") html += `<div class="ss-me" data-i="${i}"><div class="ss-bub skill">${icon("skills")}/${esc(it.name.replace(/^\//, ""))}${it.args ? ` <span>${esc(it.args)}</span>` : ""}</div>${ssMsgActions(it, i)}</div>`;
    else if (it.k === "ai") html += `<div class="ss-ai" data-i="${i}"><span class="ss-ai-av">${icon("sessions")}</span><div class="md">${md(it.text)}</div><div class="ss-msg-a"><button class="ss-ma" data-ss-copy="${i}" title="Copy this answer">${icon("copy")}Copy</button></div></div>`;
    else if (it.k === "note") html += `<div class="ss-note">${esc(it.text)}</div>`;
  });
  flush(true);
  return html;
}
/* what you sent: uploaded files show as chips, the [Image #n] markers as the images themselves */
/* Lines you pointed at from a session's changes: <lfg-lines file lines>…</lfg-lines> becomes a small diff card, and the
   <lfg-note> (the instruction meant for Claude) is hidden. Messages sent before the tags existed read the same way. */
const SS_OLD_REF = /^About `([^`]+)`, (?:lines? )?([\d-]+|removed lines) \(as this session changed them; the file may have moved on since\):\n\n```diff\n([\s\S]*?)\n```\n\n([\s\S]*?)\n\n(?:This is a question: answer it, don't edit any files\.|Make this change to those lines \(read the file first, it may differ from the snippet\)\.)\s*$/;
function ssRefCard(file, lines, body) {
  const lang = hlLang(file), st = { block: null };
  const rows = body.split("\n").map(l => { const t = l[0] === "+" || l[0] === "-" ? l[0] : " "; return `<div class="ss-ref-l ${t === "+" ? "add" : t === "-" ? "del" : ""}"><span class="ss-ref-s">${t === " " ? "" : t}</span><code>${hlLine(t === " " && l[0] !== " " ? l : l.slice(1), lang, st) || " "}</code></div>`; }).join("");
  return `<div class="ss-ref"><div class="ss-ref-h">${icon("diff")}<b title="${esc(file)}">${esc(file.split("/").pop())}</b><span>${/^\d/.test(lines) ? `${lines.includes("-") ? "lines" : "line"} ${esc(lines)}` : esc(lines)}</span></div><div class="ss-ref-b">${rows}</div></div>`;
}
function ssMeText(it) {
  let raw = it.text || "";
  const old = raw.match(SS_OLD_REF);
  if (old) raw = `<lfg-lines file="${old[1]}" lines="${old[2]}">\n${old[3]}\n</lfg-lines>\n\n${old[4]}`;
  const cards = [];
  raw = raw.replace(/<lfg-lines file="([^"]*)" lines="([^"]*)">\n?([\s\S]*?)\n?<\/lfg-lines>\s*/g, (_m, f, l, b) => { cards.push(ssRefCard(f, l, b)); return `\u0000${cards.length - 1}\u0000`; })
    .replace(/\s*<lfg-note>[\s\S]*?<\/lfg-note>\s*/g, "");
  let t = esc(raw).replace(/\u0000(\d+)\u0000/g, (_m, k) => cards[+k]);
  if ((it.images || []).length) t = t.replace(/\[Image #\d+\]\s?/g, "");
  t = t.replace(/@(\/\S*?\/\.lfg\/uploads\/\d{8}\/[0-9a-f]{8}-(\S+))/g, (_m, path, name) => `<span class="ss-file" title="${path}">${icon("docs")}${name}</span>`);
  return t.trim();
}
/* each of your messages: Rewind to before it, Fork from before it (a new session), Copy (as in Claude Code) */
function ssMsgActions(it, i) {
  const rw = it.u ? `<button class="ss-ma" data-rw="${esc(it.u)}" title="Undo the conversation from here, the code Claude changed since, or both">${icon("rewind")}Rewind</button>` : "";
  const fk = it.u && it.p ? `<button class="ss-ma" data-fork="${i}" title="A new session with the conversation up to here; this one stays as it is">${icon("branch")}Fork</button>` : "";
  return `<div class="ss-msg-a">${rw}${fk}<button class="ss-ma" data-ss-copy="${i}" title="Copy">${icon("copy")}Copy</button></div>`;
}
const ssItemText = it => it.k === "skill" ? `/${it.name.replace(/^\//, "")}${it.args ? " " + it.args : ""}` : it.k === "tool" ? `${it.name} ${JSON.stringify(it.input || {})}` : (it.text || "").replace(/\[Image #\d+\]\s?/g, "");
function ssMarkdown(d) {  // Export: the conversation as Markdown, like /export
  const out = [`# ${d.title}`, "", [d.branch && `Branch: ${d.branch}`, d.updated && `Updated: ${new Date(d.updated).toLocaleString()}`, `Session: ${d.id}`].filter(Boolean).join(" · "), ""];
  (d.items || []).forEach(it => {
    if (it.k === "me" || it.k === "skill") out.push(`## You`, "", ssItemText(it), "");
    else if (it.k === "ai") out.push(`## Claude`, "", it.text, "");
    else if (it.k === "tool") { const [verb, what] = toolLine(it); out.push(`- ${verb} ${what.replace(/<[^>]+>/g, "")}${it.error ? " (error)" : ""}`); }
    else if (it.k === "note") out.push("", `*${it.text}*`, "");
  });
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}
function ssDownload(name, text) {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function ssImages(root) {  // images in messages come from the transcript, one request each, kept for the page
  state.ssImg = state.ssImg || {};
  for (const b of $$(".ss-img[data-img]", root)) {
    if (b.firstChild) continue;
    const key = b.dataset.img, [u, i] = key.split(":");
    if (!state.ssImg[key]) { const r = await api("session_image", { id: state.sess.id, u, i }).catch(() => null); if (!r || !r.src) continue; state.ssImg[key] = r.src; }
    const img = new Image(); img.alt = "Image you sent"; img.src = state.ssImg[key]; b.append(img);
  }
}
/* how full the context window is (live sessions; from Claude Code, no API call) */
function ssCtxHtml(c) {
  if (!c || c.percent == null) return "";
  const tip = [`${(c.used || 0).toLocaleString()} of ${(c.max || 0).toLocaleString()} tokens`, ...(c.parts || []).map(p => `${p.name}: ${p.tokens.toLocaleString()}`), c.auto_compact_at ? `Compacts by itself near ${c.auto_compact_at.toLocaleString()}` : "", "Compact it from the ⋯ menu"].filter(Boolean).join("\n");
  return `<span class="ss-ctx${c.percent >= 70 ? " warn" : ""}" title="${esc(tip)}"><i style="--p:${Math.min(100, c.percent)}%"></i>${c.percent}% context</span>`;
}
/* Claude's questions (AskUserQuestion): pick an option per question (or several, for multi-select), or write your
   own answer; it goes back as Claude Code's own picker sends it. Picks survive the page redrawing. */
function ssQuestion(p) {
  const qs = (p.input && p.input.questions) || [], picked = ((state.ssAns = state.ssAns || {})[p.id] = state.ssAns[p.id] || {});
  const one = (q, qi) => {
    const multi = !!q.multiSelect, cur = picked[qi] || { labels: [], other: "" }, name = `q-${p.id}-${qi}`;
    const opt = (o, oi) => `<label class="ss-q-o${cur.labels.includes(o.label) ? " on" : ""}"><input type="${multi ? "checkbox" : "radio"}" name="${esc(name)}" data-q="${qi}" data-opt="${esc(o.label)}"${cur.labels.includes(o.label) ? " checked" : ""}>
      <span class="ss-q-k">${multi ? "" : oi + 1}</span><span class="grow"><b>${esc(o.label)}</b>${o.description ? `<span>${esc(o.description)}</span>` : ""}</span></label>`;
    return `<fieldset class="ss-q" data-qi="${qi}"><legend>${q.header ? `<span class="tg">${esc(q.header)}</span>` : ""}<span class="ss-q-t">${esc(q.question)}</span>${multi ? '<span class="muted small">Pick any</span>' : ""}</legend>
      <div class="ss-q-os">${(q.options || []).map(opt).join("")}
        <label class="ss-q-o ss-q-other${cur.other ? " on" : ""}"><input type="${multi ? "checkbox" : "radio"}" name="${esc(name)}" data-q="${qi}" data-opt="__other"${cur.other ? " checked" : ""}><span class="ss-q-k">${multi ? "" : "✎"}</span><span class="grow"><b>Something else</b><input type="text" class="ss-q-in" data-q-other="${qi}" placeholder="Type your own answer" value="${esc(cur.other)}"></span></label></div></fieldset>`;
  };
  // several questions: one tab each, Next moves on, so the card stays one question tall
  const many = qs.length > 1, tab = Math.min(((state.ssQTab = state.ssQTab || {})[p.id]) || 0, qs.length - 1);
  const tabs = many ? `<div class="ss-q-tabs" role="tablist">${qs.map((q, qi) => `<button type="button" role="tab" class="ss-q-tab${qi === tab ? " on" : ""}" data-q-tab="${qi}" aria-selected="${qi === tab}"><span class="ss-q-done" aria-hidden="true"></span>${esc(q.header || `Question ${qi + 1}`)}</button>`).join("")}</div>` : "";
  return `<div class="ss-ask ss-ask-q${many ? " many" : ""}" data-req="${esc(p.id)}" data-kind="question"><div class="ss-ask-h">${icon("review")}<span class="grow">Claude has ${many ? `${qs.length} questions` : "a question"} for you</span></div>
    ${tabs}${qs.map((q, qi) => one(q, qi).replace("<fieldset ", `<fieldset${many && qi !== tab ? " hidden" : ""} `)).join("")}
    <div class="ss-ask-a">${many ? '<button class="btn small" data-q-back>Back</button><button class="btn primary small" data-q-next>Next</button>' : ""}<button class="btn primary small" data-q-send disabled${many && tab < qs.length - 1 ? " hidden" : ""}>${many ? "Send answers" : "Send answer"}</button><button class="btn small" data-decide="skip" title="Claude carries on with its best guess and says what it assumed">Skip</button><span class="muted small" data-q-left></span></div></div>`;
}
/* Claude's plan (ExitPlanMode): read it, then approve it or say what to change */
function ssPlan(p) {
  return `<div class="ss-ask ss-ask-plan" data-req="${esc(p.id)}" data-kind="plan"><div class="ss-ask-h">${icon("runs")}<span class="grow"><b>Claude's plan</b>, ready for you</span></div>
    <div class="md ss-plan">${md(String((p.input || {}).plan || ""))}</div>
    <textarea class="ss-plan-fb" rows="2" placeholder="What should change? (only needed for Keep planning)"></textarea>
    <div class="ss-ask-a"><button class="btn primary small" data-decide="approve">Approve plan</button><button class="btn small" data-plan-revise>Keep planning</button></div></div>`;
}
function ssPending(d) {
  return (d.pending || []).map(p => {
    if (p.kind === "question") return ssQuestion(p);
    if (p.kind === "plan") return ssPlan(p);
    const t = { name: p.tool, input: p.input }, [verb, what] = toolLine(t), label = /^mcp__/.test(p.tool) ? mcpName(p.tool).join(": ") : p.tool;
    return `<div class="ss-ask" data-req="${esc(p.id)}"><div class="ss-ask-h">${icon("checks")}<span class="grow">Claude wants to <b>${verb.toLowerCase()}</b> ${what}</span></div>
      ${p.description ? `<div class="muted small">${esc(p.description)}</div>` : ""}<div class="ss-tool-b">${toolBody(t)}</div>
      <div class="ss-ask-a"><button class="btn primary small" data-decide="once">Allow once</button>${p.can_remember ? `<button class="btn small" data-decide="always" title="Saved in your Claude Code settings, like choosing it in a terminal">Always allow ${esc(label)}</button>` : ""}<button class="btn small" data-decide="session">Allow for this session</button><button class="btn small bad" data-decide="deny">Deny</button></div></div>`;
  }).join("");
}
function ssFollowups(d) {
  if (d.state !== "idle" || d.pending && d.pending.length) return "";
  const out = [];
  if ((d.files || []).length) { out.push(["/lfg:check", "Check these changes", "/lfg:check the changes from this session"]); out.push(["/lfg:review-coach", "Review the changes", "/lfg:review-coach review the changes from this session"]); }
  if (d.pr && d.pr.state === "OPEN" && (d.files || []).length) out.push(["/lfg:ship", `Get PR #${d.pr.number} ready`, `/lfg:ship PR #${d.pr.number}`]);
  out.push(["", "Summarize what changed", "Summarize what you changed in this session and anything left to do, in a few bullets."]);
  return `<div class="ss-follow"><span class="muted small">Next</span>${out.map(([k, l, p]) => `<button class="chip" data-follow="${esc(p)}">${k ? `<span class="ss-sug-k">${esc(k)}</span>` : ""}${esc(l)}</button>`).join("")}</div>`;
}
/* Messages you just sent show at once, marked "sending", until the session's transcript has them (Claude Code writes
   a message there only when it takes it in). Matched by text against your messages after the one before sending. */
function ssSentPending(d) {
  const box = (state.ssSent = state.ssSent || {})[d.id];
  if (!box || !box.length) return [];
  const mine = (d.items || []).filter(it => it.k === "me" || it.k === "skill").length;
  const seen = (d.items || []).filter(it => it.k === "me").slice(-10).map(it => String(it.text || "").trim());
  const queued = (d.queued || []).map(q => String(q || "").trim());
  state.ssSent[d.id] = box.filter(m => mine <= m.before || !(seen.includes(m.text) || queued.includes(m.text)))
    .filter(m => !queued.includes(m.text) && Date.now() - m.at < 120000);
  return state.ssSent[d.id];
}
function ssConv(d) {
  const live = ssLive(d.state);
  return `${ssItems(d.items || [], live)}${ssSentPending(d).map(m => `<div class="ss-me"><div class="ss-bub">${esc(m.text)}<span class="muted small"> · sending…</span></div></div>`).join("")}${(d.queued || []).map(q => `<div class="ss-me"><div class="ss-bub queued">${esc(q)}<span class="muted small"> · goes in when Claude is ready</span></div></div>`).join("")}
    ${ssPending(d)}${d.state === "working" || d.state === "starting" ? `<div class="ss-working"><span class="ss-pulse"></span> Claude is working… <button class="btn small" data-ss-interrupt>Stop</button></div>` : d.state === "needs-you" ? `<div class="ss-working"><span class="muted small">Waiting for your answer above.</span> <button class="btn small" data-ss-interrupt title="Say no to what's open and stop this turn">Stop</button></div>` : ""}
    ${d.error ? `<div class="callout bad small">${fmtWhy(d.error)}</div>` : ""}${ssFollowups(d)}${!(d.items || []).length && !live ? empty("Nothing to show", "This session has no messages yet.") : ""}`;
}
function ssHead(d) {
  const model = String(d.model || "").replace(/^claude-/, "").replace(/-(\d)-(\d)$/, " $1.$2").replace(/^./, c => c.toUpperCase());
  return `<div class="grow"><h1 class="ss-title" title="Click to rename" data-ss-rename>${ssLabels(d)}${esc(d.title)}</h1>
      <div class="ss-tags">${ssTagList(d, true)}</div></div>
    <div class="ss-head-a">${ssLive(d.state) ? ssCtxHtml((state.ssCtx || {})[d.id]) : ""}${d.cost ? `<span class="ss-cost" title="${esc(["What this session has cost so far", model, d.via === "headroom" ? "via Headroom" : "", SS_SRC[d.source] ? "Started from: " + SS_SRC[d.source][0] : ""].filter(Boolean).join("\n"))}">${money(d.cost)}</span>` : ""}${ssLive(d.state) ? `<button class="btn small" data-ss-end title="End the Claude Code process; you can continue the session later">End</button>` : ""}
      <button class="icon-btn ss-more" data-ss-more aria-haspopup="menu" aria-expanded="false" title="More">${icon("more")}</button>
      <div class="ss-menu" role="menu" hidden>
        <button role="menuitem" data-menu="fork">${icon("branch")}Fork session</button>
        <button role="menuitem" data-menu="compact">${icon("compress")}Compact conversation</button>
        <hr><button role="menuitem" data-menu="export">${icon("download")}Export as Markdown</button>
        <button role="menuitem" data-menu="resume">${icon("terminal")}Copy terminal command</button>
        <button role="menuitem" data-menu="rename">${icon("docs")}Rename</button>
        ${ssLive(d.state) ? "" : `<hr><button role="menuitem" class="danger" data-menu="delete">${icon("trash")}Delete session</button>`}</div></div>`;
}
function ssDetail(d) {
  const live = ssLive(d.state), fork = state.ssFork && state.ssFork.sid === d.id ? state.ssFork : null;
  return `<header class="ss-head" id="ss-head">${ssHead(d)}</header>
    <div class="ss-conv${d.state === "working" || d.state === "starting" || (d.pending || []).length ? " ss-busy" : ""}" id="ss-conv">${ssConv(d)}</div>
    ${ssComposer({ live, saved: !live, mode: d.mode, fork })}
    <aside class="ss-act" id="ss-act" aria-label="Running in the background" aria-live="polite">${ssAct(d)}</aside>`;
}

/* Beside the conversation: the subagents and background commands this session has going, so you can see Claude
   isn't idle (or that something is still running after it went quiet). Running first, then what just finished. */
const SS_ACT = { running: ["Running", "run"], quiet: ["No news for 15 min", "quiet"], done: ["Done", "ok"], failed: ["Failed", "bad"], stopped: ["Stopped", "off"] };
function ssAct(d) {
  const xs = (d.activity || []).slice().sort((a, b) => (a.status === "running" ? 0 : a.status === "quiet" ? 1 : 2) - (b.status === "running" ? 0 : b.status === "quiet" ? 1 : 2));
  if (!xs.length) return "";
  // an accordion: the panel folds to its header line, and each item folds to one line (its details on open).
  // What's open is kept across the page's refreshes, and the panel's fold in this browser.
  const open = state.ssActOpen = state.ssActOpen || new Set();
  let shut = false; try { shut = localStorage.getItem("lfg.ssAct.shut") === "1"; } catch (e) { /* private window */ }
  const n = xs.filter(a => a.status === "running").length, done = xs.length - n;
  const row = a => {
    const [word, cls] = SS_ACT[a.status] || [a.status, "off"];
    const kind = a.kind === "agent" ? `${a.type ? esc(a.type) : "Subagent"}${a.background ? " · background" : ""}` : a.kind === "command" ? "Background command" : `Background ${esc(a.tool || "task")}`;
    const when = a.status === "running" || a.status === "quiet" ? `started ${ago(a.started)}` : ago(a.ended);
    return `<details class="ss-act-i ${cls}" data-act="${esc(a.id)}"${open.has(a.id) ? " open" : ""}><summary><span class="ss-act-dot" aria-hidden="true"></span><b title="${esc(a.label)}">${esc(a.label)}</b><span class="ss-act-st">${word === "Running" ? (a.steps ? plural(a.steps, "step") : "") : word}</span><span class="ss-act-chev">${icon("chev")}</span></summary>
      <div class="ss-act-d"><div class="ss-act-k">${icon(a.kind === "agent" ? "agent" : "terminal")}<span>${kind}</span></div>
      ${a.now && (a.status === "running" || a.status === "quiet") ? `<span class="ss-act-now" title="${esc(a.now)}">${esc(a.now)}</span>` : ""}
      ${a.summary && a.status !== "running" ? `<span class="ss-act-now" title="${esc(a.summary)}">${esc(a.summary)}</span>` : ""}
      <span class="ss-act-m">${a.steps ? `${plural(a.steps, "step")} · ` : ""}${when}</span></div></details>`;
  };
  return `<button type="button" class="ss-act-h" data-act-fold aria-expanded="${!shut}"><span class="ss-act-chev">${icon("chev")}</span><b>${n ? `${n} running` : "Background work"}</b><span class="muted small">${[n ? "" : "nothing running", done ? `${done} finished` : ""].filter(Boolean).join(" · ")}</span></button>
    <div class="ss-act-list"${shut ? " hidden" : ""}>${xs.map(row).join("")}</div>`;
}
/* the accordion's clicks: delegated, so they keep working after each refresh redraws the panel */
function wireAct(box) {
  if (!box || box.dataset.wired) return;
  box.dataset.wired = "1";
  box.addEventListener("click", e => {
    const h = e.target.closest("[data-act-fold]");
    if (!h) return;
    const list = $(".ss-act-list", box), shut = !list.hidden;
    list.hidden = shut; h.setAttribute("aria-expanded", String(!shut));
    try { localStorage.setItem("lfg.ssAct.shut", shut ? "1" : "0"); } catch (err) { /* private window */ }
  });
  box.addEventListener("toggle", e => {
    const it = e.target.closest && e.target.closest("[data-act]");
    if (!it) return;
    const open = state.ssActOpen = state.ssActOpen || new Set();
    it.open ? open.add(it.dataset.act) : open.delete(it.dataset.act);
  }, true);
}

/* a file for a message: big images are scaled down first (to 2000px and under ~3.5 MB, as Claude Code does) */
async function ssPrepFile(f) {
  let blob = f, type = f.type || "";
  if (/^image\/(png|jpeg|webp)$/.test(type)) {
    const img = await createImageBitmap(f).catch(() => null);
    if (img && (Math.max(img.width, img.height) > 2000 || f.size > 3.5e6)) {
      const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.88)); type = "image/jpeg";
    }
  }
  if (blob.size > 20 * 1024 * 1024) throw new Error("files can be up to 20 MB");
  const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("couldn't read it")); r.readAsDataURL(blob); });
  return { type, data: url.slice(url.indexOf(",") + 1), thumb: /^image\/(png|jpeg|gif|webp)$/.test(type) ? url : "" };
}

/* the composer: / for skills, @ for files and folders, ↑↓ to pick, Enter or Tab to take, Escape to close */
const SK_GROUP = { plugin: "LFG and plugins", project: "This project", personal: "Your skills", builtin: "Claude Code" };
async function ssSkills() {
  if (!state.ssSkillList || state.ssSkillRepo !== state.repo) {
    const [d, c] = await Promise.all([api("allskills"), api("session_commands").catch(() => ({ commands: [] }))]);
    const skills = (d.skills || []).filter(x => x.invoke).map(x => ({ v: x.invoke, d: x.description || "", g: SK_GROUP[x.source] || "Other", lfg: /^\/lfg:/.test(x.invoke) }));
    const have = new Set(skills.map(x => x.v));
    const cmds = (c.commands || []).filter(x => !have.has(x.v)).map(x => ({ v: x.v, d: x.d || "", g: x.g || "Claude Code", lfg: false }));
    const order = g => ["LFG and plugins", "Plugin commands", "This project", "This project's commands", "Your skills", "Your commands", "Claude Code"].indexOf(g) + 1 || 9;
    state.ssSkillList = skills.concat(cmds).sort((a, b) => (b.lfg - a.lfg) || order(a.g) - order(b.g) || a.g.localeCompare(b.g) || a.v.localeCompare(b.v));
    state.ssSkillRepo = state.repo;
  }
  return state.ssSkillList;
}
function ssAutocomplete(ta, box) {
  let items = [], at = 0, tok = null, timer = null, total = 0;
  const close = () => { box.hidden = true; items = []; tok = null; };
  const paint = () => {
    if (!tok) return close();
    box.hidden = false;
    const head = tok.kind === "/" ? `<b>Skills and commands</b><span>${items.length} · type to filter</span>` : `<b>Files and folders</b><span>${total > items.length ? `${items.length} of ${total} · keep typing to narrow` : `${items.length} found`}</span>`;
    let group = "";
    box.innerHTML = `<div class="ss-ac-h">${head}<span class="grow"></span><span class="ss-keys"><kbd>↑</kbd><kbd>↓</kbd> choose <kbd>↵</kbd> add <kbd>esc</kbd> close</span></div><div class="ss-ac-l">${items.length ? items.map((x, i) => {
      const g = x.g && x.g !== group ? (group = x.g, `<div class="ss-ac-g">${esc(x.g)}</div>`) : "";
      const isDir = tok.kind === "@" && x.v.endsWith("/"), name = tok.kind === "@" ? x.v.replace(/\/$/, "").split("/").pop() + (isDir ? "/" : "") : x.v, dir = tok.kind === "@" ? x.v.replace(/\/$/, "").split("/").slice(0, -1).join("/") : "";
      return `${g}<button type="button" class="ss-ac-i${i === at ? " on" : ""}" data-i="${i}">${tok.kind === "@" ? `<span class="ss-ac-ic">${icon(isDir ? "folder" : "docs")}</span>` : ""}<span class="ss-ac-t"><b>${esc(name)}</b>${tok.kind === "@" ? (dir ? `<span>${esc(dir)}</span>` : "") : x.d ? `<span>${esc(x.d.slice(0, 110))}</span>` : ""}</span></button>`;
    }).join("") : `<div class="ss-ac-none">${tok.kind === "/" ? "No skill matches that." : "No file or folder matches that."}</div>`}</div>`;
    $$(".ss-ac-i", box).forEach(b => b.onmousedown = e => { e.preventDefault(); take(+b.dataset.i); });
    const on = $(".ss-ac-i.on", box); if (on) on.scrollIntoView({ block: "nearest" });
  };
  const take = i => {
    const x = items[i]; if (!x || !tok) return;
    const before = ta.value.slice(0, tok.start), after = ta.value.slice(ta.selectionStart);
    const ins = (tok.kind === "@" ? "@" + x.v : x.v) + (tok.kind === "@" && x.v.endsWith("/") ? "" : " ");
    ta.value = before + ins + after; ta.selectionStart = ta.selectionEnd = before.length + ins.length; ta.focus();
    if (tok.kind === "@" && x.v.endsWith("/")) { update(); return; }  // a folder: keep going inside it, or press space
    close(); ta.dispatchEvent(new Event("input"));
  };
  const update = async () => {
    const upto = ta.value.slice(0, ta.selectionStart), m = /(^|\s)([/@])([^\s]*)$/.exec(upto);
    if (!m) return close();
    const mine = tok = { kind: m[2], start: upto.length - m[3].length - 1, q: m[3].toLowerCase() };
    if (mine.kind === "/") {
      if (mine.q.includes("/")) return close();  // a path like /tmp/x, not a skill
      const found = (await ssSkills()).filter(x => (x.v + " " + x.d).toLowerCase().includes(mine.q));
      if (tok !== mine) return;  // the text moved on while the list loaded
      items = found; total = found.length; at = 0; return paint();
    }
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const r = await api("session_files", { q: mine.q });
      if (tok !== mine) return;
      items = (r.files || []).map(f => ({ v: f })); total = r.total || items.length; at = 0; paint();
    }, 120);
  };
  ta.addEventListener("input", update);
  ta.addEventListener("click", update);
  ta.addEventListener("keydown", e => {
    if (box.hidden || !items.length) { if (!box.hidden && e.key === "Escape") { e.preventDefault(); close(); } return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; $$(".ss-ac-i", box).forEach((b, i) => b.classList.toggle("on", i === at)); $(".ss-ac-i.on", box).scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); take(at); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  }, true);
  box.addEventListener("mousedown", e => e.preventDefault());  // scrolling or clicking the list keeps the cursor in the text
  ta.addEventListener("blur", () => setTimeout(close, 150));
}

/* Studio screens fill the window exactly: the page never scrolls, their own parts do */
function ssFit(root) {
  const box = $(".ss-one, .ss-page", root), view = $("#view");
  if (!box) return;
  window.scrollTo(0, 0);
  // Text size zooms #view: the box's position is measured on screen, but --ss-h is set in the zoomed CSS pixels
  const zoom = parseFloat(getComputedStyle(view).zoom) || 1, pad = (parseFloat(getComputedStyle(view).paddingBottom) || 0) * zoom;
  box.style.setProperty("--ss-h", Math.max(360, Math.floor((window.innerHeight - termH() - box.getBoundingClientRect().top - pad - 2) / zoom)) + "px");
}
window.addEventListener("resize", () => { if ((location.hash.slice(1) || "").split("/")[0] === "sessions") ssFit(document); });

/* What one session changed: every file it edited or created, as diffs, from its own transcript. The same diff view as
   Reviews (file tree, folding, filter), read-only. Shell commands that may also have changed files are listed. */
async function ssChanges(id) {
  const into = state.branch && state.branch !== "-" ? state.branch : "";
  const [c, d] = await Promise.all([api("session_changes", { id, into }), api("session", { id }).catch(() => ({}))]);
  state.sess = { d: null, id: null, changes: true };
  crumbs("sessions", d && d.title ? d.title : "Session", `#sessions/${id}`);
  const back = `<a class="btn small" href="#sessions/${esc(id)}">${icon("back")}Back to the session</a>`;
  if (!c || c.available === false) return `<div class="ssc">${back}${unavailable(c || {})}</div>`;
  // files outside the project (scratch notes, another repo) go under their own folder in the tree
  // files in one of the repo's worktrees go under that worktree's folder (the server names them <worktree>/<path>)
  const files = c.files.map(f => f.outside ? Object.assign({}, f, { path: "Outside this project/" + f.path.split("/").pop(), full: f.path }) : f);
  const wtBox = (c.worktrees || []).length ? `<div class="box ssc-wt">${c.worktrees.map(w => {
    const why = w.branch === w.into ? `This worktree is on ${w.into} itself` : w.dirty && !w.ahead ? `${plural(w.dirty, "uncommitted change")}: commit them in the worktree first (a merge only takes commits)` : !w.ahead ? `Everything committed here is already in ${w.into}` : "";
    const st = w.branch === w.into ? "" : w.ahead ? tagHtml(`${plural(w.ahead, "commit")} not in ${w.into}`, "warn") : w.dirty ? tagHtml("nothing committed yet", "") : tagHtml(`merged into ${w.into}`, "ok");
    return `<div class="ssc-wt-row" data-wt="${esc(w.name)}"><span class="wt-ic">${icon("folder")}</span><span class="grow"><b>${esc(w.name)}</b> <span class="brtag">${esc(w.branch || "detached")}</span> ${st}${w.dirty ? tagHtml(`${w.dirty} uncommitted`, "") : ""}</span>
      ${w.branch && w.branch !== w.into ? `<button class="btn small" data-ssc-merge="${esc(w.into)}"${why ? ` disabled title="${esc(why)}"` : ` title="Merge the committed work on ${esc(w.branch)} into ${esc(w.into)}"`}>${w.ahead || w.dirty ? `Merge into ${esc(w.into)}` : `In ${esc(w.into)}`}</button>` : ""}</div>`; }).join("")}
    <p class="muted small">Files this session changed in a worktree are under that worktree's folder below. Merging takes only committed work, into ${into ? "the branch picked in the sidebar" : "the branch checked out now"}.</p></div>` : "";
  state.sscFiles = Object.fromEntries(files.map(f => [f.path, f.full || f.path]));  // shown path -> the real one
  state.dfOpen = { n: "ss-" + id, paths: [], shut: [], filter: "" };
  const total = files.reduce((a, f) => a + f.hunks.reduce((b, h) => b + h.lines.length, 0), 0);
  const body = files.map((f, i) => diffFile(f, i, [], total <= 3000 || i < 4)).join("");
  const shell = c.shell.length ? `<details class="box ssc-sh"><summary><b>${plural(c.shell.length, "shell command")}</b> that can also change files <span class="muted small">(sed, scripts, installs, formatters: these aren't recorded as edits, so check git for what they did)</span></summary>
    <ul>${c.shell.slice().reverse().map(x => `<li><code>${esc(x.command)}</code><span class="muted small">${ago(x.ts)}</span></li>`).join("")}</ul></details>` : "";
  return `<div class="ssc"><div class="ssc-h">${back}<div class="grow"><h1>What this session changed</h1>
      <p class="muted">${esc(d && d.title || "")}${d && d.title ? " · " : ""}${plural(files.length, "file")} · <span class="add">+${n_(c.additions)}</span> <span class="del">−${n_(c.deletions)}</span> · from the session's own record, so it shows exactly what Claude edited here, even after commits</p></div></div>
    ${wtBox}${shell}
    ${files.length ? `<p class="muted small df-note">Drag down the line numbers, or click one and shift-click another, to ask about those lines or ask for a change. It goes into this same session, with the file and lines pointed out.</p>` : ""}
    ${files.length ? `<div class="df"><aside class="df-side"><div class="df-filter"><input type="search" id="df-filter" placeholder="Filter files…" aria-label="Filter files"></div>
      <div class="df-sum">${plural(files.length, "file")} · <span class="add">+${n_(c.additions)}</span> <span class="del">−${n_(c.deletions)}</span></div>
      <div class="df-tree" id="df-tree">${diffTree(files, {})}</div></aside><div class="df-main">${body}</div></div>` : empty("No file edits in this session", "Claude didn't edit or create files here. Shell commands, if any, are listed above.")}</div>`;
}
function wireSessChanges(root) {
  const id = (location.hash.match(/^#sessions\/([0-9a-f-]{36})\/changes/) || [])[1];
  $$("[data-ssc-merge]", root).forEach(b => b.onclick = async () => {
    const name = b.closest("[data-wt]").dataset.wt, into = b.dataset.sscMerge;
    if (!confirm(`Merge the committed work in ${name} into ${into}?\n\nUncommitted changes stay in the worktree.`)) return;
    const body = { repo: state.repo, name, into_branch: into };
    b.disabled = true; b.textContent = "Merging…";
    let r = await save("wt_merge", body);
    if (r.ok && r.needs_merge_commit) {
      if (!confirm(r.why + `\n\nThis creates a merge commit on ${into}.`)) { route({ soft: true }); return; }
      r = await save("wt_merge", Object.assign({ merge_commit: true }, body));
    }
    if (!r.ok) alert(String(r.why || "Not merged.").replace(/`/g, ""));
    else toastText(r.commits ? `Merged ${plural(r.commits, "commit")} into ${r.into} (${r.how})` : "Nothing to merge");
    route({ soft: true });
  });
  // select lines (drag down the numbers, or click then shift-click), then ask about them or ask for an edit: it goes
  // into this same session as the next message, with the file, the lines and what they say, so Claude knows exactly
  // what you mean
  let sel = null, dragging = false;
  const rowsOf = table => $$(".df-l", table);
  const range = () => { const rows = rowsOf(sel.table), i = rows.indexOf(sel.a), j = rows.indexOf(sel.b); return rows.slice(Math.min(i, j), Math.max(i, j) + 1); };
  const clear = () => $$(".df-l.sel", root).forEach(r => r.classList.remove("sel"));
  const mark = () => { clear(); if (sel) range().forEach(r => r.classList.add("sel")); };
  const compose = () => {
    $$(".df-compose", root).forEach(r => r.remove());
    if (!sel || !id) return;
    const rows = range(), path = state.sscFiles[sel.table.dataset.path] || sel.table.dataset.path;
    const nums = rows.map(r => +(r.dataset.k.startsWith("R") ? r.dataset.k.slice(1) : NaN)).filter(n => !isNaN(n));
    const where = nums.length ? (nums[0] === nums[nums.length - 1] ? `line ${nums[0]}` : `lines ${nums[0]}-${nums[nums.length - 1]}`) : "removed lines";
    const tr = document.createElement("tr");
    tr.className = "df-compose";
    tr.innerHTML = `<td colspan="4"><div class="th th-ask"><div class="th-h"><span class="th-lines">${icon("review")}${esc(path.split("/").pop())}, ${esc(where)} · goes to this session</span></div>
      <textarea rows="3" placeholder="Ask about these lines, or say what to change: rename this, handle the empty case, why a sliding window?"></textarea>
      <div class="df-reply"><span class="muted small">⌘ Enter asks · Claude gets the file, the lines and this text</span><span class="grow"></span><button class="btn small" data-ssc-cancel>Cancel</button><button class="btn small" data-ssc-send="ask">Ask</button><button class="btn small primary" data-ssc-send="edit">Make this change</button></div></div></td>`;
    rows[rows.length - 1].after(tr);
    const ta = $("textarea", tr); ta.focus();
    const cancel = () => { sel = null; clear(); tr.remove(); };
    ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $('[data-ssc-send="ask"]', tr).click(); if (e.key === "Escape") cancel(); };
    $("[data-ssc-cancel]", tr).onclick = cancel;
    $$("[data-ssc-send]", tr).forEach(b => b.onclick = async () => {
      if (!ta.value.trim()) return ta.focus();
      const snippet = rows.slice(0, 80).map(r => { const t = r.classList.contains("add") ? "+" : r.classList.contains("del") ? "-" : " "; return t + ($(".df-c", r) || r.lastElementChild).textContent; }).join("\n");
      const edit = b.dataset.sscSend === "edit";
      // Claude gets the file, the lines and an instruction; the chat shows only the lines (as a diff) and your words
      const span = where.replace(/^lines? /, "");
      const text = `<lfg-lines file="${path.replace(/"/g, "")}" lines="${span}">\n${snippet}${rows.length > 80 ? "\n… (" + (rows.length - 80) + " more lines selected)" : ""}\n</lfg-lines>\n\n${ta.value.trim()}\n\n<lfg-note>${edit ? `Make this change to ${where} of ${path} (read the file first: the lines above are as this session changed them, and it may differ now).` : `This is a question about ${where} of ${path}, as this session changed them (the file may differ now): answer it, don't edit any files.`}</lfg-note>`;
      $$("[data-ssc-send]", tr).forEach(x => (x.disabled = true)); b.textContent = "Sending…";
      const st = await api("session", { id }).catch(() => null);
      if (!st || !ssLive(st.state)) { const r = await save("sess_resume", { repo: state.repo, id }); if (!r.ok) { b.disabled = false; b.textContent = edit ? "Make this change" : "Ask"; return alert(String(r.why || "Couldn't start the session.")); } }
      const r = await save("sess_say", { repo: state.repo, id, text });
      if (!r.ok) { $$("[data-ssc-send]", tr).forEach(x => (x.disabled = false)); b.textContent = edit ? "Make this change" : "Ask"; return alert(String(r.why || "Couldn't send it.")); }
      location.hash = `#sessions/${id}`;  // watch the answer in the conversation
    });
  };
  $$("[data-df-pick]", root).forEach(el => el.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const tr = el.closest(".df-l"), table = el.closest(".df-t");
    if (e.shiftKey && sel && sel.table === table) sel.b = tr; else sel = { table, a: tr, b: tr };
    dragging = true; mark();
  }));
  $$(".df-t", root).forEach(table => table.addEventListener("mouseover", e => {
    if (!dragging || !sel || sel.table !== table) return;
    const tr = e.target.closest(".df-l");
    if (tr && tr !== sel.b) { sel.b = tr; mark(); }
  }));
  const up = () => { if (!dragging) return; dragging = false; compose(); };
  document.removeEventListener("mouseup", state.dfUp || (() => {}));
  state.dfUp = up; document.addEventListener("mouseup", up);

  $$("[data-df-dir]", root).forEach(a => a.onclick = e => { e.preventDefault(); a.parentNode.classList.toggle("shut"); });
  $$("[data-df-goto]", root).forEach(a => a.onclick = e => { e.preventDefault(); $$(".df-leaf.on", root).forEach(x => x.classList.remove("on")); a.classList.add("on"); const f = $(`#df-f${a.dataset.dfGoto}`, root); f.open = true; f.scrollIntoView({ block: "start", behavior: "smooth" }); });
  const filt = $("#df-filter", root);
  if (filt) filt.oninput = () => {
    const q = filt.value.trim().toLowerCase();
    $$(".df-leaf", root).forEach(a => { a.hidden = !!q && !a.dataset.name.includes(q); });
    $$(".df-dir", root).slice().reverse().forEach(dir => { dir.hidden = !!q && !$$(".df-leaf", dir).some(a => !a.hidden); if (q) dir.classList.remove("shut"); });
  };
}

/* New session → Resume a session: paste an ID (or `claude --resume <id>`, or a transcript path); it opens in its own
   project, ready to continue. */
function wireResume(root) {
  const btn = $("[data-ss-resume]", root), form = $("[data-ss-resume-form]", root);
  if (!btn || !form) return;
  const box = $("#ss-resume-id", form), out = $(".ss-resume-out", form);
  btn.onclick = () => { form.hidden = !form.hidden; if (!form.hidden) box.focus(); };
  $("[data-ss-resume-x]", form).onclick = () => { form.hidden = true; out.innerHTML = ""; };
  box.onkeydown = e => { if (e.key === "Escape") { e.stopPropagation(); form.hidden = true; } };
  form.onsubmit = async e => {
    e.preventDefault();
    if (!box.value.trim()) return box.focus();
    out.innerHTML = '<span class="spin"></span> Looking for it…';
    const r = await api("session_find", { q: box.value });
    const card = `<div class="ss-resume-hit"><b>${esc(r.title || "")}</b><span class="muted small">${r.branch ? `<span class="brtag">${esc(r.branch)}</span> · ` : ""}${r.updated ? `last active ${ago(r.updated)}` : ""}${r.cwd ? ` · <code title="${esc(r.cwd)}">${esc(r.cwd.split("/").slice(-2).join("/"))}</code>` : ""}</span></div>`;
    if (!r.found) { out.innerHTML = `<span class="td-err">${fmtWhy(r.why || "Not found.")}</span>`; return; }
    if (r.here) { location.hash = "#sessions/" + r.id; return; }
    if (r.project) {
      out.innerHTML = `${card}<p class="small">This session belongs to <b>${esc(r.project.name)}</b>.</p><p class="row"><button type="button" class="btn small primary" data-go-proj>Open it in ${esc(r.project.name)}</button></p>`;
      $("[data-go-proj]", out).onclick = () => inboxGo({ repo: r.project.id, href: "#sessions/" + r.id });
      return;
    }
    out.innerHTML = `${card}<p class="small">It's from a folder LFG doesn't know as a project${r.folder_exists ? "" : ", and that folder is gone"}. ${r.folder_exists ? "It can still be continued here: it runs in its own folder." : "It can be read, but not continued."}</p><p class="row"><button type="button" class="btn small${r.folder_exists ? " primary" : ""}" data-go-here>${r.folder_exists ? "Open it" : "Read it"}</button></p>`;
    $("[data-go-here]", out).onclick = () => { location.hash = "#sessions/" + r.id; };
  };
}
function wireSessions(root) {
  fillModels(root);
  clearTimeout(ssPoll);
  wireResume(root);
  if ($(".ssc", root)) return wireSessChanges(root);
  ssFit(root);
  const S = state.sess || {}, d = S.d;
  const go = async (what, body, btn, busy) => { const was = btn && btn.textContent; if (btn) { btn.disabled = true; if (busy) btn.textContent = busy; } const r = await save(what, Object.assign({ repo: state.repo }, body)); if (!r.ok) { if (btn) { btn.disabled = false; btn.textContent = was; } alert(String(r.why || "That didn't work.").replace(/`/g, "")); } return r; };
  // the list: filter and search
  $$("[data-ss-filter]", root).forEach(b => b.onclick = () => { state.ssFilter = b.dataset.ssFilter; route({ soft: true }); });
  const picks = () => $$("[data-ss-pick]", root), delSel = $("[data-ss-delsel]", root), allBox = $("[data-ss-all]", root);
  const pickCount = () => {
    const n = picks().filter(c => c.checked).length;
    if (delSel) { delSel.disabled = !n; delSel.innerHTML = `${icon("trash")}Delete ${n ? plural(n, "session") : "selected"}`; }
    if (allBox) { allBox.checked = n > 0 && n === picks().length; allBox.indeterminate = n > 0 && n < picks().length; }
  };
  picks().forEach(c => c.onchange = pickCount);
  if (allBox) allBox.onchange = () => { picks().filter(c => !c.closest(".ss-pickrow").querySelector(".ss-row").hidden).forEach(c => (c.checked = allBox.checked)); pickCount(); };
  if (delSel) delSel.onclick = async () => { const ids = picks().filter(c => c.checked).map(c => c.dataset.ssPick); if (ids.length && await ssDelete(ids)) route({ soft: true }); };
  const find = $("#ss-find", root);
  if (find) find.oninput = () => { const q = find.value.trim().toLowerCase(); $$(".ss-row", root).forEach(a => { a.hidden = !!q && !q.split(/\s+/).every(w => a.dataset.title.includes(w)); const pr = a.closest(".ss-pickrow"); if (pr) pr.hidden = a.hidden; }); };
  // the composer
  const ta = $("#ss-text", root), send = $("#ss-send", root), ac = $("#ss-ac", root);
  $$("[data-seg]", root).forEach(seg => $$("button", seg).forEach(b => b.onclick = () => {
    $$("button", seg).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
    localStorage.setItem("lfg.ss." + seg.dataset.seg, b.dataset.v);
    if (seg.dataset.seg === "mode" && S.id && d && ssLive(d.state)) go("sess_mode", { id: S.id, mode: b.dataset.v });
  }));
  const segVal = k => { const b = $(`[data-seg="${k}"] button.on`, root); return b ? b.dataset.v : undefined; };
  if (ta) {
    ssAutocomplete(ta, ac);
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && ac.hidden) { e.preventDefault(); send.click(); } });
    ta.addEventListener("input", () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 280) + "px"; });
    if (state.ssPrefill) { ta.value = state.ssPrefill; state.ssPrefill = ""; ta.dispatchEvent(new Event("input")); state.ssFresh = true; }
    if (!S.id || ssLive(d && d.state) || state.ssFresh) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    state.ssFresh = false;
  }
  // attachments: the paperclip, drag and drop onto the composer, or a pasted screenshot
  const att = [], attBox = $("#ss-att", root), comp = $("#ss-comp", root), fileIn = $("#ss-file", root);
  const paintAtt = () => {
    attBox.hidden = !att.length;
    attBox.innerHTML = att.map((a, i) => `<span class="ss-chip${a.path ? "" : " up"}" title="${esc(a.name)}${a.path ? "" : " (adding…)"}">${a.thumb ? `<img src="${a.thumb}" alt="">` : icon("docs")}<span>${esc(a.name)}</span><button type="button" data-att-x="${i}" aria-label="Remove ${esc(a.name)}">&times;</button></span>`).join("");
    $$("[data-att-x]", attBox).forEach(b => b.onclick = () => { att.splice(+b.dataset.attX, 1); paintAtt(); });
  };
  const addFiles = async files => {
    for (const f of Array.from(files || [])) {
      if (att.length >= 10) { alert("Attach up to 10 files at a time."); break; }
      const a = { name: f.name || "pasted-image.png" }; att.push(a); paintAtt();
      try {
        const x = await ssPrepFile(f); a.thumb = x.thumb;  paintAtt();
        const r = await save("sess_upload", { repo: state.repo, name: a.name, type: x.type, data: x.data });
        if (!r.ok) throw new Error(r.why || "couldn't attach it");
        Object.assign(a, { path: r.path, type: r.type, image: r.image });
      } catch (e) { att.splice(att.indexOf(a), 1); alert(`${a.name}: ${String(e.message || e).replace(/`/g, "")}`); }
      paintAtt();
    }
  };
  if (comp && ta) {
    $("#ss-attach", root).onclick = () => fileIn.click();
    fileIn.onchange = () => { addFiles(fileIn.files); fileIn.value = ""; };
    let depth = 0;
    const hasFiles = e => Array.from((e.dataTransfer || {}).types || []).includes("Files");
    comp.addEventListener("dragenter", e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; comp.classList.add("drop"); });
    comp.addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault(); });
    comp.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; comp.classList.remove("drop"); } });
    comp.addEventListener("drop", e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; comp.classList.remove("drop"); addFiles(e.dataTransfer.files); });
    ta.addEventListener("paste", e => { const fs = Array.from((e.clipboardData || {}).files || []); if (fs.length) { e.preventDefault(); addFiles(fs); } });
  }
  const attached = () => att.filter(a => a.path).map(a => ({ path: a.path, type: a.type || "" }));
  $$("[data-sug]", root).forEach(b => b.onclick = () => { const x = S.sug.suggestions[+b.dataset.sug]; ta.value = x.prompt; ta.dispatchEvent(new Event("input")); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
  const clearComposer = () => { ta.value = ""; ta.style.height = "auto"; att.length = 0; paintAtt(); };
  if (send) send.onclick = async () => {
    const text = ta.value.trim(), files = attached();
    if (att.some(a => !a.path)) return;  // still uploading
    if (!text && !files.length) return ta.focus();
    const fork = S.id && state.ssFork && state.ssFork.sid === S.id ? state.ssFork : null;
    if (fork) {
      const r = await go("sess_fork", { id: S.id, at: fork.at || "", text, attachments: files }, send, "Forking…");
      if (r.ok) { state.ssFork = null; clearComposer(); loadNavSessions(); location.hash = "#sessions/" + r.id; }
      return;
    }
    if (!S.id) {
      const where = ssWhereValue(root);
      if (where.kind === "new" && !where.branch) { const n = $("#ss-wt-name", root); n.focus(); n.placeholder = "Name the new branch"; n.classList.add("need"); return; }
      const msel = $("[data-model-sel]", root);
      const r = await go("sess_start", { text, mode: segVal("mode"), where, attachments: files, model: msel ? msel.value : "" }, send, where.kind === "here" || where.kind === "worktree" ? "Starting…" : "Making the worktree…");
      if (r.ok) { clearComposer(); loadNavSessions(); location.hash = "#sessions/" + r.id; }
      return;
    }
    // Show it now: the transcript only has it once Claude Code takes it in.
    const before = (d.items || []).filter(it => it.k === "me" || it.k === "skill").length;
    const pend = { text, at: Date.now(), before };
    if (text) {
      ((state.ssSent = state.ssSent || {})[S.id] = state.ssSent[S.id] || []).push(pend);
      const conv = $("#ss-conv", root);
      if (conv) { conv.insertAdjacentHTML("beforeend", `<div class="ss-me" data-sending><div class="ss-bub">${esc(text)}<span class="muted small"> · sending…</span></div></div>`); conv.scrollTop = conv.scrollHeight; }
    }
    clearComposer();
    const drop = () => { const b = state.ssSent[S.id] || []; const k = b.indexOf(pend); if (k >= 0) b.splice(k, 1); $$("[data-sending]", root).forEach(x => x.remove()); ta.value = text; ta.dispatchEvent(new Event("input")); };
    if (!ssLive(d.state)) { const r = await go("sess_resume", { id: S.id }, send, "Starting…"); if (!r.ok) return drop(); }
    const r = await go("sess_say", { id: S.id, text, attachments: files }, send, "Sending…");
    if (r.ok) { send.disabled = false; send.textContent = "Send"; refresh(); } else drop();
  };
  const fx = $("[data-fork-x]", root); if (fx) fx.onclick = () => { state.ssFork = null; route({ soft: true }); };
  const wsel = $("#ss-where", root);
  const tag = () => { const [b, wt] = ssTarget(root), t = $("#ss-branch", root), w = $("#ss-wt-tag", root); if (t) t.textContent = b; if (w) { w.hidden = !wt; w.innerHTML = wt ? `${icon("folder")}${esc(wt)}` : ""; } };
  if (wsel) {
    const show = () => { $(".ss-newwt", root).hidden = wsel.value !== "new"; tag(); };
    wsel.onchange = () => { show(); if (wsel.value === "new") $("#ss-wt-name", root).focus(); };
    $("#ss-wt-name", root).oninput = tag; $("#ss-wt-base", root).onchange = tag;
    show();
  }
  if (!S.id && $("#ss-branch", root)) {  // the checked-out branch can change under us: keep it current
    const tick = async () => {
      if (location.hash !== "#sessions") return;
      const w = await api("session_where").catch(() => null);
      if (w && w.branch !== (state.sess.where || {}).branch) { state.sess.where = w; const o = $('#ss-where option[value="here"]'); if (o) o.textContent = `Here · ${w.branch}`; tag(); }
      ssPoll = setTimeout(tick, 5000);
    };
    ssPoll = setTimeout(tick, 5000);
  }
  // worktrees: new session there, merge back, merge all
  $$("[data-wt-session]", root).forEach(b => b.onclick = () => { state.ssStartIn = b.dataset.wtSession; location.hash = "#sessions"; });
  if (state.ssStartIn && wsel) { const o = $(`#ss-where option[value="wt:${CSS.escape(state.ssStartIn)}"]`, root); if (o) { wsel.value = o.value; wsel.onchange(); } state.ssStartIn = null; }
  const merge = async (body, btn, label) => {
    let r = await go(body.into ? "wt_merge_all" : "wt_merge", body, btn, "Merging…");
    if (r.ok && r.needs_merge_commit) {
      if (!confirm(r.why + "\n\nThis creates a merge commit on the base branch.")) { route({ soft: true }); return; }
      r = await go(body.into ? "wt_merge_all" : "wt_merge", Object.assign({ merge_commit: true }, body), btn, "Merging…");
    }
    if (r.ok) { const done = r.done || [r]; alert(done.length ? done.map(x => `${x.name}: ${x.commits ? `${x.commits} commit${x.commits === 1 ? "" : "s"} into ${x.into} (${x.how})` : "nothing to merge"}${x.removed ? ", removed" : ""}`).join("\n") : "Nothing to merge."); }
    route({ soft: true });
  };
  $$("[data-wt-merge]", root).forEach(b => b.onclick = () => {
    const row = b.closest("[data-wt]"), name = row.dataset.wt, rm = b.hasAttribute("data-remove");
    if (!confirm(rm ? `${b.textContent} ${name}?\n\nOnly committed work is merged. The worktree folder and its branch (once merged) are removed.` : `Merge ${name} into its base branch?\n\nOnly committed work is merged.`)) return;
    merge({ name, remove: rm }, b);
  });
  $$("[data-wt-all]", root).forEach(b => b.onclick = () => { if (confirm(`Merge every LFG worktree forked from ${b.dataset.wtAll} into it, then remove them?\n\nIt stops at the first one that can't merge (uncommitted changes or conflicts).`)) merge({ into: b.dataset.wtAll }, b); });
  if (!d || d.available === false) return;
  // one session: answers, follow-ups, stop, end, rename, live updates
  const conv = $("#ss-conv", root), head = $("#ss-head", root);
  const wireConv = () => {
    $$(".ss-ask", conv).forEach(card => $$("[data-decide]", card).forEach(b => b.onclick = async () => { const r = await go("sess_decide", { id: S.id, request: card.dataset.req, decision: b.dataset.decide }, b); if (r.ok) refresh(); }));
    $$(".ss-ask-q", conv).forEach(card => {  // questions: pick, type, send
      const rid = card.dataset.req, picked = (state.ssAns = state.ssAns || {})[rid] = state.ssAns[rid] || {};
      const qs = $$(".ss-q", card), send = $("[data-q-send]", card), left = $("[data-q-left]", card);
      const answerOf = qi => { const c = picked[qi] || { labels: [], other: "" }; return [...c.labels, ...(c.other.trim() ? [c.other.trim()] : [])]; };
      const next = $("[data-q-next]", card), back = $("[data-q-back]", card), tabs = $$("[data-q-tab]", card);
      const tabNow = () => Math.min((state.ssQTab = state.ssQTab || {})[rid] || 0, qs.length - 1);
      const show = k => {  // one question at a time when there are several
        state.ssQTab[rid] = k;
        qs.forEach((f, i) => { f.hidden = i !== k; });
        tabs.forEach((t, i) => { t.classList.toggle("on", i === k); t.setAttribute("aria-selected", String(i === k)); });
        sync();
        const first = $("input[data-opt]:checked", qs[k]) || $("input[data-opt]", qs[k]); if (first && tabs.length) first.focus({ preventScroll: true });
      };
      const sync = () => {
        qs.forEach(f => { const qi = f.dataset.qi; $$(".ss-q-o", f).forEach(l => { const i = $("input[data-opt]", l); l.classList.toggle("on", i.checked); }); picked[qi] = picked[qi] || { labels: [], other: "" }; });
        const missing = qs.filter(f => !answerOf(f.dataset.qi).length).length, k = tabNow(), last = k >= qs.length - 1;
        tabs.forEach((t, i) => t.classList.toggle("done", !!answerOf(qs[i].dataset.qi).length));
        if (next) { next.hidden = last; next.disabled = !answerOf(qs[k].dataset.qi).length; back.hidden = k === 0; send.hidden = !last; }
        send.disabled = !!missing; left.textContent = missing && qs.length > 1 && last ? `${missing} left to answer` : "";
      };
      if (next) { next.onclick = () => show(Math.min(tabNow() + 1, qs.length - 1)); back.onclick = () => show(Math.max(tabNow() - 1, 0)); }
      tabs.forEach((t, i) => t.onclick = () => show(i));
      qs.forEach(f => {
        const qi = f.dataset.qi, multi = !!$('input[type="checkbox"]', f);
        $$("input[data-opt]", f).forEach(i => i.onchange = () => {
          const c = picked[qi] = picked[qi] || { labels: [], other: "" };
          if (i.dataset.opt === "__other") { if (!i.checked) c.other = ""; else $(".ss-q-in", f).focus(); if (!multi) c.labels = []; }
          else if (multi) c.labels = i.checked ? [...new Set([...c.labels, i.dataset.opt])] : c.labels.filter(x => x !== i.dataset.opt);
          else { c.labels = [i.dataset.opt]; c.other = ""; const o = $(".ss-q-in", f); if (o) o.value = ""; }
          sync();
        });
        const other = $(".ss-q-in", f);
        other.oninput = () => {
          const c = picked[qi] = picked[qi] || { labels: [], other: "" };
          c.other = other.value;
          const box = $('input[data-opt="__other"]', f); box.checked = !!other.value.trim();
          if (!multi && other.value.trim()) { c.labels = []; $$("input[data-opt]", f).forEach(x => { if (x !== box) x.checked = false; }); }
          sync();
        };
        other.onclick = () => { const box = $('input[data-opt="__other"]', f); if (!box.checked && !multi) { box.checked = true; c0(qi); sync(); } };
        other.onkeydown = e => { if (e.key !== "Enter") return; if (next && !next.hidden && !next.disabled) next.click(); else if (!send.disabled) send.click(); };
      });
      const c0 = qi => { const c = picked[qi] = picked[qi] || { labels: [], other: "" }; if (!multi0(qi)) c.labels = []; };
      const multi0 = qi => !!$(`.ss-q[data-qi="${qi}"] input[type="checkbox"]`, card);
      card.onkeydown = e => {  // 1-9 picks an option in the first unanswered single-choice question, as in the terminal
        if (e.target.matches("input[type=text], textarea") || !/^[1-9]$/.test(e.key)) return;
        const f = tabs.length ? qs[tabNow()] : qs.find(x => !multi0(x.dataset.qi) && !answerOf(x.dataset.qi).length) || qs[0];
        if (multi0(f.dataset.qi)) { const i = $$("input[data-opt]", f)[+e.key - 1]; if (i && i.dataset.opt !== "__other") { i.checked = !i.checked; i.onchange(); } return; }
        const i = $$("input[data-opt]", f)[+e.key - 1]; if (i && i.dataset.opt !== "__other") { i.checked = true; i.onchange(); }
      };
      sync();
      send.onclick = async () => {
        const answers = {};
        const list = (d.pending || []).find(x => x.id === rid);
        ((list && list.input && list.input.questions) || []).forEach((q, qi) => { answers[q.question] = answerOf(qi).join(", "); });
        const r = await go("sess_decide", { id: S.id, request: rid, decision: "answer", answers }, send, "Sending…");
        if (r.ok) { delete state.ssAns[rid]; delete (state.ssQTab || {})[rid]; refresh(); }
      };
    });
    $$(".ss-ask-plan", conv).forEach(card => {
      const fb = $(".ss-plan-fb", card), rv = $("[data-plan-revise]", card);
      rv.onclick = async () => {
        if (!fb.value.trim()) { fb.focus(); fb.placeholder = "Say what to change, then Keep planning"; return; }
        const r = await go("sess_decide", { id: S.id, request: card.dataset.req, decision: "revise", message: fb.value }, rv, "Sending…");
        if (r.ok) refresh();
      };
    });
    const stop = $("[data-ss-interrupt]", conv); if (stop) stop.onclick = () => go("sess_interrupt", { id: S.id }, stop, "Stopping…");
    $$("[data-follow]", conv).forEach(b => b.onclick = () => { ta.value = b.dataset.follow; send.click(); });
    $$("[data-ss-copy]", conv).forEach(b => b.onclick = async () => { await navigator.clipboard.writeText(ssItemText(d.items[+b.dataset.ssCopy])); const t = b.innerHTML; b.textContent = "Copied"; setTimeout(() => { b.innerHTML = t; }, 1200); });
    $$("[data-fork]", conv).forEach(b => b.onclick = () => {
      const it = d.items[+b.dataset.fork];
      state.ssFork = { sid: S.id, at: it.p || "", label: ssItemText(it).slice(0, 60) };
      state.ssPrefill = ssItemText(it); route({ soft: true });
    });
    $$("[data-rw]", conv).forEach(b => b.onclick = () => ssRewind(b));
    $$(".ss-img", conv).forEach(b => b.onclick = () => b.classList.toggle("big"));
    ssImages(conv);
  };
  // Rewind: like Claude Code's, to before one of your messages: the conversation, the code, or both
  const ssRewind = async b => {
    $$(".ss-rw", conv).forEach(x => x.remove());
    const msg = b.closest(".ss-me"), u = b.dataset.rw;
    const box = document.createElement("div"); box.className = "ss-rw";
    box.innerHTML = `<div class="ss-rw-h"><b>Rewind to before this message</b><span class="muted small" data-rw-prev>Checking which files would change…</span></div><div class="ss-rw-files" hidden></div>
      <div class="ss-rw-a"><button class="btn small primary" data-rw-go="both">Code and conversation</button><button class="btn small" data-rw-go="chat">Conversation only</button><button class="btn small" data-rw-go="code">Code only</button><button class="btn small" data-rw-x>Cancel</button></div>`;
    msg.append(box); box.scrollIntoView({ block: "nearest" });
    $("[data-rw-x]", box).onclick = () => box.remove();
    const codeBtns = $$('[data-rw-go="both"], [data-rw-go="code"]', box);
    const p = await save("sess_rewind_preview", { repo: state.repo, id: S.id, message: u }), prev = $("[data-rw-prev]", box);
    if (!p.ok || !p.can) { prev.textContent = p.ok ? `The code can't be rewound: ${p.why || "no saved copy of the files from then"}.` : String(p.why || "Couldn't check the files.").replace(/`/g, ""); codeBtns.forEach(x => x.disabled = true); $('[data-rw-go="chat"]', box).classList.add("primary"); }
    else if (!p.files.length) { prev.textContent = "No file changes since then; only the conversation goes back."; codeBtns.forEach(x => x.disabled = true); $('[data-rw-go="chat"]', box).classList.add("primary"); }
    else { prev.textContent = `Puts back ${plural(p.files.length, "file")} (+${p.insertions} −${p.deletions}).`; const fl = $(".ss-rw-files", box); fl.hidden = false; fl.textContent = p.files.join("\n"); }
    $$("[data-rw-go]", box).forEach(x => x.onclick = async () => {
      const what = x.dataset.rwGo;
      if (what !== "chat" && !confirm(`Put ${plural(p.files.length, "file")} back to how they were before this message? Changes made since, by Claude or by you, are lost.`)) return;
      const r = await go("sess_rewind", { id: S.id, message: u, what }, x, "Rewinding…");
      if (!r.ok) return;
      if (r.prefill) state.ssPrefill = r.prefill;
      loadNavSessions(); route({ soft: true });
    });
  };
  const wireHead = () => {
    const end = $("[data-ss-end]", head); if (end) end.onclick = async () => { if (confirm("End this session? Claude Code stops; you can continue the session later.")) { await go("sess_end", { id: S.id }, end); loadNavSessions(); route({ soft: true }); } };
    const rename = () => { const h = $("[data-ss-rename]", head); if (h) renameInPlace(h, S.id, d.title); };
    const ttl = $("[data-ss-rename]", head); if (ttl) ttl.onclick = rename;
    const more = $("[data-ss-more]", head), menu = $(".ss-menu", head);
    const close = () => { menu.hidden = true; more.setAttribute("aria-expanded", "false"); document.removeEventListener("click", outside, true); };
    const outside = e => { if (!e.target.closest(".ss-menu, [data-ss-more]")) close(); };
    more.onclick = () => { const open = menu.hidden; menu.hidden = !open; more.setAttribute("aria-expanded", open); if (open) document.addEventListener("click", outside, true); else close(); };
    $$("[data-menu]", menu).forEach(b => b.onclick = async () => {
      close();
      const k = b.dataset.menu;
      if (k === "rename") return rename();
      if (k === "delete") { if (await ssDelete([S.id], d.title)) location.hash = "#sessions/all"; return; }
      if (k === "export") return ssDownload(`${(d.title || "session").replace(/[^\w.-]+/g, "-").slice(0, 60)}.md`, ssMarkdown(d));
      if (k === "resume") { await navigator.clipboard.writeText(`claude --resume ${S.id}`); return alert(`Copied: claude --resume ${S.id}\n\nRun it in this project's folder to carry on in a terminal.`); }
      if (k === "fork") { state.ssFork = { sid: S.id, at: "", label: "" }; route({ soft: true }); return; }
      if (k === "compact") {
        if (!confirm("Compact this conversation? Claude Code summarizes it to free up context, as /compact does in a terminal.")) return;
        if (!ssLive(d.state)) { const r = await go("sess_resume", { id: S.id }); if (!r.ok) return; }
        const r = await go("sess_compact", { id: S.id }); if (r.ok) refresh();
      }
    });
  };
  const loadCtx = async () => {  // how full the context is, once Claude is idle
    if (!ssLive(d.state) || d.state === "working") return;
    const c = await api("session_context", { id: S.id }).catch(() => null);
    if (!c || c.percent == null) return;
    (state.ssCtx = state.ssCtx || {})[S.id] = c;
    const a = $(".ss-head-a", head), old = $(".ss-ctx", a);
    if (old) old.outerHTML = ssCtxHtml(c); else a.insertAdjacentHTML("afterbegin", ssCtxHtml(c));
  };
  wireConv(); wireHead(); loadCtx();
  const atBottom = () => conv.scrollTop + conv.clientHeight >= conv.scrollHeight - 120;
  conv.scrollTop = conv.scrollHeight;
  let sig = "";
  const sigOf = n => JSON.stringify([n.items.length, n.state, (n.pending || []).length, (n.queued || []).length, n.error, n.cost, (n.items[n.items.length - 1] || {}).result != null]);
  const busyBg = n => (n.activity || []).some(a => a.status === "running");
  // written to in the last 10 minutes (Claude running in a terminal, say): its messages and panel keep coming in
  const recent = n => { const t = Date.parse(n.updated || ""); return t && Date.now() - t < 600000; };
  wireAct($("#ss-act", root));
  const drawAct = n => { const box = $("#ss-act", root); if (box) { const html = ssAct(n); if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; } } const one = $(".ss-one", root); if (one) one.classList.toggle("has-act", !!(n.activity || []).length); };
  sig = sigOf(d);
  async function refresh() {
    clearTimeout(ssPoll);
    if (!/^#sessions\//.test(location.hash) || state.sess.id !== S.id) return;
    const n = await api("session", { id: S.id });
    if (!n || n.available === false) return;
    drawAct(n);  // steps and times change without the conversation changing
    const nsig = sigOf(n);
    if (nsig !== sig) {
      const stick = atBottom(), was = d.state;
      sig = nsig; state.sess.d = n; Object.assign(d, n);
      conv.innerHTML = ssConv(n); head.innerHTML = ssHead(n); wireConv(); wireHead();
      conv.classList.toggle("ss-busy", n.state === "working" || n.state === "starting" || !!(n.pending || []).length);
      if (n.state === "idle" && was !== "idle") loadCtx();
      if (send) { const want = ssLive(n.state) ? "Send" : "Continue here"; if (!send.disabled && send.textContent !== want) send.textContent = want; }
      if (stick) conv.scrollTop = conv.scrollHeight;
    }
    if (ssLive(n.state)) ssPoll = setTimeout(refresh, n.state === "idle" ? 4000 : 1200);
    else if (busyBg(n) || recent(n)) ssPoll = setTimeout(refresh, 4000);  // a terminal session at work: keep watching
  }
  if (ssLive(d.state)) ssPoll = setTimeout(refresh, 1200);
  else if (busyBg(d) || recent(d)) ssPoll = setTimeout(refresh, 4000);
}

/* Notifications: every long job (an AI review or answer, a fix run, a Linear ticket, a scan, the checks) is announced
   when it finishes, by `lfg ui` itself, even with its page closed. They show as toasts, in the bell's list and, when
   this tab is in the background and you allowed it, as system notifications. A click opens the page. */
const NOTES = { last: "", seen: localStorage.getItem("lfg.notes.seen") || "", events: [] };
const NOTE_ICON = { review: "review", diff: "review", fix: "runs", linear: "todos", checks: "checks", sonar: "checks" };
async function openNote(ev) {
  closeBell();
  if (await goOtherRepoTab(ev.repo, ev.href)) return;
  if (ev.repo && ev.repo !== state.repo && state.repos.some(r => r.id === ev.repo)) {
    state.repo = ev.repo; rememberRepo(ev.repo);
    const sel = $("#repo"); if (sel) sel.value = ev.repo;
    await loadBranches();
  }
  if (ev.href && location.hash !== ev.href) location.hash = ev.href; else route();
}
function noteHtml(ev, cls) {
  const proj = ev.repo && ev.repo !== state.repo ? `<span class="brtag">${esc(repoName(ev.repo))}</span>` : "";
  return `<a href="${esc(ev.href || "#")}" class="${cls}${ev.ok ? "" : " bad"}${ev.id > NOTES.seen ? " new" : ""}" data-note="${esc(ev.id)}"><span class="note-ico">${icon(NOTE_ICON[ev.kind] || "home")}</span><span class="grow"><b>${esc(ev.title)}</b>${ev.body ? `<span class="note-b">${esc(ev.body)}</span>` : ""}<span class="note-m">${proj}${ago(ev.ts)}</span></span></a>`;
}
function paintBell() {
  const unread = NOTES.events.filter(e => e.id > NOTES.seen).length, n = $("#bell-n");
  n.hidden = !unread; n.textContent = unread > 9 ? "9+" : unread;
  const pop = $("#bell-pop");
  if (pop.hidden) return;
  const perm = NOTES.desktop === "terminal-notifier" ? `<span class="muted small">When this tab isn't in front, you also get a macOS notification; click it to come back here.</span>`
    : NOTES.desktop === "osascript" ? `<span class="muted small">When this tab isn't in front, you also get a macOS notification. Install terminal-notifier (<code>brew install terminal-notifier</code>) to make it open the page on click.</span>`
    : !("Notification" in window) ? "" : Notification.permission === "granted" ? `<span class="muted small">System notifications are on when this tab is in the background.</span>`
    : Notification.permission === "denied" ? `<span class="muted small">System notifications are blocked for this page in your browser's settings.</span>`
    : `<button class="btn small" id="note-perm">Notify me when this tab is in the background</button>`;
  pop.innerHTML = `<div class="bell-h"><b>Notifications</b><span class="grow"></span>${unread ? `<a href="#" class="small" id="note-read">Mark all read</a>` : ""}</div>
    <div class="bell-list">${NOTES.events.slice(0, 30).map(e => noteHtml(e, "note")).join("") || '<p class="muted small bell-empty">Nothing yet. When the AI finishes a review, an answer or a fix run, or a scan or check is done, it shows up here.</p>'}</div>
    <div class="bell-f">${perm}</div>`;
  $$("[data-note]", pop).forEach(a => a.onclick = e => { e.preventDefault(); openNote(NOTES.events.find(x => x.id === a.dataset.note)); });
  const rd = $("#note-read", pop); if (rd) rd.onclick = e => { e.preventDefault(); markSeen(); };
  const pm = $("#note-perm", pop); if (pm) pm.onclick = async () => { await Notification.requestPermission(); paintBell(); };
}
function markSeen() { NOTES.seen = NOTES.events[0] ? NOTES.events[0].id : NOTES.seen; localStorage.setItem("lfg.notes.seen", NOTES.seen); paintBell(); }
function closeBell() { const pop = $("#bell-pop"); if (!pop.hidden) { pop.hidden = true; $("#bell").setAttribute("aria-expanded", "false"); markSeen(); } }
function toast(ev) {
  const box = $("#toasts"), el = document.createElement("div");
  // a toast is one quiet line in the accent colour: what happened, click to go there; the details stay in the bell
  el.innerHTML = `<a href="${esc(ev.href || "#")}" class="toast${ev.ok ? "" : " bad"}" title="${esc([ev.title, ev.body].filter(Boolean).join("\n"))}"><span class="toast-dot" aria-hidden="true"></span><span class="toast-t">${esc(ev.title)}</span></a><button class="toast-x" aria-label="Dismiss">&times;</button>`;
  const t = el.firstChild, x = el.lastChild;
  const wrap = document.createElement("div"); wrap.className = "toast-wrap"; wrap.append(t, x); box.prepend(wrap);
  t.onclick = e => { e.preventDefault(); wrap.remove(); openNote(ev); };
  x.onclick = () => wrap.remove();
  setTimeout(() => wrap.remove(), 6000);
  while (box.children.length > 3) box.lastChild.remove();
}
function systemNote(ev) {  // the browser's own notification, only when `lfg ui` can't post macOS ones itself
  if (NOTES.desktop || !document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
  const n = new Notification(`LFG · ${ev.title}`, { body: [ev.body, ev.repo && repoName(ev.repo)].filter(Boolean).join("\n"), tag: ev.id });
  n.onclick = () => { window.focus(); n.close(); openNote(ev); };
}
const inFront = () => document.visibilityState === "visible" && document.hasFocus();
async function pollNotes(first) {
  let d;
  try { d = await api("notifications", Object.assign({ visible: inFront() ? "1" : "0" }, NOTES.last ? { since: NOTES.last } : {})); } catch (e) { return; }
  if (!d || !d.events) return;
  NOTES.desktop = d.desktop || "";
  const sb = $("#top-sess-n"), ss = d.sessions || {};
  const sk = JSON.stringify(ss); if (sk !== NOTES.sessKey || Date.now() - (NOTES.sessAt || 0) > 30000) { NOTES.sessKey = sk; NOTES.sessAt = Date.now(); loadNavSessions(); }
  if (sb) { sb.hidden = !ss.live; sb.textContent = ss.needs_you ? `${ss.needs_you} need you` : `${ss.live} live`; sb.classList.toggle("warn", !!ss.needs_you); }
  if (!first) d.events.slice().reverse().forEach(ev => { toast(ev); systemNote(ev); });
  NOTES.events = d.events.concat(NOTES.events).slice(0, 50);
  NOTES.last = d.latest || NOTES.last;
  paintBell();
}
function mountBell() {
  const b = $("#bell"), pop = $("#bell-pop");
  b.onclick = e => { e.stopPropagation(); if (pop.hidden) { pop.hidden = false; b.setAttribute("aria-expanded", "true"); paintBell(); } else closeBell(); };
  document.addEventListener("click", e => { if (!pop.hidden && !e.target.closest(".bell")) closeBell(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeBell(); });
  pollNotes(true);
  setInterval(() => pollNotes(false), 5000);
  // tell `lfg ui` at once when this tab goes to the back (or comes forward), so macOS notifications start right away
  ["visibilitychange", "blur", "focus"].forEach(ev => (ev === "visibilitychange" ? document : window).addEventListener(ev, () => pollNotes(false)));
}

/* Bottom of the sidebar: the LFG version, a tag when a newer one is out, and a button to check now */
function drawSideVersion(u, checking) {
  const box = $("#side-ver");
  if (!box || !u) return;
  const tip = u.error && !u.upstream ? `Couldn't reach GitHub: ${u.error}` : u.checked_at ? `Checked ${ago(u.checked_at)}` : "Not checked yet";
  box.innerHTML = `<span class="side-ver-n" title="LFG runs only on this computer">LFG v${esc(u.current)}</span>
    ${u.update_available ? `<button type="button" class="tag blue side-upd" data-update-open title="See what's new and update">${esc(u.upstream)} available</button>` : `<span class="side-ok" title="${esc(tip)}">${u.checked_at ? "up to date" : ""}</span>`}
    <button class="icon-btn side-chk${checking ? " spinning" : ""}" id="side-chk" title="Check for updates · ${esc(tip)}" aria-label="Check for updates"${checking ? " disabled" : ""}><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button>`;
  $("#side-chk", box).onclick = async () => {
    drawSideVersion(u, true);
    const r = await save("updates_check", {});
    drawSideVersion(r.ok === false ? u : r, false);
  };
}
/* The update sheet: what's new, the exact command, and Update now, which runs that command in your clone
   (git pull, then ./install.sh) only when you click it. */
/* Restart LFG so a finished update takes effect, with no manual quit. LFG Desktop restarts the whole app
   (a fresh engine with the new code; a new app if it was replaced). The browser dashboard restarts its server on
   the same port and this page reloads when it answers again. */
async function lfgRestart(path) {
  const inv = window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;
  if (window.__LFG_DESKTOP__ && inv) {
    // The app quits while this call is in flight, so it normally never answers; give it a moment, then report
    // success. If the page is still here later, the caller offers the engine's Quit and reopen.
    try {
      await Promise.race([inv("restart_app", path ? { path } : {}), new Promise(res => setTimeout(res, 1500))]);
      return true;
    } catch (e) { /* an older app: ask the engine to relaunch it */ }
    try { const r = await save("desktop_relaunch", {}); return !!(r && r.ok !== false); } catch (e) { return false; }
  }
  const r = await save("engine_restart", {});
  if (!r || r.ok === false) return false;
  const start = Date.now();
  await new Promise(res => setTimeout(res, 1500));
  while (Date.now() - start < 60000) {
    try { const x = await fetch("/api/updates", { cache: "no-store", headers: lfgHeaders() }); if (x.ok) { location.reload(); return true; } } catch (e) { /* still restarting */ }
    await new Promise(res => setTimeout(res, 700));
  }
  return false;
}
window.lfgRestart = lfgRestart;

let updPoll = null;
async function openUpdate() {
  let u; try { u = await api("updates"); } catch (e) { return; }
  const cmd = u.command || "git pull && ./install.sh";
  openDrawer(`LFG ${u.upstream || ""} is available`, `<div class="readable upd">
    <p class="muted">You have ${esc(u.current)}. ${u.notes ? "Here's what's new:" : ""}</p>
    ${u.notes ? `<div class="md upd-notes">${md(u.notes)}</div>` : ""}
    <div class="upd-box" id="upd-box">
      <button class="btn primary" id="upd-go">Update now</button>
      <span class="muted small">Runs <code>${esc(cmd)}</code> in your LFG clone. Your settings, runs and sessions stay as they are.</span>
    </div>
    <p class="muted small">Prefer the terminal? In your LFG clone run <code id="upd-cmd">${esc(cmd)}</code> <button class="btn tiny" data-copy="upd-cmd">Copy</button></p>
  </div>`);
  $("#upd-go").onclick = async () => {
    const box = $("#upd-box");
    const r = await save("updates_apply", { confirmed: true });
    if (!r.ok) { box.innerHTML = `<p class="td-err small">${fmtWhy(r.why || "It didn't start.")}</p>`; return; }
    const paint = async () => {
      let j; try { j = await api("updates_job"); } catch (e) { updPoll = setTimeout(paint, 1500); return; }
      const log = (j.log || []).length ? `<pre class="raw upd-log">${esc(j.log.join("\n"))}</pre>` : "";
      if (j.status === "running") { box.innerHTML = `<div class="upd-step"><span class="spin"></span>${esc(j.step || "Updating…")}</div>${log}`; updPoll = setTimeout(paint, 1200); return; }
      if (j.status === "done") {
        box.innerHTML = `<div class="upd-step"><span class="spin"></span><b>Updated${j.version ? " to " + esc(j.version) : ""}. Restarting LFG…</b></div>${log}`;
        if (!(await lfgRestart())) box.innerHTML = `<div class="callout ok"><b>Updated${j.version ? " to " + esc(j.version) : ""}.</b> ${window.__LFG_DESKTOP__
          ? "Quit LFG from the menu bar and open it again to finish."
          : "Restart the dashboard to finish: in the terminal running <code>lfg ui</code>, press Ctrl-C and run it again."}</div>${log}`;
        return;
      }
      box.innerHTML = `<p class="td-err small">${esc(j.error || "The update stopped.")}</p>${log}`;
    };
    clearTimeout(updPoll); paint();
  };
}
document.addEventListener("click", e => { if (e.target.closest("[data-update-open]")) { e.preventDefault(); openUpdate(); } });
/* Help, pinned in the sidebar's footer next to the version (not part of the page list). */
function sideHelp() {
  const foot = document.querySelector(".side-foot");
  if (!foot || foot.querySelector(".side-help")) return;
  const a = document.createElement("a");
  a.className = "side-help"; a.href = "#help"; a.title = "Help"; a.setAttribute("aria-label", "Help");
  a.innerHTML = `${icon("help")}<span>Help</span>`;
  foot.querySelector(".side-ver") ? foot.querySelector(".side-ver").before(a) : foot.append(a);
  const mark = () => a.classList.toggle("on", (location.hash.slice(1) || "").split("/")[0] === "help");
  window.addEventListener("hashchange", mark); mark();
}
async function sideVersion() { try { drawSideVersion(await api("updates")); } catch (e) { /* offline: leave the name */ } }
async function init() {
  const brand = $(".brand"); if (brand) brand.innerHTML = logoSvg(20);
  sideHelp();
  sideVersion();
  api("github").then(g => { state.gh = g; if (g && g.starred) $$("[data-gh-star]").forEach(b => (b.textContent = "★ Starred, thank you")); }).catch(() => {});
  if (location.hash.startsWith("#unlock=")) {  // from `lfg ui`: keep the edit key, drop it from the URL
    localStorage.setItem("lfg.editKey", decodeURIComponent(location.hash.slice(8)));
    history.replaceState(null, "", location.pathname);
  }
  $("#drawer-close").onclick = closeDrawer;
  const linked = new URLSearchParams(location.search).get("repo");  // opened from a macOS notification
  if (linked && !TAB_REPO) { state.repo = linked; rememberRepo(linked); }
  if (linked) history.replaceState(null, "", location.pathname + location.hash);
  // A workspace tab is one repo. It keeps that repo (the shared "last repo" must not pull it elsewhere); its
  // branch is picked inside the tab with the branch selector, like anywhere else.
  const wsBoot = window.__LFG_DESKTOP_WORKSPACE__;
  if (wsBoot && wsBoot.repo) state.repo = wsBoot.repo;
  mountBell();
  setTimeout(loadNavSessions, 300);
  setTimeout(pollInbox, 1500); setInterval(() => { if (!document.hidden) pollInbox(); }, 60000);
  $("#drawer").onclick = e => { if (e.target.id === "drawer") closeDrawer(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
  try { state.rules = await api("rules"); } catch (e) { state.rules = null; }
  mountRuleTips();
  // Fetch features BEFORE first route, set pages
  let d = null;
  try { d = await api("features"); } catch (e) { d = null; }
  if (d) {
    state.pages = d.pages || NAV.map(p => p[0]);
    if (d.show_all) state.pages = NAV.map(p => p[0]);
  }
  // Redirect to onboarding only when: !complete AND hash empty AND no welcomeShown
  let welcomeShown = null;
  try { welcomeShown = sessionStorage.getItem("lfg.welcomeShown"); } catch (e) { /* ignore */ }
  const hashEmpty = !location.hash || location.hash === "#";
  if (d && !d.complete && hashEmpty && !welcomeShown && !window.__LFG_DESKTOP__) {
    try { sessionStorage.setItem("lfg.welcomeShown", "1"); } catch (e) { /* ignore */ }
    location.hash = "#onboarding";
  }
  const r = await api("repos");
  state.repos = r.repos || [];
  if (!state.repos.some(x => x.id === state.repo)) {
    if (TAB_REPO) { const root = (window.__LFG_DESKTOP_WORKSPACE__ || {}).root || ""; state.repos.push({ id: TAB_REPO, name: root.split("/").filter(Boolean).pop() || TAB_REPO.replace(/-[0-9a-f]{8}$/, ""), root }); }  // keep the tab's own repo
    else state.repo = state.repos[0] ? state.repos[0].id : "";
  }
  $("#repo").innerHTML = state.repos.map(x => `<option value="${esc(x.id)}" title="${esc(x.root || x.id)}" ${x.id === state.repo ? "selected" : ""}>${esc(x.name || x.id)}</option>`).join("") || "<option>no projects yet</option>";
  nativeTabTitle();
  if (wsBoot && wsBoot.repo) {
    const sel = $("#repo"), name = repoName(wsBoot.repo);
    sel.disabled = true;
    sel.title = `This tab is the ${name} workspace. Open another repo with New tab (⌘T).`;
    document.title = `${name} · LFG`;
  }
  /* `lfg .` in a terminal: the CLI leaves a request; the main window (not repo tabs) takes it, switches to that
     repo and opens the Editor. The file to open goes to the Editor in sessionStorage "lfg.editor.open". */
  if (!TAB_REPO) {
    const takeOpen = async () => {
      if (document.hidden) return;
      let q; try { q = await api("open_request"); } catch (e) { return; }
      if (!q || !q.repo) return;
      if (!state.repos.some(x => x.id === q.repo)) return toast("LFG doesn't know that repo yet. Run `lfg enable` there.");
      try { if (q.path) sessionStorage.setItem("lfg.editor.open", q.path); } catch (e) { /* ignore */ }
      if (q.repo !== state.repo) { $("#repo").value = q.repo; await $("#repo").onchange(); }
      if (location.hash !== "#editor") location.hash = "#editor"; else route({ soft: true });
    };
    setInterval(takeOpen, 2000);
    window.addEventListener("focus", takeOpen);
  }
  $("#repo").onchange = async () => {
    state.repo = $("#repo").value; rememberRepo(state.repo); state.navSess = []; state.sess = null;
    nativeTabTitle();
    await loadBranches();
    termRepoChanged();
    const root = repoHome();
    if (root !== null && location.hash !== root) { state.cache = {}; mapStatus(); location.hash = root; } else refresh();
    loadNavSessions();
  };
  $("#branch").onchange = () => { state.branch = $("#branch").value; localStorage.setItem(branchPref(), state.branch); refresh(); };
  window.onhashchange = route;
  await loadBranches();
  if (wsBoot && wsBoot.branch && [...$("#branch").options].some(o => o.value === wsBoot.branch)) {
    state.branch = wsBoot.branch; localStorage.setItem(branchPref(), state.branch); $("#branch").value = state.branch;
  }
  mapStatus();
  route();
  loadNavSessions();  // the sidebar's sessions, now that the project is known
  offerTours();
  checkUpdates();
}
async function loadBranches() {
  /* runs and checks are tagged with the branch they ran on; the code map is one per project */
  const sel = $("#branch");
  let B = null;
  try { B = state.repo ? await api("branches", { branch: "" }) : null; } catch (e) { B = null; }
  B = B || { branches: [], unrecorded: 0 };
  const known = new Set(B.branches.map(b => b.name).concat(B.unrecorded ? ["-"] : []));
  state.branch = localStorage.getItem(branchPref()) || "";
  if (!known.has(state.branch)) state.branch = "";
  const opt = (v, label) => `<option value="${esc(v)}" ${v === state.branch ? "selected" : ""}>${esc(label)}</option>`;
  sel.innerHTML = opt("", "All branches") + B.branches.map(b => opt(b.name, b.name + (b.state === "current" ? " (checked out)" : b.state === "deleted" ? " (deleted)" : ""))).join("") + (B.unrecorded ? opt("-", "Older runs (branch unknown)") : "");
  sel.disabled = !state.repo;
  sel.hidden = !B.branches.length && !B.unrecorded;
  sel.title = "Show runs and checks from one branch. The code map always follows the checked-out branch.";
}
function refresh() { state.cache = {}; mapStatus(); route(); }
/* After switching repos, a page open on one item of the old repo (a review, a chat, a run, a doc, a todo, a conflict)
   goes to that page's own start for the new repo; Studio opens a new chat. Pages that are the same for every repo
   (settings, integrations, usage, skills, help) stay as they are. Returns the hash to go to, or null to stay. */
const SAME_FOR_EVERY_REPO = ["settings", "tools", "integrations", "usage", "skills", "help"];
function repoHome() {
  const [page, ...rest] = (location.hash.slice(1) || "lfg").split("/");
  if (SAME_FOR_EVERY_REPO.includes(page) || !rest.length) return null;
  return "#" + page;
}
init();
