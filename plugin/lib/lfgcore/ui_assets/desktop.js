/* LFG Desktop adapter. Loaded everywhere, active only when the Tauri shell sets window.__LFG_DESKTOP__.
   Browser mode is untouched. Native actions go through the same local, authenticated LFG API.
   This file has no external resources and never stores tokens or secrets. */
(function () {
  "use strict";
  const desktop = !!window.__LFG_DESKTOP__;
  if (!desktop) return;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const bytes = n => {
    n = Number(n) || 0;
    if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + " GB";
    if (n >= 1024 ** 2) return Math.round(n / 1024 ** 2) + " MB";
    return Math.max(0, Math.round(n / 1024)) + " KB";
  };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : console.log(t));
  const appState = () => window.__lfgState || null;

  async function desktopApi(view, params = {}) {
    const q = new URLSearchParams(params);
    const r = await fetch(`/api/${view}?${q}`, { headers: window.__lfgHeaders ? window.__lfgHeaders() : {} });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  async function desktopSave(what, body = {}) {
    const r = await fetch(`/api/save/${what}`, {
      method: "POST",
      headers: window.__lfgHeaders ? window.__lfgHeaders({ "Content-Type": "application/json" })
                                 : { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.why || `HTTP ${r.status}`);
    return d;
  }

  /* ---------------------------------------------------------------- quick ask */
  function quickAsk() {
    location.hash = "#sessions";
    setTimeout(() => {
      const ta = $("#ss-text");
      if (ta) {
        ta.focus();
        ta.scrollIntoView({ block: "center" });
      } else {
        setTimeout(() => { const t = $("#ss-text"); if (t) t.focus(); }, 250);
      }
    }, 80);
  }
  window.addEventListener("lfg-quick-ask", quickAsk);

  /* ---------------------------------------------------------------- repo tabs */
  const tauri = () => (window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__.core : null);
  /* A workspace is a repo in its own native tab; its branch is picked inside the tab, like anywhere in LFG.
     With a repo given, open (or switch to) its tab; otherwise pick a repo. */
  async function openWorkspaceDialog(repo, branch) {
    const st = appState() || {};
    const repos = (st.repos || []).filter(r => r && r.id);
    const open = async (rid) => {
      if (!tauri()) return toast("Workspace tabs are in the LFG Desktop app");
      try {
        const r = await tauri().invoke("open_workspace", { repo: rid, branch: branch || "", path: null });
        const name = (repos.find(x => x.id === rid) || {}).name || rid;
        toast(r && r.existing ? `Switched to ${name}` : `Opened ${name} in a new tab`);
      } catch (e) { toast(String(e && e.message ? e.message : e)); }
    };
    if (repo) return open(repo);
    if (!repos.length) return toast("No projects yet: turn LFG on in a repo first");
    let openTabs = [];
    try { openTabs = (tauri() ? await tauri().invoke("list_workspaces") : []) || []; } catch (e) { openTabs = []; }
    const tabRepos = new Set(openTabs.map(w => w.repo));
    const here = (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo || "";
    const home = p => String(p || "").replace(/^\/Users\/[^/]+/, "~");
    document.querySelectorAll(".ws-sheet").forEach(x => x.remove());
    const el = document.createElement("div");
    el.className = "cmdk ws-sheet";
    el.innerHTML = `<div class="cmdk-panel ws-panel" role="dialog" aria-label="Open a repo in a new tab">
      <div class="ws-h"><b>Open a repo in a new tab</b><span>Each repo gets its own tab, branch and terminal. ⌘⇧] and ⌘⇧[ switch tabs.</span></div>
      <div class="cmdk-input"><svg class="ico" viewBox="0 0 24 24"><path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3"/></svg>
        <input id="cmdk-q" type="text" placeholder="Search repos" autocomplete="off" spellcheck="false"><kbd>esc</kbd></div>
      <div class="cmdk-list ws-list" role="listbox"></div>
      <div class="cmdk-foot"><span>↑↓ to move</span><span>↵ to open</span><span>esc to close</span></div></div>`;
    document.body.append(el);
    const q = el.querySelector("input"), list = el.querySelector(".ws-list");
    let shown = [], cur = 0;
    const draw = () => {
      const f = q.value.trim().toLowerCase();
      shown = repos.filter(r => !f || `${r.name} ${r.root}`.toLowerCase().includes(f));
      cur = Math.min(cur, Math.max(0, shown.length - 1));
      list.innerHTML = shown.map((r, i) => {
        const badge = r.id === here ? '<span class="ws-badge">This tab</span>' : tabRepos.has(r.id) ? '<span class="ws-badge on">Open · switch</span>' : "";
        return `<button class="cmdk-item ws-item${i === cur ? " on" : ""}" data-i="${i}" role="option">
          <span class="ws-ic"><svg class="ico" viewBox="0 0 24 24"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg></span>
          <span class="grow"><span class="cmdk-title">${esc(r.name || r.id)}</span><span class="cmdk-sub">${esc(home(r.root))}${r.branch ? ` · ${esc(r.branch)}` : ""}</span></span>${badge}</button>`;
      }).join("") || '<div class="cmdk-empty">No repo matches</div>';
      list.querySelectorAll("[data-i]").forEach(b => b.onclick = () => pick(+b.dataset.i));
      const on = list.querySelector(".on"); if (on) on.scrollIntoView({ block: "nearest" });
    };
    const close = () => el.remove();
    const pick = i => { const r = shown[i]; if (!r) return; close(); if (r.id !== here) open(r.id); };
    q.addEventListener("input", () => { cur = 0; draw(); });
    q.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); cur = Math.min(shown.length - 1, cur + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); cur = Math.max(0, cur - 1); draw(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(cur); }
    });
    el.addEventListener("mousedown", e => { if (e.target === el) close(); });
    draw();
    q.focus();
  }
  window.openWorkspaceDialog = openWorkspaceDialog;
  window.addEventListener("lfg-open-workspace", () => openWorkspaceDialog("", ""));

  /* Clicking a native notification focuses the exact page it was about. */
  (async function listenNotifications() {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen || (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo) return;  // the main window handles them
    try {
      await ev.listen("lfg-notification-click", e => {
        const p = (e && e.payload) || {};
        if (p.repo && appState() && appState().repo !== p.repo) {
          const exists = (appState().repos || []).some(r => r.id === p.repo);
          if (exists) {
            appState().repo = p.repo;
            if (!(window.__LFG_DESKTOP_WORKSPACE__ || {}).repo) localStorage.setItem("lfg.repo", p.repo);
            const sel = $("#repo"); if (sel) sel.value = p.repo;
          }
        }
        if (p.href) location.hash = p.href;
      });
    } catch (err) { /* browser mode or older shell */ }
  })();

  /* ---------------------------------------------------------------- edition: Lite ↔ Luxe
   The desktop app opens in the edition the person chose (Luxe by default). The top-bar button switches without
   restarting the engine: sessions and terminals keep running. The choice is saved in the engine and mirrored
   in this browser's localStorage so the browser banner stops offering it. */
  const edition = () => ((window.__LFG_DESKTOP_INFO__ && window.__LFG_DESKTOP_INFO__.edition) || "luxe");
  async function setEdition(to) {
    if (to !== "lite" && to !== "luxe") return;
    try {
      try { localStorage.setItem("lfg.edition", to); localStorage.removeItem("lfg.luxe.offer"); } catch (e) { /* private */ }
      // The shell switches every window and repo tab, and remembers it so new tabs open in this edition too
      if (tauri()) { try { await tauri().invoke("switch_edition", { edition: to }); return; } catch (e) { /* older shell */ } }
      await desktopSave("desktop_preferences", { values: { edition: to } });
      location.href = to === "luxe" ? "/luxe" : "/?lite";
    } catch (e) {
      toast("Couldn't switch edition: " + (e.message || e));
    }
  }
  window.__LFG_EDITION__ = { get: edition, set: setEdition };
  if (window.location.pathname === "/luxe") {
    try { localStorage.setItem("lfg.edition", "luxe"); } catch (e) { /* private */ }
  } else if (new URLSearchParams(location.search).has("lite")) {
    try { localStorage.setItem("lfg.edition", "lite"); } catch (e) { /* private */ }
  }

  function mount() {
    const top = $(".topbar");
    if (!top || $("#ws-new-btn")) return;
    // Open another repo in its own native tab. The visible way in; ⌘T and the tray do the same.
    const t = document.createElement("button");
    t.id = "ws-new-btn";
    t.className = "btn small ws-new";
    t.type = "button";
    t.title = "Open another repo in a new tab (⌘T)";
    t.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>New tab</span>';
    t.addEventListener("click", () => openWorkspaceDialog("", ""));
    top.insertBefore(t, $("#term-btn", top) || $(".bell", top) || null);
    // The premium switch: Lite -> Luxe. In Luxe, the mirror button goes back to Lite.
    if (window.location.pathname !== "/luxe") {
      const b = document.createElement("button");
      b.id = "luxe-switch";
      b.type = "button";
      b.className = "luxe-switch";
      b.title = "Try LFG Luxe: the editor-centred workspace";
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c.5 4.6 2.9 7 9.5 9.5-6.6 2.5-9 4.9-9.5 9.5-.5-4.6-2.9-7-9.5-9.5 6.6-2.5 9-4.9 9.5-9.5Z"/></svg><span>Try LFG Luxe</span>';
      b.addEventListener("click", () => setEdition("luxe"));
      top.insertBefore(b, t);
    }
    document.body.classList.add("lfg-desktop");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();