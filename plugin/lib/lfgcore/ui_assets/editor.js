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
    repos: {},          // repo id -> {tree, tabs, active, collapsed, filter, search, extraDirs, status}
    pane: "explorer",  // explorer | search
    root: null,
    ta: null, hl: null, marks: null, gutter: null, probs: null,
    lineH: 20, charW: 7.5,
    mode: "editor",    // editor | changes
    nav: { stack: [], idx: -1 },
    navBusy: false,
    status: null,
    statusTimer: null,
    formatOnSave: localStorage.getItem("lfg.editor.formatOnSave") !== "0",
    note: "", noteTimer: null,
    problemsOpen: false,
    commandsOpen: false,
    askSession: null,
    fix: null,
    find: { open: false, replace: false, q: "", regex: false, case: false, word: false, ranges: [], cur: -1 },
  };

  function R() {
    const rid = repoId();
    if (!ED.repos[rid]) ED.repos[rid] = { tree: null, tabs: [], active: null, collapsed: new Set(), filter: "",
      search: null, extraDirs: [], ignoredOpen: false };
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
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6l2 2h8v12H4z"/><path d="M4 9h16"/></svg><span>Files</span></button>
        </div>
        <div class="ed-side-body">
          <section class="ed-pane" data-ed-pane-body="explorer" aria-label="Explorer">
            <div class="ed-pane-h"><span>Explorer</span><span class="ed-pane-actions">
              <button class="ed-icon" data-ed-new data-tip="New file" title="New file" aria-label="New file">+</button>
              <button class="ed-icon" data-ed-mkdir data-tip="New folder" title="New folder" aria-label="New folder">▤</button>
              <button class="ed-icon" data-ed-refresh data-tip="Refresh the file list" title="Refresh file list" aria-label="Refresh file list">↻</button>
            </span></div>
            <div class="ed-filter"><input type="search" data-ed-filter placeholder="Search files by name" autocomplete="off" spellcheck="false" aria-label="Filter files"></div>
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
        <div class="ed-top">
          <div class="ed-modes" role="tablist" aria-label="Editor mode">
            <button class="ed-mode" data-ed-mode="editor" data-tip="Edit files" role="tab" aria-selected="true">Editor</button>
            <button class="ed-mode" data-ed-mode="changes" data-tip="See what changed: old vs new, revert, ask or fix" role="tab" aria-selected="false">Changes</button>
          </div>
          <span class="ed-top-stats" data-ed-stats></span>
          <span class="ed-top-grow"></span>
          <button class="ed-cmd ed-cmd-icon" data-ed-settings title="Editor settings" aria-label="Editor settings">⚙</button>
          <button class="ed-cmd" data-ed-commands title="Editor commands">⌘ Commands</button>
        </div>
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
    // `lfg path/to/file` from a terminal: app.js leaves the file here before routing to the Editor
    try {
      const want = sessionStorage.getItem("lfg.editor.open");
      if (want) {  // global search (gsearch.js) may leave JSON {path, line}, to open the file at that line
        sessionStorage.removeItem("lfg.editor.open");
        let path = want, line = 0;
        if (want.trim().startsWith("{")) {
          try { const o = JSON.parse(want); path = String(o.path || ""); line = Number(o.line) || 0; } catch (e) { path = want; }
        }
        if (path) setTimeout(() => openFile(path, line ? { pin: true, line } : { pin: true }), 0);
      }
    } catch (e) { /* private window */ }
    ED.root = root;
    const page = $(".ed-page", root);
    if (!page) return;
    $$("[data-ed-pane]", page).forEach(b => b.onclick = () => setPane(b.dataset.edPane, true));
    const filter = $("[data-ed-filter]", page);
    filter.value = R().filter || "";
    filter.oninput = () => { R().filter = filter.value; renderTree(); };
    $("[data-ed-refresh]", page).onclick = () => refreshTree();
    $("[data-ed-new]", page).onclick = () => newFile();
    $("[data-ed-mkdir]", page).onclick = () => newFolder();
    $$("[data-ed-mode]", page).forEach(b => b.onclick = () => setMode(b.dataset.edMode));
    $("[data-ed-commands]", page).onclick = () => openCommands();
    $("[data-ed-settings]", page).onclick = () => openSettingsMenu();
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
    tree.addEventListener("contextmenu", onTreeMenu);
    setPane(ED.pane, false);
    setMode(ED.mode, false);
    renderTree();
    renderTabs();
    if (ED.mode === "changes") renderChanges(); else renderActive();
    renderTopStats();
    refreshStatus();
    const sr = R().search;
    if (sr) { restoreSearchForm(); renderResults(); }
    else searchMsg("");
    clearInterval(ED.statusTimer);
    ED.statusTimer = setInterval(() => {
      if ($(".ed-page", document.getElementById("view") || document)) refreshStatus();
      else clearInterval(ED.statusTimer);
    }, 30000);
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
  function buildTree(files, extraDirs) {
    const root = { dirs: {}, files: [] };
    for (const d of extraDirs || []) {
      const parts = d.split("/").filter(Boolean);
      let node = root;
      for (const p of parts) node = node.dirs[p] || (node.dirs[p] = { dirs: {}, files: [] });
    }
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
  function gitBadges() {
    const st = (ED.status && ED.status.files) || {};
    const dirs = new Set();
    for (const [p, code] of Object.entries(st)) {
      const parts = p.split("/");
      for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
    }
    return { st, dirs };
  }
  function badgeFor(path) {
    const code = ED.status && ED.status.files && ED.status.files[path];
    return code ? `<span class="ed-badge ed-badge-${code.toLowerCase()}" title="${code === "M" ? "Modified" : code === "D" ? "Deleted" : code === "A" ? "Added" : "Untracked"}">${code}</span>` : "";
  }
  function treeRows(node, base, depth, out, badges) {
    const dirs = Object.keys(node.dirs).sort((a, b) => a.localeCompare(b));
    for (const name of dirs) {
      const path = base ? base + "/" + name : name;
      const collapsed = R().collapsed.has(path);
      const dot = badges.dirs.has(path) ? '<span class="ed-dot" title="Contains changes"></span>' : "";
      out.push(`<div class="ed-row ed-dir${collapsed ? " closed" : ""}${ED.selDir === path ? " sel" : ""}" data-ed-dir="${esc(path)}" role="treeitem" aria-expanded="${!collapsed}" style="padding-left:${6 + depth * 12}px" title="${esc(path)}">` +
        `<span class="ed-chev">▾</span><span class="ed-folder" aria-hidden="true"></span><span class="ed-name">${esc(name)}</span>${dot}</div>`);
      if (!collapsed) treeRows(node.dirs[name], path, depth + 1, out, badges);
    }
    for (const f of node.files) {
      const active = R().active === f.path ? " on" : "";
      const code = badges.st[f.path] || "";
      out.push(`<div class="ed-row ed-file${active}${code ? " ed-git-" + code.toLowerCase() : ""}" data-ed-file="${esc(f.path)}" role="treeitem" style="padding-left:${20 + depth * 12}px" title="${esc(f.path)}">` +
        `${fileIcon(f.path)}<span class="ed-name">${esc(f.name)}</span>${badgeFor(f.path)}</div>`);
    }
    return out;
  }
  function renderTree() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    const box = $(".ed-tree", page);
    const r = R();
    if (!r.tree) { box.innerHTML = '<p class="ed-side-note">Loading…</p>'; return; }
    const badges = gitBadges();
    const files = r.tree.files || [];
    const extra = (r.extraDirs || []).filter(d => !files.some(f => f === d || f.startsWith(d + "/")));
    const q = (r.filter || "").trim().toLowerCase();
    if (q) {
      const real = files.filter(f => f.toLowerCase().includes(q));
      const dirs = extra.filter(d => d.toLowerCase().includes(q));
      const hits = real.slice(0, 600);
      box.innerHTML = dirs.map(d => `<div class="ed-row ed-dir" data-ed-dir="${esc(d)}" style="padding-left:6px" title="${esc(d)}"><span class="ed-chev">▾</span><span class="ed-folder"></span><span class="ed-name">${esc(d)}</span></div>`).join("") +
        (hits.length ? hits.map(f => {
          const code = badges.st[f] || "";
          return `<div class="ed-row ed-file${r.active === f ? " on" : ""}${code ? " ed-git-" + code.toLowerCase() : ""}" data-ed-file="${esc(f)}" role="treeitem" title="${esc(f)}">${fileIcon(f)}<span class="ed-name ed-path">${esc(f)}</span>${badgeFor(f)}</div>`;
        }).join("") : (dirs.length ? "" : '<p class="ed-side-note">No files match.</p>'));
      if (real.length >= 600) box.insertAdjacentHTML("beforeend", '<p class="ed-side-note">First 600 matches shown.</p>');
      return;
    }
    const tree = buildTree(files, extra);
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
    const rows = treeRows(tree, "", 0, [], badges);
    box.innerHTML = rows.join("") +
      ignoredRows(r) +
      (r.tree.truncated ? '<p class="ed-side-note">File list capped at 20,000. Use the filter.</p>' : "");
  }
  function ignoredRows(r) {
    const ignored = (ED.status && ED.status.ignored) || [];
    if (!ignored.length) return "";
    const open = !!r.ignoredOpen;
    let out = `<div class="ed-row ed-dir ed-ignored${open ? "" : " closed"}" data-ed-ignored role="treeitem" aria-expanded="${open}" style="padding-left:6px" title="Ignored by git">` +
      `<span class="ed-chev">▾</span><span class="ed-folder" aria-hidden="true"></span><span class="ed-name">Ignored files</span><span class="ed-count">${ignored.length}</span></div>`;
    if (open) {
      for (const p of ignored) {
        const isDir = p.endsWith("/");
        const name = p.replace(/\/$/, "").split("/").pop();
        out += isDir
          ? `<div class="ed-row ed-ignored-item" style="padding-left:32px" title="${esc(p)} (ignored)"><span class="ed-folder" aria-hidden="true"></span><span class="ed-name">${esc(name)}/</span></div>`
          : `<div class="ed-row ed-file ed-ignored-item" data-ed-file="${esc(p)}" role="treeitem" style="padding-left:32px" title="${esc(p)} (ignored)">${fileIcon(p)}<span class="ed-name">${esc(name)}</span></div>`;
      }
    }
    return out;
  }
  function onTreeClick(e) {
    const ig = e.target.closest("[data-ed-ignored]");
    if (ig) { R().ignoredOpen = !R().ignoredOpen; renderTree(); return; }
    const dir = e.target.closest("[data-ed-dir]");
    if (dir) {
      const p = dir.dataset.edDir;
      ED.selDir = p;  // ⌘F searches this folder by default
      $$(".ed-dir.sel", ED.root || document).forEach(x => x.classList.remove("sel"));
      const set = R().collapsed;
      if (set.has(p)) set.delete(p); else set.add(p);
      renderTree();
      return;
    }
    const f = e.target.closest("[data-ed-file]");
    if (f) { ED.selDir = ""; openFile(f.dataset.edFile, { preview: true }); }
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
      const [t, st] = await Promise.all([api("editor_tree"), api("editor_status").catch(() => null)]);
      if (t && t.available === false) { toast(t.why); return; }
      r.tree = t;
      r.autoCollapsed = false;
      if (st && st.available !== false) ED.status = st;
      renderTree();
      renderTopStats();
    } catch (e) { toast("Couldn't refresh: " + e.message); }
  }
  async function refreshStatus() {
    const r = R();
    try {
      const st = await api("editor_status");
      if (!st || st.available === false) return;
      ED.status = st;
      if (r.tree) renderTree();
      renderTopStats();
    } catch (e) { /* the editor still works without git */ }
  }
  /* ---- creating: an inline input in the tree, Enter creates, Esc cancels ---- */
  function createInput(kind, base) {
    const box = $(".ed-tree", ED.root || document);
    if (!box) return;
    closeMenus();
    $(".ed-new-row", box)?.remove();
    const row = document.createElement("div");
    row.className = "ed-row ed-new-row";
    row.innerHTML = `${kind === "folder" ? '<span class="ed-folder" aria-hidden="true"></span>' : fileIcon("x.txt")}` +
      `<input type="text" class="ed-new-input" placeholder="${kind === "folder" ? "Folder" : "File"} name" aria-label="New ${kind} name" spellcheck="false" autocomplete="off">`;
    if (base) row.style.paddingLeft = "32px";
    const anchor = base ? $(`[data-ed-dir="${CSS.escape(base)}"]`, box) : null;
    if (anchor) anchor.insertAdjacentElement("afterend", row);
    else box.prepend(row);
    const input = $(".ed-new-input", row);
    input.focus();
    const done = async ok => {
      const name = input.value.trim();
      row.remove();
      if (!ok || !name) return;
      const path = (base ? base + "/" : "") + name;
      if (kind === "folder") {
        const r = await save("editor_mkdir", { repo: repoId(), path });
        if (!r || r.ok === false) { alert((r && r.why) || "Couldn't create the folder."); return; }
        const dirs = R().extraDirs;
        if (!dirs.includes(path)) dirs.push(path);
        R().collapsed.delete(path);
        renderTree();
      } else {
        const r = await save("editor_save", { repo: repoId(), path, text: "", create: true, eol: "LF" });
        if (!r || r.ok === false) { alert((r && r.why) || "Couldn't create the file."); return; }
        await refreshTree();
        openFile(path, { preview: false });
      }
    };
    input.onkeydown = e => {
      if (e.key === "Enter") { e.preventDefault(); done(true); }
      else if (e.key === "Escape") { e.preventDefault(); done(false); }
      else e.stopPropagation();
    };
    input.onblur = () => setTimeout(() => { if (document.body.contains(row)) done(false); }, 120);
  }
  function newFile(base) { createInput("file", base || ""); }
  function newFolder(base) { createInput("folder", base || ""); }

  /* ---- right-click menu ---- */
  function closeMenus() {
    $$(".ed-menu", document).forEach(m => m.remove());
    $$(".ed-new-row", document).forEach(m => m.remove());
  }
  function onTreeMenu(e) {
    const row = e.target.closest(".ed-row");
    if (!row) return;
    e.preventDefault();
    closeMenus();
    const file = row.dataset.edFile || "";
    const dir = row.dataset.edDir || "";
    const base = file ? file.split("/").slice(0, -1).join("/") : dir;
    const items = [
      ["New file", () => newFile(base)],
      ["New folder", () => newFolder(base)],
    ];
    if (file) {
      items.push(["Rename", () => renameItem(file, "file")],
        ["Delete", () => deleteItem(file, "file")],
        ["Copy path", () => copyPath(file)]);
      if (window.__LFG_DESKTOP__) items.push(["Reveal in Finder", () => revealPath(file)]);
    } else if (dir) {
      items.push(["Rename", () => renameItem(dir, "folder")],
        ["Delete", () => deleteItem(dir, "folder")],
        ["Copy path", () => copyPath(dir)]);
      if (window.__LFG_DESKTOP__) items.push(["Reveal in Finder", () => revealPath(dir)]);
    }
    const menu = document.createElement("div");
    menu.className = "ed-menu";
    menu.innerHTML = items.map((it, i) => `<button class="ed-menu-i" data-i="${i}">${esc(it[0])}</button>`).join("");
    document.body.appendChild(menu);
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.min(e.clientX, window.innerWidth - mw - 8) + "px";
    menu.style.top = Math.min(e.clientY, window.innerHeight - mh - 8) + "px";
    $$(".ed-menu-i", menu).forEach(b => b.onclick = () => { const fn = items[Number(b.dataset.i)][1]; closeMenus(); fn(); });
    setTimeout(() => document.addEventListener("click", closeMenus, { once: true }), 0);
  }
  /* ------------------------------------------------------------------ git blame, in front of the line numbers
     Right-click the line numbers: who last changed each line and when, shown at the first line of each change (as
     in VS Code); hover for the commit. On stays on for every file until turned off. */
  const blameOn = () => { try { return localStorage.getItem("lfg.editor.blame") === "1"; } catch (e) { return false; } };
  function onGutterMenu(e) {
    e.preventDefault();
    closeMenus();
    const on = blameOn(), t = activeTab();
    const items = [[on ? "Hide git blame" : "Show git blame", () => {
      try { localStorage.setItem("lfg.editor.blame", on ? "" : "1"); } catch (err) { /* private window */ }
      const bl = $(".ed-blame");
      if (on) { if (bl) bl.hidden = true; } else if (t) loadBlame(t);
    }]];
    const menu = document.createElement("div");
    menu.className = "ed-menu";
    menu.innerHTML = items.map((it, i) => `<button class="ed-menu-i" data-i="${i}">${esc(it[0])}</button>`).join("");
    document.body.appendChild(menu);
    menu.style.left = Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 8) + "px";
    menu.style.top = Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8) + "px";
    $$(".ed-menu-i", menu).forEach(b => b.onclick = () => { const fn = items[Number(b.dataset.i)][1]; closeMenus(); fn(); });
    setTimeout(() => document.addEventListener("click", closeMenus, { once: true }), 0);
  }
  const blAgo = sec => {
    const d = Date.now() / 1000 - sec;
    return d < 3600 ? "just now" : d < 86400 ? Math.round(d / 3600) + "h ago" : d < 86400 * 30 ? Math.round(d / 86400) + "d ago"
      : d < 86400 * 365 ? Math.round(d / 86400 / 30) + "mo ago" : Math.round(d / 86400 / 365) + "y ago";
  };
  async function loadBlame(t) {
    const bl = $(".ed-blame");
    if (!bl || !t) return;
    let r; try { r = await api("editor_blame", { path: t.path }); } catch (e) { r = { available: false, why: e.message }; }
    if (!ED.ta || ED.ta.dataset.path !== t.path) return;  // moved to another file meanwhile
    if (r.available === false) { toast(r.why || "No blame for this file"); bl.hidden = true; return; }
    const out = [];
    let prev = null;
    for (const l of r.lines || []) {
      const first = l.sha !== prev;
      prev = l.sha;
      const tip = l.sha ? `${l.sha} · ${l.author} · ${new Date(l.time * 1000).toLocaleString()}\n${l.summary}` : "Not committed yet";
      out.push(`<span class="ed-bl${first ? " first" : ""}${l.sha ? "" : " new"}" title="${esc(tip)}">${first ? `<b>${esc(l.author)}</b> ${l.sha ? esc(blAgo(l.time)) : ""}` : " "}</span>`);
    }
    bl.querySelector("code").innerHTML = out.join("");
    bl.hidden = false;
    syncScroll();
  }
  function copyPath(path) {
    const done = () => toast("Copied " + path);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(path).then(done, () => done());
    else done();
  }
  async function revealPath(path) {
    const r = await save("desktop_reveal", { path: (ED.status && ED.status.root) ? ED.status.root + "/" + path : path });
    if (!r || r.ok === false) toast((r && r.why) || "Couldn't reveal that file");
  }
  function renameItem(path, kind) {
    const box = $(".ed-tree", ED.root || document);
    const row = $(`[data-ed-${kind === "folder" ? "dir" : "file"}="${CSS.escape(path)}"]`, box);
    if (!row) { toast("That item isn't shown"); return; }
    const old = path.split("/").pop();
    const input = document.createElement("input");
    input.type = "text";
    input.className = "ed-new-input";
    input.value = old;
    input.setAttribute("aria-label", "Rename " + old);
    const nameEl = $(".ed-name", row);
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = async ok => {
      if (done) return;
      done = true;
      const next = input.value.trim();
      if (!ok || !next || next === old) { renderTree(); return; }
      const newPath = path.split("/").slice(0, -1).concat(next).join("/");
      const r = await save("editor_rename", { repo: repoId(), path, newPath });
      if (!r || r.ok === false) { alert((r && r.why) || "Couldn't rename."); renderTree(); return; }
      const t = R().tabs.find(t => t.path === path);
      if (t) { t.path = newPath; t.dirty = false; }
      if (R().active === path) R().active = newPath;
      R().extraDirs = R().extraDirs.filter(d => d !== path && !d.startsWith(path + "/"));
      await refreshTree();
      renderTabs();
      renderActive();
    };
    input.onkeydown = e => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
      else e.stopPropagation();
    };
    input.onblur = () => setTimeout(() => finish(false), 120);
  }
  async function deleteItem(path, kind) {
    const what = kind === "folder" ? "folder and everything in it" : "file";
    if (!confirm(`Delete ${path} (${what})?\n\nThis removes it from disk.`)) return;
    const r = await save("editor_delete", { repo: repoId(), path });
    if (!r || r.ok === false) { alert((r && r.why) || "Couldn't delete."); return; }
    const i = R().tabs.findIndex(t => t.path === path);
    if (i >= 0) R().tabs.splice(i, 1);
    if (R().active === path) R().active = R().tabs.length ? R().tabs[0].path : null;
    R().extraDirs = R().extraDirs.filter(d => d !== path && !d.startsWith(path + "/"));
    const tabs = R().tabs.filter(t => t.path !== path && !t.path.startsWith(path + "/"));
    if (tabs.length !== R().tabs.length) {
      R().tabs = tabs;
      if (R().active === path || (R().active || "").startsWith(path + "/")) {
        R().active = tabs[0] ? tabs[0].path : null;
      }
    }
    await refreshTree();
    renderTabs();
    renderActive();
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
      const code = ED.status && ED.status.files && ED.status.files[t.path];
      return `<div class="ed-tab${on ? " on" : ""}${t.preview ? " preview" : ""}${code ? " ed-git-" + code.toLowerCase() : ""}" role="tab" aria-selected="${on}" data-ed-tab="${esc(t.path)}" title="${esc(t.path)}${t.dirty ? " · unsaved changes" : ""}">` +
        `<span class="ed-tab-name">${esc(baseName(t.path))}</span>` +
        `${code ? `<span class="ed-tab-badge ed-badge-${code.toLowerCase()}">${code}</span>` : ""}` +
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
  /* ---- navigation history: {path, line, col} for ⌘[ / ⌘] in app.js ---- */
  function navRecord(path, line, col) {
    if (ED.navBusy || !path) return;
    const nav = ED.nav;
    const cur = nav.stack[nav.idx];
    if (cur && cur.path === path && cur.line === line) return;
    nav.stack = nav.stack.slice(0, nav.idx + 1);
    nav.stack.push({ path, line: line || 1, col: col || 1 });
    if (nav.stack.length > 200) nav.stack.shift();
    nav.idx = nav.stack.length - 1;
  }
  function navHere() {
    const t = activeTab();
    if (!t || !ED.ta) return null;
    const pos = ED.ta.selectionStart || 0;
    return { path: t.path, line: ED.ta.value.slice(0, pos).split("\n").length,
      col: pos - ED.ta.value.lastIndexOf("\n", pos - 1) };
  }
  function navGo(entry) {
    if (!entry) return false;
    ED.navBusy = true;
    openFile(entry.path, { preview: false, line: entry.line, col: entry.col, noNav: true })
      .finally(() => { ED.navBusy = false; });
    return true;
  }
  /* Where the cursor has been, like VS Code: moving 6+ lines in a file, or to another file, adds a stop to the
     history; small moves just update the current stop. ⌘[ / ⌘] walk these stops, across files. */
  const NAV_GAP = 6;
  function navCursor() {
    if (ED.navBusy) return;
    const here = navHere();
    if (!here) return;
    const nav = ED.nav, cur = nav.stack[nav.idx];
    // a file just opened (and not jumped to a line) is a stop only until you first move in it
    if (cur && cur.path === here.path && (cur.fresh || Math.abs(cur.line - here.line) < NAV_GAP)) {
      cur.line = here.line; cur.col = here.col; cur.fresh = false; return;
    }
    navRecord(here.path, here.line, here.col);
  }
  let navT = null;
  function navCursorSoon() { clearTimeout(navT); navT = setTimeout(navCursor, 350); }
  function navBack() {
    const nav = ED.nav;
    clearTimeout(navT); navCursor();  // the place you're leaving is the one ⌘] comes back to
    if (nav.idx > 0) { nav.idx--; return navGo(nav.stack[nav.idx]); }
    return false;
  }
  function navForward() {
    const nav = ED.nav;
    clearTimeout(navT); navCursor();
    if (nav.idx >= 0 && nav.idx < nav.stack.length - 1) { nav.idx++; return navGo(nav.stack[nav.idx]); }
    return false;
  }
  function navActive() {
    if (ED.mode !== "editor") return false;
    const page = $(".ed-page", document.getElementById("view") || document);
    if (!page || !page.isConnected) return false;
    if ((location.hash.slice(1) || "").split("/")[0] !== "editor") return false;
    const t = activeTab();
    return !!(t && ED.ta && ED.ta.dataset.path === t.path);
  }
  async function openFile(path, opts = {}) {
    if (!opts.noNav) { clearTimeout(navT); navCursor(); }  // remember where you were before jumping away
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
        scrollTop: 0, scrollLeft: 0, sel: 0, lang: langFor(path), problems: null, git: null,
      };
      r.tabs.push(tab);
    }
    if (opts.preview === false) tab.preview = false;
    r.active = path;
    ensureExpanded(path);
    if (ED.mode !== "editor") setMode("editor");
    renderTabs();
    renderActive();
    renderTree();
    if (opts.line) jumpTo(opts.line, opts.col || 1);
    if (!opts.noNav) {
      navRecord(path, opts.line || 1, opts.col || 1);
      const top = ED.nav.stack[ED.nav.idx];
      if (top && top.path === path && !opts.line) top.fresh = true;
    }
    loadProblems(tab, 250);
    loadGit(tab);
  }
  function activate(path) {
    const r = R();
    if (r.active === path) return;
    rememberCursor();
    const cur = navHere();
    if (cur && !ED.navBusy) navRecord(cur.path, cur.line, cur.col);
    r.active = path;
    if (ED.mode !== "editor") setMode("editor");
    renderTabs();
    renderActive();
    renderTree();
    if (!ED.navBusy) navRecord(path, 1, 1);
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
    hideTip();
    const t = activeTab();
    if (!t) {
      ED.ta = ED.hl = ED.marks = ED.gutter = ED.probs = null;
      body.innerHTML = `<div class="ed-welcome"><div class="ed-welcome-mark">&lt;/&gt;</div><h2>Editor</h2>
        <p>Open a file from the Explorer, or search across the project.</p>
        <p class="ed-keys">${MOD}S save · ${MOD}F find · ${MOD}${ALT}F replace · ${MOD}⇧F search in files</p></div>`;
      status.innerHTML = `<span>${esc(repoId() ? "" : "No project")}</span>`;
      return;
    }
    const lang = langFor(t.path);
    t.lang = lang;
    body.innerHTML = `<div class="ed-code">
        <pre class="ed-blame" aria-hidden="true" hidden><code></code></pre>
        <pre class="ed-gutter" aria-hidden="true" title="Right-click for git blame"><code class="ed-gutter-code"></code></pre>
        <div class="ed-stage">
          <pre class="ed-hl" aria-hidden="true"><code></code></pre>
          <pre class="ed-hl ed-probs" aria-hidden="true"><code></code></pre>
          <pre class="ed-hl ed-marks" aria-hidden="true"><code></code></pre>
          <textarea class="ed-text" data-path="${esc(t.path)}" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Editing ${esc(t.path)}"></textarea>
        </div>
      </div>`;
    const ta = $(".ed-text", body);
    ED.ta = ta;
    ED.hl = $(".ed-hl:not(.ed-marks):not(.ed-probs) code", body);
    ED.marks = $(".ed-marks code", body);
    ED.probs = $(".ed-probs code", body);
    ED.gutter = $(".ed-gutter-code", body);
    ta.value = t.text;
    if (t.saved == null && !t.dirty) t.saved = t.text;  // what's on disk, so undoing back to it clears the dot
    histInit(t);
    const cs = getComputedStyle(ta);
    ED.lineH = parseFloat(cs.lineHeight) || 20;
    ED.charW = measureChar(cs) || 7.5;
    ta.scrollTop = t.scrollTop || 0;
    ta.scrollLeft = t.scrollLeft || 0;
    ta.setSelectionRange(Math.min(t.sel || 0, ta.value.length), Math.min(t.sel || 0, ta.value.length));
    ta.addEventListener("input", onInput);
    ta.addEventListener("scroll", syncScroll, { passive: true });
    ta.addEventListener("keydown", onEditorKey);
    ta.addEventListener("keyup", updateStatus);
    ta.addEventListener("click", updateStatus);
    ta.addEventListener("click", onEditorClick);
    ta.addEventListener("click", navCursorSoon);
    ta.addEventListener("keyup", e => { if (/^(Arrow|Page|Home|End|Enter)/.test(e.key) || e.key.length === 1) navCursorSoon(); });
    ta.addEventListener("focus", updateStatus);
    ta.addEventListener("blur", rememberCursor);
    ta.addEventListener("mousemove", onEditorHover);
    ta.addEventListener("mouseleave", () => { hideTip(); clearSymUnderline(); });
    ta.addEventListener("keydown", e => { if (e.key === "Meta" || e.key === "Control") showSymAtLast(); }, true);
    ta.addEventListener("keyup", e => { if (e.key === "Meta" || e.key === "Control") clearSymUnderline(); });
    const gut = $(".ed-gutter", body), bl = $(".ed-blame", body);
    gut.addEventListener("contextmenu", onGutterMenu);
    bl.addEventListener("contextmenu", onGutterMenu);
    if (blameOn()) loadBlame(t);
    ED.find.ranges = [];
    ED.find.cur = -1;
    updateHighlight();
    syncScroll();
    updateStatus();
    updateProblems();
    updateGutter();
    if (ED.find.open && ED.find.q) refreshFind(false);
  }
  function measureChar(cs) {
    const c = document.createElement("canvas").getContext("2d");
    if (!c) return 0;
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return c.measureText("0").width;
  }
  /* Undo and redo per file. One textarea shows every tab, and loading another file into it wipes the browser's
     own undo stack, so each tab keeps its own: typing in quick succession is one step, a pause starts another. */
  function histInit(t) {
    if (!t.hist) t.hist = { stack: [{ text: t.text, sel: t.sel || 0 }], i: 0, at: 0 };
  }
  function histPush(t) {
    histInit(t);
    const h = t.hist, now = Date.now(), sel = ED.ta ? ED.ta.selectionStart : 0;
    if (h.stack[h.i] && h.stack[h.i].text === t.text) return;
    h.stack = h.stack.slice(0, h.i + 1);
    if (now - h.at < 700 && h.i > 0 && h.grouping) h.stack[h.i] = { text: t.text, sel };
    else { h.stack.push({ text: t.text, sel }); h.i++; }
    h.grouping = true; h.at = now;
    if (h.stack.length > 300) { h.stack.shift(); h.i--; }
  }
  function histGo(dir) {
    const t = activeTab();
    if (!t || !ED.ta) return false;
    histInit(t);
    const h = t.hist, j = h.i + dir;
    if (j < 0 || j >= h.stack.length) return true;
    h.i = j; h.grouping = false;
    const snap = h.stack[j];
    t.text = snap.text; ED.ta.value = snap.text;
    const pos = Math.min(snap.sel, snap.text.length);
    ED.ta.setSelectionRange(pos, pos);
    t.dirty = t.saved != null ? t.text !== t.saved : true;
    renderTabs(); updateHighlight(); updateStatus(); updateGutter();
    return true;
  }
  function onInput() {
    const t = activeTab();
    if (!t || !ED.ta || ED.ta.dataset.path !== t.path) return;
    t.text = ED.ta.value;
    histPush(t);
    if (!t.dirty) { t.dirty = true; t.preview = false; renderTabs(); }
    else if (t.preview) { t.preview = false; renderTabs(); }
    clearTimeout(ED.hlTimer);
    ED.hlTimer = setTimeout(updateHighlight, 60);
    clearTimeout(t._probTimer);
    t._probTimer = setTimeout(() => loadProblems(t), 600);
    updateStatus();
    updateGutter();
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
    updateGutter();
    updateFindMarks();
    updateProblems();
  }
  function syncScroll() {
    if (!ED.ta) return;
    const x = ED.ta.scrollLeft, y = ED.ta.scrollTop;
    // The highlight, problem and mark layers are scroll containers too, so their text stays aligned with the
    // textarea (a transform would slide the whole clipped box and leave the bottom blank).
    if (ED.hl) { ED.hl.parentElement.scrollTop = y; ED.hl.parentElement.scrollLeft = x; }
    if (ED.probs) { ED.probs.parentElement.scrollTop = y; ED.probs.parentElement.scrollLeft = x; }
    if (ED.marks) { ED.marks.parentElement.scrollTop = y; ED.marks.parentElement.scrollLeft = x; }
    if (ED.gutter) ED.gutter.parentElement.scrollTop = y;
    const bl = ED.ta.closest(".ed-code") && ED.ta.closest(".ed-code").querySelector(".ed-blame");
    if (bl && !bl.hidden) bl.scrollTop = y;
    const t = activeTab();
    if (t && ED.ta.dataset.path === t.path) { t.scrollTop = y; t.scrollLeft = x; }
  }
  function problemCounts(t) {
    const ps = (t && t.problems) || [];
    return { errors: ps.filter(p => p.severity === "error").length, warnings: ps.length - ps.filter(p => p.severity === "error").length };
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
    const { errors, warnings } = problemCounts(t);
    const count = errors || warnings
      ? `<button class="ed-st-btn ed-st-probs" data-ed-problems title="Show problems">${errors ? `${errors} error${errors === 1 ? "" : "s"}` : ""}${errors && warnings ? ", " : ""}${warnings ? `${warnings} warning${warnings === 1 ? "" : "s"}` : ""}</button>`
      : "";
    el.innerHTML = `<span class="ed-st-path" title="${esc(t.path)}">${esc(t.path)}</span><span class="ed-st-grow"></span>` +
      (ED.note ? `<span class="ed-st-note">${esc(ED.note)}</span>` : "") + count +
      `<span>Ln ${line}, Col ${col}</span><span>${esc(lang)}</span>` +
      `<button class="ed-st-btn" data-ed-eol title="Change line endings">${esc(t.eol || "LF")}</button>` +
      `<span class="ed-st-save ${t.dirty ? "dirty" : ""}">${t.dirty ? "Unsaved" : "Saved"}</span>`;
    const eol = $("[data-ed-eol]", el);
    if (eol) eol.onclick = () => {
      t.eol = t.eol === "CRLF" ? "LF" : "CRLF";
      if (!t.dirty) { t.dirty = true; renderTabs(); }
      updateStatus();
    };
    const pb = $("[data-ed-problems]", el);
    if (pb) pb.onclick = () => toggleProblems();
    if (ED.problemsOpen) renderProblemsPanel();
  }
  function flashNote(text) {
    ED.note = text;
    clearTimeout(ED.noteTimer);
    ED.noteTimer = setTimeout(() => { ED.note = ""; updateStatus(); }, 8000);
    updateStatus();
  }

  /* ------------------------------------------------------------------ problems */
  async function loadProblems(tab, delay) {
    clearTimeout(tab._probTimer);
    if (delay) { tab._probTimer = setTimeout(() => loadProblems(tab), delay); return; }
    if (!tab || !tab.path) return;
    const text = ED.ta && ED.ta.dataset.path === tab.path ? ED.ta.value : tab.text;
    let res;
    try {
      res = await save("editor_check", { repo: repoId(), path: tab.path, text });
    } catch (e) { return; }
    if (!res || res.ok === false) return;
    tab.problems = res.problems || [];
    if (activeTab() === tab) { updateProblems(); updateStatus(); }
  }
  function updateProblems() {
    if (!ED.probs || !ED.ta) return;
    const t = activeTab();
    const ps = (t && t.problems) || [];
    if (!ps.length || ED.ta.value.length > 1000000) { ED.probs.textContent = ""; return; }
    const text = ED.ta.value;
    const lines = text.split("\n");
    const byLine = new Map();
    for (const p of ps) {
      if (!byLine.has(p.line)) byLine.set(p.line, []);
      byLine.get(p.line).push(p);
    }
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const list = byLine.get(i + 1);
      if (!list || !list.length) { out.push(esc(lines[i])); continue; }
      list.sort((a, b) => a.col - b.col);
      let last = 0;
      for (const p of list) {
        const start = Math.max(0, Math.min(lines[i].length, p.col - 1));
        const end = Math.max(start + 1, Math.min(lines[i].length, (p.endCol || p.col + 1) - 1));
        if (start < last) continue;
        out.push(esc(lines[i].slice(last, start)));
        out.push(`<span class="ed-prob-${p.severity}" data-line="${p.line}" data-col="${p.col}">${esc(lines[i].slice(start, end) || " ")}</span>`);
        last = end;
      }
      out.push(esc(lines[i].slice(last)));
    }
    ED.probs.innerHTML = out.join("\n");
    updateGutter();
  }
  function toggleProblems(force) {
    ED.problemsOpen = force !== undefined ? force : !ED.problemsOpen;
    renderProblemsPanel();
  }
  function renderProblemsPanel() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    $(".ed-problems", page)?.remove();
    if (!ED.problemsOpen) return;
    const t = activeTab();
    const ps = ((t && t.problems) || []).slice().sort((a, b) => a.line - b.line || a.col - b.col);
    const panel = document.createElement("div");
    panel.className = "ed-problems";
    panel.innerHTML = `<div class="ed-problems-h"><b>Problems</b><span class="ed-top-grow"></span>` +
      `<button class="ed-icon" data-ed-problems-x title="Close" aria-label="Close problems">×</button></div>` +
      (ps.length ? ps.map((p, i) => `<button class="ed-problem" data-i="${i}">` +
        `<span class="ed-problem-dot ${p.severity}"></span><span class="ed-problem-loc">${p.line}:${p.col}</span>` +
        `<span class="ed-problem-msg">${esc(p.message)}</span><span class="ed-problem-src">${esc(p.source)}</span></button>`).join("")
        : '<p class="ed-side-note">No problems in this file.</p>');
    $(".ed-main", page).appendChild(panel);
    $("[data-ed-problems-x]", panel).onclick = () => toggleProblems(false);
    $$(".ed-problem", panel).forEach(b => b.onclick = () => {
      const p = ps[Number(b.dataset.i)];
      if (!p) return;
      toggleProblems(false);
      jumpTo(p.line, p.col);
      navRecord(activeTab().path, p.line, p.col);
    });
  }

  /* ------------------------------------------------------------------ git change markers (live, buffer vs HEAD) */
  async function loadGit(tab) {
    if (!tab || !tab.path) return;
    let g;
    try { g = await api("editor_git", { path: tab.path }); } catch (e) { return; }
    if (!g || g.available === false) return;
    tab.git = g;
    if (activeTab() === tab) updateGutter();
  }
  function lineDiffOps(a, b) {
    // Trim the common ends first; the middle is LCS dynamic programming, capped so a huge file stays snappy.
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length, endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    const ops = [];
    for (let i = 0; i < start; i++) ops.push({ t: "same", a: i, b: i });
    const n = endA - start, m = endB - start;
    if (n === 0) {
      for (let j = 0; j < m; j++) ops.push({ t: "add", a: start, b: start + j });
    } else if (m === 0) {
      for (let i = 0; i < n; i++) ops.push({ t: "del", a: start + i, b: start });
    } else if (n * m > 2000000) {
      for (let i = 0; i < n; i++) ops.push({ t: "del", a: start + i, b: start });
      for (let j = 0; j < m; j++) ops.push({ t: "add", a: endA, b: start + j });
    } else {
      const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) {
        const row = dp[i], next = dp[i + 1];
        for (let j = m - 1; j >= 0; j--) row[j] = a[start + i] === b[start + j] ? next[j + 1] + 1 : Math.max(next[j], row[j + 1]);
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (a[start + i] === b[start + j]) { ops.push({ t: "same", a: start + i, b: start + j }); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ t: "del", a: start + i, b: start + j }); i++; }
        else { ops.push({ t: "add", a: start + i, b: start + j }); j++; }
      }
      while (i < n) { ops.push({ t: "del", a: start + i, b: start + j }); i++; }
      while (j < m) { ops.push({ t: "add", a: start + i, b: start + j }); j++; }
    }
    for (let k = 0; k < a.length - endA; k++) ops.push({ t: "same", a: endA + k, b: endB + k });
    return ops;
  }
  function gitRanges(t) {
    const g = t && t.git;
    if (!g) return t && t.serverRanges ? t.serverRanges : [];
    const head = g.head || "";
    const text = ED.ta && ED.ta.dataset.path === t.path ? ED.ta.value : t.text;
    if (g.tracked === false) {
      return [{ type: "added", start: 1, end: Math.max(1, text.split("\n").length) }];
    }
    const a = head.split("\n");
    if (a.length && a[a.length - 1] === "") a.pop();
    const b = text.split("\n");
    if (b.length && b[b.length - 1] === "") b.pop();
    const ops = lineDiffOps(a, b);
    const ranges = [];
    let i = 0;
    while (i < ops.length) {
      if (ops[i].t === "same") { i++; continue; }
      let dels = 0, adds = 0, firstB = null, lastB = null, afterB = ops[i].b;
      while (i < ops.length && ops[i].t !== "same") {
        if (ops[i].t === "del") dels++;
        else { adds++; if (firstB === null) firstB = ops[i].b; lastB = ops[i].b; }
        afterB = ops[i].b;
        i++;
      }
      if (adds && dels) ranges.push({ type: "modified", start: firstB + 1, end: lastB + 1 });
      else if (adds) ranges.push({ type: "added", start: firstB + 1, end: lastB + 1 });
      else ranges.push({ type: "deleted", start: Math.max(1, afterB), end: Math.max(1, afterB) });
    }
    return ranges;
  }
  function updateGutter() {
    if (!ED.gutter || !ED.ta) return;
    const t = activeTab();
    const text = ED.ta.value;
    const lines = text.split("\n");
    const ranges = t ? gitRanges(t) : [];
    const byLine = new Map();
    for (const r of ranges) {
      for (let n = r.start; n <= r.end; n++) {
        if (!byLine.has(n)) byLine.set(n, r.type);
      }
    }
    const probs = new Map();
    for (const p of (t && t.problems) || []) {
      const cur = probs.get(p.line);
      if (!cur || (cur === "warning" && p.severity === "error")) probs.set(p.line, p.severity);
    }
    const out = [];
    for (let i = 1; i <= lines.length; i++) {
      const git = byLine.get(i);
      const prob = probs.get(i);
      out.push(`<span class="ed-gl${git ? " ed-gl-" + git : ""}">${prob ? `<i class="ed-gutter-prob ${prob}"></i>` : ""}${i}</span>`);
    }
    ED.gutter.innerHTML = out.join("");
  }

  /* ------------------------------------------------------------------ hover: problems and ⌘/Ctrl+symbol */
  function pointPos(e) {
    if (!ED.ta) return null;
    const rect = ED.ta.getBoundingClientRect();
    const cs = getComputedStyle(ED.ta);
    const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
    const x = e.clientX - rect.left + ED.ta.scrollLeft - padL;
    const y = e.clientY - rect.top + ED.ta.scrollTop - padT;
    const lines = ED.ta.value.split("\n");
    const line = Math.floor(y / ED.lineH) + 1;
    if (line < 1 || line > lines.length) return null;
    const col = Math.max(1, Math.floor(x / (ED.charW || 7.5)) + 1);
    return { line, col, text: lines[line - 1] };
  }
  function identAt(pos) {
    if (!pos) return null;
    const re = /[A-Za-z_$][\w$]*/g;
    let m;
    while ((m = re.exec(pos.text))) {
      if (pos.col >= m.index + 1 && pos.col <= m.index + m[0].length) return { name: m[0], col: m.index + 1 };
    }
    return null;
  }
  function showTip(html, x, y) {
    let tip = $(".ed-tip", ED.root || document);
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "ed-tip";
      tip.addEventListener("mouseenter", () => { tipOver = true; clearTimeout(tipT); });
      tip.addEventListener("mouseleave", () => { tipOver = false; hideTip(); });
      $(".ed-page", ED.root || document).appendChild(tip);
    }
    tip.classList.remove("ed-sym-tip");
    tip.innerHTML = html;
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(x + 12, window.innerWidth - w - 10) + "px";
    tip.style.top = Math.min(y + 16, window.innerHeight - h - 10) + "px";
  }
  /* The ⌘-hover list (Definition / References) waits a moment before closing and stays while the pointer is on
     it, so you can move into it and click. Other tips close at once. */
  let tipOver = false, tipT = null;
  function hideTipNow() {
    clearTimeout(tipT);
    const tip = $(".ed-tip", ED.root || document);
    if (tip) tip.hidden = true;
  }
  function hideTip() {
    const tip = $(".ed-tip", ED.root || document);
    if (!tip || tip.hidden) return;
    if (!tip.classList.contains("ed-sym-tip")) return hideTipNow();
    if (tipOver) return;
    clearTimeout(tipT);
    tipT = setTimeout(() => { if (!tipOver) hideTipNow(); }, 450);
  }
  let symTimer = null, symLast = null, symKey = "", symData = null;
  function clearSymUnderline() {
    $(".ed-sym-underline", ED.root || document)?.remove();
    clearTimeout(symTimer);
    symTimer = null;
  }
  function symUnderline(line, col, len) {
    clearSymUnderline();
    const stage = $(".ed-stage", ED.root || document);
    if (!stage) return;
    const cs = getComputedStyle(ED.ta);
    const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
    const el = document.createElement("div");
    el.className = "ed-sym-underline";
    el.style.left = (padL + (col - 1) * ED.charW - ED.ta.scrollLeft) + "px";
    el.style.top = (padT + (line - 1) * ED.lineH - ED.ta.scrollTop + ED.lineH - 2) + "px";
    el.style.width = Math.max(ED.charW, len * ED.charW) + "px";
    stage.appendChild(el);
  }
  function showSymAtLast() { if (symLast) onEditorHover(symLast, true); }
  function onEditorHover(e, force) {
    symLast = e;
    if (!ED.ta) return;
    const mod = e.metaKey || e.ctrlKey || ED.modKey;
    const pos = pointPos(e);
    const t = activeTab();
    if (!t || !pos) return hideTip();
    if (mod) {
      const id = identAt(pos);
      if (!id) { hideTip(); clearSymUnderline(); return; }
      symUnderline(pos.line, id.col, id.name.length);
      const key = t.path + "|" + id.name;
      if (symKey === key && symData) return showSymbolTip(symData, e, id);
      clearTimeout(symTimer);
      symTimer = setTimeout(async () => {
        let data;
        try { data = await api("editor_symbol", { name: id.name, path: t.path }); } catch (err) { return; }
        if (!data || data.available === false) return;
        symKey = key;
        symData = data;
        showSymbolTip(data, e, id);
      }, force ? 0 : 250);
      return;
    }
    clearSymUnderline();
    const p = (t.problems || []).find(p => p.line === pos.line && pos.col >= p.col && pos.col < (p.endCol || p.col + 1));
    if (p) showTip(`<span class="ed-tip-sev ${p.severity}">${p.severity === "error" ? "Error" : "Warning"}</span> ${esc(p.message)} <span class="ed-tip-src">${esc(p.source)}</span>`, e.clientX, e.clientY);
    else hideTip();
  }
  function showSymbolTip(data, e, id) {
    const defs = data.definitions || [];
    const refs = data.references || [];
    const row = x => `<button class="ed-sym-i" data-path="${esc(x.path)}" data-line="${x.line}" data-col="${x.col}">` +
      `<span class="ed-sym-loc">${esc(x.path)}:${x.line}</span><span class="ed-sym-text">${esc((x.text || "").trim())}</span></button>`;
    const html = `<div class="ed-sym-h">${defs.length ? "Definition" : "No definition found"}</div>` +
      defs.slice(0, 5).map(row).join("") +
      `<div class="ed-sym-h">References (${refs.length})</div>` + refs.slice(0, 8).map(row).join("");
    showTip(html, e.clientX, e.clientY);
    const tip = $(".ed-tip", ED.root || document);
    tip.classList.add("ed-sym-tip");
    $$(".ed-sym-i", tip).forEach(b => b.onclick = () => {
      tipOver = false; hideTipNow();
      openFile(b.dataset.path, { preview: false, line: Number(b.dataset.line), col: Number(b.dataset.col) });
    });
  }
  function onEditorClick(e) {
    if (!(e.metaKey || e.ctrlKey)) return;
    const t = activeTab();
    const pos = pointPos(e);
    const id = identAt(pos);
    if (!t || !id) return;
    e.preventDefault();
    const key = t.path + "|" + id.name;
    const go = data => {
      const target = (data.definitions || [])[0] || (data.references || [])[0];
      if (target) openFile(target.path, { preview: false, line: target.line, col: target.col });
      else toast(`No definition or reference found for ${id.name}`);
    };
    if (symKey === key && symData) return go(symData);
    api("editor_symbol", { name: id.name, path: t.path }).then(d => {
      if (!d || d.available === false) return toast("Couldn't look up " + id.name);
      go(d);
    }).catch(() => toast("Couldn't look up " + id.name));
  }

  function jumpTo(line, col, record) {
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
    if (record !== false) navRecord(t.path, ln, col || 1);
  }

  async function saveActive(force) {
    const t = activeTab();
    if (!t || !ED.ta) return;
    if (ED.ta.dataset.path === t.path) t.text = ED.ta.value;
    const sel = ED.ta.selectionStart;
    const r = await save("editor_save", {
      repo: repoId(), path: t.path, text: t.text, mtime: t.mtime, eol: t.eol,
      encoding: t.encoding || "utf-8", force: !!force, format: !!ED.formatOnSave,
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
    if (typeof r.text === "string" && r.text !== t.text) {
      t.text = r.text;
      if (ED.ta && ED.ta.dataset.path === t.path) {
        ED.ta.value = r.text;
        ED.ta.setSelectionRange(Math.min(sel, r.text.length), Math.min(sel, r.text.length));
        updateHighlight();
        syncScroll();
      }
    }
    t.mtime = r.mtime;
    t.size = r.size;
    t.dirty = false; t.saved = t.text;
    t.preview = false;
    if (r.formatNote) {  // once per kind of note: which formatter to install, or why it couldn't format
      ED.formatNoted = ED.formatNoted || {};
      if (!ED.formatNoted[r.formatNote]) {
        ED.formatNoted[r.formatNote] = true;
        const m = /^missing:(.+)$/.exec(r.formatNote);
        flashNote(m ? `Saved without formatting: install ${m[1]} to format these files on save` : r.formatNote);
      }
    }
    renderTabs();
    renderTree();
    refreshStatus();
    loadProblems(t);
    loadGit(t);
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
    t.dirty = false; t.saved = d.text; t.hist = null;  // reloaded from disk: a fresh undo history
    if (r.active === path) { renderActive(); loadProblems(t); loadGit(t); }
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

  /* ------------------------------------------------------------------ ⌘F: one find panel, like ⌘K
     Scope at the top: File (the open file), Folder (the folder picked in the Explorer, else the open file's) or
     Project. It starts on File when a file is open, on Folder when a folder is picked, otherwise Project.
     Results update as you type, matches marked, grouped by file for Folder and Project. Replace is one click
     away (⌘⌥F opens it straight away); replacing across files asks first. */
  const FP = { open: false, scope: "file", q: "", repl: "", replace: false, case: false, word: false, regex: false,
               hits: [], cur: 0, seq: 0, msg: "" };
  function fpFolder() {
    if (ED.selDir) return ED.selDir;
    const t = activeTab();
    return t && t.path.includes("/") ? t.path.slice(0, t.path.lastIndexOf("/")) : "";
  }
  function openPalette(o) {
    const t = activeTab();
    FP.scope = o.scope || (ED.selDir ? "folder" : t ? "file" : "project");
    if (FP.scope === "file" && !t) FP.scope = "project";
    FP.replace = !!o.replace || FP.replace;
    const sel = ED.ta && t ? ED.ta.value.slice(ED.ta.selectionStart, ED.ta.selectionEnd) : "";
    if (sel && !sel.includes("\n") && sel.length < 200) FP.q = sel;
    FP.open = true; FP.cur = 0;
    if (ED.find.open) closeFind();
    drawPalette();
    fpRun();
    const q = $(".ed-fp [data-fp-q]"); if (q) { q.focus(); q.select(); }
  }
  function closePalette(keepMarks) {
    FP.open = false;
    $(".ed-fp-wrap")?.remove();
    if (!keepMarks) { ED.find.open = false; updateFindMarks(); }
  }
  function drawPalette() {
    let wrap = $(".ed-fp-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "ed-fp-wrap";
      wrap.addEventListener("mousedown", e => { if (e.target === wrap) closePalette(); });
      document.body.appendChild(wrap);
    }
    const t = activeTab(), folder = fpFolder();
    const scopes = [["file", "File", t ? t.path.split("/").pop() : "no file open", !t],
                    ["folder", "Folder", folder || "project root", false],
                    ["project", "Project", "every file", false]];
    const tog = (k, label, tip) => `<button class="ed-tog${FP[k] ? " on" : ""}" data-fp-opt="${k}" aria-pressed="${FP[k]}" data-tip="${tip}">${label}</button>`;
    wrap.innerHTML = `<div class="ed-fp" role="dialog" aria-label="Find">
      <div class="ed-fp-scope" role="tablist">${scopes.map(([k, n, d, off]) =>
        `<button role="tab" class="${FP.scope === k ? "on" : ""}" data-fp-scope="${k}"${off ? " disabled" : ""} aria-selected="${FP.scope === k}"><b>${n}</b><span>${esc(d)}</span></button>`).join("")}</div>
      <div class="ed-fp-row"><button class="ed-fp-rt${FP.replace ? " on" : ""}" data-fp-rt aria-label="Toggle replace" data-tip="Replace (⌘⌥F)">›</button>
        <input data-fp-q placeholder="Find${FP.scope === "file" ? " in this file" : FP.scope === "folder" ? " in " + esc(folder || "the project") : " in the project"}" value="${esc(FP.q)}" spellcheck="false" autocomplete="off">
        ${tog("case", "Aa", "Match case")}${tog("word", "ab", "Whole word")}${tog("regex", ".*", "Regular expression")}</div>
      ${FP.replace ? `<div class="ed-fp-row ed-fp-rrow"><span class="ed-fp-pad"></span><input data-fp-r placeholder="Replace with" value="${esc(FP.repl)}" spellcheck="false" autocomplete="off">
        ${FP.scope === "file" ? `<button class="ed-go" data-fp-one data-tip="Replace this match (Enter in this box)">Replace</button>` : ""}
        <button class="ed-go" data-fp-all data-tip="${FP.scope === "file" ? "Replace every match in this file" : "Replace every match in these files (asks first)"}">Replace all</button></div>` : ""}
      <div class="ed-fp-msg">${FP.msg}</div>
      <div class="ed-fp-list" role="listbox"></div>
      <div class="ed-fp-foot"><span>↑↓ move</span><span>Enter open</span><span>Tab scope</span><span>Esc close</span></div></div>`;
    const q = $("[data-fp-q]", wrap);
    let tm = null;
    q.oninput = () => { FP.q = q.value; FP.cur = 0; clearTimeout(tm); tm = setTimeout(fpRun, FP.scope === "file" ? 0 : 160); };
    q.onkeydown = fpKeys;
    const r = $("[data-fp-r]", wrap);
    if (r) { r.oninput = () => { FP.repl = r.value; }; r.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); FP.scope === "file" ? fpReplaceOne() : fpReplaceAll(); } else fpKeys(e); }; }
    $$("[data-fp-scope]", wrap).forEach(b => b.onclick = () => { FP.scope = b.dataset.fpScope; FP.cur = 0; drawPalette(); fpRun(); $("[data-fp-q]").focus(); });
    $$("[data-fp-opt]", wrap).forEach(b => b.onclick = () => { FP[b.dataset.fpOpt] = !FP[b.dataset.fpOpt]; drawPalette(); fpRun(); $("[data-fp-q]").focus(); });
    $("[data-fp-rt]", wrap).onclick = () => { FP.replace = !FP.replace; drawPalette(); fpList(); (FP.replace ? $("[data-fp-r]") : $("[data-fp-q]")).focus(); };
    const one = $("[data-fp-one]", wrap); if (one) one.onclick = fpReplaceOne;
    const all = $("[data-fp-all]", wrap); if (all) all.onclick = fpReplaceAll;
    fpList();
  }
  function fpKeys(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePalette(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = FP.hits.length; if (!n) return;
      FP.cur = (FP.cur + (e.key === "ArrowDown" ? 1 : -1) + n) % n; fpList(true);
      if (FP.scope === "file") fpJump(FP.cur, false);
      return;
    }
    if (e.key === "Enter" && e.target.matches("[data-fp-q]")) { e.preventDefault(); fpJump(FP.cur, !e.shiftKey); return; }
    if (e.key === "Tab" && !e.shiftKey && e.target.matches("[data-fp-q]")) {
      e.preventDefault();
      const order = ["file", "folder", "project"].filter(k => k !== "file" || activeTab());
      FP.scope = order[(order.indexOf(FP.scope) + 1) % order.length]; FP.cur = 0; drawPalette(); fpRun(); $("[data-fp-q]").focus();
    }
  }
  async function fpRun() {
    const seq = ++FP.seq;
    const f = ED.find;
    if (FP.scope === "file") {
      Object.assign(f, { q: FP.q, case: FP.case, word: FP.word, regex: FP.regex, replaceText: FP.repl, open: !!FP.q, error: "" });
      try { refreshFind(true); } catch (e) { f.ranges = []; }
      const text = ED.ta ? ED.ta.value : "";
      FP.hits = f.ranges.slice(0, 500).map(r => {
        const ls = text.lastIndexOf("\n", r.start - 1) + 1, le = text.indexOf("\n", r.start);
        return { line: text.slice(0, r.start).split("\n").length, text: text.slice(ls, le < 0 ? undefined : le),
                 pos: r.start - ls, len: r.end - r.start };
      });
      FP.msg = !FP.q ? "" : f.error ? '<span class="bad">That regular expression isn\'t valid</span>'
        : `${f.ranges.length}${f.capped ? "+" : ""} match${f.ranges.length === 1 ? "" : "es"} in this file`;
      if (FP.cur >= FP.hits.length) FP.cur = 0;
      return fpList();
    }
    f.open = false; updateFindMarks();
    if (!FP.q) { FP.hits = []; FP.msg = ""; return fpList(); }
    FP.msg = '<span class="lfg-loader"></span> Searching…'; fpList();
    const folder = FP.scope === "folder" ? fpFolder() : "";
    let res;
    try {
      res = await api("editor_search", { q: FP.q, regex: FP.regex ? "1" : "", case: FP.case ? "1" : "", word: FP.word ? "1" : "",
                                         include: folder ? folder + "/" : "", exclude: "" });
    } catch (e) { res = { available: false, why: e.message }; }
    if (seq !== FP.seq || !FP.open) return;  // a newer keystroke won
    if (!res || res.available === false) { FP.hits = []; FP.msg = `<span class="bad">${esc((res && res.why) || "Search failed")}</span>`; return fpList(); }
    const seen = new Map();
    for (const m of (res.matches || res.results || [])) {  // one row per line; every match on it is marked
      const k = m.path + ":" + m.line;
      if (seen.has(k)) seen.get(k).n++; else seen.set(k, Object.assign({ n: 1 }, m));
    }
    FP.hits = [...seen.values()];
    FP.total = (res.matches || res.results || []).length;
    const files = new Set(FP.hits.map(h => h.path)).size;
    FP.msg = `${FP.total}${res.truncated ? "+" : ""} match${FP.total === 1 ? "" : "es"} in ${files} file${files === 1 ? "" : "s"}`;
    if (FP.cur >= FP.hits.length) FP.cur = 0;
    fpList();
  }
  function fpList(scroll) {
    const wrap = $(".ed-fp-wrap"); if (!wrap) return;
    $(".ed-fp-msg", wrap).innerHTML = FP.msg;
    const list = $(".ed-fp-list", wrap);
    let html = "", last = null;
    FP.hits.forEach((h, i) => {
      if (FP.scope !== "file" && h.path !== last) {
        last = h.path;
        const n = FP.hits.filter(x => x.path === h.path).reduce((a, x) => a + (x.n || 1), 0);
        html += `<div class="ed-fp-file">${fileIcon(h.path)}<b>${esc(h.path.split("/").pop())}</b><span>${esc(h.path.includes("/") ? h.path.slice(0, h.path.lastIndexOf("/")) : "")}</span><i>${n}</i></div>`;
      }
      html += `<div class="ed-fp-hit${i === FP.cur ? " on" : ""}" role="option" data-i="${i}"><span class="ed-fp-ln">${h.line}</span><span class="ed-fp-tx">${FP.scope === "file" ? highlightHit(h.text || "", h) : markAll(h.text || "")}</span></div>`;
    });
    list.innerHTML = html || (FP.q ? "" : `<p class="ed-fp-empty">Type to search ${FP.scope === "file" ? "this file" : FP.scope === "folder" ? "the folder" : "the whole project"}.</p>`);
    $$(".ed-fp-hit", list).forEach(el => el.onclick = () => fpJump(+el.dataset.i, true));
    if (scroll) $(".ed-fp-hit.on", list)?.scrollIntoView({ block: "nearest" });
  }
  function markAll(text) {
    let re;
    try { re = findRe(FP.q, FP); } catch (e) { return esc(text); }
    let out = "", last = 0, m, guard = 0;
    while ((m = re.exec(text)) && guard++ < 200) {
      if (!m[0]) { re.lastIndex++; continue; }
      out += esc(text.slice(last, m.index)) + "<mark>" + esc(m[0]) + "</mark>";
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }
  function fpJump(i, close) {
    const h = FP.hits[i]; if (!h) return;
    FP.cur = i;
    if (FP.scope === "file") {
      const f = ED.find; f.cur = i;
      const r = f.ranges[i];
      if (r && ED.ta) {
        ED.ta.setSelectionRange(r.start, r.end);
        ED.ta.scrollTop = Math.max(0, (h.line - 1) * ED.lineH - ED.ta.clientHeight / 2);
        syncScroll(); updateFindMarks(); updateStatus();
      }
      if (close) { closePalette(true); ED.ta && ED.ta.focus(); } else fpList(true);
      return;
    }
    if (close) closePalette();
    openFile(h.path, { preview: false, line: h.line, col: h.col || 1 });
  }
  function fpReplaceOne() {
    if (FP.scope !== "file" || !FP.hits.length) return;
    ED.find.cur = FP.cur; ED.find.replaceText = FP.repl;
    replaceOne(); fpRun();
  }
  async function fpReplaceAll() {
    if (!FP.q) return;
    if (FP.scope === "file") {
      const n = ED.find.ranges.length;
      if (!n) return toast("No matches to replace");
      if (!confirm(`Replace ${n}${ED.find.capped ? "+" : ""} match${n === 1 ? "" : "es"} of "${FP.q}" with "${FP.repl}" in ${activeTab().path.split("/").pop()}?\n\nYou can undo with ⌘Z until you save.`)) return;
      ED.find.replaceText = FP.repl; replaceAllInFile(); return fpRun();
    }
    const paths = [...new Set(FP.hits.map(h => h.path))];
    if (!paths.length) return toast("No matches to replace");
    const total = FP.total || FP.hits.length;
    const list = paths.slice(0, 8).map(p => "  • " + p + " (" + FP.hits.filter(h => h.path === p).reduce((a, h) => a + (h.n || 1), 0) + ")").join("\n");
    if (!confirm(`Replace ${total} match${total === 1 ? "" : "es"} of "${FP.q}" with "${FP.repl}" in ${paths.length} file${paths.length === 1 ? "" : "s"}?\n\n${list}${paths.length > 8 ? "\n  • …and " + (paths.length - 8) + " more" : ""}\n\nThis edits the files on disk. Open files are reloaded.`)) return;
    const folder = FP.scope === "folder" ? fpFolder() : "";
    const r = await save("editor_replace", { repo: repoId(), q: FP.q, replacement: FP.repl, regex: FP.regex, case: FP.case,
                                             word: FP.word, include: folder ? folder + "/" : "", exclude: "", paths });
    if (!r || r.ok === false) return alert((r && r.why) || "Replace failed.");
    await reloadTabs(Object.keys(r.counts || {}));
    toast(`Replaced ${r.total} match${r.total === 1 ? "" : "es"} in ${r.files} file${r.files === 1 ? "" : "s"}`);
    fpRun();
  }
  window.lfgEditorFind = openPalette;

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
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "z" || e.key === "Z" || e.key === "y")) {
      e.preventDefault();
      histGo(e.key === "y" || e.shiftKey ? 1 : -1);
      return;
    }
    if (e.key === "Enter" || e.key === " " || e.key === "Tab") { const tt = activeTab(); if (tt && tt.hist) tt.hist.grouping = false; }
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

