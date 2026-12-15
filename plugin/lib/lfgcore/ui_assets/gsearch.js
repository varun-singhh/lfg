/* Global search: ⌘F (Ctrl+F) outside the Editor. One keyboard surface across every repo LFG knows.
   Loaded after cmdk.js; looks like the ⌘K palette and the Editor's find palette. */
(function () {
  "use strict";
  if (typeof window.api !== "function") return;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : console.log(t));
  const api = (view, params = {}) => window.api(view, params);

<<<<<<< HEAD
  const curFile = () => (typeof window.__lfgCurFile === "function" ? window.__lfgCurFile() : null);
  const KINDS = [
    ["file", "This file", "The file open in the Editor"],
    ["code", "Code", "Every file"],
    ["symbols", "Symbols", "Definitions"],
    ["prs", "PRs", "Open pull requests"],
    ["issues", "Issues", "Todos / Linear"],
=======
  const KINDS = [
    ["code", "Code", "Every file"],
    ["symbols", "Symbols", "Definitions"],
    ["prs", "PRs", "Open pull requests"],
    ["issues", "Issues", "Linear / dev-graph"],
>>>>>>> origin/main
    ["sessions", "Sessions", "Claude Code"],
    ["worktrees", "Worktrees", "Every checkout"],
    ["docs", "Docs & knowledge", "Docs, notes, decisions"],
  ];
  const STORE = "lfg.gsearch.kind";
<<<<<<< HEAD
  let kind = (() => { try { const k = localStorage.getItem(STORE); return KINDS.some(x => x[0] === k) && k !== "file" ? k : "code"; } catch (e) { return "code"; } })();
=======
  let kind = (() => { try { const k = localStorage.getItem(STORE); return KINDS.some(x => x[0] === k) ? k : "code"; } catch (e) { return "code"; } })();
>>>>>>> origin/main

  let overlay = null, input = null, list = null, segs = null;
  let rows = [];       // flat, in draw order: {item, el} for keyboard
  let active = 0, seq = 0, timer = null, q = "", busy = false;

  function setKind(k) {
    if (!KINDS.some(x => x[0] === k) || kind === k) return;
    kind = k;
<<<<<<< HEAD
    if (k !== "file") try { localStorage.setItem(STORE, k); } catch (e) { /* private window */ }
=======
    try { localStorage.setItem(STORE, k); } catch (e) { /* private window */ }
>>>>>>> origin/main
    $$("[data-gs-kind]", segs).forEach(b => {
      const on = b.dataset.gsKind === k;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
<<<<<<< HEAD
    if (input) input.placeholder = k === "file" ? "Find in this file…" : "Search every project…";
=======
>>>>>>> origin/main
    run(true);
  }

  function ensure() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.className = "gs";
    overlay.hidden = true;
    overlay.innerHTML = `<div class="gs-panel" role="dialog" aria-label="Search all projects">
      <div class="gs-segs" role="tablist">${KINDS.map(([k, label, tip]) =>
        `<button role="tab" data-gs-kind="${k}" class="${k === kind ? "on" : ""}" aria-selected="${k === kind}" title="${esc(tip)}">${esc(label)}</button>`).join("")}</div>
      <div class="gs-input"><svg class="ico" viewBox="0 0 24 24"><path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3"/></svg>
        <input id="gs-q" type="text" placeholder="Search every project…" autocomplete="off" spellcheck="false">
        <kbd>esc</kbd></div>
      <div class="gs-list" id="gs-list" role="listbox"></div>
      <div class="gs-foot"><span>↑↓ to move</span><span>↵ to open</span><span>Tab switch kind</span><span>⌘F to close</span></div>
    </div>`;
    document.body.append(overlay);
    input = $("#gs-q", overlay);
    list = $("#gs-list", overlay);
    segs = $(".gs-segs", overlay);
    overlay.addEventListener("mousedown", e => { if (e.target === overlay) close(); });
    input.addEventListener("input", () => { q = input.value; active = 0; run(false); });
    input.addEventListener("keydown", onKey);
    $$("[data-gs-kind]", segs).forEach(b => b.onclick = () => { setKind(b.dataset.gsKind); input.focus(); });
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(); }
    if (e.key === "ArrowDown") { e.preventDefault(); return move(1); }
    if (e.key === "ArrowUp") { e.preventDefault(); return move(-1); }
    if (e.key === "Enter") { e.preventDefault(); return choose(active); }
    if (e.key === "Tab") {
      e.preventDefault();
<<<<<<< HEAD
      const order = KINDS.map(x => x[0]).filter(k => k !== "file" || curFile());
=======
      const order = KINDS.map(x => x[0]);
>>>>>>> origin/main
      const i = order.indexOf(kind);
      setKind(order[(i + (e.shiftKey ? order.length - 1 : 1)) % order.length]);
    }
  }

  function move(delta) {
    if (!rows.length) return;
    active = (active + delta + rows.length) % rows.length;
    rows.forEach((r, i) => r.el.classList.toggle("on", i === active));
    const el = rows[active].el;
    if (el) el.scrollIntoView({ block: "nearest" });
  }

  function mark(text, query) {
    const s = String(text ?? "");
    if (!query) return esc(s);
    const low = s.toLowerCase(), needle = query.toLowerCase();
    let out = "", i = 0, at;
    while ((at = low.indexOf(needle, i)) >= 0) {
      out += esc(s.slice(i, at)) + "<mark>" + esc(s.slice(at, at + query.length)) + "</mark>";
      i = at + query.length;
    }
    return out + esc(s.slice(i));
  }

  function itemHtml(it, i, query) {
<<<<<<< HEAD
    if (kind === "code" || kind === "file") {
=======
    if (kind === "code") {
>>>>>>> origin/main
      return `<button class="gs-hit${i === active ? " on" : ""}" role="option" data-i="${i}">
        <span class="gs-ln">${it.line || ""}</span>
        <span class="gs-tx">${mark(it.preview != null ? it.preview : it.sub || "", query)}</span></button>`;
    }
    const sub = it.sub || "";
    return `<button class="gs-item${i === active ? " on" : ""}" role="option" data-i="${i}">
      <span class="grow"><span class="gs-title">${mark(it.title || "", query)}</span>${sub ? `<span class="gs-sub">${mark(sub, query)}</span>` : ""}</span>
      ${it.kind ? `<span class="gs-kind">${esc(it.kind)}</span>` : ""}</button>`;
  }

  function draw(data) {
    rows = [];
    const groups = (data && data.groups) || [];
    if (data && data.error) {
      list.innerHTML = `<div class="gs-empty">${esc(data.error)}</div>`;
      return;
    }
    if (!groups.length) {
      list.innerHTML = `<div class="gs-empty">${busy ? '<span class="lfg-loader"></span> Searching…' :
        q.trim().length < 2 ? "Type at least 2 characters" : "No matches"}</div>`;
      return;
    }
    let html = "";
    for (const g of groups) {
      html += `<div class="gs-group"><div class="gs-repo">${esc(g.name || g.repo)}<span>${esc(g.repo)}</span></div>`;
<<<<<<< HEAD
      const byFile = (kind === "code" || kind === "symbols") && !g.oneFile;
=======
      const byFile = kind === "code" || kind === "symbols";
>>>>>>> origin/main
      let lastFile = null;
      for (const it of g.items) {
        const i = rows.length;
        if (byFile && it.path !== lastFile) {
          lastFile = it.path;
          html += `<div class="gs-file">${esc(it.path)}</div>`;
        }
        html += itemHtml(it, i, q.trim());
        rows.push({ item: it, repo: g.repo, el: null });
      }
      html += "</div>";
    }
    if (data.truncated) html += '<div class="gs-more">More matches than fit here. Narrow the search.</div>';
    list.innerHTML = html;
    rows.forEach((r, i) => { r.el = list.querySelector(`[data-i="${i}"]`); });
    $$("[data-i]", list).forEach(b => {
      b.onmouseenter = () => { active = +b.dataset.i; rows.forEach((r, i) => r.el.classList.toggle("on", i === active)); };
      b.onclick = () => choose(+b.dataset.i);
    });
    active = Math.min(active, rows.length - 1);
    if (rows[active]) rows[active].el.classList.add("on");
  }

  function run(now) {
    clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < 2) { busy = false; seq++; draw(null); return; }
<<<<<<< HEAD
    if (kind === "file") { seq++; busy = false; return draw(findInFile(query)); }
=======
>>>>>>> origin/main
    const go = async () => {
      const mine = ++seq;
      busy = true;
      if (!rows.length) draw(null);
      let data;
      try { data = await api("gsearch", { kind, q: query }); }
      catch (e) { data = { groups: [], error: e.message || "Search failed" }; }
      if (mine !== seq) return;  // a newer query (or kind) is in flight
      busy = false;
      draw(data);
    };
    if (now) go(); else timer = setTimeout(go, 200);
  }

<<<<<<< HEAD
  function findInFile(query) {
    const f = curFile();
    if (!f) return { groups: [], error: "Open a file in the Editor first" };
    const needle = query.toLowerCase(), items = [];
    const lines = (f.text || "").split("\n");
    for (let i = 0; i < lines.length && items.length < 300; i++) {
      if (lines[i].toLowerCase().includes(needle)) items.push({ path: f.path, line: i + 1, preview: lines[i].trim().slice(0, 240) });
    }
    return { groups: items.length ? [{ repo: "", name: f.path, oneFile: true, items }] : [], truncated: items.length >= 300 };
  }

=======
>>>>>>> origin/main
  function goTo(rid, href) {
    const ws = window.__LFG_DESKTOP_WORKSPACE__;
    if (ws && ws.repo && ws.repo !== rid) {
      if (typeof window.goOtherRepoTab === "function") return window.goOtherRepoTab(rid, href);
      location.hash = href;  // older shell: no cross-tab helper
      return;
    }
    if (!ws && rid && window.__lfgState && window.__lfgState.repo !== rid &&
        (window.__lfgState.repos || []).some(x => x.id === rid)) {
      const sel = document.getElementById("repo");
      if (sel) {
        sel.value = rid;
        Promise.resolve(sel.onchange ? sel.onchange() : null).then(() => { location.hash = href; });
        return;
      }
    }
    location.hash = href;
  }

  function choose(i) {
    const r = rows[i];
    if (!r) return;
    const it = r.item;
    close();
<<<<<<< HEAD
    if (kind === "file" || (window.__lfgOpenAt && (kind === "code" || kind === "symbols") &&
        (!r.repo || !window.__lfgState || window.__lfgState.repo === r.repo))) {
      return window.__lfgOpenAt(it.path, it.line || 1);
    }
=======
>>>>>>> origin/main
    if (kind === "code" || kind === "symbols") {
      if (!it.path) return toast("That result has no file");
      try { sessionStorage.setItem("lfg.editor.open", JSON.stringify({ path: it.path, line: it.line || 1 })); } catch (e) { /* private window */ }
      const sameRepo = window.__lfgState && window.__lfgState.repo === r.repo;
      const onEditor = location.hash === "#editor" || location.hash.startsWith("#editor/");
      goTo(r.repo, "#editor");
      if (sameRepo && onEditor && typeof route === "function") route({ soft: true });
      return;
    }
    if (it.href) goTo(r.repo, it.href);
    else if (it.url) window.open(it.url, "_blank", "noopener");
  }

<<<<<<< HEAD
  function open(opts) {
    ensure();
    const fileOk = !!curFile();
    const fb = $('[data-gs-kind="file"]', segs);
    if (fb) fb.hidden = !fileOk;
    const want = opts && opts.kind === "file" && fileOk ? "file" : kind === "file" && !fileOk ? (localStorage.getItem(STORE) || "code") : null;
    if (want && want !== kind) setKind(want);
    input.placeholder = kind === "file" ? "Find in this file…" : "Search every project…";
=======
  function open() {
    ensure();
>>>>>>> origin/main
    overlay.hidden = false;
    q = input.value;
    input.focus();
    input.select();
    run(true);
  }

  function close() {
    if (overlay) overlay.hidden = true;
    clearTimeout(timer);
    seq++;
  }

  function inEditor() {
    return location.hash === "#editor" || location.hash.startsWith("#editor/");
  }

  document.addEventListener("keydown", e => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return;
    if (inEditor()) return;  // the Editor has its own ⌘F
<<<<<<< HEAD
    if (document.documentElement.classList.contains("luxe-embed")) return;  // inside LFG Luxe, Luxe opens the one search
=======
>>>>>>> origin/main
    const t = e.target;
    if (t && t.closest && t.closest(".xterm")) return;  // the terminal's own find
    if (overlay && !overlay.hidden) {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    e.preventDefault();
    e.stopPropagation();
    open();
  }, true);

<<<<<<< HEAD
  window.addEventListener("lfg-global-search", () => open());
=======
  window.addEventListener("lfg-global-search", open);
>>>>>>> origin/main
  window.__lfgGlobalSearch = { open, close };
})();