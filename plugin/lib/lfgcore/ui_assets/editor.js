/* Editor: a small VS Code-like editor for the current repo. Explorer and search in the sidebar, tabs, a
   textarea over a syntax-highlight layer, find/replace in the file and across the repo. No external libraries;
   everything stays in this page and the local lfg ui server. Loaded after app.js. */
(function () {
  "use strict";
  if (typeof PAGES === "undefined") return;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (view, params = {}) => window.api(view, params);
  const save = (what, body) => window.save(what, body);
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : undefined);
  const state = () => window.__lfgState || {};
  const repoId = () => state().repo || "";
  const MOD = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";
  const ALT = /Mac/.test(navigator.platform) ? "⌥" : "Alt+";

  const ED = {
    repos: {},          // repo id -> {tree, tabs, active, collapsed, filter, search}
    pane: "explorer",  // explorer | search
    root: null,
    ta: null, hl: null, marks: null, gutter: null,
    lineH: 20,
    find: { open: false, replace: false, q: "", regex: false, case: false, word: false, ranges: [], cur: -1 },
  };

  function R() {
    const rid = repoId();
    if (!ED.repos[rid]) ED.repos[rid] = { tree: null, tabs: [], active: null, collapsed: new Set(), filter: "", search: null };
    return ED.repos[rid];
  }

  /* ------------------------------------------------------------------ languages */
  const EXT = {
    js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "ts", tsx: "ts", py: "py", pyw: "py", rs: "rs",
    go: "go", json: "json", jsonc: "json", css: "css", scss: "css", html: "html", htm: "html", xml: "html",
    svg: "html", md: "md", markdown: "md", sh: "sh", bash: "sh", zsh: "sh", yaml: "yaml", yml: "yaml",
    toml: "toml",
  };
  const LABEL = { js: "JavaScript", ts: "TypeScript", py: "Python", rs: "Rust", go: "Go", json: "JSON", css: "CSS",
    html: "HTML", md: "Markdown", sh: "Shell", yaml: "YAML", toml: "TOML", text: "Plain text" };
  const KW = {
    js: "async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield true false null undefined",
    ts: "async await break case catch class const continue declare default delete do else enum export extends finally for from function get if implements import in instanceof interface keyof let namespace new of private protected public readonly return set static super switch this throw try type typeof var void while with yield as is satisfies true false null undefined unknown any string number boolean",
    py: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None self match case",
    rs: "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while true false",
    go: "break case chan const continue defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil",
    json: "true false null",
    css: "important inherit initial unset auto none flex grid block inline relative absolute fixed sticky",
    html: "doctype html head body div span script style link meta title",
    sh: "if then else elif fi for while do done case esac function in return exit export local readonly echo set unset source alias",
    yaml: "true false null yes no on off",
    toml: "true false",
  };
  const HASH_COMMENT = new Set(["py", "sh", "yaml", "toml"]);
  const SLASH_COMMENT = new Set(["js", "ts", "rs", "go", "json", "css"]);
  const BLOCK_COMMENT = new Set(["js", "ts", "rs", "go", "json", "css"]);

  function langFor(path) {
    const base = path.split("/").pop() || "";
    if (/^(Dockerfile|Makefile|Jenkinsfile)$/i.test(base)) return "sh";
    if (/^\.?(bashrc|zshrc|profile)$/i.test(base)) return "sh";
    const m = /\.([A-Za-z0-9]+)$/.exec(base);
    return (m && EXT[m[1].toLowerCase()]) || "text";
  }
  function indentOf(text) {
    const counts = { 2: 0, 4: 0 };
    for (const line of text.split("\n").slice(0, 400)) {
      const m = /^( +)\S/.exec(line);
      if (!m) continue;
      const n = m[1].length;
      if (n % 4 === 0) counts[4]++;
      if (n % 2 === 0) counts[2]++;
    }
    return counts[4] > counts[2] ? 4 : counts[2] ? 2 : 4;
  }

  /* ------------------------------------------------------------------ syntax highlighting
     One line at a time, a combined regex per language; block comments carry a little state across lines.
     Good enough to read code by, never a parser. */
  function tokenRe(lang) {
    const alt = [];
    const add = (name, src) => { if (src) alt.push(`(?<${name}>${src})`); };
    if (lang === "md") {
      add("com", "^#{1,6} .*$");
      add("str", "`[^`]*`");
      add("kw", "\\*\\*[^*]+\\*\\*|__[^_]+__");
      add("num", "\\[[^]]*\\]\\([^)]*\\)");
      add("str2", "^\\s*>.*$");
    } else {
      if (BLOCK_COMMENT.has(lang)) add("com", "/\\*[\\s\\S]*?(?:\\*/|$)");
      if (SLASH_COMMENT.has(lang)) add("com2", "//[^\\n]*");
      if (HASH_COMMENT.has(lang)) add("com3", "#[^\\n]*");
      if (lang === "html") add("com4", "<!--[\\s\\S]*?(?:-->|$)");
      if (lang === "html") add("kw", "</?[A-Za-z][^>]*>");
      add("str", '"(?:\\\\.|[^"\\\\])*"');
      add("str2", "'(?:\\\\.|[^'\\\\])*'");
      if (["js", "ts", "sh"].includes(lang)) add("str3", "`(?:\\\\.|[^`\\\\])*`");
      add("num", "\\b0[xX][0-9a-fA-F]+\\b|\\b\\d+(?:\\.\\d+)?\\b");
      if (KW[lang]) add("kw2", "\\b(?:" + KW[lang].split(/\s+/).join("|") + ")\\b");
    }
    if (!alt.length) return null;
    try { return new RegExp(alt.join("|"), "g"); } catch (e) { return null; }
  }
  const TOKEN_RES = {};
  function highlightLine(line, lang, st) {
    if (st.block) {
      const end = line.indexOf(st.block);
      if (end < 0) return `<span class="ed-tok-com">${esc(line)}</span>`;
      const head = `<span class="ed-tok-com">${esc(line.slice(0, end + st.block.length))}</span>`;
      const rest = line.slice(end + st.block.length);
      st.block = null;
      return head + highlightLine(rest, lang, st);
    }
    const re = TOKEN_RES[lang] || (TOKEN_RES[lang] = tokenRe(lang));
    if (!re) return esc(line);
    re.lastIndex = 0;
    let out = "", last = 0, m;
    while ((m = re.exec(line))) {
      if (m.index === re.lastIndex) { re.lastIndex++; continue; }
      out += esc(line.slice(last, m.index));
      const g = m.groups;
      const kind = g.com !== undefined || g.com2 !== undefined || g.com3 !== undefined || g.com4 !== undefined ? "com"
        : g.str !== undefined || g.str2 !== undefined || g.str3 !== undefined ? "str"
        : g.num !== undefined ? "num" : "kw";
      const tok = m[0];
      if (kind === "com" && /^\/\*/.test(tok) && !/\*\/$/.test(tok)) st.block = "*/";
      if (kind === "com" && /^<!--/.test(tok) && !/-->$/.test(tok)) st.block = "-->";
      out += `<span class="ed-tok-${kind}">${esc(tok)}</span>`;
      last = m.index + tok.length;
    }
    return out + esc(line.slice(last));
  }
  function highlight(text, lang) {
    const st = { block: null };
    return text.split("\n").map(line => highlightLine(line, lang, st)).join("\n");
  }

  /* ------------------------------------------------------------------ file icons: coloured glyphs, no assets */
  const ICONS = {
    js: ["JS", "js"], jsx: ["JS", "js"], mjs: ["JS", "js"], cjs: ["JS", "js"], ts: ["TS", "ts"], tsx: ["TS", "ts"],
    py: ["PY", "py"], rs: ["RS", "rs"], go: ["GO", "go"], json: ["{}", "json"], css: ["#", "css"],
    scss: ["#", "css"], html: ["<>", "html"], htm: ["<>", "html"], xml: ["<>", "html"], svg: ["<>", "html"],
    md: ["M", "md"], markdown: ["M", "md"], sh: ["$", "sh"], bash: ["$", "sh"], zsh: ["$", "sh"],
    yaml: ["Y", "yaml"], yml: ["Y", "yaml"], toml: ["T", "toml"], txt: ["T", "txt"],
  };
  function fileIcon(path) {
    const base = path.split("/").pop() || path;
    const ext = (base.includes(".") ? base.split(".").pop() : "").toLowerCase();
    const [glyph, cls] = ICONS[ext] || ["·", "file"];
    return `<span class="ed-fic ed-fic-${cls}" aria-hidden="true">${esc(glyph)}</span>`;
  }

  /* ------------------------------------------------------------------ page shell */
  function shell() {
    return `<div class="ed-page">
      <aside class="ed-side" aria-label="Editor sidebar">
        <div class="ed-activity" role="tablist" aria-label="Sidebar panes">
          <button class="ed-act" data-ed-pane="explorer" role="tab" title="Explorer (${MOD}${/Mac/.test(navigator.platform) ? "⇧" : "Shift+"}E)" aria-label="Explorer">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6l2 2h8v12H4z"/><path d="M4 9h16"/></svg></button>
          <button class="ed-act" data-ed-pane="search" role="tab" title="Search (${MOD}⇧F)" aria-label="Search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg></button>
        </div>
        <div class="ed-side-body">
          <section class="ed-pane" data-ed-pane-body="explorer" aria-label="Explorer">
            <div class="ed-pane-h"><span>Explorer</span><span class="ed-pane-actions">
              <button class="ed-icon" data-ed-new title="New file" aria-label="New file">+</button>
              <button class="ed-icon" data-ed-refresh title="Refresh file list" aria-label="Refresh file list">↻</button>
            </span></div>
            <div class="ed-filter"><input type="search" data-ed-filter placeholder="Filter files" autocomplete="off" spellcheck="false" aria-label="Filter files"></div>
            <div class="ed-tree" role="tree" aria-label="Files"></div>
          </section>
          <section class="ed-pane" data-ed-pane-body="search" aria-label="Search" hidden>
            <div class="ed-pane-h"><span>Search</span></div>
            <div class="ed-search-form">
              <div class="ed-search-row"><input type="text" data-ed-q placeholder="Search" autocomplete="off" spellcheck="false" aria-label="Search query">
                <button class="ed-go" data-ed-search-go title="Search">Search</button></div>
              <div class="ed-toggles">
                <button class="ed-tog" data-ed-opt="case" title="Match case" aria-pressed="false">Aa</button>
                <button class="ed-tog" data-ed-opt="word" title="Whole word" aria-pressed="false">ab</button>
                <button class="ed-tog" data-ed-opt="regex" title="Regular expression" aria-pressed="false">.*</button>
              </div>
              <input type="text" data-ed-include placeholder="Files to include (e.g. *.py, src/**)" autocomplete="off" spellcheck="false" aria-label="Files to include">
              <input type="text" data-ed-exclude placeholder="Files to exclude" autocomplete="off" spellcheck="false" aria-label="Files to exclude">
              <div class="ed-replace-row"><input type="text" data-ed-replace-q placeholder="Replace with" autocomplete="off" spellcheck="false" aria-label="Replace with">
                <button class="ed-go" data-ed-replace-all title="Replace every match in the files above">Replace All</button></div>
              <div class="ed-search-msg" aria-live="polite"></div>
            </div>
            <div class="ed-results" role="list"></div>
          </section>
        </div>
      </aside>
      <section class="ed-main">
        <div class="ed-tabs" role="tablist" aria-label="Open files"></div>
        <div class="ed-body"><div class="ed-welcome"><div class="ed-welcome-mark">&lt;/&gt;</div><h2>Editor</h2>
          <p>Open a file from the Explorer, or search across the project.</p>
          <p class="ed-keys">${MOD}S save · ${MOD}F find · ${MOD}${ALT}F replace · ${MOD}⇧F search in files</p></div></div>
        <div class="ed-status" aria-live="polite"></div>
      </section>
    </div>`;
  }

  function unavailable(why) {
    return `<div class="ed-page ed-unavailable"><div class="callout warn"><b>Editor isn't available</b><div class="small" style="margin-top:2px">${esc(why || "Pick a project first.")}</div></div></div>`;
  }

  PAGES.editor = async () => {
    const rid = repoId();
    if (!rid) return unavailable("Pick a project in the sidebar, then open the Editor.");
    const r = R();
    if (ED.lastRepo !== rid) {  // a repo change means that repo's tree, not the previous one's
      ED.lastRepo = rid;
      if (r.tree) r.tree = null;
      r.autoCollapsed = false;
    }
    if (!r.tree) {
      try {
        const t = await api("editor_tree");
        if (t && t.available === false) return unavailable(t.why);
        r.tree = t;
      } catch (e) {
        return unavailable("Couldn't read the project's files: " + e.message);
      }
    }
    return shell();
  };
  if (typeof TITLES !== "undefined") TITLES.editor = "Editor";
  if (typeof ICON !== "undefined") ICON.editor = "M4 5h16v14H4zM8 9l-2 3 2 3M12 15h5";

  /* ------------------------------------------------------------------ wiring */
  function wireEditor(root) {
    ED.root = root;
    const page = $(".ed-page", root);
    if (!page) return;
    $$("[data-ed-pane]", page).forEach(b => b.onclick = () => setPane(b.dataset.edPane, true));
    const filter = $("[data-ed-filter]", page);
    filter.value = R().filter || "";
    filter.oninput = () => { R().filter = filter.value; renderTree(); };
    $("[data-ed-refresh]", page).onclick = () => refreshTree();
    $("[data-ed-new]", page).onclick = () => newFile();
    const q = $("[data-ed-q]", page);
    q.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } };
    $("[data-ed-search-go]", page).onclick = () => runSearch();
    $$("[data-ed-opt]", page).forEach(b => b.onclick = () => toggleSearchOpt(b));
    ["[data-ed-include]", "[data-ed-exclude]", "[data-ed-replace-q]"].forEach(s => {
      const el = $(s, page);
      el.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } };
    });
    $("[data-ed-replace-all]", page).onclick = () => replaceEverywhere();
    const tree = $(".ed-tree", page);
    tree.addEventListener("click", onTreeClick);
    tree.addEventListener("dblclick", onTreeDblClick);
    setPane(ED.pane, false);
    renderTree();
    renderTabs();
    renderActive();
    const sr = R().search;
    if (sr) { restoreSearchForm(); renderResults(); }
    else searchMsg("");
  }

  function setPane(name, focus) {
    ED.pane = name;
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    $$("[data-ed-pane]", page).forEach(b => {
      const on = b.dataset.edPane === name;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $$("[data-ed-pane-body]", page).forEach(p => { p.hidden = p.dataset.edPaneBody !== name; });
    if (focus) {
      if (name === "search") { const q = $("[data-ed-q]", page); q.focus(); q.select(); }
      else $("[data-ed-filter]", page)?.focus();
    }
  }

  /* ------------------------------------------------------------------ explorer */
  function buildTree(files) {
    const root = { dirs: {}, files: [] };
    for (const f of files) {
      const parts = f.split("/");
      let node = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const p = parts[i];
        node = node.dirs[p] || (node.dirs[p] = { dirs: {}, files: [] });
      }
      node.files.push({ path: f, name: parts[parts.length - 1] });
    }
    return root;
  }
  function sortNode(node) {
    for (const d of Object.values(node.dirs)) sortNode(d);
    node.files.sort((a, b) => a.name.localeCompare(b.name));
  }
  function ensureExpanded(path) {
    const r = R();
    const parts = path.split("/");
    let p = "";
    for (let i = 0; i < parts.length - 1; i++) { p = p ? p + "/" + parts[i] : parts[i]; r.collapsed.delete(p); }
  }
  function treeRows(node, base, depth, out) {
    const dirs = Object.keys(node.dirs).sort((a, b) => a.localeCompare(b));
    for (const name of dirs) {
      const path = base ? base + "/" + name : name;
      const collapsed = R().collapsed.has(path);
      out.push(`<div class="ed-row ed-dir${collapsed ? " closed" : ""}" data-ed-dir="${esc(path)}" role="treeitem" aria-expanded="${!collapsed}" style="padding-left:${6 + depth * 12}px" title="${esc(path)}">` +
        `<span class="ed-chev">▾</span><span class="ed-folder" aria-hidden="true"></span><span class="ed-name">${esc(name)}</span></div>`);
      if (!collapsed) treeRows(node.dirs[name], path, depth + 1, out);
    }
    for (const f of node.files) {
      const active = R().active === f.path ? " on" : "";
      out.push(`<div class="ed-row ed-file${active}" data-ed-file="${esc(f.path)}" role="treeitem" style="padding-left:${20 + depth * 12}px" title="${esc(f.path)}">` +
        `${fileIcon(f.path)}<span class="ed-name">${esc(f.name)}</span></div>`);
    }
    return out;
  }
  function renderTree() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    const box = $(".ed-tree", page);
    const r = R();
    if (!r.tree) { box.innerHTML = '<p class="ed-side-note">Loading…</p>'; return; }
    const files = r.tree.files || [];
    const q = (r.filter || "").trim().toLowerCase();
    if (q) {
      const hits = files.filter(f => f.toLowerCase().includes(q)).slice(0, 600);
      box.innerHTML = hits.length ? hits.map(f => `<div class="ed-row ed-file${r.active === f ? " on" : ""}" data-ed-file="${esc(f)}" role="treeitem" title="${esc(f)}">${fileIcon(f)}<span class="ed-name ed-path">${esc(f)}</span></div>`).join("")
        : '<p class="ed-side-note">No files match.</p>';
      if (files.length >= 600 && hits.length === 600) box.insertAdjacentHTML("beforeend", '<p class="ed-side-note">First 600 matches shown.</p>');
      return;
    }
    if (!files.length) { box.innerHTML = '<p class="ed-side-note">No files here yet.</p>'; return; }
    const tree = buildTree(files);
    sortNode(tree);
    if (!r.collapsed.size && !r.autoCollapsed) {  // like VS Code: folders start closed; the open file's are shown
      r.autoCollapsed = true;
      const walk = (node, base) => {
        for (const name of Object.keys(node.dirs)) {
          const p = base ? base + "/" + name : name;
          r.collapsed.add(p);
          walk(node.dirs[name], p);
        }
      };
      walk(tree, "");
      if (r.active) ensureExpanded(r.active);
    }
    const rows = treeRows(tree, "", 0, []);
    box.innerHTML = rows.join("") + (r.tree.truncated ? '<p class="ed-side-note">File list capped at 20,000. Use the filter.</p>' : "");
  }
  function onTreeClick(e) {
    const dir = e.target.closest("[data-ed-dir]");
    if (dir) {
      const p = dir.dataset.edDir;
      const set = R().collapsed;
      if (set.has(p)) set.delete(p); else set.add(p);
      renderTree();
      return;
    }
    const f = e.target.closest("[data-ed-file]");
    if (f) openFile(f.dataset.edFile, { preview: true });
  }
  function onTreeDblClick(e) {
    const f = e.target.closest("[data-ed-file]");
    if (!f) return;
    e.preventDefault();
    const t = R().tabs.find(t => t.path === f.dataset.edFile);
    if (t) { t.preview = false; renderTabs(); renderTree(); }
  }
  async function refreshTree() {
    const r = R();
    try {
      const t = await api("editor_tree");
      if (t && t.available === false) { toast(t.why); return; }
      r.tree = t;
      r.autoCollapsed = false;
      renderTree();
    } catch (e) { toast("Couldn't refresh: " + e.message); }
  }
  async function newFile() {
    const p = prompt("New file path, relative to the project root:", "");
    if (!p) return;
    const r = await save("editor_save", { repo: repoId(), path: p.trim(), text: "", create: true, eol: "LF" });
    if (!r || r.ok === false) { alert((r && r.why) || "Couldn't create the file."); return; }
    await refreshTree();
    openFile(p.trim(), { preview: false });
  }

  /* ------------------------------------------------------------------ tabs + open files */
  function activeTab() {
    const r = R();
    return r.tabs.find(t => t.path === r.active) || null;
  }
  function baseName(p) { return p.split("/").pop() || p; }
  function renderTabs() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    const strip = $(".ed-tabs", page);
    const r = R();
    if (!r.tabs.length) { strip.innerHTML = ""; strip.hidden = true; return; }
    strip.hidden = false;
    strip.innerHTML = r.tabs.map(t => {
      const on = t.path === r.active;
      return `<div class="ed-tab${on ? " on" : ""}${t.preview ? " preview" : ""}" role="tab" aria-selected="${on}" data-ed-tab="${esc(t.path)}" title="${esc(t.path)}${t.dirty ? " · unsaved changes" : ""}">` +
        `<span class="ed-tab-name">${esc(baseName(t.path))}</span>` +
        `<span class="ed-tab-x" data-ed-close="${esc(t.path)}" role="button" aria-label="Close ${esc(baseName(t.path))}" title="Close">${t.dirty ? "●" : "×"}</span></div>`;
    }).join("");
    $$("[data-ed-tab]", strip).forEach(el => {
      el.onclick = e => {
        if (e.target.closest("[data-ed-close]")) return;
        activate(el.dataset.edTab);
      };
      el.ondblclick = () => {
        const t = R().tabs.find(x => x.path === el.dataset.edTab);
        if (t) { t.preview = false; renderTabs(); }
      };
      el.onauxclick = e => { if (e.button === 1) closeTab(el.dataset.edTab); };
    });
    $$("[data-ed-close]", strip).forEach(x => x.onclick = e => { e.stopPropagation(); closeTab(x.dataset.edClose); });
    const on = $(".ed-tab.on", strip);
    if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  async function openFile(path, opts = {}) {
    const r = R();
    let tab = r.tabs.find(t => t.path === path);
    if (!tab) {
      let data;
      try { data = await api("editor_file", { path }); } catch (e) { toast("Couldn't open " + path + ": " + e.message); return; }
      if (!data || data.available === false) { toast((data && data.why) || "Couldn't open that file."); return; }
      if (opts.preview !== false) {
        const old = r.tabs.find(t => t.preview && !t.dirty && t.path !== path);
        if (old) r.tabs.splice(r.tabs.indexOf(old), 1);
      }
      tab = {
        path, text: data.text, mtime: data.mtime, eol: data.eol || "LF", encoding: data.encoding || "utf-8",
        size: data.size || 0, dirty: false, preview: opts.preview !== false, indent: indentOf(data.text),
        scrollTop: 0, scrollLeft: 0, sel: 0,
      };
      r.tabs.push(tab);
    }
    if (opts.preview === false) tab.preview = false;
    r.active = path;
    ensureExpanded(path);
    renderTabs();
    renderActive();
    renderTree();
    if (opts.line) jumpTo(opts.line, opts.col || 1);
  }
  function activate(path) {
    const r = R();
    if (r.active === path) return;
    rememberCursor();
    r.active = path;
    renderTabs();
    renderActive();
    renderTree();
  }
  function closeTab(path) {
    const r = R();
    const i = r.tabs.findIndex(t => t.path === path);
    if (i < 0) return;
    const t = r.tabs[i];
    if (t.dirty && !confirm(`${t.path} has unsaved changes. Close it and discard them?`)) return;
    const wasActive = r.active === path;
    r.tabs.splice(i, 1);
    if (wasActive) {
      const next = r.tabs[Math.min(i, r.tabs.length - 1)];
      r.active = next ? next.path : null;
    }
    renderTabs();
    renderActive();
    renderTree();
  }
  function rememberCursor() {
    const t = activeTab();
    if (t && ED.ta && ED.ta.dataset.path === t.path) {
      t.sel = ED.ta.selectionStart || 0;
      t.scrollTop = ED.ta.scrollTop;
      t.scrollLeft = ED.ta.scrollLeft;
    }
  }

  /* ------------------------------------------------------------------ editor surface */
  function renderActive() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    const body = $(".ed-body", page);
    const status = $(".ed-status", page);
    const t = activeTab();
    if (!t) {
      ED.ta = ED.hl = ED.marks = ED.gutter = null;
      body.innerHTML = `<div class="ed-welcome"><div class="ed-welcome-mark">&lt;/&gt;</div><h2>Editor</h2>
        <p>Open a file from the Explorer, or search across the project.</p>
        <p class="ed-keys">${MOD}S save · ${MOD}F find · ${MOD}${ALT}F replace · ${MOD}⇧F search in files</p></div>`;
      status.innerHTML = `<span>${esc(repoId() ? "" : "No project")}</span>`;
      return;
    }
    const lang = langFor(t.path);
    t.lang = lang;
    body.innerHTML = `<div class="ed-code">
        <pre class="ed-gutter" aria-hidden="true"><code class="ed-gutter-code"></code></pre>
        <div class="ed-stage">
          <pre class="ed-hl" aria-hidden="true"><code></code></pre>
          <pre class="ed-hl ed-marks" aria-hidden="true"><code></code></pre>
          <textarea class="ed-text" data-path="${esc(t.path)}" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Editing ${esc(t.path)}"></textarea>
        </div>
      </div>`;
    const ta = $(".ed-text", body);
    ED.ta = ta;
    ED.hl = $(".ed-hl:not(.ed-marks) code", body);
    ED.marks = $(".ed-marks code", body);
    ED.gutter = $(".ed-gutter-code", body);
    ta.value = t.text;
    const cs = getComputedStyle(ta);
    ED.lineH = parseFloat(cs.lineHeight) || 20;
    ta.scrollTop = t.scrollTop || 0;
    ta.scrollLeft = t.scrollLeft || 0;
    ta.setSelectionRange(Math.min(t.sel || 0, ta.value.length), Math.min(t.sel || 0, ta.value.length));
    ta.addEventListener("input", onInput);
    ta.addEventListener("scroll", syncScroll, { passive: true });
    ta.addEventListener("keydown", onEditorKey);
    ta.addEventListener("keyup", updateStatus);
    ta.addEventListener("click", updateStatus);
    ta.addEventListener("focus", updateStatus);
    ta.addEventListener("blur", rememberCursor);
    ED.find.ranges = [];
    ED.find.cur = -1;
    updateHighlight();
    syncScroll();
    updateStatus();
    if (ED.find.open && ED.find.q) refreshFind(false);
  }
  function onInput() {
    const t = activeTab();
    if (!t || !ED.ta || ED.ta.dataset.path !== t.path) return;
    t.text = ED.ta.value;
    if (!t.dirty) { t.dirty = true; t.preview = false; renderTabs(); }
    else if (t.preview) { t.preview = false; renderTabs(); }
    clearTimeout(ED.hlTimer);
    ED.hlTimer = setTimeout(updateHighlight, 60);
    updateStatus();
  }
  function updateHighlight() {
    const t = activeTab();
    if (!t || !ED.ta || !ED.hl || ED.ta.dataset.path !== t.path) return;
    const text = ED.ta.value;
    const lines = text.split("\n");
    if (lines.length > 5000) {
      ED.hl.textContent = text;
      ED.hl.parentElement.classList.add("plain");
    } else {
      ED.hl.parentElement.classList.remove("plain");
      ED.hl.innerHTML = highlight(text, t.lang || langFor(t.path));
    }
    ED.gutter.textContent = lines.map((_, i) => i + 1).join("\n");
    updateFindMarks();
  }
  function syncScroll() {
    if (!ED.ta) return;
    const x = ED.ta.scrollLeft, y = ED.ta.scrollTop;
    // The highlight and mark layers are scroll containers too, so their text stays aligned with the textarea
    // (a transform would slide the whole clipped box and leave the bottom blank).
    if (ED.hl) { ED.hl.parentElement.scrollTop = y; ED.hl.parentElement.scrollLeft = x; }
    if (ED.marks) { ED.marks.parentElement.scrollTop = y; ED.marks.parentElement.scrollLeft = x; }
    if (ED.gutter) ED.gutter.parentElement.scrollTop = y;
    const t = activeTab();
    if (t && ED.ta.dataset.path === t.path) { t.scrollTop = y; t.scrollLeft = x; }
  }
  function updateStatus() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    const el = $(".ed-status", page);
    const t = activeTab();
    if (!t || !ED.ta) { el.innerHTML = ""; return; }
    const pos = ED.ta.selectionStart || 0;
    const before = ED.ta.value.slice(0, pos);
    const line = before.split("\n").length;
    const col = pos - before.lastIndexOf("\n");
    const lang = LABEL[t.lang || langFor(t.path)] || "Plain text";
    el.innerHTML = `<span class="ed-st-path" title="${esc(t.path)}">${esc(t.path)}</span><span class="ed-st-grow"></span>` +
      `<span>Ln ${line}, Col ${col}</span><span>${esc(lang)}</span>` +
      `<button class="ed-st-btn" data-ed-eol title="Change line endings">${esc(t.eol || "LF")}</button>` +
      `<span class="ed-st-save ${t.dirty ? "dirty" : ""}">${t.dirty ? "Unsaved" : "Saved"}</span>`;
    const eol = $("[data-ed-eol]", el);
    if (eol) eol.onclick = () => {
      t.eol = t.eol === "CRLF" ? "LF" : "CRLF";
      if (!t.dirty) { t.dirty = true; renderTabs(); }
      updateStatus();
    };
  }

  function jumpTo(line, col) {
    const t = activeTab();
    if (!t || !ED.ta) return;
    const lines = ED.ta.value.split("\n");
    const ln = Math.max(1, Math.min(line || 1, lines.length));
    let pos = 0;
    for (let i = 0; i < ln - 1; i++) pos += lines[i].length + 1;
    pos += Math.max(0, Math.min((col || 1) - 1, lines[ln - 1].length));
    ED.ta.focus();
    ED.ta.setSelectionRange(pos, pos);
    ED.ta.scrollTop = Math.max(0, (ln - 1) * ED.lineH - ED.ta.clientHeight / 2);
    syncScroll();
    updateStatus();
  }

  async function saveActive(force) {
    const t = activeTab();
    if (!t || !ED.ta) return;
    if (ED.ta.dataset.path === t.path) t.text = ED.ta.value;
    const r = await save("editor_save", {
      repo: repoId(), path: t.path, text: t.text, mtime: t.mtime, eol: t.eol,
      encoding: t.encoding || "utf-8", force: !!force,
    });
    if (!r || r.ok === false) {
      const why = (r && r.why) || "Couldn't save.";
      if (/changed on disk/.test(why)) {
        if (confirm(`${t.path} changed on disk since you opened it.\n\nOK: overwrite it with your version.\nCancel: reload the file from disk.`)) {
          return saveActive(true);
        }
        return reloadTab(t.path);
      }
      toast(why);
      return;
    }
    t.mtime = r.mtime;
    t.size = r.size;
    t.dirty = false;
    t.preview = false;
    renderTabs();
    renderTree();
    updateStatus();
    toast("Saved " + baseName(t.path));
  }
  async function reloadTab(path) {
    const r = R();
    const t = r.tabs.find(x => x.path === path);
    if (!t) return;
    const d = await api("editor_file", { path }).catch(() => null);
    if (!d || d.available === false) { toast("Couldn't reload " + path); return; }
    t.text = d.text; t.mtime = d.mtime; t.eol = d.eol || "LF"; t.encoding = d.encoding || "utf-8";
    t.dirty = false;
    if (r.active === path) renderActive();
    renderTabs();
    toast("Reloaded " + baseName(path));
  }

  /* ------------------------------------------------------------------ find / replace in the file */
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function findRe(q, opts) {
    let src = opts.regex ? q : escapeRe(q);
    if (opts.word) src = "\\b(?:" + src + ")\\b";
    return new RegExp(src, "g" + (opts.case ? "" : "i"));
  }
  function findRanges() {
    const f = ED.find;
    f.ranges = [];
    if (!f.q || !ED.ta) return;
    let re;
    try { re = findRe(f.q, f); } catch (e) { f.error = e.message; return; }
    f.error = "";
    const text = ED.ta.value;
    let m, guard = 0;
    while ((m = re.exec(text))) {
      if (m[0] === "") { re.lastIndex++; continue; }
      f.ranges.push({ start: m.index, end: m.index + m[0].length });
      if (++guard >= 5000) { f.capped = true; break; }
    }
  }
  function currentFindIndex() {
    const f = ED.find;
    if (!f.ranges.length) return -1;
    if (f.cur >= 0 && f.cur < f.ranges.length) return f.cur;
    const pos = ED.ta ? ED.ta.selectionStart : 0;
    let i = f.ranges.findIndex(r => r.start >= pos);
    if (i < 0) i = 0;
    return i;
  }
  function renderFindWidget() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    let w = $(".ed-find", page);
    const f = ED.find;
    if (!f.open) { if (w) w.remove(); return; }
    if (!w) {
      w = document.createElement("div");
      w.className = "ed-find";
      $(".ed-main", page).appendChild(w);
    }
    const toggle = (k, label, title) => `<button class="ed-tog${f[k] ? " on" : ""}" data-ed-find-${k} aria-pressed="${f[k]}" title="${title}">${label}</button>`;
    w.innerHTML = `<div class="ed-find-row">
        <input type="text" data-ed-find-q value="${esc(f.q)}" placeholder="Find" autocomplete="off" spellcheck="false" aria-label="Find">
        ${toggle("case", "Aa", "Match case")}${toggle("word", "ab", "Whole word")}${toggle("regex", ".*", "Regular expression")}
        <span class="ed-find-count" data-ed-find-count></span>
        <button class="ed-icon" data-ed-find-prev title="Previous match (Shift+Enter)" aria-label="Previous match">↑</button>
        <button class="ed-icon" data-ed-find-next title="Next match (Enter)" aria-label="Next match">↓</button>
        <button class="ed-icon" data-ed-find-close title="Close (Esc)" aria-label="Close find">×</button>
      </div>
      ${f.replace ? `<div class="ed-find-row"><input type="text" data-ed-find-r value="${esc(f.replaceText || "")}" placeholder="Replace" autocomplete="off" spellcheck="false" aria-label="Replace">
        <button class="ed-go" data-ed-find-one title="Replace this match">Replace</button>
        <button class="ed-go" data-ed-find-all title="Replace all matches in this file">All</button></div>` : ""}`;
    const q = $("[data-ed-find-q]", w);
    q.oninput = () => { f.q = q.value; f.cur = -1; refreshFind(true); };
    q.onkeydown = e => {
      if (e.key === "Enter") { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
    };
    const r = $("[data-ed-find-r]", w);
    if (r) {
      r.oninput = () => { f.replaceText = r.value; };
      r.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); replaceOne(); } else if (e.key === "Escape") { e.preventDefault(); closeFind(); } };
    }
    ["case", "word", "regex"].forEach(k => {
      const b = $("[data-ed-find-" + k + "]", w);
      b.onclick = () => {
        f[k] = !f[k]; f.cur = -1;
        renderFindWidget();
        refreshFind(true);
        const w2 = $(".ed-find", ED.root || document);
        const q2 = w2 && $("[data-ed-find-q]", w2);
        if (q2) { q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); }
      };
    });
    $("[data-ed-find-prev]", w).onclick = () => findStep(-1);
    $("[data-ed-find-next]", w).onclick = () => findStep(1);
    $("[data-ed-find-close]", w).onclick = () => closeFind();
    const one = $("[data-ed-find-one]", w);
    if (one) { one.onclick = () => replaceOne(); $("[data-ed-find-all]", w).onclick = () => replaceAllInFile(); }
    updateFindCount();
  }
  function updateFindCount() {
    const w = $(".ed-find", ED.root || document);
    const f = ED.find;
    if (!w) return;
    const el = $("[data-ed-find-count]", w);
    if (f.error) { el.textContent = "bad regex"; el.title = f.error; el.classList.add("bad"); return; }
    el.classList.remove("bad");
    el.title = "";
    el.textContent = f.q ? (f.ranges.length ? `${Math.max(0, f.cur) + 1} of ${f.ranges.length}${f.capped ? "+" : ""}` : "No results") : "";
  }
  function refreshFind(keepCur) {
    const f = ED.find;
    f.capped = false;
    findRanges();
    if (!keepCur) f.cur = currentFindIndex();
    else if (f.cur >= f.ranges.length) f.cur = f.ranges.length - 1;
    updateFindMarks();
    updateFindCount();
  }
  function updateFindMarks() {
    if (!ED.marks || !ED.ta) return;
    const f = ED.find;
    if (!f.open || !f.q || !f.ranges.length) { ED.marks.textContent = ""; return; }
    const text = ED.ta.value;
    let out = "", last = 0;
    f.ranges.forEach((r, i) => {
      if (r.start < last) return;
      out += esc(text.slice(last, r.start));
      out += `<span class="ed-mark${i === f.cur ? " cur" : ""}">${esc(text.slice(r.start, r.end))}</span>`;
      last = r.end;
    });
    out += esc(text.slice(last));
    ED.marks.innerHTML = out;
  }
  function openFind(replace) {
    const t = activeTab();
    if (!t || !ED.ta) return;
    const f = ED.find;
    f.open = true;
    f.replace = replace || (f.replace && f.open);
    const sel = ED.ta.value.slice(ED.ta.selectionStart, ED.ta.selectionEnd);
    if (sel && !sel.includes("\n") && sel.length < 200) f.q = sel;
    f.cur = -1;
    renderFindWidget();
    refreshFind(false);
    const w = $(".ed-find", ED.root || document);
    const q = w && $("[data-ed-find-q]", w);
    if (q) { q.focus(); q.select(); }
  }
  function closeFind() {
    ED.find.open = false;
    renderFindWidget();
    updateFindMarks();
    if (ED.ta) ED.ta.focus();
  }
  function findStep(dir) {
    const f = ED.find;
    if (!f.ranges.length) return;
    f.cur = (currentFindIndex() + dir + f.ranges.length) % f.ranges.length;
    const r = f.ranges[f.cur];
    ED.ta.setSelectionRange(r.start, r.end);
    const line = ED.ta.value.slice(0, r.start).split("\n").length;
    ED.ta.scrollTop = Math.max(0, (line - 1) * ED.lineH - ED.ta.clientHeight / 2);
    syncScroll();
    updateFindMarks();
    updateFindCount();
    updateStatus();
  }
  function replacementFor(text) {
    const f = ED.find;
    let repl = f.replaceText || "";
    if (!f.regex) return repl;
    repl = repl.replace(/\\([0-9])/g, "$$$1");
    try {
      const re = findRe(f.q, f);
      return text.replace(re, repl);
    } catch (e) { return repl; }
  }
  function applyText(text, msg) {
    const t = activeTab();
    if (!t || !ED.ta) return;
    t.text = text;
    ED.ta.value = text;
    if (!t.dirty) { t.dirty = true; t.preview = false; renderTabs(); }
    updateHighlight();
    refreshFind(false);
    updateStatus();
    if (msg) toast(msg);
  }
  function replaceOne() {
    const f = ED.find;
    if (!f.ranges.length || !ED.ta) return;
    if (f.cur < 0) f.cur = currentFindIndex();
    const r = f.ranges[f.cur];
    const text = ED.ta.value;
    const rep = replacementFor(text.slice(r.start, r.end));
    const next = text.slice(0, r.start) + rep + text.slice(r.end);
    applyText(next);
    const pos = r.start + rep.length;
    f.cur = f.ranges.findIndex(x => x.start >= pos);
    if (f.cur < 0) f.cur = 0;
    updateFindMarks();
    updateFindCount();
    const cur = f.ranges[f.cur];
    if (cur) ED.ta.setSelectionRange(cur.start, cur.end);
  }
  function replaceAllInFile() {
    const f = ED.find;
    if (!f.q || !ED.ta) return;
    let re;
    try { re = findRe(f.q, f); } catch (e) { toast("Invalid regular expression"); return; }
    const text = ED.ta.value;
    const repl = f.replaceText || "";
    let next, count = 0;
    if (f.regex) {
      const r = repl.replace(/\\([0-9])/g, "$$$1");
      const matches = text.match(re);
      count = matches ? matches.filter(x => x !== "").length : 0;
      next = text.replace(re, r);
    } else {
      next = text.replace(re, () => { count++; return repl; });
    }
    if (!count) { toast("No matches"); return; }
    applyText(next, `Replaced ${count} match${count === 1 ? "" : "es"} in this file`);
  }

  /* ------------------------------------------------------------------ search across the repo */
  function searchOpts() {
    const page = $(".ed-page", ED.root || document);
    const raw = s => $(s, page)?.value ?? "";
    return {
      q: raw("[data-ed-q]"),
      include: raw("[data-ed-include]").trim(),
      exclude: raw("[data-ed-exclude]").trim(),
      replacement: raw("[data-ed-replace-q]"),
    };
  }
  function toggleSearchOpt(b) {
    b.classList.toggle("on");
    b.setAttribute("aria-pressed", b.classList.contains("on") ? "true" : "false");
  }
  function searchFlags() {
    const page = $(".ed-page", ED.root || document);
    const on = k => $("[data-ed-opt=" + k + "]", page)?.classList.contains("on") || false;
    return { regex: on("regex"), case: on("case"), word: on("word") };
  }
  function searchMsg(html) {
    const el = $(".ed-search-msg", ED.root || document);
    if (el) el.innerHTML = html;
  }
  function restoreSearchForm() {
    const s = R().search;
    if (!s) return;
    const set = (sel, v) => { const el = $(sel, ED.root || document); if (el) el.value = v || ""; };
    set("[data-ed-q]", s.q);
    set("[data-ed-include]", s.include);
    set("[data-ed-exclude]", s.exclude);
    set("[data-ed-replace-q]", s.replacement);
    for (const k of ["case", "word", "regex"]) {
      const b = $("[data-ed-opt=" + k + "]", ED.root || document);
      if (b) { b.classList.toggle("on", !!s[k]); b.setAttribute("aria-pressed", s[k] ? "true" : "false"); }
    }
  }
  async function runSearch() {
    const o = searchOpts();
    const flags = searchFlags();
    const r = R();
    if (!o.q) { r.search = null; renderResults(); searchMsg(""); return; }
    searchMsg('<span class="ed-spin"></span> Searching…');
    $(".ed-results", ED.root || document).innerHTML = "";
    let res;
    try {
      res = await api("editor_search", { q: o.q, regex: flags.regex ? "1" : "", case: flags.case ? "1" : "",
        word: flags.word ? "1" : "", include: o.include, exclude: o.exclude });
    } catch (e) {
      searchMsg('<span class="bad">Search failed: ' + esc(e.message) + "</span>");
      return;
    }
    if (!res || res.available === false) { searchMsg('<span class="bad">' + esc((res && res.why) || "Search failed.") + "</span>"); return; }
    r.search = { ...o, ...flags, matches: res.matches || [], truncated: !!res.truncated };
    renderResults();
  }
  function groupMatches(matches) {
    const g = new Map();
    for (const m of matches) {
      if (!g.has(m.path)) g.set(m.path, []);
      g.get(m.path).push(m);
    }
    return g;
  }
  function highlightHit(text, m) {
    const pos = Math.max(0, Math.min(m.pos != null ? m.pos : m.col - 1, text.length));
    const len = Math.max(0, Math.min(m.len || 0, text.length - pos));
    if (!len) return esc(text);
    return esc(text.slice(0, pos)) + `<mark>${esc(text.slice(pos, pos + len))}</mark>` + esc(text.slice(pos + len));
  }
  function renderResults() {
    const box = $(".ed-results", ED.root || document);
    if (!box) return;
    const s = R().search;
    if (!s) { box.innerHTML = ""; searchMsg(""); return; }
    const groups = groupMatches(s.matches);
    const total = s.matches.length;
    searchMsg(total ? `${total} match${total === 1 ? "" : "es"} in ${groups.size} file${groups.size === 1 ? "" : "s"}${s.truncated ? " (first 2,000 shown)" : ""}` : "No results.");
    if (!total) { box.innerHTML = ""; return; }
    const closedSet = s.closed || new Set();
    s.closed = closedSet;
    const out = [];
    for (const [path, list] of groups) {
      const closed = closedSet.has(path) ? " closed" : "";
      out.push(`<div class="ed-res-file${closed}" data-ed-res-file="${esc(path)}" title="${esc(path)}"><span class="ed-chev">▾</span>${fileIcon(path)}<span class="ed-name">${esc(path)}</span><span class="ed-res-n">${list.length}</span></div>`);
      if (!closed) {
        for (const m of list) {
          out.push(`<div class="ed-res-hit" data-ed-hit="${esc(path)}" data-line="${m.line}" data-col="${m.col}" role="listitem" title="${esc(path)}:${m.line}:${m.col}">` +
            `<span class="ed-res-line">${m.line}</span><span class="ed-res-text">${highlightHit(m.text || "", m)}</span></div>`);
        }
      }
    }
    box.innerHTML = out.join("");
    $$("[data-ed-res-file]", box).forEach(el => el.onclick = () => {
      const p = el.dataset.edResFile;
      if (closedSet.has(p)) closedSet.delete(p); else closedSet.add(p);
      renderResults();
    });
    $$("[data-ed-hit]", box).forEach(el => el.onclick = () => openFile(el.dataset.edHit, {
      line: Number(el.dataset.line), col: Number(el.dataset.col), preview: false,
    }));
  }
  async function replaceEverywhere() {
    const s = R().search;
    if (!s || !s.matches.length) { toast("Search first, then replace."); return; }
    const groups = groupMatches(s.matches);
    const paths = [...groups.keys()];
    const total = s.matches.length;
    const replacement = searchOpts().replacement;
    const many = s.truncated ? `at least ${total}` : `${total}`;
    if (!confirm(`Replace ${many} match${total === 1 ? "" : "es"} in ${paths.length} file${paths.length === 1 ? "" : "s"}${s.truncated ? " (search was capped, so every match in those files is replaced)" : ""}?\n\nThis edits the files on disk. Open files are reloaded.`)) return;
    const r = await save("editor_replace", {
      repo: repoId(), q: s.q, replacement, regex: s.regex, case: s.case, word: s.word,
      include: s.include, exclude: s.exclude, paths,
    });
    if (!r || r.ok === false) { alert((r && r.why) || "Replace failed."); return; }
    const changed = Object.keys(r.counts || {});
    await reloadTabs(changed);
    toast(`Replaced ${r.total} match${r.total === 1 ? "" : "es"} in ${r.files} file${r.files === 1 ? "" : "s"}`);
    runSearch();
  }
  async function reloadTabs(paths) {
    const set = new Set(paths);
    const r = R();
    let activeTouched = false;
    for (const t of r.tabs) {
      if (!set.has(t.path)) continue;
      const d = await api("editor_file", { path: t.path }).catch(() => null);
      if (!d || d.available === false) continue;
      t.text = d.text; t.mtime = d.mtime; t.eol = d.eol || "LF"; t.encoding = d.encoding || "utf-8";
      t.dirty = false;
      if (r.active === t.path) activeTouched = true;
    }
    if (activeTouched) renderActive();
    renderTabs();
  }

  /* ------------------------------------------------------------------ keyboard */
  function onEditorKey(e) {
    const t = activeTab();
    if (!t || !ED.ta) return;
    const ta = ED.ta;
    if (e.key === "Tab") {
      e.preventDefault();
      const width = t.indent || 2;
      const start = ta.selectionStart, end = ta.selectionEnd;
      const text = ta.value;
      if (e.shiftKey) {
        const lineStart = text.lastIndexOf("\n", start - 1) + 1;
        const block = text.slice(lineStart, end);
        const lines = block.split("\n");
        let removedFirst = 0, total = 0;
        const outdented = lines.map((ln, i) => {
          const m = /^( +)/.exec(ln);
          if (!m) return ln;
          const remove = Math.min(width, m[1].length);
          if (i === 0) removedFirst = remove;
          total += remove;
          return ln.slice(remove);
        }).join("\n");
        ta.setSelectionRange(lineStart, end);
        insertText(outdented);
        ta.setSelectionRange(Math.max(lineStart, start - removedFirst), Math.max(lineStart, end - total));
        return;
      }
      if (start !== end) {
        const lineStart = text.lastIndexOf("\n", start - 1) + 1;
        const selected = text.slice(lineStart, end);
        const indented = selected.replace(/^/gm, " ".repeat(width));
        ta.setSelectionRange(lineStart, end);
        insertText(indented);
        ta.setSelectionRange(lineStart, lineStart + indented.length);
        return;
      }
      const col = start - (text.lastIndexOf("\n", start - 1) + 1);
      const spaces = width - (col % width);
      insertText(" ".repeat(spaces));
      return;
    }
    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const start = ta.selectionStart;
      const lineStart = ta.value.lastIndexOf("\n", start - 1) + 1;
      const indent = /^[ \t]*/.exec(ta.value.slice(lineStart))[0];
      if (indent && ta.selectionEnd === start) {
        e.preventDefault();
        insertText("\n" + indent);
      }
      return;
    }
    if (e.key === "Escape" && ED.find.open) { e.preventDefault(); closeFind(); }
  }

  /* execCommand keeps the textarea's undo stack; the fallback covers browsers without it. */
  function insertText(text) {
    const ta = ED.ta;
    if (!ta) return;
    let ok = false;
    try { ok = document.execCommand && document.execCommand("insertText", false, text); } catch (e) { ok = false; }
    if (ok) return;
    const start = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
    ta.selectionStart = ta.selectionEnd = start + text.length;
    onInput();
  }

  document.addEventListener("keydown", e => {
    if ((location.hash.slice(1) || "").split("/")[0] !== "editor") return;
    if (!$(".ed-page", document.getElementById("view") || document)) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "s" && !e.altKey) { e.preventDefault(); saveActive(); return; }
    if (mod && key === "f" && e.shiftKey && !e.altKey) { e.preventDefault(); setPane("search", true); return; }
    if (mod && e.shiftKey && key === "e" && !e.altKey) { e.preventDefault(); setPane("explorer", true); return; }
    if (mod && key === "f" && !e.shiftKey && !e.altKey) {
      if (!activeTab()) return;  // no file open: leave the browser's own find alone
      e.preventDefault(); openFind(false); return;
    }
    if ((mod && e.altKey && key === "f") || (e.ctrlKey && !e.metaKey && key === "h")) {
      if (!activeTab()) return;
      e.preventDefault(); openFind(true); return;
    }
    if (e.key === "Escape" && ED.find.open) { e.preventDefault(); closeFind(); }
  });

  window.wireEditor = wireEditor;
  window.lfgEditor = { open: openFile, save: saveActive, find: openFind, search: () => setPane("search", true) };
})();