/* ------------------------------------------------------------------ top bar: mode, stats, commands */
  function setMode(mode, render = true) {
    ED.mode = mode === "changes" ? "changes" : "editor";
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    $$("[data-ed-mode]", page).forEach(b => {
      const on = b.dataset.edMode === ED.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    page.classList.toggle("ed-in-changes", ED.mode === "changes");  // the Explorer isn't needed in Changes
    if (!render) return;
    if (ED.mode === "changes") {
      $(".ed-tabs", page).hidden = true;
      renderChanges();
    } else {
      $(".ed-changes", page)?.remove();
      $(".ed-tabs", page).hidden = !R().tabs.length;
      renderActive();
    }
  }
  function renderTopStats() {
    const el = $("[data-ed-stats]", ED.root || document);
    if (!el) return;
    const st = ED.status;
    if (!st || !st.branch && !(st.files && Object.keys(st.files).length)) {
      el.innerHTML = "";
      return;
    }
    const c = st.counts || { files: 0, adds: 0, dels: 0 };
    const pr = st.pr;
    el.innerHTML = (st.branch ? `<span class="ed-branch" title="Current branch">${esc(st.branch)}</span>` : "") +
      `<button class="ed-changed" data-ed-changes-link title="Show changed files">${c.files} file${c.files === 1 ? "" : "s"} changed` +
      ` <span class="ed-add">+${c.adds}</span> <span class="ed-del">−${c.dels}</span></button>` +
      (pr ? `<a class="ed-pr" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer" title="${esc(pr.title)}">#${pr.number}</a>` : "");
    const link = $("[data-ed-changes-link]", el);
    if (link) link.onclick = () => setMode("changes");
  }

  function editorCommands() {
    return [
      ["Save file", MOD + "S", () => saveActive()],
      ["Find (file, folder or project)", MOD + "F", () => openPalette({})],
      ["Find and replace", MOD + ALT + "F", () => openPalette({ replace: true })],
      ["Search across the project", MOD + "⇧F", () => openPalette({ scope: "project" })],
      ["Explorer", MOD + "⇧E", () => setPane("explorer", true)],
      ["New file", "", () => newFile()],
      ["New folder", "", () => newFolder()],
      ["Go to definition / references", MOD + "click or hover", () => toast("Hold " + MOD + " and hover or click a name")],
      ["Show problems", "", () => { ED.problemsOpen = true; renderProblemsPanel(); }],
      ["Toggle Changes view", "", () => setMode(ED.mode === "changes" ? "editor" : "changes")],
      ["Format on save: " + (ED.formatOnSave ? "on" : "off"), "", () => {
        ED.formatOnSave = !ED.formatOnSave;
        localStorage.setItem("lfg.editor.formatOnSave", ED.formatOnSave ? "1" : "0");
        toast("Format on save " + (ED.formatOnSave ? "on" : "off"));
      }],
    ];
  }
  function openCommands() {
    closeMenus();
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    $(".ed-commands", page)?.remove();
    const sheet = document.createElement("div");
    sheet.className = "ed-commands";
    sheet.innerHTML = `<div class="ed-commands-h"><b>Editor commands</b><span class="ed-top-grow"></span>` +
      `<button class="ed-icon" data-ed-commands-x title="Close" aria-label="Close commands">×</button></div>` +
      editorCommands().map((c, i) => `<button class="ed-command" data-i="${i}"><span>${esc(c[0])}</span>` +
        (c[1] ? `<kbd>${esc(c[1])}</kbd>` : "") + "</button>").join("");
    page.appendChild(sheet);
    const close = () => sheet.remove();
    $("[data-ed-commands-x]", sheet).onclick = close;
    $$(".ed-command", sheet).forEach(b => b.onclick = () => {
      const cmd = editorCommands()[Number(b.dataset.i)];
      close();
      if (cmd) cmd[2]();
    });
    setTimeout(() => document.addEventListener("keydown", function esc(e) {
      if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); }
    }), 0);
  }
  function openSettingsMenu() {
    closeMenus();
    const page = $(".ed-page", ED.root || document);
    const btn = $("[data-ed-settings]", page);
    if (!page || !btn) return;
    const menu = document.createElement("div");
    menu.className = "ed-menu ed-settings-menu";
    menu.innerHTML = `<label class="ed-menu-check"><input type="checkbox" data-ed-format ${ED.formatOnSave ? "checked" : ""}> Format on save</label>`;
    page.appendChild(menu);
    const r = btn.getBoundingClientRect(), pr = page.getBoundingClientRect();
    menu.style.right = Math.max(8, page.clientWidth - (r.right - pr.left)) + "px";
    menu.style.top = (r.bottom - pr.top + 4) + "px";
    $("[data-ed-format]", menu).onchange = e => {
      ED.formatOnSave = !!e.target.checked;
      localStorage.setItem("lfg.editor.formatOnSave", ED.formatOnSave ? "1" : "0");
    };
    setTimeout(() => document.addEventListener("click", e => {
      if (!menu.contains(e.target)) closeMenus();
    }, { once: true }), 0);
  }

  /* ------------------------------------------------------------------ Changes view (diff mode) */
  const changes = () => ED.changes || (ED.changes = { path: null, files: {}, expanded: new Set(), ask: null });
  async function renderChanges() {
    const page = $(".ed-page", ED.root || document);
    if (!page) return;
    const body = $(".ed-body", page);
    body.innerHTML = '<div class="ed-changes"><div class="ed-changes-side"><div class="ed-changes-h"><b>Changes</b><button class="ed-icon" data-ed-refresh-changes data-tip="Refresh changes" title="Refresh" aria-label="Refresh changes">↻</button></div>' +
      '<div class="ed-changes-files"><p class="ed-side-note loading">Reading git…</p></div></div>' +
      '<div class="ed-changes-main"></div></div>';
    $("[data-ed-refresh-changes]", body).onclick = () => { changes().files = {}; renderChanges(); };
    if (!ED.status || !ED.status.files || !Object.keys(ED.status.files).length) await refreshStatus();
    const st = ED.status || { files: {} };
    const paths = Object.keys(st.files || {}).sort();
    const box = $(".ed-changes-files", body);
    if (!paths.length) {
      box.innerHTML = '<p class="ed-side-note">No changes: the working tree matches HEAD.</p>';
      $(".ed-changes-main", body).innerHTML = changesWelcome();
      wireChangesMain($(".ed-changes-main", body));
      return;
    }
    const c = changes();
    if (!c.path || !st.files[c.path]) c.path = paths[0];
    box.innerHTML = paths.map(p => {
      const code = st.files[p];
      return `<button class="ed-change-file${p === c.path ? " on" : ""}${code === "D" ? " ed-git-d" : ""}" data-path="${esc(p)}" title="${esc(p)}">` +
        `${fileIcon(p)}<span class="ed-name">${esc(p)}</span><span class="ed-badge ed-badge-${code.toLowerCase()}">${code}</span></button>`;
    }).join("");
    $$(".ed-change-file", box).forEach(b => b.onclick = () => { c.path = b.dataset.path; renderChanges(); });
    renderChangeFile(c.path);
  }
  function changesWelcome() {
    return `<div class="ed-changes-empty"><div class="ed-welcome-mark">±</div><h2>Changes</h2>
      <p>Every file that differs from HEAD, side by side. Revert a file or one hunk, ask about the diff, or have LFG fix it in its own worktree.</p></div>`;
  }
  async function renderChangeFile(path) {
    const main = $(".ed-changes-main", ED.root || document);
    if (!main) return;
    const c = changes();
    const st = (ED.status && ED.status.files) || {};
    const code = st[path] || "M";
    main.innerHTML = '<p class="ed-side-note">Loading…</p>';
    let head = "", cur = "", exists = true;
    try {
      const g = await api("editor_git", { path });
      if (g && g.available !== false) { head = g.head || ""; exists = g.exists; }
      const open = R().tabs.find(t => t.path === path);
      if (open && open.dirty) cur = open.text;
      else if (exists) {
        const f = await api("editor_file", { path });
        cur = f && f.available !== false ? f.text : "";
      }
    } catch (e) { /* show what we have */ }
    if (c.path !== path) return;
    c.files[path] = { head, cur };
    main.innerHTML = (ED.fix ? fixBoxHtml() : "") + changeFileHtml(path, code, head, cur, exists);
    wireChangeFile(main, path, code, head, cur, exists);
    wireLinePick(main, path);
    wireFix(main, path);
    loadThreads(main, path);
  }
  function splitLines(text) {
    const lines = String(text || "").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines;
  }
  function wordDiff(a, b) {
    const tok = s => s.split(/(\s+|[A-Za-z0-9_$]+)/).filter(x => x !== "");
    const aa = tok(a), bb = tok(b);
    if (aa.join("") !== a || bb.join("") !== b) return [esc(a), esc(b)];
    let start = 0;
    while (start < aa.length && start < bb.length && aa[start] === bb[start]) start++;
    let ea = aa.length, eb = bb.length;
    while (ea > start && eb > start && aa[ea - 1] === bb[eb - 1]) { ea--; eb--; }
    const left = aa.slice(start, ea).join(""), right = bb.slice(start, eb).join("");
    const head = esc(aa.slice(0, start).join("")), tail = esc(aa.slice(ea).join(""));
    return [
      head + (left ? `<mark>${esc(left)}</mark>` : "") + tail,
      esc(bb.slice(0, start).join("")) + (right ? `<mark>${esc(right)}</mark>` : "") + esc(bb.slice(eb).join("")),
    ];
  }
  function changeFileHtml(path, code, head, cur, exists) {
    const c = changes();
    const oldLines = splitLines(head), newLines = splitLines(cur);
    const ops = lineDiffOps(oldLines, newLines);
    const rows = [];
    const CONTEXT = 3;
    let i = 0, oldNo = 1, newNo = 1;
    const hunkRanges = [];
    while (i < ops.length) {
      if (ops[i].t === "same") {
        let j = i;
        while (j < ops.length && ops[j].t === "same") j++;
        const count = j - i;
        const key = path + ":" + i;
        if (count > CONTEXT * 2 + 1 && !c.expanded.has(key)) {
          for (let k = 0; k < CONTEXT; k++) rows.push({ t: "same", a: ops[i + k].a, b: ops[i + k].b });
          rows.push({ t: "fold", n: count - CONTEXT * 2, key, from: i + CONTEXT, to: j - CONTEXT });
          for (let k = j - CONTEXT; k < j; k++) rows.push({ t: "same", a: ops[k].a, b: ops[k].b });
        } else {
          for (let k = i; k < j; k++) rows.push({ t: "same", a: ops[k].a, b: ops[k].b });
        }
        i = j;
        continue;
      }
      let j = i;
      const dels = [], adds = [];
      while (j < ops.length && ops[j].t !== "same") {
        if (ops[j].t === "del") dels.push(ops[j].a);
        else adds.push(ops[j].b);
        j++;
      }
      const oldStart = dels.length ? dels[0] + 1 : (j > 0 && ops[i - 1] ? ops[i - 1].a + 1 : oldNo);
      const newStart = adds.length ? adds[0] + 1 : (j > 0 && ops[i - 1] ? ops[i - 1].b + 1 : newNo);
      const hunk = { oldStart, oldLines: dels.length, newStart, newLines: adds.length };
      hunkRanges.push(hunk);
      const pairs = Math.max(dels.length, adds.length);
      for (let k = 0; k < pairs; k++) {
        const d = dels[k], a = adds[k];
        let left = d !== undefined ? esc(oldLines[d]) : "";
        let right = a !== undefined ? esc(newLines[a]) : "";
        if (d !== undefined && a !== undefined) [left, right] = wordDiff(oldLines[d], newLines[a]);
        rows.push({ t: "change", a: d, b: a, left, right, hunk: k === 0 ? hunk : null,
          hunkIndex: hunkRanges.length - 1 });
      }
      i = j;
    }
    const lineNo = (n, cls, side) => n === "" || n === undefined || n === null ? `<span class="ed-diff-n ${cls}"></span>`
      : `<span class="ed-diff-n ${cls}" data-pick="${side}" data-ln="${n + 1}" title="Click to select this line; Shift-click or drag to select more">${n + 1}</span>`;
    const html = rows.map((r, idx) => {
      if (r.t === "fold") {
        return `<div class="ed-diff-fold" data-fold="${esc(r.key)}"><span>⋯ ${r.n} unchanged line${r.n === 1 ? "" : "s"} ⋯</span></div>`;
      }
      if (r.t === "same") {
        return `<div class="ed-diff-row"><span class="ed-diff-side old">${lineNo(r.a, "", "old")}<code>${esc(oldLines[r.a])}</code></span>` +
          `<span class="ed-diff-side new">${lineNo(r.b, "", "new")}<code>${esc(newLines[r.b])}</code></span></div>`;
      }
      const canHunk = !(["U", "A", "D"].includes(code));
      const revert = r.hunk && canHunk ? `<button class="ed-hunk-revert" data-hunk="${r.hunkIndex}" title="Revert this hunk">Revert hunk</button>` : "";
      return `<div class="ed-diff-row ed-diff-change">` +
        `<span class="ed-diff-side old${r.a === undefined ? " empty" : ""}">${lineNo(r.a, "", "old")}<code>${r.left || " "}</code></span>` +
        `<span class="ed-diff-side new${r.b === undefined ? " empty" : ""}">${lineNo(r.b, "", "new")}<code>${r.right || " "}</code>${revert}</span></div>`;
    }).join("");
    c.hunks = c.hunks || {};
    c.hunks[path] = hunkRanges;
    return `<div class="ed-diff-head"><span class="ed-diff-path">${esc(path)}</span>` +
      `<span class="ed-badge ed-badge-${code.toLowerCase()}">${code}</span><span class="ed-top-grow"></span>` +
      `<button class="ed-go" data-ed-open-file>Open in editor</button>` +
      `<button class="ed-go danger" data-ed-revert-file>${code === "U" || code === "A" ? "Delete file" : code === "D" ? "Restore file" : "Revert file"}</button></div>` +
      `<div class="ed-diff-cols"><span>HEAD</span><span>${esc(path)} (working tree)</span></div>` +
      `<div class="ed-diff">${html || '<p class="ed-side-note">No textual changes.</p>'}</div>`;
  }
  function wireChangeFile(main, path, code, head, cur, exists) {
    $("[data-ed-open-file]", main).onclick = () => {
      if (code === "D") { toast("That file is deleted in the working tree"); return; }
      setMode("editor");
      openFile(path, { preview: false });
    };
    $("[data-ed-revert-file]", main).onclick = async () => {
      const untracked = code === "U" || code === "A";
      const what = untracked ? `Delete ${path}?\n\nThis removes the new file from disk.` : `Revert ${path} to HEAD?\n\nThis discards your changes to this file.`;
      if (!confirm(what)) return;
      const r = await save("editor_revert", { repo: repoId(), path });
      if (!r || r.ok === false) { alert((r && r.why) || "Couldn't revert."); return; }
      await afterRevert(path);
    };
    $$(".ed-hunk-revert", main).forEach(b => b.onclick = async () => {
      const h = (changes().hunks[path] || [])[Number(b.dataset.hunk)];
      if (!h) return;
      if (!confirm(`Revert this hunk in ${path}?`)) return;
      const r = await save("editor_revert", { repo: repoId(), path, hunk: h });
      if (!r || r.ok === false) { alert((r && r.why) || "Couldn't revert this hunk."); return; }
      await afterRevert(path);
    });
    $$(".ed-diff-fold", main).forEach(f => f.onclick = () => {
      changes().expanded.add(f.dataset.fold);
      renderChangeFile(path);
    });
  }
  async function afterRevert(path) {
    const t = R().tabs.find(t => t.path === path);
    if (t) {
      const d = await api("editor_file", { path }).catch(() => null);
      if (!d || d.available === false) {
        R().tabs = R().tabs.filter(x => x.path !== path);
        if (R().active === path) R().active = R().tabs[0] ? R().tabs[0].path : null;
      } else {
        t.text = d.text; t.mtime = d.mtime; t.dirty = false; t.problems = null; t.git = null;
        if (R().active === path && ED.ta && ED.ta.dataset.path === path) { ED.ta.value = d.text; updateHighlight(); }
      }
    }
    await refreshStatus();
    renderTabs();
    renderTree();
    renderChanges();
  }

  /* ---- Ask LFG: answer-only session about the diff ---- */
  function askBoxHtml() {
    const a = changes().ask;
    return `<div class="ed-ask"><div class="ed-ask-h"><b>Ask LFG</b><span class="muted">about this diff, answer only</span></div>` +
      `<div class="ed-ask-row"><input type="text" data-ed-ask-q placeholder="Ask about this change…" value="${esc((a && a.q) || "")}" autocomplete="off" spellcheck="false">` +
      `<button class="ed-go" data-ed-ask-go>Ask</button></div>` +
      `<div class="ed-ask-a" data-ed-ask-a>${a && a.answer ? a.answer : ""}</div></div>`;
  }
  /* Pick lines in the diff, like a GitHub review: click a line number, Shift-click or drag for a range. A bar
     offers Ask LFG and Fix with LFG about exactly those lines; they're sent along as context. */
  function pickedLines(main) {
    const c = changes(), p = c.pick;
    if (!p || p.path !== c.path) return null;
    const lo = Math.min(p.from, p.to), hi = Math.max(p.from, p.to);
    const text = [];
    $$(`.ed-diff-n[data-pick="${p.side}"]`, main).forEach(n => {
      const ln = +n.dataset.ln;
      if (ln >= lo && ln <= hi) text.push(n.parentElement.querySelector("code").textContent);
    });
    return { side: p.side, lo, hi, text: text.join("\n") };
  }
  function pickContext(main, path, sel) {
    const x = sel || pickedLines(main);
    if (!x) return "";
    return `About ${path} lines ${x.lo}${x.hi > x.lo ? "–" + x.hi : ""} (${x.side === "old" ? "before the change" : "after the change"}):\n\`\`\`\n${x.text}\n\`\`\`\n\n`;
  }
  /* Picked lines get a comment box right under them, as in a GitHub review: Ask LFG (answer only, and you can
     reply back and forth) or Fix with LFG (in its own worktree). */
  function rowFor(main, side, ln) {
    const n = $(`.ed-diff-n[data-pick="${side}"][data-ln="${ln}"]`, main);
    return n && n.closest(".ed-diff-row");
  }
  function paintPick(main) {
    const c = changes(), x = pickedLines(main);
    $$(".ed-diff-side.ed-picked", main).forEach(e => e.classList.remove("ed-picked"));
    $(".ed-cmt.compose", main)?.remove();
    if (!x) return;
    $$(`.ed-diff-n[data-pick="${x.side}"]`, main).forEach(n => {
      const ln = +n.dataset.ln;
      if (ln >= x.lo && ln <= x.hi) n.parentElement.classList.add("ed-picked");
    });
    const row = rowFor(main, x.side, x.hi);
    if (!row) return;
    const n = x.hi - x.lo + 1;
    const box = document.createElement("div");
    box.className = "ed-cmt compose";
    box.innerHTML = `<div class="ed-cmt-h">${n === 1 ? "Line " + x.lo : "Lines " + x.lo + "–" + x.hi}${x.side === "old" ? " (before the change)" : ""}</div>
      <textarea data-cmt-q rows="3" placeholder="Ask about these lines, or describe what to fix…" spellcheck="true"></textarea>
      <div class="ed-cmt-a"><span class="ed-cmt-hint">⌘Enter to ask</span><span class="ed-top-grow"></span>
        <button class="ed-go" data-cmt-cancel>Cancel</button>
        <button class="ed-go" data-cmt-fix data-tip="Claude changes these lines in its own worktree; you apply or discard the result">Fix with LFG</button>
        <button class="ed-go primary" data-cmt-ask data-tip="Claude answers only; nothing is changed">Ask LFG</button></div>`;
    row.after(box);
    const q = $("[data-cmt-q]", box);
    q.focus();
    const path = c.path;
    $("[data-cmt-cancel]", box).onclick = () => { c.pick = null; paintPick(main); };
    $("[data-cmt-ask]", box).onclick = () => startThread(main, path, x, q.value.trim(), q);
    $("[data-cmt-fix]", box).onclick = () => startFix(main, path, q.value.trim(), q);
    q.onkeydown = e => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); startThread(main, path, x, q.value.trim(), q); }
      if (e.key === "Escape") { e.preventDefault(); c.pick = null; paintPick(main); }
    };
  }

  /* ---- conversations under lines (side chats). Each is a read-only Claude session titled
     "Ask · <path>:L<from>-<to> · <question>", so it comes back under its lines and the Studio groups it. ---- */
  function threadsFor(path) { const c = changes(); c.threads = c.threads || {}; return (c.threads[path] = c.threads[path] || []); }
  async function loadThreads(main, path) {
    const c = changes();
    c.threadsLoaded = c.threadsLoaded || {};
    if (!c.threadsLoaded[path]) {
      c.threadsLoaded[path] = true;
      let d; try { d = await api("sessions"); } catch (e) { d = null; }
      const mine = threadsFor(path);
      for (const x of (d && d.sessions) || []) {
        const m = /^Ask · (.+?):L(\d+)(?:-(\d+))? · (.*)$/.exec(x.title || "");
        if (!m || m[1] !== path || mine.some(t => t.id === x.id)) continue;
        mine.push({ id: x.id, side: "new", lo: +m[2], hi: +(m[3] || m[2]), q: m[4], msgs: [], state: x.state, loaded: false });
      }
    }
    paintThreads(main, path);
    threadsFor(path).filter(t => !t.loaded).forEach(t => pollThread(main, path, t, true));
  }
  function paintThreads(main, path) {
    $$(".ed-cmt.thread", main).forEach(e => e.remove());
    for (const t of threadsFor(path)) {
      const row = rowFor(main, t.side, t.hi) || rowFor(main, "new", t.hi);
      const el = document.createElement("div");
      el.className = "ed-cmt thread";
      el.dataset.thread = t.id || "";
      const busy = ["working", "starting"].includes(t.state) || !t.id;
      el.innerHTML = `<div class="ed-cmt-h"><span>${t.lo === t.hi ? "Line " + t.lo : "Lines " + t.lo + "–" + t.hi} · Ask LFG</span><span class="ed-top-grow"></span>
          ${t.id ? `<a class="ed-cmt-link" href="#sessions/${esc(t.id)}" data-tip="Open this conversation in Studio">Open</a>` : ""}
          <button class="ed-cmt-del" data-th-del data-tip="Delete this conversation (its session goes to the trash)">Delete</button></div>
        <div class="ed-cmt-msgs">${t.msgs.map(m => `<div class="ed-msg ${m.me ? "me" : "ai"}"><b>${m.me ? "You" : "LFG"}</b><div class="md">${m.me ? esc(m.text) : md(m.text)}</div></div>`).join("")}
          ${busy ? '<div class="ed-msg ai"><b>LFG</b><div class="ed-side-note"><span class="lfg-loader"></span> Thinking…</div></div>' : ""}</div>
        <div class="ed-cmt-reply"><textarea data-th-q rows="1" placeholder="Reply…"${busy ? " disabled" : ""}></textarea>
          <button class="ed-go" data-th-fix data-tip="Fix what this conversation is about, in its own worktree"${busy ? " disabled" : ""}>Fix with LFG</button>
          <button class="ed-go primary" data-th-send${busy ? " disabled" : ""}>Reply</button></div>`;
      if (row) row.after(el); else $(".ed-diff", main)?.prepend(el);
      const q = $("[data-th-q]", el);
      const send = () => replyThread(main, path, t, q.value.trim());
      $("[data-th-send]", el).onclick = send;
      q.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } };
      q.oninput = () => { q.style.height = "auto"; q.style.height = Math.min(160, q.scrollHeight) + "px"; };
      $("[data-th-fix]", el).onclick = () => startFix(main, path,
        "Based on this conversation:\n" + t.msgs.map(m => (m.me ? "Q: " : "A: ") + m.text).join("\n").slice(-6000) + "\n\nFix it.", null, t);
      $("[data-th-del]", el).onclick = () => deleteThread(main, path, t);
    }
  }
  async function startThread(main, path, x, q, input) {
    if (!q) { input && input.focus(); return; }
    const c = changes();
    const t = { id: null, side: x.side, lo: x.lo, hi: x.hi, q, msgs: [{ me: true, text: q }], state: "starting", loaded: true };
    threadsFor(path).push(t);
    c.pick = null; paintPick(main); paintThreads(main, path);
    const r = await save("editor_ask", { repo: repoId(), question: pickContext(main, path, x) + q, shown: q,
      anchor: `${path}:L${x.lo}${x.hi > x.lo ? "-" + x.hi : ""}`, diff: currentDiff(path), files: [path] });
    if (!r || r.ok === false || !r.id) {
      t.state = "ended"; t.msgs.push({ me: false, text: "Couldn't start: " + ((r && r.why) || "unknown error") });
      return paintThreads(main, path);
    }
    t.id = r.id;
    if (typeof loadNavSessions === "function") loadNavSessions();
    pollThread(main, path, t);
  }
  async function replyThread(main, path, t, text) {
    if (!text || !t.id) return;
    t.msgs.push({ me: true, text }); t.state = "working"; paintThreads(main, path);
    let r = await save("sess_say", { repo: repoId(), id: t.id, text });
    if (!r || r.ok === false) {  // the session had ended: pick it up again, then say it
      await save("sess_resume", { repo: repoId(), id: t.id });
      r = await save("sess_say", { repo: repoId(), id: t.id, text });
    }
    if (!r || r.ok === false) { t.state = "ended"; t.msgs.push({ me: false, text: "Couldn't send: " + ((r && r.why) || "unknown error") }); return paintThreads(main, path); }
    pollThread(main, path, t);
  }
  async function pollThread(main, path, t, once) {
    for (let i = 0; i < (once ? 1 : 300); i++) {
      if (!once) await new Promise(r => setTimeout(r, 1200));
      if (!main.isConnected || !threadsFor(path).includes(t)) return;
      let d; try { d = await api("session", { id: t.id }); } catch (e) { continue; }
      if (!d || d.available === false) { if (once) return; continue; }
      const items = (d.items || []).filter(x => x.k === "me" || x.k === "ai");
      // the first message is LFG's own prompt (with the diff); show the question as you asked it instead
      t.msgs = [{ me: true, text: t.q }].concat(items.slice(1).map(x => ({ me: x.k === "me", text: x.text })));
      t.state = d.state; t.loaded = true;
      paintThreads(main, path);
      if (!["working", "starting", "needs-you"].includes(d.state)) return;
    }
  }
  async function deleteThread(main, path, t) {
    if (!confirm("Delete this conversation? Its session moves to LFG's trash.")) return;
    if (t.id) {
      const r = await save("sess_delete", { repo: repoId(), ids: [t.id] });
      if (r && r.ok === false) return alert(r.why || "Couldn't delete it.");
    }
    const list = threadsFor(path);
    list.splice(list.indexOf(t), 1);
    paintThreads(main, path);
    if (typeof loadNavSessions === "function") loadNavSessions();
  }
  async function startFix(main, path, problem, input, thread) {
    if (!problem) { input && input.focus(); return; }
    if (ED.fix && !confirm("A fix is already in progress. Start another one instead?")) return;
    const r = await save("editor_fix_start", { repo: repoId(), problem: (thread ? "" : pickContext(main, path)) + problem, files: [path] });
    if (!r || r.ok === false || !r.id) return alert((r && r.why) || "Couldn't start the fix session.");
    changes().pick = null;
    ED.fix = { id: r.id, worktree: r.worktree, branch: r.branch, html: '<p class="ed-side-note"><span class="lfg-loader"></span> Starting in a worktree…</p>' };
    renderChanges();
    pollFix();
  }

  function wireLinePick(main, path) {
    const c = changes();
    let drag = null;
    main.addEventListener("mousedown", e => {
      const n = e.target.closest && e.target.closest(".ed-diff-n[data-pick]");
      if (!n) return;
      e.preventDefault();
      const ln = +n.dataset.ln, side = n.dataset.pick;
      if (e.shiftKey && c.pick && c.pick.path === path && c.pick.side === side) c.pick.to = ln;
      else c.pick = { path, side, from: ln, to: ln };
      drag = side;
      paintPick(main);
    });
    main.addEventListener("mouseover", e => {
      if (!drag || !(e.buttons & 1)) { drag = null; return; }
      const n = e.target.closest && e.target.closest(`.ed-diff-n[data-pick="${drag}"]`);
      if (n && c.pick) { c.pick.to = +n.dataset.ln; paintPick(main); }
    });
    document.addEventListener("mouseup", () => { drag = null; });
    paintPick(main);
  }

  function wireAsk(main, path) {
    const go = $(".ed-ask [data-ed-ask-go]", main);
    const input = $(".ed-ask [data-ed-ask-q]", main);
    if (!go) return;
    input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go.click(); } };
    go.onclick = async () => {
      const q = input.value.trim();
      if (!q) { input.focus(); return; }
      const c = changes();
      c.ask = { q, answer: '<p class="ed-side-note">Starting a read-only session…</p>', id: null };
      renderAskAnswer(main);
      const diff = currentDiff(path);
      const r = await save("editor_ask", { repo: repoId(), question: pickContext(main, path) + q, diff, files: [path] });
      if (!r || r.ok === false || !r.id) {
        c.ask.answer = `<p class="ed-side-note bad">${esc((r && r.why) || "Couldn't start the session.")}</p>`;
        renderAskAnswer(main);
        return;
      }
      c.ask.id = r.id;
      pollAsk(main, r.id);
    };
  }
  function renderAskAnswer(main) {
    const box = $("[data-ed-ask-a]", main);
    const a = changes().ask;
    if (box && a) box.innerHTML = a.answer || "";
  }
  function currentDiff(path) {
    const f = changes().files[path];
    if (!f) return "";
    const out = [];
    const ops = lineDiffOps(splitLines(f.head), splitLines(f.cur));
    let oldNo = 1, newNo = 1;
    out.push("--- a/" + path, "+++ b/" + path);
    for (const op of ops) {
      if (op.t === "same") { out.push(" " + (f.head.split("\n")[op.a] || "")); oldNo++; newNo++; }
      else if (op.t === "del") { out.push("-" + (f.head.split("\n")[op.a] || "")); oldNo++; }
      else { out.push("+" + (f.cur.split("\n")[op.b] || "")); newNo++; }
    }
    return out.join("\n");
  }
  async function pollAsk(main, id) {
    for (let i = 0; i < 240; i++) {
      await new Promise(r => setTimeout(r, 1200));
      const box = $("[data-ed-ask-a]", main);
      if (!box || !document.body.contains(box)) return;
      let d;
      try { d = await api("session", { id }); } catch (e) { continue; }
      if (!d || d.available === false) continue;
      const ai = (d.items || []).filter(x => x.k === "ai");
      const text = ai.length ? ai[ai.length - 1].text : "";
      const working = ["working", "starting", "needs-you"].includes(d.state);
      const a = changes().ask;
      if (a && a.id === id) {
        a.answer = (text ? `<div class="md">${md(text)}</div>` : "") +
          (working ? '<p class="ed-side-note"><span class="ed-spin"></span> Reading the diff…</p>' : "");
        renderAskAnswer(main);
      }
      if (!working) return;
    }
  }

  /* ---- Fix with LFG: a session in its own worktree, then apply or discard ---- */
  function fixBoxHtml() {
    const f = ED.fix;
    if (!f) {
      return `<div class="ed-fix"><div class="ed-ask-h"><b>Fix with LFG</b><span class="muted">Claude works in a fresh worktree; you apply the result</span></div>` +
        `<div class="ed-ask-row"><input type="text" data-ed-fix-q placeholder="Describe what to fix…" autocomplete="off" spellcheck="false">` +
        `<button class="ed-go" data-ed-fix-go>Fix</button></div><div class="ed-fix-b" data-ed-fix-b></div></div>`;
    }
    return `<div class="ed-fix"><div class="ed-ask-h"><b>Fix with LFG</b><span class="muted">${esc(f.branch || "")}</span></div>` +
      `<div class="ed-fix-b" data-ed-fix-b>${f.html || ""}</div></div>`;
  }
  function wireFix(main, path) {
    const go = $("[data-ed-fix-go]", main);
    if (go) {
      const input = $("[data-ed-fix-q]", main);
      input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go.click(); } };
      go.onclick = async () => {
        const problem = input.value.trim();
        if (!problem) { input.focus(); return; }
        go.disabled = true;
        const r = await save("editor_fix_start", { repo: repoId(), problem: pickContext(main, path) + problem, files: [path] });
        if (!r || r.ok === false || !r.id) {
          go.disabled = false;
          alert((r && r.why) || "Couldn't start the fix session.");
          return;
        }
        ED.fix = { id: r.id, worktree: r.worktree, branch: r.branch, html: '<p class="ed-side-note"><span class="ed-spin"></span> Starting in a worktree…</p>' };
        renderChanges();
        pollFix();
      };
      return;
    }
    const f = ED.fix;
    if (!f) return;
    const apply = $("[data-ed-fix-apply]", main);
    if (apply) apply.onclick = () => applyFix();
    const discard = $("[data-ed-fix-discard]", main);
    if (discard) discard.onclick = async () => {
      if (!confirm("Discard the fix? This throws away Claude's changes in the worktree.")) return;
      discard.disabled = true;
      const r = await save("editor_fix_discard", { repo: repoId(), worktree: f.worktree });
      if (!r || r.ok === false) { alert((r && r.why) || "Couldn't discard."); discard.disabled = false; return; }
      f.done = true;
      f.html = '<p class="ed-side-note">Fix discarded.</p>' + cleanupHtml();
      renderChanges();
    };
    const cleanup = $("[data-ed-fix-cleanup]", main);
    if (cleanup) cleanup.onclick = async () => {
      if (!confirm("Remove the fix's worktree and forget its session?")) return;
      cleanup.disabled = true;
      const r = await save("editor_fix_cleanup", { repo: repoId(), worktree: f.worktree, id: f.id });
      if (!r || r.ok === false) { alert((r && r.why) || "Couldn't remove the worktree."); cleanup.disabled = false; return; }
      ED.fix = null;
      renderChanges();
      refreshStatus();
    };
  }
  function cleanupHtml() {
    return '<div class="ed-fix-actions"><button class="ed-go" data-ed-fix-cleanup>Remove worktree and session</button></div>';
  }
  function fixDiffHtml(d) {
    const patch = d.patch || "";
    const files = Object.keys(d.files || {});
    return `<p class="ed-side-note">${files.length} file${files.length === 1 ? "" : "s"} changed in ${esc(d.branch || "the worktree")}.</p>` +
      `<pre class="ed-fix-diff">${esc(patch || "(no changes)")}</pre>` +
      `<div class="ed-fix-actions"><button class="ed-go primary" data-ed-fix-apply>Apply fix</button>` +
      `<button class="ed-go danger" data-ed-fix-discard>Discard</button></div>`;
  }
  async function pollFix() {
    const f = ED.fix;
    if (!f) return;
    for (let i = 0; i < 600; i++) {
      await new Promise(r => setTimeout(r, 1500));
      if (!ED.fix || ED.fix.id !== f.id) return;
      let d;
      try { d = await api("session", { id: f.id }); } catch (e) { continue; }
      if (!d || d.available === false) continue;
      const working = ["working", "starting", "needs-you"].includes(d.state);
      if (working) {
        f.html = '<p class="ed-side-note"><span class="ed-spin"></span> Claude is working in the worktree…</p>';
        const box = $("[data-ed-fix-b]", ED.root || document);
        if (box && ED.mode === "changes") box.innerHTML = f.html;
        continue;
      }
      let diff;
      try { diff = await save("editor_fix_diff", { repo: repoId(), worktree: f.worktree }); } catch (e) { diff = null; }
      if (!diff || diff.ok === false) {
        f.html = `<p class="ed-side-note bad">${esc((diff && diff.why) || "Couldn't read the fix.")}</p>`;
      } else {
        f.html = fixDiffHtml(diff) + (Object.keys(diff.files || {}).length ? "" : cleanupHtml());
      }
      if (ED.mode === "changes") {
        const box = $("[data-ed-fix-b]", ED.root || document);
        if (box) { box.innerHTML = f.html; wireFix($(".ed-fix", ED.root || document), changes().path); }
        else renderChanges();
      }
      return;
    }
  }
  async function applyFix() {
    const f = ED.fix;
    if (!f) return;
    const r = await save("editor_fix_apply", { repo: repoId(), worktree: f.worktree });
    if (!r || r.ok === false) { alert((r && r.why) || "Couldn't apply the fix."); return; }
    const applied = r.applied || [], refused = r.refused || [];
    f.done = true;
    f.html = `<p class="ed-side-note">Applied ${applied.length} file${applied.length === 1 ? "" : "s"}.</p>` +
      (refused.length ? `<div class="ed-fix-refused">${refused.map(x => `<div><b>${esc(x.path)}</b>: ${esc(x.why)}</div>`).join("")}</div>` : "") +
      cleanupHtml();
    await refreshStatus();
    renderChanges();
    for (const a of applied) {
      const t = R().tabs.find(t => t.path === a.path);
      if (t && !t.dirty) await reloadTab(a.path);
    }
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Meta" || e.key === "Control") ED.modKey = true;
    if ((location.hash.slice(1) || "").split("/")[0] !== "editor") return;
    if (!$(".ed-page", document.getElementById("view") || document)) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "s" && !e.altKey && !e.shiftKey) { e.preventDefault(); saveActive(); return; }
    const luxe = document.documentElement.classList.contains("luxe-embed");  // LFG Luxe has the one ⌘F search
    if (!luxe && mod && key === "f" && e.shiftKey && !e.altKey) { e.preventDefault(); openPalette({ scope: "project" }); return; }
    if (mod && e.shiftKey && key === "e" && !e.altKey) { e.preventDefault(); setPane("explorer", true); return; }
    if (!luxe && mod && key === "f" && !e.shiftKey && !e.altKey) { e.preventDefault(); openPalette({}); return; }
    if ((mod && e.altKey && key === "f") || (e.ctrlKey && !e.metaKey && key === "h")) {
      e.preventDefault(); openPalette({ replace: true }); return;
    }
    if (e.key === "Escape" && ED.find.open) { e.preventDefault(); closeFind(); }
    if (e.key === "Escape") { closeMenus(); tipOver = false; hideTipNow(); if (ED.problemsOpen) toggleProblems(false); }
  });
  document.addEventListener("keyup", e => {
    if (e.key === "Meta" || e.key === "Control") { ED.modKey = false; clearSymUnderline(); hideTip(); }
  });
  window.addEventListener("blur", () => { ED.modKey = false; clearSymUnderline(); });
  document.addEventListener("click", e => {
    if (!e.target.closest(".ed-tip")) hideTip();
    if (!e.target.closest(".ed-commands") && !e.target.closest("[data-ed-commands]")) $(".ed-commands", ED.root || document)?.remove();
  });

  window.wireEditor = wireEditor;
  // app.js calls back/forward for ⌘[ / ⌘] before falling back to app history
  window.lfgEditor = {
    open: openFile, save: saveActive, find: () => openPalette({}), search: () => openPalette({ scope: "project" }),
    active: navActive, back: navBack, forward: navForward,
    commands: openCommands, settings: openSettingsMenu, changes: () => setMode("changes"),
    // LFG Luxe reads what you're looking at: the open file, and the selected lines (to attach to the chat)
    current: () => {
      const t = activeTab(), ta = ED.ta;
      if (!t) return null;
      const out = { path: t.path };
      if (ta && ta.isConnected && ta.selectionStart !== ta.selectionEnd) {
        const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
        out.sel = { from: v.slice(0, a).split("\n").length, to: v.slice(0, b).split("\n").length, text: v.slice(a, b) };
      }
      if (ta && ta.isConnected) out.line = ta.value.slice(0, ta.selectionStart).split("\n").length;
      return out;
    },
    text: () => (ED.ta && ED.ta.isConnected ? ED.ta.value : ""),
  };
})();