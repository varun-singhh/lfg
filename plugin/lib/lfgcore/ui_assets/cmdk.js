/* Command palette: one keyboard surface for pages, sessions, work items, and native actions.
   Loaded after app.js; active in browser too, with desktop-only actions gated on window.__LFG_DESKTOP__. */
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

  let overlay = null;
  let input = null;
  let list = null;
  let items = [];
  let active = 0;
  let loaded = null;

  const PAGES_SHORT = [
    ["sessions", "Studio", "Claude sessions"],
    ["inbox", "Overview", "Every repo, branch, worktree, PR and session"],
    ["work", "Work", "Issues, branches, PRs, worktrees"],
    ["runs", "Runs", "Pipeline runs"],
    ["review", "Reviews", "Pull requests"],
    ["checks", "Checks", "Gates and security"],
    ["code", "Code", "Code map"],
    ["insights", "Insights", "Hotspots and review coach"],
    ["docs", "Docs", "Project docs"],
    ["editor", "Editor", "Browse, edit and search this repo's files"],
    ["brainpage", "Brain", "Decisions and learnings"],
    ["power", "Memory & Power", "Memory pressure and Keep Awake"],
    ["integrations", "Integrations", "Feature packs and tools"],
    ["settings", "Settings", "Preferences"],
    ["help", "Help", "Guide and commands"],
  ];

  function ensure() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.className = "cmdk";
    overlay.hidden = true;
    overlay.innerHTML = `<div class="cmdk-panel" role="dialog" aria-label="Command palette">
      <div class="cmdk-input"><svg class="ico" viewBox="0 0 24 24"><path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3"/></svg>
        <input id="cmdk-q" type="text" placeholder="Go to a page, session, work item, or action…" autocomplete="off" spellcheck="false">
        <kbd>esc</kbd></div>
      <div class="cmdk-list" id="cmdk-list" role="listbox"></div>
      <div class="cmdk-foot"><span>↑↓ to move</span><span>↵ to open</span><span>⌘K to close</span></div>
    </div>`;
    document.body.append(overlay);
    input = $("#cmdk-q", overlay);
    list = $("#cmdk-list", overlay);
    overlay.addEventListener("mousedown", e => { if (e.target === overlay) close(); });
    input.addEventListener("input", () => render(input.value));
    input.addEventListener("keydown", onKey);
  }

  function actions() {
    const out = [
      { kind: "action", title: "New Claude session", sub: "Start a new session in Studio", run: () => { location.hash = "#sessions"; } },
      { kind: "action", title: "Open terminal", sub: "Toggle the integrated terminal", run: () => $("#term-btn")?.click() },
      { kind: "action", title: "Toggle sidebar", sub: "Collapse or expand the sidebar", run: () => $("#side-tog")?.click() },
      { kind: "action", title: "Tour this page", sub: "What each part of the current page is for", run: () => { const k = (location.hash.slice(1) || "sessions").split("/")[0]; if (typeof startTour === "function") startTour("page-" + k); } },
      { kind: "action", title: "Setup guide", sub: "Turn LFG on in a repo, hardened mode, where things are", run: () => { if (typeof setupGuide === "function") setupGuide(false); } },
      { kind: "action", title: "Keyboard shortcuts", sub: "Every shortcut, and your ⌘1…⌘9 pages", run: () => window.lfgShortcut && window.lfgShortcut("shortcuts") },
      { kind: "action", title: "Rebuild code map", sub: "Update the code graph", run: async () => { const r = await save("graphs_build", { repo: window.__lfgState?.repo, what: "update" }); toast(r.ok ? "Code map update started" : (r.why || "Couldn't start")); } },
    ];
    if (window.__LFG_DESKTOP__) {
      out.push({ kind: "action", title: "Keep Mac awake for 1 hour", sub: "Prevent idle system sleep", run: async () => { await save("desktop_keep_awake_for", { minutes: 60 }); toast("Keeping awake for 1 hour"); } });
      out.push({ kind: "action", title: "Allow Mac to sleep now", sub: "Release Keep Awake", run: async () => { await save("desktop_allow_sleep", {}); toast("Sleep allowed"); } });
      out.push({ kind: "action", title: "Open Desktop panel", sub: "Memory, power, and native actions", run: () => $("#desktop-btn")?.click() });
      out.push({ kind: "action", title: "Open repo in new tab", sub: "Each repo gets its own native tab; pick its branch inside", run: () => window.openWorkspaceDialog ? window.openWorkspaceDialog("", "") : toast("Desktop only") });
      out.push({ kind: "action", title: "Memory & Power", sub: "Pressure trend and Keep Awake", run: () => { location.hash = "#power"; } });
    }
    return out;
  }

  async function load() {
    if (loaded) return loaded;
    const sessionPromise = api("sessions").then(d => (d.sessions || []).slice(0, 50).map(s => ({
      kind: "session", title: s.title || "Untitled session",
      sub: [s.state, s.branch, s.worktree_name].filter(Boolean).join(" · "),
      run: () => { location.hash = `#sessions/${s.id}`; },
    }))).catch(() => []);
    const workPromise = api("desktop_work").then(d => (d.items || []).slice(0, 50).map(w => ({
      kind: "work", title: w.title, sub: [w.key, w.status, w.branch].filter(Boolean).join(" · "),
      run: () => { location.hash = `#work/${w.id}`; },
    }))).catch(() => []);
    const pageItems = PAGES_SHORT.map(([k, title, sub]) => ({ kind: "page", title, sub, run: () => { location.hash = `#${k}`; } }));
    loaded = [...pageItems, ...actions(), ...await sessionPromise, ...await workPromise];
    return loaded;
  }

  function score(q, text) {
    q = q.toLowerCase();
    text = text.toLowerCase();
    if (!q) return 1;
    if (text.startsWith(q)) return 100;
    if (text.includes(q)) return 50;
    let i = 0;
    for (const ch of text) if (ch === q[i]) i++;
    return i === q.length ? 10 : 0;
  }

  function render(q) {
    const all = loaded || [];
    const filtered = all.map(x => ({ x, s: Math.max(score(q, x.title), score(q, x.sub || "") * 0.6) }))
      .filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, 30).map(r => r.x);
    items = filtered;
    active = 0;
    list.innerHTML = filtered.length ? filtered.map((x, i) => `<button class="cmdk-item${i === 0 ? " on" : ""}" role="option" data-i="${i}">
      <span class="cmdk-kind">${esc(x.kind)}</span>
      <span class="grow"><span class="cmdk-title">${esc(x.title)}</span><span class="cmdk-sub">${esc(x.sub || "")}</span></span>
    </button>`).join("") : '<div class="cmdk-empty">Nothing matches</div>';
    $$("[data-i]", list).forEach(b => b.onclick = () => choose(+b.dataset.i));
  }

  function move(delta) {
    if (!items.length) return;
    active = (active + delta + items.length) % items.length;
    $$("[data-i]", list).forEach((b, i) => b.classList.toggle("on", i === active));
    const el = $(`[data-i="${active}"]`, list);
    if (el) el.scrollIntoView({ block: "nearest" });
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); return close(); }
    if (e.key === "ArrowDown") { e.preventDefault(); return move(1); }
    if (e.key === "ArrowUp") { e.preventDefault(); return move(-1); }
    if (e.key === "Enter") { e.preventDefault(); return choose(active); }
  }

  function choose(i) {
    const x = items[i];
    if (!x) return;
    close();
    try { x.run(); } catch (e) { toast(e.message || "That didn't work"); }
  }

  async function open() {
    ensure();
    overlay.hidden = false;
    input.value = "";
    input.focus();
    list.innerHTML = '<div class="cmdk-empty"><span class="lfg-loader"></span> Loading…</div>';
    loaded = null;
    await load();
    render("");
  }

  function close() {
    if (overlay) overlay.hidden = true;
  }

  window.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (overlay && !overlay.hidden) close(); else open();
    }
  });
  window.addEventListener("lfg-command-palette", open);
  window.__lfgCommandPalette = { open, close };
})();