/* LFG Luxe Edition.
   An editor built around the way code gets made now: you direct an agent, read what it changed, test it, review
   it and ship it. The code sits in the middle; the agent lives beside it and sees what you see; finishing (commit,
   pull request, Linear issue) is one click and one confirmation away. Everything goes through LFG's local engine. */
(function () {
  "use strict";

  /* ================================================================== basics */
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const mac = /Mac/.test(navigator.platform);
  const K = mac ? "⌘" : "Ctrl+";
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } },
  };
  const headers = extra => Object.assign({ "X-LFG": "1" },
    window.__LFG_DESKTOP_TOKEN__ ? { "X-LFG-Desktop": window.__LFG_DESKTOP_TOKEN__ } : {}, extra || {});
  async function api(view, params) {
    const q = new URLSearchParams(Object.assign({ repo: S.repo || "" }, params || {}));
    const r = await fetch(`/api/${view}?${q}`, { headers: headers() });
    const d = await r.json();
    if (d && d.why && r.status >= 400) throw new Error(d.why);
    return d;
  }
  async function act(what, body) {  // a POST; throws with the engine's reason when it says no
    const r = await fetch(`/api/save/${what}`, { method: "POST", headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(Object.assign({ repo: S.repo }, body || {})) });
    let d; try { d = await r.json(); } catch (e) { throw new Error("LFG didn't answer"); }
    if (!d || d.ok === false || (r.status >= 400 && d.why)) throw new Error((d && d.why) || "That didn't work");
    return d;
  }
  function toast(html, opts) {
    $$(".toast").forEach(t => t.remove());
    const t = document.createElement("div");
    t.className = "toast" + (opts && opts.err ? " err" : "");
    t.innerHTML = html;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), (opts && opts.ms) || 3800);
  }
  const fail = e => toast(esc(e && e.message ? e.message : e), { err: true, ms: 6000 });
  const ago = iso => {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (!isFinite(s)) return "";
    return s < 60 ? "now" : s < 3600 ? Math.round(s / 60) + "m" : s < 86400 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d";
  };
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const base = p => String(p || "").split("/").pop();
  const dirOf = p => { const i = String(p).lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i); };

  /* ================================================================== icons: one stroke family */
  const P = {
    spark: "M12 2.5c.5 4.6 2.9 7 9.5 9.5-6.6 2.5-9 4.9-9.5 9.5-.5-4.6-2.9-7-9.5-9.5 6.6-2.5 9-4.9 9.5-9.5Z",
    files: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5ZM14 3v5h5M9 13h6M9 17h4",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-3.5-3.5",
    branch: "M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 9c0 6-12 3-12 6",
    diff: "M12 3v6M9 6h6M9 17h6M5 21h14a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1Z",
    chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z",
    history: "M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2",
    issue: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 8v5M12 16h.01",
    pr: "M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM6 9v12M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 15V8a2 2 0 0 0-2-2h-5M13 3l-2 3 2 3",
    rocket: "M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M14 4c3-1 6-1 6-1s0 3-1 6l-6 6-5-5 6-6ZM9 10l-3 1-2 3 4 1M14 15l-1 3-3 2-1-4M15 9a1 1 0 1 0 0-.01",
    commit: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM3 12h5M16 12h5",
    check: "M5 12.5l4.5 4.5L19 7",
    x: "M6 6l12 12M18 6 6 18",
    plus: "M12 5v14M5 12h14",
    stop: "M7 7h10v10H7z",
    up: "M12 19V5M6 11l6-6 6 6",
    chev: "M9 6l6 6-6 6",
    down: "M6 9l6 6 6-6",
    play: "M7 5v14l11-7L7 5Z",
    test: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    terminal: "M4 5h16v14H4zM8 10l3 2-3 2M13 15h4",
    edit: "M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4",
    read: "M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5ZM8 7h6",
    globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z",
    bot: "M12 3v3M7 9h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2ZM9 14h.01M15 14h.01",
    list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
    copy: "M9 9h10v10H9zM5 15V5h10",
    bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z",
    lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
    swap: "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
    save: "M5 3h11l3 3v15H5zM8 3v5h7M8 21v-7h8v7",
    side: "M4 5h16v14H4zM9 5v14",
    wand: "M5 19 17 7M15 4V2M15 10V8M19 6h2M11 6h2M18 3l1-1M18 9l1 1",
    lite: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v6M12 7.5h.01",
    link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    flag: "M5 21V4M5 4h11l-2 4 2 4H5",
    review: "M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7ZM9.5 12l1.8 1.8L15 10",
    brain: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3z",
    usage: "M4 20V10M10 20V4M16 20v-6M2 20h20",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    git: "M6 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6 15.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM18 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6 8.5v7M18 8.5c0 4.5-6 4-11 7.5",
    pin: "M9 4h6l-1 5 3 3H7l3-3zM12 12v8",
    tag: "M3 12V4h8l9 9-8 8zM7.5 7.5h.01",
    fork: "M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 1 3 3v6M6 21v-6M18 3v3",
    compress: "M4 9h16M4 15h16M9 4l3 3 3-3M9 20l3-3 3 3",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
    grid: "M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01",
  };
  const I = (n, cls) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"${cls ? ` class="${cls}"` : ""} aria-hidden="true"><path d="${P[n] || P.info}"/></svg>`;
  let markN = 0;
  const MARK = (cls) => {  // the gold four-point star: LFG Luxe's mark, and the agent's
    const id = "lxg" + (++markN);
    return `<svg viewBox="0 0 24 24" class="${cls || ""}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--m-hi)"/><stop offset=".55" stop-color="var(--m)"/><stop offset="1" stop-color="var(--m-lo)"/></linearGradient></defs><path d="${P.spark}" fill="url(#${id})"/></svg>`;
  };

  /* ================================================================== state */
  const qs = new URLSearchParams(location.search);
  const NAV_MAX = 60;
  // A repo tab (desktop) is pinned to its repo by ?repo=; it never writes the shared "last repo" the main window uses.
  const PINNED = !!(qs.get("repo") || (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo);
  const START_REPO = qs.get("repo") || (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo || store.get("lfg.luxe.repo", "") ||
    (() => { try { return localStorage.getItem("lfg.repo") || ""; } catch (e) { return ""; } })();
  const loadNav = rid => { const n = store.get("lfg.luxe.nav." + rid, null); return n && Array.isArray(n.items) && n.items.length ? { items: n.items.slice(-NAV_MAX), at: Math.min(n.at || 0, n.items.length - 1) } : { items: [], at: -1 }; };
  const S = {
    repo: START_REPO,
    repos: [], openTabs: [], welcome: false,
    files: [],            // every file in the repo (editor_tree)
    gst: {},              // git status: {path: M|A|U|D}
    ship: null,           // luxe_ship: branch, base, changes, ahead, PR
    open: new Set(store.get("lfg.luxe.open", [])),  // open folders in Explorer
    tabs: [], active: -1,
    panel: store.get("lfg.luxe.panel", "agent"),
    side: store.get("lfg.luxe.side", true),
    sideW: store.get("lfg.luxe.sideW", 400),
    sessions: [], modes: {}, models: [],
    sid: "", sess: null, sending: null,
    ctxFile: true,        // tell the agent which file you're looking at
    sel: null,            // {path, from, to, text} the selection, when the agent should see it
    search: { q: "", res: null },
    work: null, workPage: 0,
    sessionsPage: 0,
    commands: null,
    limits: null,
    nav: loadNav(START_REPO),  // back/forward stay within this repo
    navRestoring: false,
  };
  const PAGE_SIZE = 40;  // every long list renders a page at a time; the browser keeps the rest out of the DOM
  const persist = () => {
    store.set("lfg.luxe.panel", S.panel); store.set("lfg.luxe.side", S.side);
    store.set("lfg.luxe.open", [...S.open].slice(0, 300)); if (!PINNED) store.set("lfg.luxe.repo", S.repo);
    store.set("lfg.luxe.pages." + S.repo, S.tabs.filter(t => t.kind === "page").map(t => t.path).slice(0, 6));
    store.set("lfg.luxe.sid." + S.repo, S.sid || "");
  };
  const repoName = () => ((S.repos.find(r => r.id === S.repo) || {}).name) || "Pick a project";
  const live = st => ["working", "needs-you", "starting", "idle"].includes(st);
  const busy = () => S.sess && ["working", "starting"].includes(S.sess.state);

  /* ================================================================== languages + highlighting */
  const EXT = { js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "ts", tsx: "ts", py: "py", rs: "rs", go: "go", json: "json",
    css: "css", scss: "css", less: "css", html: "html", htm: "html", xml: "html", svg: "html", vue: "html", svelte: "html",
    md: "md", markdown: "md", sh: "sh", bash: "sh", zsh: "sh", yaml: "yaml", yml: "yaml", toml: "toml", rb: "rb",
    java: "java", kt: "java", swift: "swift", c: "c", h: "c", cpp: "c", cc: "c", hpp: "c", cs: "java", php: "php", sql: "sql", lua: "lua" };
  const LANG_NAME = { js: "JavaScript", ts: "TypeScript", py: "Python", rs: "Rust", go: "Go", json: "JSON", css: "CSS", html: "HTML",
    md: "Markdown", sh: "Shell", yaml: "YAML", toml: "TOML", rb: "Ruby", java: "Java/Kotlin", swift: "Swift", c: "C/C++", php: "PHP",
    sql: "SQL", lua: "Lua", text: "Plain text" };
  const GLYPH = { js: ["JS", "js"], ts: ["TS", "ts"], py: ["PY", "py"], rs: ["RS", "rs"], go: ["GO", "go"], json: ["{}", "json"], css: ["#", "css"],
    html: ["<>", "html"], md: ["M↓", "md"], sh: ["$", "sh"], yaml: ["Y", "yaml"], toml: ["T", "toml"] };
  const langOf = p => {
    const b = base(p);
    if (/^(Dockerfile|Makefile|Jenkinsfile)$/i.test(b)) return "sh";
    const m = /\.([A-Za-z0-9]+)$/.exec(b);
    return (m && EXT[m[1].toLowerCase()]) || "text";
  };
  /* File icons in the VS Code manner: a small tinted tile per type, real shapes for folders, git, images, locks */
  const FI = {
    js: ["#e8d44d", "JS"], mjs: ["#e8d44d", "JS"], cjs: ["#e8d44d", "JS"], jsx: ["#61dafb", "⚛"], ts: ["#4a8fe0", "TS"], tsx: ["#61dafb", "⚛"],
    py: ["#5a9fd4", "Py"], pyi: ["#5a9fd4", "Py"], ipynb: ["#f37626", "Nb"], rs: ["#dea584", "Rs"], go: ["#29beb0", "Go"],
    json: ["#cbcb41", "{}"], jsonc: ["#cbcb41", "{}"], css: ["#8f7ad6", "#"], scss: ["#cd6799", "#"], less: ["#5b7fb5", "#"],
    html: ["#e4703c", "<>"], htm: ["#e4703c", "<>"], xml: ["#e37933", "<>"], vue: ["#41b883", "V"], svelte: ["#ff5a1f", "S"],
    md: ["#6ea3c9", "M↓"], mdx: ["#6ea3c9", "M↓"], txt: ["#9a9893", "≡"], rst: ["#9a9893", "≡"],
    sh: ["#89c35c", "$"], bash: ["#89c35c", "$"], zsh: ["#89c35c", "$"], fish: ["#89c35c", "$"], ps1: ["#5391fe", "$"],
    yaml: ["#d36a6a", "Y"], yml: ["#d36a6a", "Y"], toml: ["#c98b5a", "T"], ini: ["#9a9893", "⚙"], cfg: ["#9a9893", "⚙"], conf: ["#9a9893", "⚙"],
    env: ["#e5c07b", "⚙"], rb: ["#d6524a", "Rb"], java: ["#e98a2c", "J"], kt: ["#a97bff", "K"], swift: ["#f05138", "Sw"],
    c: ["#659ad2", "C"], h: ["#a074c4", "H"], cpp: ["#f34b7d", "C+"], cc: ["#f34b7d", "C+"], hpp: ["#a074c4", "H"], cs: ["#9b72cf", "C#"],
    php: ["#8b8fd1", "P"], sql: ["#e38c00", "DB"], lua: ["#5c84d6", "L"], dart: ["#2fb6f0", "D"], ex: ["#a682c7", "Ex"], exs: ["#a682c7", "Ex"],
    lock: ["#8d8b86", "lock"], svg: ["#ffb13b", "img"], png: ["#a074c4", "img"], jpg: ["#a074c4", "img"], jpeg: ["#a074c4", "img"],
    gif: ["#a074c4", "img"], webp: ["#a074c4", "img"], ico: ["#a074c4", "img"], icns: ["#a074c4", "img"], pdf: ["#e5534b", "PDF"],
    zip: ["#c0a060", "zip"], gz: ["#c0a060", "zip"], tar: ["#c0a060", "zip"], dmg: ["#c0a060", "zip"], wasm: ["#654ff0", "W"],
    csv: ["#89c35c", "≡"], log: ["#8d8b86", "≡"], graphql: ["#e535ab", "GQ"], proto: ["#9a9893", "Pb"], tf: ["#7b62d8", "TF"],
  };
  const DOTENV = "." + "env";
  const FN = { dockerfile: ["#2496ed", "D"], makefile: ["#8d9aa8", "M"], license: ["#d4b26a", "lic"], "license.md": ["#d4b26a", "lic"],
    ".gitignore": ["#f05033", "git"], ".gitattributes": ["#f05033", "git"], ".gitmodules": ["#f05033", "git"], [DOTENV]: ["#e5c07b", "⚙"],
    "package.json": ["#89c35c", "npm"], "package-lock.json": ["#8d8b86", "lock"], "cargo.toml": ["#dea584", "Rs"], "cargo.lock": ["#8d8b86", "lock"],
    "readme.md": ["#6ea3c9", "i"], "changelog.md": ["#89c35c", "≡"], "claude.md": ["#d8b46a", "✦"], "agents.md": ["#d8b46a", "✦"] };
  const ICON_SHAPE = {
    lock: c => `<rect x="3.5" y="7" width="9" height="7" rx="1.5" fill="${c}" fill-opacity=".85"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="${c}" stroke-width="1.4"/>`,
    img: c => `<rect x="2" y="3" width="12" height="10" rx="1.6" fill="none" stroke="${c}" stroke-width="1.3"/><circle cx="6" cy="6.6" r="1.2" fill="${c}"/><path d="M3 12l3.4-3.4 2.2 2.2 1.6-1.6L13 12z" fill="${c}"/>`,
    git: c => `<path d="M8 1.6l6.4 6.4L8 14.4 1.6 8z" fill="${c}"/><circle cx="8" cy="5.4" r="1" fill="#141417"/><circle cx="8" cy="10.4" r="1" fill="#141417"/><path d="M8 5.4v5M8 6.8l2.3 2" stroke="#141417" stroke-width="1"/>`,
    i: c => `<circle cx="8" cy="8" r="6.4" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M8 7.2v4.2" stroke="${c}" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="4.9" r="1" fill="${c}"/>`,
    lic: c => `<path d="M3 2.5h7.5L13 5v8.5H3z" fill="none" stroke="${c}" stroke-width="1.2"/><circle cx="8" cy="8" r="2" fill="${c}"/><path d="M6.8 9.6L6 13l2-1 2 1-.8-3.4" fill="${c}"/>`,
    npm: c => `<rect x="1.5" y="4.5" width="13" height="7" rx="1" fill="${c}" fill-opacity=".9"/><path d="M3.5 10V6.5h3V10M5 6.5V10M8 10V6.5h3V9M9.5 6.5V9" stroke="#141417" stroke-width=".9" fill="none"/>`,
    zip: c => `<path d="M3.5 1.8h6L12.5 5v9.2h-9z" fill="none" stroke="${c}" stroke-width="1.2"/><path d="M7 3h1.4M7 5h1.4M7 7h1.4M7 9h1.4" stroke="${c}" stroke-width="1.2"/>`,
  };
  function fileIcon(p) {
    const b = base(p).toLowerCase(), ext = (/\.([a-z0-9]+)$/.exec(b) || [])[1] || "";
    const f = FN[b] || (b.startsWith("dockerfile") ? FN.dockerfile : null) || (b.startsWith(DOTENV) ? FN[DOTENV] : null) || FI[ext] || ["#8d8b86", ""];
    const [c, t] = f;
    if (ICON_SHAPE[t]) return `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true">${ICON_SHAPE[t](c)}</svg>`;
    if (!t) return `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1.8h6L12.5 5v9.2h-9z" fill="none" stroke="${c}" stroke-width="1.2"/><path d="M9.5 1.8V5h3" fill="none" stroke="${c}" stroke-width="1.2"/></svg>`;
    const fs = t.length > 2 ? 5.6 : t.length > 1 ? 6.6 : 8.6;
    return `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" rx="2.5" fill="${c}" fill-opacity=".13" stroke="${c}" stroke-opacity=".38"/><text x="8" y="${t.length > 1 ? 10.6 : 11.3}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${c}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" letter-spacing="-.2">${esc(t)}</text></svg>`;
  }
  const FOLDER = { src: "#6aa0d8", lib: "#6aa0d8", app: "#6aa0d8", tests: "#6fcf97", test: "#6fcf97", __tests__: "#6fcf97", spec: "#6fcf97",
    docs: "#6ea3c9", doc: "#6ea3c9", ".github": "#a9a7a1", ".claude": "#d8b46a", scripts: "#89c35c", bin: "#89c35c", assets: "#a074c4",
    ui_assets: "#a074c4", public: "#a074c4", images: "#a074c4", static: "#a074c4", config: "#c9b27c", node_modules: "#5b5a56",
    dist: "#5b5a56", build: "#5b5a56", target: "#5b5a56", plugin: "#c98b5a", desktop: "#4a8fe0", "src-tauri": "#e0a95a", components: "#61dafb" };
  function folderIcon(name, open) {
    const c = FOLDER[name.toLowerCase()] || "#8a8f99";
    return open
      ? `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4a1 1 0 0 1 1-1h3.6l1.4 1.5h5.9a1 1 0 0 1 1 1V7H4.2a1 1 0 0 0-.95.68L1.5 12.8z" fill="${c}" fill-opacity=".55"/><path d="M3.3 7.6A1 1 0 0 1 4.25 7H15l-1.9 5.8a1 1 0 0 1-.95.7H1.6z" fill="${c}"/></svg>`
      : `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4a1 1 0 0 1 1-1h3.6l1.4 1.5h5.9a1 1 0 0 1 1 1V12.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="${c}" fill-opacity=".9"/><path d="M1.5 6h13" stroke="#000" stroke-opacity=".18"/></svg>`;
  }
  const glyph = p => fileIcon(p);
  const KW = {
    js: "async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield",
    py: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case",
    rs: "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while",
    go: "break case chan const continue defer else fallthrough for func go goto if import interface map package range return select struct switch type var",
    sh: "if then else elif fi for while do done case esac function in return exit export local readonly echo set unset source alias",
    rb: "alias and begin break case class def defined do else elsif end ensure for if in module next nil not or redo rescue retry return self super then undef unless until when while yield",
    java: "abstract break case catch class const continue default do else enum extends final finally for fun if implements import instanceof interface new override package private protected public return static super switch this throw throws try val var void when while",
    swift: "actor async await break case catch class continue default defer do else enum extension fallthrough for func guard if import in init inout let protocol return self static struct subscript super switch throw throws try var where while",
    c: "auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while class namespace template typename public private protected virtual new delete",
    php: "abstract and array as break case catch class const continue declare default do echo else elseif extends final for foreach function global if implements include interface namespace new or private protected public require return static switch throw trait try use var while",
    sql: "select from where and or not insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset as distinct union",
    lua: "and break do else elseif end for function goto if in local not or repeat return then until while",
    css: "", json: "", yaml: "", toml: "", md: "", html: "", text: "",
  };
  KW.ts = KW.js + " interface type enum implements declare namespace readonly private public protected abstract keyof as is satisfies";
  const CONST = "true false null undefined None True False nil NULL";
  const RE = {};
  function tokenRe(lang) {
    if (RE[lang] !== undefined) return RE[lang];
    const alt = [];
    const add = (n, s) => alt.push(`(?<${n}>${s})`);
    const hash = ["py", "sh", "yaml", "toml", "rb"].includes(lang), slash = ["js", "ts", "rs", "go", "css", "java", "swift", "c", "php"].includes(lang);
    if (lang === "md") {
      add("kw", "^#{1,6} .*$"); add("str", "`[^`]*`"); add("fn", "\\*\\*[^*]+\\*\\*"); add("at", "\\[[^\\]]*\\]\\([^)]*\\)");
    } else if (lang === "text") {
      RE[lang] = null; return null;
    } else {
      if (slash) add("com", "/\\*[^]*?(?:\\*/|$)|//.*$");
      if (hash) add("com2", "#.*$");
      if (lang === "sql" || lang === "lua") add("com3", "--.*$");
      if (lang === "html") { add("com4", "<!--[^]*?(?:-->|$)"); add("tag", "</?[A-Za-z][\\w:-]*|/?>"); add("at", "\\b[a-zA-Z_:][\\w:.-]*(?==)"); }
      add("str", '"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?' + (["js", "ts", "sh", "go"].includes(lang) ? "|`(?:\\\\.|[^`\\\\])*`?" : ""));
      if (lang === "css") { add("at", "[.#][A-Za-z_-][\\w-]*|@[\\w-]+"); add("fn", "\\b[a-z-]+(?=\\s*:)"); }
      if (lang === "json") add("at", '"(?:\\\\.|[^"\\\\])*"(?=\\s*:)');
      if (lang === "yaml" || lang === "toml") add("at", "^\\s*[\\w.-]+(?=\\s*[:=])");
      add("num", "\\b(?:0[xX][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b");
      if (KW[lang]) add("kw", "\\b(?:" + KW[lang].split(/\s+/).join("|") + ")\\b");
      add("con", "\\b(?:" + CONST.split(" ").join("|") + ")\\b");
      if (lang === "py") add("at", "@[\\w.]+");
      add("ty", "\\b[A-Z][A-Za-z0-9_]*\\b");
      add("fn", "\\b[a-zA-Z_$][\\w$]*(?=\\s*\\()");
    }
    try { RE[lang] = new RegExp(alt.join("|"), "gm"); } catch (e) { RE[lang] = null; }
    return RE[lang];
  }
  const CLS = { com: "t-com", com2: "t-com", com3: "t-com", com4: "t-com", str: "t-str", num: "t-num", kw: "t-kw", con: "t-num", ty: "t-ty", fn: "t-fn", tag: "t-tag", at: "t-at" };
  function highlight(text, lang) {
    const re = tokenRe(lang);
    if (!re || text.length > 600000) return esc(text);
    re.lastIndex = 0;
    let out = "", last = 0, m;
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      let kind = "";
      for (const k in m.groups) if (m.groups[k] !== undefined) { kind = k; break; }
      out += esc(text.slice(last, m.index)) + `<span class="${CLS[kind] || ""}">${esc(m[0])}</span>`;
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  /* ================================================================== line diff (for the Changes view and gutter marks) */
  function diffLines(a, b) {
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const A = a.slice(s, ea), B = b.slice(s, eb), out = [];
    for (let i = 0; i < s; i++) out.push(["=", i, i]);
    if (A.length * B.length > 6e6) {
      A.forEach((_, i) => out.push(["-", s + i, -1]));
      B.forEach((_, j) => out.push(["+", -1, s + j]));
    } else {
      const n = A.length, m = B.length, W = m + 1, L = new Uint32Array((n + 1) * W);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
        L[i * W + j] = A[i] === B[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
      let i = 0, j = 0;
      while (i < n || j < m) {
        if (i < n && j < m && A[i] === B[j]) { out.push(["=", s + i, s + j]); i++; j++; }
        else if (j < m && (i === n || L[i * W + j + 1] >= L[(i + 1) * W + j])) { out.push(["+", -1, s + j]); j++; }
        else { out.push(["-", s + i, -1]); i++; }
      }
    }
    for (let k = 0; k < a.length - ea; k++) out.push(["=", ea + k, eb + k]);
    return out;
  }
  function hunks(ops, ctx) {
    ctx = ctx == null ? 3 : ctx;
    const keep = new Uint8Array(ops.length);
    ops.forEach((o, i) => { if (o[0] !== "=") for (let k = Math.max(0, i - ctx); k <= Math.min(ops.length - 1, i + ctx); k++) keep[k] = 1; });
    const out = [];
    let cur = null;
    ops.forEach((o, i) => {
      if (!keep[i]) { cur = null; return; }
      if (!cur) { cur = []; out.push(cur); }
      cur.push(o);
    });
    return out;
  }

  /* ================================================================== markdown (the agent's replies).
     Lite's renderer (app.js): escape first, then blocks, then inline, so user/AI text can never inject HTML. */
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
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => {
      const c = codes[+i];  // already escaped with the rest of the text
      return /^[\w./-]+\.[A-Za-z0-9]{1,6}(?::\d+)?$/.test(c) && fileKnown(c.split(":")[0])
        ? `<a class="file" data-open="${c}">${c}</a>` : `<code>${c}</code>`;
    });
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
        out += lang === "mermaid" ? `<div class="md-diagram" data-mermaid="${esc(src)}"><pre><code>${esc(src)}</code></pre></div>`
          : `<pre><code>${highlight(src, EXT[lang] || "text")}</code></pre>`;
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
  let fileSet = null;
  const fileKnown = p => { if (!fileSet) fileSet = new Set(S.files); return fileSet.has(p); };

  /* ================================================================== top bar, rail, status */
  function drawTop() {
    const working = S.sessions.filter(s => s.state === "working").length + (S.sess && S.sess.state === "working" && !S.sessions.some(s => s.id === S.sid && s.state === "working") ? 1 : 0);
    const need = S.sessions.filter(s => s.state === "needs-you").length;
    const lim = S.limits && S.limits.known ? S.limits.windows && S.limits.windows.five_hour : null;
    const ring = l => { const r = 7, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, l / 100));
      return `<svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="${r}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="2"/><circle cx="9" cy="9" r="${r}" fill="none" stroke="var(--m)" stroke-width="2" stroke-linecap="round" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 9 9)"/></svg>`; };
    $("#top").innerHTML = `
      <div class="lx-brand">${MARK()}<span>LFG</span><small>Luxe</small></div>
      <div class="lx-crumb">
        ${S.welcome ? `<button id="t-repo" title="Open a project">${esc("Pick a project")}${I("down")}</button>` : `<button id="t-repo" title="Switch project">${esc(repoName())}${I("down")}</button><span class="sep">/</span>
        <button id="t-branch" title="Branch">${I("branch")}${esc((S.ship && S.ship.branch) || "…")}</button>`}
      </div>
      <span class="grow"></span>
      <button class="lx-cmd" id="t-cmd">${I("search")}<span>Search files, ask, or run a command</span><kbd>${K}K</kbd></button>
      ${need ? `<button class="lx-pill" id="t-need"><span class="dot need"></span>${need} need${need === 1 ? "s" : ""} you</button>` : ""}
      <button class="lx-pill" id="t-work" title="Sessions"><span class="dot${working ? " on" : ""}"></span>${working ? `${working} working` : "Agents idle"}</button>
      ${lim ? `<div class="lx-limit" title="Session limit: ${lim.left}% left${lim.resets_at ? " · resets " + new Date(lim.resets_at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}">${ring(lim.left)}${Math.round(lim.left)}%</div>` : ""}
      <div class="lx-swatches" role="radiogroup" aria-label="Finish">${["gold", "silver", "copper", "graphite", "green", "blue"].map(a => `<button class="lx-sw${document.documentElement.dataset.accent === a ? " on" : ""}" data-a="${a}" title="${a[0].toUpperCase() + a.slice(1)}" role="radio" aria-checked="${document.documentElement.dataset.accent === a}"></button>`).join("")}</div>
      ${window.__LFG_DESKTOP__ ? `<button class="lx-pill lx-lite" id="t-lite" title="Switch to LFG Lite">Lite</button>` : ""}
      <button class="btn gold" id="t-ship">${I("rocket")}<span class="mt">Ship</span>${I("down")}</button>`;
    $("#t-repo").onclick = e => repoMenu(e.currentTarget);
    if ($("#t-branch")) $("#t-branch").onclick = () => setPanel("changes");
    $("#t-cmd").onclick = () => palette();
    $("#t-work").onclick = () => setPanel("sessions");
    if ($("#t-lite")) $("#t-lite").onclick = () => { if (window.__LFG_EDITION__) window.__LFG_EDITION__.set("lite"); else { localStorage.setItem("lfg.edition", "lite"); location.href = "/?lite"; } };
    if ($("#t-need")) $("#t-need").onclick = () => { const s = S.sessions.find(x => x.state === "needs-you"); if (s) openSession(s.id); };
    $$(".lx-sw").forEach(b => b.onclick = () => setFinish(b.dataset.a));
    $("#t-ship").onclick = e => shipMenu(e.currentTarget);
  }
  const RAIL = [
    ["agent", "spark", "Agent", "1"], ["explorer", "files", "Explorer", "2"], ["changes", "git", "Changes", "3"],
    ["search", "search", "Search", "⇧F"], ["sessions", "history", "Sessions", ""], ["work", "flag", "Issues", ""],
  ].concat(store.get("lfg.luxe.flows", false) ? [["flows", "flow", "Flows", ""]] : []);  // the flow builder: in progress, off by default
  // LFG Lite's pages, opened in the main area
  const RAIL_PAGES = [["review", "review", "Reviews"], ["brainpage", "brain", "Brain"], ["usage", "usage", "Usage"], ["lite", "grid", "All of LFG"]];
  function drawRail() {
    const nChg = S.ship ? S.ship.counts.changed : Object.keys(S.gst).length;
    const need = S.sessions.filter(s => s.state === "needs-you").length;
    $("#rail").innerHTML = RAIL.map(([id, ic, tip, key]) => {
      const badge = id === "changes" && nChg ? `<span class="badge">${nChg > 99 ? "99+" : nChg}</span>` : id === "sessions" && need ? `<span class="badge need">${need}</span>` : "";
      return `<button class="r${S.panel === id && S.side ? " on" : ""}" data-p="${id}" data-tip="${tip}${key ? ` · ${K}${key}` : ""}" aria-label="${tip}">${id === "agent" ? MARK() : I(ic)}${badge}</button>`;
    }).join("") + `<span class="rule"></span>` + RAIL_PAGES.map(([id, ic, tip]) => {
      const t = S.tabs[S.active], on = t && t.kind === "page" && t.path === id;
      return `<button class="r${on ? " on" : ""}" data-pg="${id}" data-tip="${tip}" aria-label="${tip}">${I(ic)}</button>`;
    }).join("") + `<span class="sp"></span>
      <button class="r" data-x="term" data-tip="Terminal · ${K}\`" aria-label="Terminal">${I("terminal")}</button>
      <button class="r" data-x="lite" data-tip="Switch to LFG Lite" aria-label="Switch to LFG Lite">${I("lite")}</button>`;
    $$("#rail [data-p]").forEach(b => b.onclick = () => { if (S.panel === b.dataset.p && S.side) { S.side = false; layout(); } else setPanel(b.dataset.p); });
    $$("#rail [data-pg]").forEach(b => b.onclick = () => openPage(b.dataset.pg));
    $("#rail [data-x=term]").onclick = () => toggleTerminal();
    $("#rail [data-x=lite]").onclick = () => switchToLite();
  }
  function drawStatus() {
    const t = S.tabs[S.active];
    const sh = S.ship;
    const ed = t && t.kind === "page" && t.path === "editor" && S.edCur ? S.edCur : null;
    const pos = ed ? { line: ed.line || 1, col: 1 } : null;
    $("#status").innerHTML = `
      <button class="it" id="s-branch">${I("branch")}${esc(sh ? sh.branch : "")}${sh && sh.ahead ? ` <span class="gold">↑${sh.ahead}</span>` : ""}</button>
      ${sh ? `<button class="it" id="s-chg">${sh.counts.changed ? `<span style="color:var(--amber)">●</span> ${plural(sh.counts.changed, "change")} <span style="color:var(--green)">+${sh.adds}</span> <span style="color:var(--red)">−${sh.dels}</span>` : `${I("check")} Clean`}</button>` : ""}
      ${sh && sh.pr ? `<a class="it" href="${esc(sh.pr.url)}" target="_blank" rel="noopener">${I("pr")}#${sh.pr.number} ${esc(String(sh.pr.state || "").toLowerCase())}</a>` : ""}
      <span class="grow"></span>
      ${S.sess ? `<button class="it" id="s-sess"><span class="st ${esc(S.sess.state)}">${esc(stateWord(S.sess.state))}</span></button>` : ""}
      ${pos ? `<span class="it">Ln ${pos.line}, Col ${pos.col}</span><span class="it">${LANG_NAME[langOf(ed.path)] || "Plain text"}</span>` : ""}
      <span class="it gold">LFG Luxe</span>`;
    $("#s-branch").onclick = () => setPanel("changes");
    if ($("#s-chg")) $("#s-chg").onclick = () => setPanel("changes");
    if ($("#s-sess")) $("#s-sess").onclick = () => setPanel("agent");
  }
  const stateWord = st => ({ working: "Working", "needs-you": "Needs you", idle: "Ready", starting: "Starting", saved: "Saved", ended: "Ended" })[st] || st || "";

  function layout() {
    const lx = $("#lx");
    lx.classList.toggle("no-side", !S.side);
    S.sideW = clampSide(S.sideW);
    lx.style.setProperty("--side-w", S.sideW + "px");
    persist();
    drawRail();
  }
  function setPanel(p) {
    if (p !== "flows" && window.LuxeFlow) window.LuxeFlow.close();
    S.panel = p; S.side = true; layout(); drawPanel();
    if (!S.navRestoring && p !== "agent" && p !== "explorer") navRecord({ stack: "global", kind: "panel", panel: p });
    else if (!S.navRestoring) navRecord({ stack: "global", kind: "home" }); }
  function drawNavPanel(p) { if (p === "agent" || p === "explorer") { S.panel = p; S.side = true; layout(); drawPanel(); } else setPanel(p); }

  /* ================================================================== side panel */
  function drawPanel() {
    const el = $("#panel");
    const p = S.panel;
    if (p === "agent" || p === "explorer") {
      el.innerHTML = `<div class="lx-seg" data-on="${p === "explorer" ? 1 : 0}"><span class="thumb"></span>
        <button data-seg="agent" class="${p === "agent" ? "on" : ""}">${MARK()}Agent</button><button data-seg="explorer" class="${p === "explorer" ? "on" : ""}">${I("files")}Explorer</button></div><div class="lx-panel" id="pbody"></div>`;
      $$("[data-seg]", el).forEach(b => b.onclick = () => setPanel(b.dataset.seg));
      if (p === "agent") drawAgent(); else drawExplorer();
      return;
    }
    el.innerHTML = `<div class="lx-panel" id="pbody"></div>`;
    if (p === "flows") {
      if (window.LuxeFlow) window.LuxeFlow.open(null, $("#pbody"));
      return;
    }
    ({ changes: drawChanges, search: drawSearch, sessions: drawSessions, work: drawWork })[p]();
  }

  /* ------------------------------------------------------------------ Explorer */
  function treeOf(files) {
    const root = { d: {}, f: [] };
    for (const p of files) {
      const parts = p.split("/");
      let n = root;
      for (let i = 0; i < parts.length - 1; i++) n = n.d[parts[i]] || (n.d[parts[i]] = { d: {}, f: [] });
      n.f.push(p);
    }
    return root;
  }
  function drawExplorer() {
    const b = $("#pbody");
    if (!b) return;
    b.innerHTML = `<div class="lx-ph"><h2>${esc(repoName())}</h2><button class="icon-btn" id="ex-col" title="Collapse folders">${I("list")}</button><button class="icon-btn" id="ex-ref" title="Refresh">${I("history")}</button></div>
      <div style="padding:0 12px 8px"><input class="lx-field" id="ex-q" placeholder="Filter files…" value="${esc(S.exq || "")}"></div>
      <div class="lx-scroll"><div class="tree" id="tree"></div></div>`;
    $("#ex-q").oninput = e => { S.exq = e.target.value; drawTree(); };
    $("#ex-col").onclick = () => { S.open.clear(); persist(); drawTree(); };
    $("#ex-ref").onclick = async () => { await loadTree(); drawTree(); };
    $("#tree").onclick = e => {
      const n = e.target.closest(".tn");
      if (!n) return;
      if (n.dataset.dir !== undefined) { const d = n.dataset.dir; S.open.has(d) ? S.open.delete(d) : S.open.add(d); persist(); drawTree(); }
      else openFile(n.dataset.f);
    };
    $("#tree").ondblclick = e => { const n = e.target.closest(".tn[data-f]"); if (n) openFile(n.dataset.f); };
    drawTree();
  }
  function drawTree() {
    const el = $("#tree");
    if (!el) return;
    const q = (S.exq || "").toLowerCase().trim();
    const cur = curPath();
    if (!S.files.length) { el.innerHTML = `<div class="lx-empty"><b>No files yet</b>Pick a project from the top bar.</div>`; return; }
    if (q) {
      const hits = S.files.filter(p => p.toLowerCase().includes(q)).slice(0, 300);
      el.innerHTML = hits.map(p => `<div class="tn${p === cur ? " on" : ""}" data-f="${esc(p)}">${glyph(p)}<span class="nm">${esc(base(p))} <span style="color:var(--faint);font-size:11.5px">${esc(dirOf(p))}</span></span>${S.gst[p] ? `<span class="gst ${S.gst[p]}">${S.gst[p]}</span>` : ""}</div>`).join("") || `<div class="lx-empty">Nothing matches.</div>`;
      return;
    }
    const dirty = new Set();
    Object.keys(S.gst).forEach(p => { let d = dirOf(p); while (d) { dirty.add(d); d = dirOf(d); } });
    const out = [];
    const walk = (n, path, depth) => {
      Object.keys(n.d).sort((a, b) => a.localeCompare(b)).forEach(name => {
        const full = path ? path + "/" + name : name;
        const open = S.open.has(full);
        out.push(`<div class="tn dir${open ? " open" : ""}${dirty.has(full) ? " dirty" : ""}" data-dir="${esc(full)}" style="--d:${depth}"><span class="tw">${I("chev")}</span>${folderIcon(name, open)}<span class="nm">${esc(name)}</span></div>`);
        if (open) walk(n.d[name], full, depth + 1);
      });
      n.f.slice().sort((a, b) => base(a).localeCompare(base(b))).forEach(p => out.push(`<div class="tn${p === cur ? " on" : ""}" data-f="${esc(p)}" style="--d:${depth}"><span class="tw"></span>${glyph(p)}<span class="nm">${esc(base(p))}</span>${S.gst[p] ? `<span class="gst ${S.gst[p]}">${S.gst[p]}</span>` : ""}</div>`));
    };
    walk(treeOf(S.files), "", 0);
    el.innerHTML = out.join("");
  }
  function reveal(path) {
    let d = dirOf(path);
    while (d) { S.open.add(d); d = dirOf(d); }
    persist();
    drawTree();
  }

  /* ------------------------------------------------------------------ pagination */
  const pageCount = total => Math.max(1, Math.ceil(total / PAGE_SIZE));
  function pager(kind, page, total) {
    const pages = pageCount(total);
    if (pages <= 1) return "";
    const at = Math.min(page, pages - 1);
    return `<div class="lx-pager" data-pager="${kind}"><button class="btn sm ghost" data-pg="prev" ${at <= 0 ? "disabled" : ""}>← Prev</button>
      <span class="lx-pager-n">${at + 1} / ${pages}</span><button class="btn sm ghost" data-pg="next" ${at >= pages - 1 ? "disabled" : ""}>Next →</button>
      <span class="grow"></span><span class="lx-pager-total">${plural(total, "item")}</span></div>`;
  }
  function wirePager(el, kind, page, total, draw) {
    const p = el && el.querySelector(`[data-pager="${kind}"]`);
    if (!p) return;
    p.onclick = e => {
      const b = e.target.closest("[data-pg]");
      if (!b || b.disabled) return;
      const pages = pageCount(total);
      const next = b.dataset.pg === "next" ? Math.min(pages - 1, page + 1) : Math.max(0, page - 1);
      if (next === page) return;
      draw(next);
    };
  }

  /* ------------------------------------------------------------------ Changes */
  function drawChanges() {
    const b = $("#pbody"), sh = S.ship;
    if (!b) return;  // the panel was rebuilt by another action; the next paint will draw this one
    if (!sh) {
      b.innerHTML = S.shipError
        ? `<div class="lx-empty"><b>Couldn't read this branch</b>${esc(S.shipError)}<div style="margin-top:10px"><button class="btn sm" id="ch-retry">Try again</button></div></div>`
        : `<div class="lx-empty"><span class="shimmer">Reading the branch…</span></div>`;
      if ($("#ch-retry")) $("#ch-retry").onclick = () => refreshShip(true);
      return;
    }
    const files = sh.files || [];
    const pages = pageCount(files.length);
    S.changesPage = Math.min(S.changesPage || 0, pages - 1);
    const at = S.changesPage * PAGE_SIZE;
    const shown = files.slice(at, at + PAGE_SIZE);
    b.innerHTML = `<div class="lx-ph"><h2>Changes · ${esc(sh.branch)}</h2><button class="icon-btn" id="ch-ref" title="Refresh">${I("history")}</button></div>
      <div class="chg-sum">
        <div class="big"><b>${files.length ? plural(files.length, "file") : "All clean"}</b>${files.length ? `<span class="a">+${sh.adds}</span><span class="d">−${sh.dels}</span>` : ""}<span style="flex:1"></span>${sh.ahead ? `<span class="tag gold">↑ ${plural(sh.ahead, "commit")} ahead of ${esc(sh.base)}</span>` : ""}</div>
        <div class="acts">
          <button class="btn sm ai" id="ch-ask" ${files.length ? "" : "disabled"}>${MARK()}Chat about changes</button>
          <button class="btn sm ai" id="ch-review" ${files.length || sh.ahead ? "" : "disabled"}>${MARK()}AI review</button>
          <button class="btn sm" id="ch-commit" ${files.length ? "" : "disabled"}>${I("commit")}Commit…</button>
          ${sh.pr ? `<a class="btn sm" href="${esc(sh.pr.url)}" target="_blank" rel="noopener">${I("pr")}View PR #${sh.pr.number}</a>` : `<button class="btn sm primary" id="ch-pr" ${files.length || sh.ahead ? "" : "disabled"}>${I("pr")}Create PR…</button>`}
        </div>
      </div>
      <div class="lx-scroll" id="ch-list">${shown.map(f => `<div class="row" data-f="${esc(f.path)}"><span class="gst ${f.status}">${f.status}</span>${glyph(f.path)}<span class="nm">${esc(base(f.path))}<span class="dir">${esc(dirOf(f.path))}</span></span><span class="acts"><button class="icon-btn" data-ask="${esc(f.path)}" title="Ask about this change">${MARK()}</button><button class="icon-btn" data-edit="${esc(f.path)}" title="Open the file">${I("edit")}</button></span></div>`).join("") || `<div class="lx-empty"><b>Nothing to review</b>Changes you or the agent make show up here.</div>`}</div>
      ${pager("changes", S.changesPage, files.length)}`;
    markChg();
    wirePager($("#pbody"), "changes", S.changesPage, files.length, p => { S.changesPage = p; drawChanges(); });
    $("#ch-ref").onclick = () => refreshShip(true);
    $("#ch-ask").onclick = () => { setPanel("agent"); composerSet("About the uncommitted changes on this branch: "); };
    $("#ch-review").onclick = () => aiReview();
    $("#ch-commit").onclick = () => commitSheet();
    if ($("#ch-pr")) $("#ch-pr").onclick = () => prSheet();
    $("#ch-list").onclick = e => {
      const a = e.target.closest("[data-ask]"), ed = e.target.closest("[data-edit]"), r = e.target.closest(".row");
      if (a) { e.stopPropagation(); setPanel("agent"); composerSet(`About my change to \`${a.dataset.ask}\`: `); return; }
      if (ed) { e.stopPropagation(); openFile(ed.dataset.edit); return; }
      if (r) openDiff(r.dataset.f);
    };
  }

  /* ------------------------------------------------------------------ Search */
  function drawSearch() {
    const b = $("#pbody");
    if (!b) return;
    b.innerHTML = `<div class="lx-ph"><h2>Search ${esc(repoName())}</h2></div>
      <div style="padding:0 12px 8px"><input class="lx-field" id="sr-q" placeholder="Text in any file…" value="${esc(S.search.q)}" autocomplete="off"></div>
      <div class="lx-scroll" id="sr-res"></div>`;
    const q = $("#sr-q");
    let t = null;
    q.oninput = () => { clearTimeout(t); t = setTimeout(() => runSearch(q.value), 220); };
    q.focus();
    drawSearchResults();
    $("#sr-res").onclick = e => { const h = e.target.closest("[data-hit]"); if (h) openFile(h.dataset.hit, { line: +h.dataset.line }); };
  }
  async function runSearch(q) {
    S.search.q = q;
    if (q.trim().length < 2) { S.search.res = null; return drawSearchResults(); }
    const mine = q;
    try { const r = await api("editor_search", { q }); if (S.search.q === mine) { S.search.res = r; drawSearchResults(); } } catch (e) { fail(e); }
  }
  function drawSearchResults() {
    const el = $("#sr-res");
    if (!el) return;
    const r = S.search.res;
    if (!r) { el.innerHTML = `<div class="lx-empty">Type two letters or more.</div>`; return; }
    const by = {};
    (r.matches || []).forEach(m => (by[m.path] = by[m.path] || []).push(m));
    const q = S.search.q.toLowerCase();
    const mark = t => { const i = t.toLowerCase().indexOf(q); return i < 0 ? esc(t) : esc(t.slice(0, i)) + `<mark>${esc(t.slice(i, i + q.length))}</mark>` + esc(t.slice(i + q.length)); };
    el.innerHTML = Object.keys(by).map(p => `<div class="hit-f">${glyph(p)}<b>${esc(base(p))}</b><span style="color:var(--faint)">${esc(dirOf(p))}</span></div>` + by[p].map(m => `<div class="hit" data-hit="${esc(p)}" data-line="${m.line}"><span class="ln">${m.line}</span>${mark(m.text.trim().slice(0, 200))}</div>`).join("")).join("")
      + (r.truncated ? `<div class="lx-empty">More matches than shown; keep typing to narrow.</div>` : "")
      || `<div class="lx-empty">No matches.</div>`;
  }

  /* ------------------------------------------------------------------ Sessions */
  function drawSessions() {
    const b = $("#pbody");
    if (!b) return;  // the side panel isn't drawn yet (boot) or is folded away
    const all = [...S.sessions].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    S.sessionsPage = Math.min(S.sessionsPage || 0, pageCount(all.length) - 1);
    const shown = all.slice(S.sessionsPage * PAGE_SIZE, S.sessionsPage * PAGE_SIZE + PAGE_SIZE);
    b.innerHTML = `<div class="lx-ph"><h2>Sessions</h2><button class="btn sm" id="ss-new">${I("plus")}New</button></div>
      <div class="lx-scroll">${shown.map((s, i) => `${i && !s.pinned && shown[i - 1].pinned ? `<div class="ss-sep" role="separator"><span>Other sessions</span></div>` : !i && s.pinned ? `<div class="ss-sep top"><span>Pinned</span></div>` : ""}<div class="card${s.id === S.sid ? " on" : ""}${s.pinned ? " pinned" : ""}" data-s="${esc(s.id)}">
        <div class="t"><span class="st ${esc(s.state)}"></span><span class="grow">${esc(s.title || "Untitled")}</span>${sessMeta(s)}<button class="icon-btn sm" data-sm="${esc(s.id)}" title="Session actions">${I("more")}</button></div>
        <div class="m"><span>${esc(stateWord(s.state))}</span><span>${esc(s.branch || "")}</span>${s.files ? `<span>${plural(s.files, "file")}</span>` : ""}${s.cost ? `<span>$${s.cost.toFixed(2)}</span>` : ""}<span>${ago(s.updated)}</span></div></div>`).join("") || `<div class="lx-empty"><b>No sessions yet</b>Ask the agent anything to start one.</div>`}</div>
      ${pager("sessions", S.sessionsPage, all.length)}`;
    $("#ss-new").onclick = () => newSession();
    wirePager(b, "sessions", S.sessionsPage, all.length, p => { S.sessionsPage = p; drawSessions(); });
    $$("[data-s]", b).forEach(c => c.onclick = e => { const m = e.target.closest("[data-sm]"); if (m) { e.stopPropagation(); return sessionMenu(m, m.dataset.sm); } openSession(c.dataset.s); });
  }

  /* ------------------------------------------------------------------ Issues & PRs */
  const TD_SAY = { todo: "To do", in_progress: "In progress", done: "Done", cancelled: "Cancelled" };
  async function drawWork(force) {
    const b = $("#pbody");
    if (!b) return;
    if (!$("#wk")) {
      b.innerHTML = `<div class="lx-ph"><h2>Issues</h2><button class="icon-btn" id="wk-ref" title="Refresh">${I("history")}</button><button class="btn sm" id="wk-new">${I("plus")}New</button></div>
        <div class="wk-tabs" id="wk-f"></div><div class="lx-scroll" id="wk"><div class="lx-empty">Loading…</div></div>
        <div class="wk-foot"><button class="btn sm ghost" id="wk-all">${I("flag")}Open the full Todos board</button></div>`;
      $("#wk-new").onclick = () => issueSheet();
      $("#wk-ref").onclick = () => { S.work = null; drawWork(true); };
      $("#wk-all").onclick = () => openPage("todos");
    }
    if (!S.work || force || S.work.repo !== S.repo) {
      const [td, prs] = await Promise.all([api("todos", { limit: 500 }).catch(() => ({})), api("prs").catch(() => ({}))]);
      // Todos are kept for every project; this panel is the repo's, so it shows this repo's (and ones with no repo)
      const mine = (td.todos || []).filter(t => !t.repo || t.repo === S.repo);
      S.work = { todos: mine, counts: { done: mine.filter(t => t.status === "done").length }, linear: td.linear || {}, prs: (prs.prs || []), loaded: true, repo: S.repo };
    }
    const el = $("#wk");
    if (!el) return;
    const W = S.work, f = S.workF || "open";
    $("#wk-f").innerHTML = [["open", "Open", W.todos.filter(t => t.status === "todo" || t.status === "in_progress").length], ["done", "Done", W.counts.done || 0], ["prs", "Pull requests", W.prs.length]]
      .map(([k, l, n]) => `<button class="${f === k ? "on" : ""}" data-wf="${k}">${l}<span>${n}</span></button>`).join("");
    $$("[data-wf]", $("#wk-f")).forEach(x => x.onclick = () => { S.workF = x.dataset.wf; S.workPage = 0; drawWork(); });
    if (f === "prs") {
      S.workPage = Math.min(S.workPage || 0, pageCount(W.prs.length) - 1);
      const shown = W.prs.slice(S.workPage * PAGE_SIZE, S.workPage * PAGE_SIZE + PAGE_SIZE);
      el.innerHTML = shown.map(p => `<div class="card" data-pr="${p.number}"><div class="t"><span class="tag">#${p.number}</span><span>${esc(p.title)}</span></div>
        <div class="m"><span>${esc(p.author || p.login || "")}</span><span>${esc(p.branch || p.head || "")}</span></div>
        <div class="acts"><button class="btn sm" data-rv="${p.number}">${I("review")}Review</button>${p.url ? `<a class="btn sm ghost" href="${esc(p.url)}" target="_blank" rel="noopener">GitHub ↗</a>` : ""}</div></div>`).join("")
        + (W.prs.length ? pager("work", S.workPage, W.prs.length) : `<div class="lx-empty"><b>No open pull requests</b>Ship a change and it shows up here.</div>`);
      wirePager(el, "work", S.workPage, W.prs.length, p => { S.workPage = p; drawWork(); });
    } else {
      const list = W.todos.filter(t => (f === "done" ? t.status === "done" : t.status === "todo" || t.status === "in_progress"));
      S.workPage = Math.min(S.workPage || 0, pageCount(list.length) - 1);
      const shown = list.slice(S.workPage * PAGE_SIZE, S.workPage * PAGE_SIZE + PAGE_SIZE);
      el.innerHTML = shown.map(t => {
        const lin = t.linear && t.linear.key;
        return `<div class="card td" data-td="${esc(t.id)}">
          <div class="t"><span class="st ${t.status === "in_progress" ? "working" : t.status === "done" ? "idle" : "saved"}"></span>${lin ? `<span class="tag">${esc(t.linear.key)}</span>` : ""}<span>${esc(t.text)}</span></div>
          ${t.notes ? `<div class="n">${esc(t.notes.slice(0, 600))}</div>` : ""}
          <div class="m"><span>${esc(TD_SAY[t.status] || t.status)}</span>${lin ? `<span>Linear</span>` : `<span>LFG todo</span>`}<span>${ago(t.status_at || t.created)}</span></div>
          <div class="acts">${t.status !== "done" ? `<button class="btn sm ai" data-start="${esc(t.id)}">${MARK()}Start with agent</button>` : ""}
            <button class="btn sm ghost" data-st="${esc(t.id)}">${t.status === "done" ? "Reopen" : t.status === "todo" ? "In progress" : "Done"}</button>
            ${lin && t.linear.url ? `<a class="btn sm ghost" href="${esc(t.linear.url)}" target="_blank" rel="noopener">Linear ↗</a>` : !lin && t.status !== "done" ? `<button class="btn sm ghost" data-lin="${esc(t.id)}">To Linear</button>` : ""}</div></div>`;
      }).join("") + (list.length ? pager("work", S.workPage, list.length) : `<div class="lx-empty"><b>${f === "done" ? "Nothing done yet" : "No open issues"}</b>${f === "done" ? "" : "Add one with New, or select code and choose Issue."}</div>`);
      wirePager(el, "work", S.workPage, list.length, p => { S.workPage = p; drawWork(); });
    }
    el.onclick = async e => {
      const st = e.target.closest("[data-start]"), mv = e.target.closest("[data-st]"), ln = e.target.closest("[data-lin]"), rv = e.target.closest("[data-rv]");
      if (rv) return openPage("review", "review/" + rv.dataset.rv);
      if (st) {
        const t = W.todos.find(x => x.id === st.dataset.start);
        setPanel("agent");
        composerSet(`Work on${t.linear && t.linear.key ? " " + t.linear.key + ":" : ":"} ${t.text}${t.notes ? "\n\n" + t.notes.slice(0, 2000) : ""}\n\nPlan it first, then build it test-first.`, true);
        if (t.status === "todo") act("todo_update", { id: t.id, status: "in_progress" }).then(() => { S.work = null; }).catch(() => {});
        return;
      }
      if (mv) {
        const t = W.todos.find(x => x.id === mv.dataset.st);
        const next = t.status === "done" ? "todo" : t.status === "todo" ? "in_progress" : "done";
        try { await act("todo_update", { id: t.id, status: next }); toast(`${esc(t.text.slice(0, 40))} → ${TD_SAY[next]}`); } catch (err) { return fail(err); }
        return drawWork(true);
      }
      if (ln) { const t = W.todos.find(x => x.id === ln.dataset.lin); return issueSheet({ title: t.text, desc: t.notes || "", todo: t.id }); }
      const card = e.target.closest("[data-td]");
      if (card && !e.target.closest("button, a")) return openTodo(card.dataset.td);
    };
  }

  /* ================================================================== the Agent */
  // Everything about a todo or Linear ticket (notes, status, priority, assignee, labels, comments): Lite's sheet
  async function openTodo(id) {
    const w = await openPage("todos");
    if (!w) return;
    const ok = await waitFor(() => w.document.querySelector(`.tdr[data-td="${CSS.escape(id)}"]`) && typeof w.tdOpen === "function", 6000);
    if (ok) w.tdOpen(id);
  }
  function drawAgent() {
    const b = $("#pbody");
    if (!b) return;
    const s = S.sess;
    b.innerHTML = `${s ? `<div class="ag-head"><div class="ag-title"><b title="${esc(s.title || "")}">${esc(s.title || "New session")}</b><span><span class="st ${esc(s.state)}">${esc(stateWord(s.state))}</span>${s.branch ? `· ${esc(s.branch)}` : ""}${s.cost ? ` · $${(+s.cost).toFixed(2)}` : ""}</span></div>
        <button class="icon-btn" id="ag-hist" title="Sessions">${I("history")}</button><button class="icon-btn" id="ag-new" title="New session">${I("plus")}</button><button class="icon-btn" id="ag-more" title="Session actions">${I("more")}</button></div>
      ${sessMeta(S.sessions.find(x => x.id === S.sid)).length ? `<div class="ag-tags">${sessMeta(S.sessions.find(x => x.id === S.sid))}</div>` : ""}` : ""}
      <div class="ag-conv" id="conv"></div>
      <div class="ac" id="ac" hidden></div>
      <div class="composer metal" id="comp">
        <div class="ctx" id="ctx"></div>
        <textarea id="ta" rows="2" placeholder="${s ? "Reply, or ask for the next change…" : "What should we build, fix or check?"}"></textarea>
        <div class="bar">
          <select class="sel" id="mode" title="What the agent may do">${Object.entries(S.modes).map(([k, v]) => `<option value="${k}"${(s ? s.mode : store.get("lfg.luxe.mode", "default")) === k ? " selected" : ""}>${esc(v)}</option>`).join("")}</select>
          <select class="sel" id="model" title="Model${s ? ": switches from the next turn" : ""}">${modelOptions((s && s.model) || store.get("lfg.luxe.model", ""))}</select>
          <span class="grow"></span>
          <button class="send${busy() ? " stop" : ""}" id="send" title="${busy() ? "Stop" : "Send (↵)"}">${busy() ? I("stop") : I("up")}</button>
        </div>
      </div>`;
    if ($("#ag-new")) $("#ag-new").onclick = () => newSession();
    if ($("#ag-hist")) $("#ag-hist").onclick = () => setPanel("sessions");
    if ($("#ag-more")) $("#ag-more").onclick = e => sessionMenu(e.currentTarget, S.sid);
    const ta = $("#ta");
    ta.value = S.draft || "";
    ta.oninput = () => { S.draft = ta.value; grow(ta); autocomplete(); };
    ta.onkeydown = e => {
      if (acKey(e)) return;
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    };
    $("#send").onclick = () => (busy() ? stop() : send());
    $("#mode").onchange = async e => {
      store.set("lfg.luxe.mode", e.target.value);
      if (S.sess && live(S.sess.state)) { try { await act("sess_mode", { id: S.sid, mode: e.target.value }); } catch (err) { fail(err); } }
    };
    $("#model").onchange = async e => {
      const m = e.target.value;
      store.set("lfg.luxe.model", m);
      if (!S.sid) return;
      try { const r = await act("sess_model", { id: S.sid, model: m }); if (S.sess) S.sess.model = m; toast(`${MARK()} ${r.live ? "Switched to" : "Continues with"} ${esc(m)}`); } catch (err) { fail(err); }
    };
    grow(ta);
    drawCtx();
    drawConv();
    drawModelNote();
  }
  /* ---- models: the ones Claude Code offers (your account's, every version, the always-latest aliases) */
  S.modelList = [];
  S.modelDefault = "";
  const modelLabel = v => { const m = S.modelList.find(x => x.value === v); return m ? m.label : v; };
  function modelOptions(cur) {
    const list = S.modelList.length ? S.modelList : ["opus", "sonnet", "haiku"].map(v => ({ value: v, label: v, family: "Latest of each" }));
    const fam = {};
    list.forEach(m => (fam[m.family || "Other"] = fam[m.family || "Other"] || []).push(m));
    const known = list.some(m => m.value === cur);
    return `<option value=""${!cur ? " selected" : ""}>Claude Code's default${S.modelDefault ? " (" + esc(modelLabel(S.modelDefault)) + ")" : ""}</option>` +
      (cur && !known ? `<option value="${esc(cur)}" selected>${esc(cur)} · not listed any more</option>` : "") +
      Object.entries(fam).map(([f, ms]) => `<optgroup label="${esc(f)}">${ms.map(m => `<option value="${esc(m.value)}"${m.value === cur ? " selected" : ""}${m.access === "no" ? " disabled" : ""}>${esc(m.label)}${m.used ? " ·" : ""}</option>`).join("")}</optgroup>`).join("");
  }
  // Tell the person when the session's model isn't offered any more, so they know the next turn changes model
  function drawModelNote() {
    const bar = $("#comp");
    if (!bar) return;
    let n = $(".mdl-note", bar);
    const cur = S.sess && S.sess.model;
    const gone = cur && S.modelList.length && !S.modelList.some(m => m.value === cur || m.value.split("[")[0] === cur);
    if (!gone) { if (n) n.remove(); return; }
    if (!n) { n = document.createElement("div"); n.className = "mdl-note"; bar.prepend(n); }
    n.innerHTML = `${I("info")}<span>This session ran on <b>${esc(cur)}</b>, which Claude Code no longer lists. Pick a model below; the session is read again and continues on it from your next message.</span>`;
  }
  async function loadModels(say) {
    let d;
    try { d = await api("models"); } catch (e) { return; }
    const list = (d.models || []).filter(m => m && m.value);
    const sig = list.map(m => m.value).join(",") + "|" + (d.settings_model || "");
    const was = store.get("lfg.luxe.models.sig", "");
    const before = (was.split("|")[0] || "").split(",").filter(Boolean), dflt = was.split("|")[1] || "";
    S.modelList = list;
    S.modelDefault = d.settings_model || "";
    store.set("lfg.luxe.models.sig", sig);
    if (say !== false && was && was !== sig) {
      const now = list.map(m => m.value), added = now.filter(v => !before.includes(v)), gone = before.filter(v => !now.includes(v));
      const bits = [];
      if (added.length) bits.push(`new: ${added.slice(0, 3).map(v => esc(modelLabel(v))).join(", ")}${added.length > 3 ? ` and ${added.length - 3} more` : ""}`);
      if (gone.length) bits.push(`no longer offered: ${gone.slice(0, 3).map(esc).join(", ")}`);
      if (dflt !== S.modelDefault) bits.push(`default is now ${esc(S.modelDefault ? modelLabel(S.modelDefault) : "Claude Code's own")}`);
      if (bits.length) toast(`${MARK()} Claude Code's models changed (${bits.join("; ")}). The model list is updated; open sessions keep their model until you pick another.`, { ms: 9000 });
    }
    const sel = $("#model");
    if (sel && document.activeElement !== sel) sel.innerHTML = modelOptions((S.sess && S.sess.model) || store.get("lfg.luxe.model", ""));
    drawModelNote();
  }
  window.addEventListener("focus", () => loadModels());
  setInterval(() => { if (!document.hidden) loadModels(); }, 5 * 60 * 1000);
  const grow = ta => { ta.style.height = "auto"; ta.style.height = Math.min(220, Math.max(40, ta.scrollHeight)) + "px"; };
  function composerSet(text, sendNow) {
    S.draft = text;
    const ta = $("#ta");
    if (!ta) return;
    ta.value = text; grow(ta); ta.focus(); ta.setSelectionRange(text.length, text.length);
    if (sendNow) send();
  }
  function drawCtx() {
    const el = $("#ctx");
    if (!el) return;
    const cur = curPath();
    const chips = [];
    if (S.sel && S.sel.text) {
      const first = S.sel.text.split("\n").find(l => l.trim()) || "";
      chips.push(`<span class="att" title="${esc(S.sel.text.slice(0, 600))}">${glyph(S.sel.path)}<span class="att-t"><b>${esc(base(S.sel.path))}<span>:${S.sel.from}${S.sel.to !== S.sel.from ? "–" + S.sel.to : ""}</span></b><code>${esc(first.trim().slice(0, 80))}</code></span><span class="att-n">${plural(S.sel.to - S.sel.from + 1, "line")}</span><button class="x" id="cx-sel" title="Remove this attachment" aria-label="Remove attachment">${I("x")}</button></span>`);
    } else if (cur) chips.push(`<button class="chip${S.ctxFile ? "" : " off"}" id="cx-file" title="${S.ctxFile ? "The agent sees which file you're in; click to leave it out" : "Click to tell the agent which file you're in"}">${glyph(cur)}${esc(base(cur))}</button>`);
    el.innerHTML = chips.join("");
    el.hidden = !chips.length;
    if ($("#cx-file")) $("#cx-file").onclick = () => { S.ctxFile = !S.ctxFile; drawCtx(); };
    if ($("#cx-sel")) $("#cx-sel").onclick = () => { S.selGone = selKey(S.sel); S.sel = null; hideSelTool(); drawCtx(); };
  }
  const CTX_MARK = "\n\n— Context from LFG Luxe —\n";
  function withContext(text) {
    const cur = curPath(), parts = [];
    if (S.sel && S.sel.text) parts.push(`Selected in \`${S.sel.path}\` lines ${S.sel.from}-${S.sel.to}:\n\`\`\`${langOf(S.sel.path)}\n${S.sel.text.slice(0, 12000)}\n\`\`\``);
    else if (cur && S.ctxFile) parts.push(`I'm looking at \`${cur}\`${S.edCur && S.edCur.path === cur && S.edCur.line ? ` (line ${S.edCur.line})` : ""}.`);
    return parts.length ? text + CTX_MARK + parts.join("\n") : text;
  }
  async function send(textArg) {
    const ta = $("#ta");
    const text = (textArg != null ? textArg : (ta ? ta.value : "")).trim();
    if (!text || S.sending) return;
    const full = withContext(text);
    S.sending = { text: full, at: Date.now() };
    S.draft = ""; if (ta && textArg == null) { ta.value = ""; grow(ta); }
    S.selGone = selKey(S.sel); S.sel = null;
    drawConv(); drawCtx();
    try {
      if (!S.sid) {
        const r = await act("sess_start", { text: full, mode: ($("#mode") || {}).value || "default", model: ($("#model") || {}).value || "" });
        S.sid = r.id; persist();
      } else {
        if (!S.sess || !live(S.sess.state)) await act("sess_resume", { id: S.sid });
        await act("sess_say", { id: S.sid, text: full });
      }
      await loadSession(true);
      loadSessions();
    } catch (e) {
      S.sending = null; S.draft = text;
      if (ta) { ta.value = text; grow(ta); }
      drawConv(); fail(e);
    }
  }
  async function stop() {
    if (!S.sid) return;
    try { await act("sess_interrupt", { id: S.sid }); toast("Stopping…"); setTimeout(() => loadSession(true), 600); } catch (e) { fail(e); }
  }
  function newSession() {
    S.sid = ""; S.sess = null; S.sending = null; persist();
    goHome();
    drawStatus();
  }
  // The home view: "Direct the work", with the Explorer beside it. Its box starts the next session.
  function goHome() {
    S.active = -1;
    if (S.welcome) return drawWelcome();
    if (S.panel === "agent") S.panel = "explorer";
    S.side = true;
    layout(); drawPanel(); drawMain();
    setTimeout(() => { const t = $("#h-ta"); if (t) t.focus(); }, 30);
  }
  function drawWelcome() {
    S.side = false;
    layout();
    $("#main").classList.remove("on-page");
    const repos = S.repos || [];
    const row = r => `<button class="wl-repo" data-repo="${esc(r.id)}"><span class="wl-repo-ic">${glyph("")}</span>
      <span class="grow"><b>${esc(r.name || r.id)}</b><span class="dir">${esc(r.root || "")}</span></span>
      <span class="wl-open">Open in a new tab${I("chev")}</span></button>`;
    $("#mview").innerHTML = `<div class="wl"><div class="wl-in">
      <div class="wl-hero">${MARK("mark")}<h1>Welcome to LFG Luxe</h1>
        <p>Pick a project to start working in. Each project opens in its own tab, with its own session, files and terminal.</p></div>
      <div class="wl-list">${repos.length ? repos.map(row).join("") : `<div class="lx-empty"><b>No projects yet</b>Turn LFG on in a repo with <code>lfg enable</code>.</div>`}</div>
      ${repos.length ? `<div class="wl-foot"><span class="muted">You can close this tab once a project is open.</span></div>` : ""}
    </div></div>`;
    $$("#mview [data-repo]").forEach(b => b.onclick = () => openRepoTab(b.dataset.repo));
  }
  const sessMeta = s => !s ? "" : (s.pinned ? `<span class="pin" title="Pinned">${I("pin")}</span>` : "") + (s.labels || []).map(l => `<span class="lbl">${esc(l)}</span>`).join("");
  function sessionMenu(anchor, id) {
    const s = S.sessions.find(x => x.id === id) || (S.sess && S.sid === id ? S.sess : { id });
    const on = live(s.state);
    const refresh = async () => { await loadSessions(); if (S.sid === id) await loadSession(true); drawPanel(); };
    const meta = async patch => { try { await act("session_meta", Object.assign({ id }, patch)); } catch (e) { return fail(e); } refresh(); };
    menu(anchor, [
      [I("edit"), "Rename…", "", async () => {
        const t = prompt("Rename the session:", s.title || ""); if (!t || !t.trim()) return;
        try { await act("sess_rename", { id, title: t.trim() }); } catch (e) { return fail(e); } refresh();
      }],
      [I("pin"), s.pinned ? "Unpin" : "Pin", "", () => meta({ pinned: !s.pinned })],
      [I("tag"), "Add a tag…", "", () => {
        const t = prompt("Tag this session (for example: bug, review, spike):", ""); if (!t || !t.trim()) return;
        meta({ labels: [...new Set([...(s.labels || []), t.trim().slice(0, 30)])] });
      }],
      ...(s.labels || []).map(l => [I("x"), `Remove tag “${l}”`, "", () => meta({ labels: (s.labels || []).filter(x => x !== l) })]),
      "-",
      [I("fork"), "Fork…", "a new session from here", async () => {
        const t = prompt("Fork this session. What should the new one do?", ""); if (!t || !t.trim()) return;
        try { const r = await act("sess_fork", { id, at: "", text: t.trim(), attachments: [] }); toast(`${I("fork")} Forked`); await loadSessions(); if (r.id) openSession(r.id); } catch (e) { fail(e); }
      }],
      [I("compress"), "Compact", "summarise to free context", async () => {
        try { await act("sess_compact", { id }); toast("Compacting the conversation…"); setTimeout(refresh, 800); } catch (e) { fail(e); }
      }],
      ...(on ? [[I("stop"), "End session", "you can continue it later", async () => {
        if (!confirm("End this session? Claude Code stops; you can continue it later.")) return;
        try { await act("sess_end", { id }); toast("Session ended"); refresh(); } catch (e) { fail(e); }
      }]] : []),
      ...(!on ? [[I("trash"), "Delete…", "", async () => {
        if (!confirm(`Delete the session “${s.title || "this session"}”?\n\nClaude Code won't list or resume it any more. The transcript moves to ~/.lfg/trash/sessions.`)) return;
        try { await act("sess_delete", { ids: [id] }); } catch (e) { return fail(e); }
        if (S.sid === id) newSession(); else refresh();
      }]] : []),
    ]);
  }
  async function openSession(id) {
    if (id) navRecord({ stack: "global", kind: "session", id });
    S.sid = id; S.sess = null; persist();
    setPanel("agent");
    if (!S.tabs[S.active]) drawMain();
    $("#conv").innerHTML = `<div class="lx-empty"><span class="shimmer">Loading the conversation…</span></div>`;
    await loadSession(true);
  }
  async function loadSession(force) {
    if (!S.sid) return;
    const id = S.sid;
    let d;
    try { d = await api("session", { id }); } catch (e) { return; }
    if (S.sid !== id || !d || d.available === false) return;
    const sig = (d.items || []).length + "|" + d.state + "|" + (d.pending || []).length + "|" + JSON.stringify((d.items || []).slice(-1));
    const changed = force || sig !== S.sessSig;
    S.sessSig = sig;
    const prevState = S.sess && S.sess.state;
    S.sess = d;
    if (S.sending) {  // the transcript has it once Claude Code takes it in
      const mine = (d.items || []).filter(i => i.k === "me");
      if (mine.some(i => (i.text || "").trim() === S.sending.text.trim()) || Date.now() - S.sending.at > 60000) S.sending = null;
    }
    if (changed) {
      if (S.panel === "agent" && $("#conv")) {
        const btn = $("#send");
        if (btn) { btn.classList.toggle("stop", busy()); btn.innerHTML = busy() ? I("stop") : I("up"); btn.title = busy() ? "Stop" : "Send (↵)"; }
        if (prevState !== d.state || force) drawAgent(); else drawConv();
      }
      drawStatus(); drawTop();
    }
    afterLoad(prevState, d);
  }
  function afterLoad(prev, d) {
    if (prev === "working" && d.state !== "working") { refreshShip(true); refreshOpenTabs(); }
  }

  /* the conversation */
  const TOOL_VERB = {
    Read: ["read", "Read"], Edit: ["edit", "Edited"], MultiEdit: ["edit", "Edited"], Write: ["edit", "Wrote"], NotebookEdit: ["edit", "Edited"],
    Bash: ["terminal", "Ran"], Grep: ["search", "Searched"], Glob: ["search", "Found files"], WebFetch: ["globe", "Fetched"], WebSearch: ["globe", "Searched the web"],
    Task: ["bot", "Delegated"], Agent: ["bot", "Delegated"], Skill: ["spark", "Used skill"], TodoWrite: ["list", "Updated to-dos"],
  };
  const short = p => { const s = String(p || ""); const root = S.ship && S.ship.root; return root && s.startsWith(root + "/") ? s.slice(root.length + 1) : s.replace(/^.*?\/(?=[^/]+\/[^/]+$)/, ""); };
  function stepOf(it) {
    const n = it.name || "", inp = it.input || {};
    const [ic, verb] = TOOL_VERB[n] || (n.startsWith("mcp__") ? ["link", "Used " + n.split("__").pop().replace(/_tool$/, "").replace(/_/g, " ")] : ["wand", "Used " + n]);
    let what = "";
    if (inp.file_path || inp.notebook_path) what = short(inp.file_path || inp.notebook_path);
    else if (n === "Bash") what = inp.description || inp.command || "";
    else if (n === "Grep" || n === "Glob") what = inp.pattern || "";
    else if (n === "WebFetch") what = inp.url || ""; else if (n === "WebSearch") what = inp.query || "";
    else if (n === "Task" || n === "Agent") what = inp.description || ""; else if (n === "Skill") what = inp.skill || inp.command || "";
    const file = (inp.file_path && /^(Read|Edit|MultiEdit|Write)$/.test(n)) ? short(inp.file_path) : "";
    return { ic, verb, what, file, adds: it.adds, dels: it.dels, err: it.error, running: !("result" in it) };
  }
  function groupSummary(steps, running) {
    if (running) return `<span class="shimmer">Working · ${esc(steps[steps.length - 1].verb)} ${esc(base(steps[steps.length - 1].what).slice(0, 40))}</span>`;
    const c = {};
    steps.forEach(s => { const k = s.verb === "Wrote" ? "Edited" : s.verb; c[k] = (c[k] || 0) + 1; });
    const words = { Read: n => `read ${plural(n, "file")}`, Edited: n => `edited ${plural(n, "file")}`, Ran: n => `ran ${plural(n, "command")}`,
      Searched: n => `searched ${n}×`, Delegated: n => `${plural(n, "subagent")}` };
    let parts = Object.entries(c).map(([k, n]) => (words[k] ? words[k](n) : `${k.toLowerCase()}${n > 1 ? " ×" + n : ""}`));
    if (parts.length > 3) parts = parts.slice(0, 3).concat(`${parts.length - 3} more`);
    const s = parts.join(", ");
    return esc(s.charAt(0).toUpperCase() + s.slice(1));
  }
  function drawConv() {
    const el = $("#conv");
    if (!el) return;
    const d = S.sess;
    const items = d ? (d.items || []) : [];
    const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    const out = [];
    if (!d && !S.sending) { el.innerHTML = hello(); wireHello(el); return; }
    let group = [];
    const lastTodo = (() => { for (let i = items.length - 1; i >= 0; i--) if (items[i].k === "tool" && items[i].name === "TodoWrite") return i; return -1; })();
    const flush = (endRunning) => {
      if (!group.length) return;
      const steps = group.map(stepOf);
      const running = endRunning && steps[steps.length - 1].running && d && d.state === "working";
      const edits = {};
      steps.filter(s => s.verb === "Edited" || s.verb === "Wrote").forEach(s => { const e = edits[s.file] || (edits[s.file] = { a: 0, d: 0 }); e.a += s.adds || 0; e.d += s.dels || 0; });
      out.push(`<details class="msg-tools"${running ? " open" : ""}><summary>${I("chev", "chev")}${groupSummary(steps, running)}</summary><div class="steps">${steps.map(s => `<div class="step${s.err ? " err" : ""}">${I(s.ic)}<span>${esc(s.verb)}</span>${s.what ? `<code${s.file ? ` class="file" data-open="${esc(s.file)}"` : ""} title="${esc(s.what)}">${esc(s.what.slice(0, 140))}</code>` : ""}${s.adds || s.dels ? `<span class="n"><span class="a">+${s.adds || 0}</span> <span class="d">−${s.dels || 0}</span></span>` : ""}</div>`).join("")}</div></details>`);
      const ef = Object.keys(edits).filter(Boolean);
      if (ef.length) out.push(`<div class="edits">${ef.map(f => `<button class="chip" data-diff="${esc(f)}" title="Review this change">${glyph(f)}${esc(base(f))}<span class="n"><span class="a">+${edits[f].a}</span> <span class="d">−${edits[f].d}</span></span></button>`).join("")}</div>`);
      group = [];
    };
    items.forEach((it, i) => {
      if (it.k === "tool" && it.name === "TodoWrite") {
        flush(false);
        if (i === lastTodo) out.push(todoCard(it.input && it.input.todos));
        return;
      }
      if (it.k === "tool") { group.push(it); return; }
      flush(false);
      if (it.k === "me") out.push(meBubble(it, i));
      else if (it.k === "ai" && (it.text || "").trim()) out.push(`<div class="msg-ai">${md(it.text)}<button class="icon-btn cp" data-copy="${i}" title="Copy">${I("copy")}</button></div>`);
      else if (it.k === "note") out.push(`<div class="note">${esc(String(it.text || "").slice(0, 80))}</div>`);
    });
    flush(true);
    if (S.sending) out.push(meBubble({ text: S.sending.text }, -1, true));
    if (d && d.state === "working" && !(group.length) && (!items.length || items[items.length - 1].k !== "tool")) out.push(`<div class="think">${MARK()}<span class="shimmer">Thinking…</span></div>`);
    else if (S.sending && (!d || d.state !== "working")) out.push(`<div class="think">${MARK()}<span class="shimmer">Starting…</span></div>`);
    (d && d.pending || []).forEach(p => out.push(askCard(p)));
    if (d && d.error) out.push(`<div class="ask" style="background:#1a1011;border:1px solid rgba(240,115,106,.3);box-shadow:none">${esc(typeof d.error === "string" ? d.error : d.error.message || "Something went wrong")}</div>`);
    el.innerHTML = out.join("");
    if (stick || S.sending) el.scrollTop = el.scrollHeight;
    el.onclick = e => {
      const o = e.target.closest("[data-open]"), df = e.target.closest("[data-diff]"), cp = e.target.closest("[data-copy]"), dec = e.target.closest("[data-dec]");
      const rw = e.target.closest("[data-rw]"), ed = e.target.closest("[data-edit-msg]"), fk = e.target.closest("[data-fork]"), cm = e.target.closest("[data-copy-msg]");
      if (o) { const [p, ln] = o.dataset.open.split(":"); openFile(p, { line: +ln || 0 }); }
      else if (df) openDiff(df.dataset.diff);
      else if (cp) { navigator.clipboard.writeText(items[+cp.dataset.copy].text || ""); toast("Copied"); }
      else if (rw) { if (busy()) return; const b = rw.closest(".msg-me"); if (b) rewindBox(b, rw.dataset.rw); }
      else if (ed) editMsg(items[+ed.dataset.editMsg]);
      else if (fk) { if (busy()) return; forkFrom(items[+fk.dataset.fork]); }
      else if (cm) { navigator.clipboard.writeText(itemText(items[+cm.dataset.copyMsg])); toast("Copied"); }
      else if (dec) decide(dec);
    };
  }
  // "/lfg:build" (LFG), "/review" (Claude Code), "/my-command": a tag, not a word
  function cmdTag(v, g) {
    const lfg = /^\/lfg:/.test(v);
    return `<span class="cmd${lfg ? " lfg" : ""}">${lfg ? MARK() : ""}${esc(v)}</span>`;
  }
  const withCmdTags = said => {
    const m = /^(\s*)(\/[\w:.-]+)(\s|$)/.exec(said);
    return m ? cmdTag(m[2]) + esc(said.slice(m[0].length - m[3].length)) : esc(said);
  };
  function meBubble(it, i, sending) {
    const text = typeof it === "string" ? it : it.text;
    const [said, ctx] = String(text || "").split(CTX_MARK);
    const file = ctx && /`([^`]+)`/.exec(ctx);
    const acts = !sending && it && typeof it === "object" ? msgActions(it, i) : "";
    return `<div class="msg-me${sending ? " sending" : ""}">${withCmdTags(said)}${file ? `<div class="ctx"><span class="chip">${glyph(file[1])}${esc(base(file[1]))}${/lines (\d+-\d+)/.test(ctx) ? ":" + /lines (\d+-\d+)/.exec(ctx)[1] : ""}</span></div>` : ""}${acts}</div>`;
  }
  /* Claude Code's actions on your own messages: Rewind to before it (conversation, code, or both),
     Edit (rewind the conversation, put it back in the composer) and Fork (a new session from before it). */
  function msgActions(it, i) {
    const off = busy() ? " disabled" : "";
    const rw = it.u ? `<button class="msg-a" data-rw="${esc(it.u)}"${off} title="Undo the conversation from here, the code Claude changed since, or both">${I("history")}Rewind</button>` : "";
    const ed = it.u ? `<button class="msg-a" data-edit-msg="${i}"${off} title="Put this message back in the composer and continue from before it">${I("edit")}Edit</button>` : "";
    const fk = it.u && it.p ? `<button class="msg-a" data-fork="${i}"${off} title="A new session with the conversation up to here; this one stays as it is">${I("fork")}Fork</button>` : "";
    return `<div class="msg-acts">${rw}${ed}${fk}<button class="msg-a" data-copy-msg="${i}" title="Copy this message">${I("copy")}Copy</button></div>`;
  }
  const itemText = it => (it.text || "").replace(/\[Image #\d+\]\s?/g, "").split(CTX_MARK)[0];
  async function forkFrom(it) {
    const t = prompt("Fork from before this message. What should the new session do?", itemText(it));
    if (!t || !t.trim()) return;
    try {
      const r = await act("sess_fork", { id: S.sid, at: it.p, text: t.trim(), attachments: [] });
      toast(`${I("fork")} Forked`);
      await loadSessions();
      if (r.id) openSession(r.id);
    } catch (e) { fail(e); }
  }
  async function editMsg(it) {
    if (busy()) return;
    try {
      const r = await act("sess_rewind", { id: S.sid, message: it.u, what: "chat" });
      composerSet(r.prefill || itemText(it));
      await loadSession(true);
      const ta = $("#ta"); if (ta) ta.focus();
    } catch (e) { fail(e); }
  }
  /* Rewind: like Claude Code's, to before one of your messages: the conversation, the code, or both */
  function rewindBox(bubble, u) {
    $$(".msg-rw", bubble).forEach(x => x.remove());
    const box = document.createElement("div");
    box.className = "msg-rw";
    box.innerHTML = `<div class="msg-rw-h"><b>Rewind to before this message</b><span class="msg-rw-prev">Checking which files would change…</span></div>
      <div class="msg-rw-files" hidden></div>
      <div class="msg-rw-a"><button class="btn sm primary" data-rw-go="both">Code and conversation</button><button class="btn sm" data-rw-go="chat">Conversation only</button><button class="btn sm" data-rw-go="code">Code only</button><button class="btn sm ghost" data-rw-x>Cancel</button></div>`;
    bubble.append(box);
    box.scrollIntoView({ block: "nearest" });
    $("[data-rw-x]", box).onclick = () => box.remove();
    const codeBtns = $$('[data-rw-go="both"], [data-rw-go="code"]', box), prev = $(".msg-rw-prev", box);
    let preview = null;
    codeBtns.forEach(x => (x.disabled = true));  // until the check comes back
    act("sess_rewind_preview", { id: S.sid, message: u }).then(p => {
      if (!box.isConnected) return;
      preview = p;
      if (!p.can) {
        prev.textContent = `The code can't be rewound: ${p.why || "no saved copy of the files from then"}.`;
        codeBtns.forEach(x => (x.disabled = true)); $('[data-rw-go="chat"]', box).classList.add("primary");
      } else if (!(p.files || []).length) {
        prev.textContent = "No file changes since then; only the conversation goes back.";
        codeBtns.forEach(x => (x.disabled = true)); $('[data-rw-go="chat"]', box).classList.add("primary");
      } else {
        prev.textContent = `Puts back ${plural(p.files.length, "file")} (+${p.insertions} −${p.deletions}).`;
        const fl = $(".msg-rw-files", box); fl.hidden = false; fl.textContent = p.files.join("\n");
        codeBtns.forEach(x => (x.disabled = false));
      }
    }).catch(e => {
      if (!box.isConnected) return;
      prev.textContent = String((e && e.message) || e).replace(/`/g, "");
      codeBtns.forEach(x => (x.disabled = true));
    });
    $$("[data-rw-go]", box).forEach(x => x.onclick = async () => {
      const what = x.dataset.rwGo;
      if (what !== "chat") {
        const n = preview && preview.files ? preview.files.length : 0;
        if (!confirm(`Put ${plural(n, "file")} back to how they were before this message? Changes made since, by Claude or by you, are lost.`)) return;
      }
      try {
        const r = await act("sess_rewind", { id: S.sid, message: u, what });
        if (r.prefill) composerSet(r.prefill);
        box.remove();
        await loadSession(true);
      } catch (e) { fail(e); }
    });
  }
  function todoCard(todos) {
    if (!Array.isArray(todos) || !todos.length) return "";
    const done = todos.filter(t => t.status === "completed").length;
    return `<div class="todo metal-soft"><div class="todo-h">${I("list")}To-dos<span class="n">${done} of ${todos.length} done</span></div><ul>${todos.map(t => `<li class="${esc(t.status)}"><span class="box"></span><span>${esc(t.status === "in_progress" && t.activeForm ? t.activeForm : t.content)}</span></li>`).join("")}</ul></div>`;
  }
  function askCard(p) {
    const inp = p.input || {};
    if (p.kind === "question") {
      const qs = inp.questions || [];
      return `<div class="ask metal" data-req="${esc(p.id)}"><div class="ask-h">${MARK()}Claude has ${qs.length > 1 ? plural(qs.length, "question") : "a question"}</div>${qs.map((q, qi) => `<div class="q">${esc(q.question)}</div><div class="opts">${(q.options || []).map(o => `<button class="btn sm" data-dec="answer" data-q="${qi}" data-label="${esc(o.label)}" title="${esc(o.description || "")}">${esc(o.label)}</button>`).join("")}</div>`).join("")}<div class="opts"><button class="btn sm ghost" data-dec="skip">Skip</button></div></div>`;
    }
    if (p.kind === "plan") {
      return `<div class="ask metal" data-req="${esc(p.id)}"><div class="ask-h">${I("list")}Plan ready for your OK</div><div class="msg-ai" style="max-height:260px;overflow:auto">${md(inp.plan || "")}</div><div class="opts"><button class="btn sm ai" data-dec="approve">${I("check")}Approve & build</button><button class="btn sm" data-dec="revise">Ask for changes…</button></div></div>`;
    }
    const what = inp.command || inp.file_path || inp.url || p.description || JSON.stringify(inp).slice(0, 400);
    return `<div class="ask metal" data-req="${esc(p.id)}"><div class="ask-h">${I("lock")}Allow ${esc(p.tool || "this")}?</div>${p.description && p.description !== what ? `<div class="q"><small>${esc(p.description)}</small></div>` : ""}<pre>${esc(String(what).slice(0, 2000))}</pre>
      <div class="opts"><button class="btn sm ai" data-dec="once">Allow once</button><button class="btn sm" data-dec="session">Allow for this session</button><button class="btn sm danger ghost" data-dec="deny">Deny</button></div></div>`;
  }
  async function decide(btn) {
    const card = btn.closest("[data-req]"), req = card.dataset.req, dec = btn.dataset.dec;
    const body = { id: S.sid, request: req, decision: dec };
    if (dec === "answer") {
      const p = (S.sess.pending || []).find(x => x.id === req);
      const q = ((p.input || {}).questions || [])[+btn.dataset.q];
      body.answers = { [q.question]: btn.dataset.label };
    }
    if (dec === "revise") { const m = prompt("What should change in the plan?"); if (!m) return; body.message = m; }
    $$("button", card).forEach(b => (b.disabled = true));
    try { await act("sess_decide", body); setTimeout(() => loadSession(true), 300); } catch (e) { fail(e); $$("button", card).forEach(b => (b.disabled = false)); }
  }
  function hello() {
    const t = S.tabs[S.active];
    const f = t && t.kind === "file" ? base(t.path) : "";
    const st = [
      ["bulb", "Explain", f ? `How ${f} works` : "How this project fits together", f ? `Explain how \`${t.path}\` works and how it fits into the project.` : "Give me a tour of this project: what it does, how it's organised, and where to start."],
      ["test", "Test", f ? `Write tests for ${f}` : "Run the tests and fix failures", f ? `Write thorough tests for \`${t.path}\`, run them, and fix anything they catch.` : "Run this project's tests, lint and type checks. Fix anything that fails, then summarise."],
      ["review", "Review", "Review my uncommitted changes", "Review the uncommitted changes on this branch like a senior engineer. Correctness bugs first, then risk, then style. Don't edit anything; list findings with file:line."],
      ["wand", "Improve", f ? `Find bugs in ${f}` : "Find the riskiest code", f ? `Find bugs and edge cases in \`${t.path}\` and fix the real ones.` : "Find the riskiest, most complex code in this project and suggest what to fix first."],
    ];
    return `<div class="ag-hello">${MARK("mark")}<div><h3>What are we shipping?</h3><p>Describe the outcome. The agent plans, builds and tests; you review and ship.</p></div>
      <div class="starters">${st.map((s, i) => `<button class="starter" data-st="${i}"><b>${I(s[0])}${esc(s[1])}</b><span>${esc(s[2])}</span></button>`).join("")}</div></div>`;
    // (prompts are read back by index in wireHello)
  }
  function wireHello(el) {
    const t = S.tabs[S.active];
    const f = t && t.kind === "file" ? t.path : "";
    const prompts = [
      f ? `Explain how \`${f}\` works and how it fits into the project.` : "Give me a tour of this project: what it does, how it's organised, and where to start.",
      f ? `Write thorough tests for \`${f}\`, run them, and fix anything they catch.` : "Run this project's tests, lint and type checks. Fix anything that fails, then summarise.",
      "Review the uncommitted changes on this branch like a senior engineer. Correctness bugs first, then risk, then style. Don't edit anything; list findings with file:line.",
      f ? `Find bugs and edge cases in \`${f}\` and fix the real ones.` : "Find the riskiest, most complex code in this project and suggest what to fix first.",
    ];
    $$("[data-st]", el).forEach(b => b.onclick = () => composerSet(prompts[+b.dataset.st]));
  }

  /* slash commands and @files in the composer */
  let AC = { items: [], at: 0, tok: null };
  const acTa = () => $(AC.home ? "#h-ta" : "#ta"), acBox = () => $(AC.home ? "#h-ac" : "#ac");
  async function autocomplete(home) {
    AC.home = !!home;
    const ta = acTa(), box = acBox();
    if (!ta || !box) return;
    const upto = ta.value.slice(0, ta.selectionStart), m = /(^|\s)([/@])([^\s]*)$/.exec(upto);
    if (!m || (m[2] === "/" && m[3].includes("/"))) { box.hidden = true; AC.tok = null; return; }
    const q = m[3].toLowerCase();
    AC.tok = { kind: m[2], start: upto.length - m[3].length - 1 };
    if (m[2] === "/") {
      if (!S.commands) {
        const [sk, cm] = await Promise.all([api("allskills").catch(() => ({})), api("session_commands").catch(() => ({}))]);
        const seen = new Set();
        S.commands = [].concat((sk.skills || []).filter(x => x.invoke).map(x => ({ v: x.invoke, d: x.description || "", g: "skill" })), (cm.commands || []).map(x => ({ v: x.v, d: x.d || "", g: x.g || "" })))
          .filter(x => !seen.has(x.v) && seen.add(x.v));
      }
      // LFG's commands first, then Claude Code's own, then this project's and yours, then the rest of your skills
      const BUILTIN = /^\/(compact|context|cost|init|review|security-review|pr-comments|release-notes|todos|clear|memory|mcp|model|agents|hooks|permissions|status|doctor|help|config|export|resume|add-dir|bug)$/;
      const rank = x => /^\/lfg:/.test(x.v) ? 0 : BUILTIN.test(x.v) ? 1 : /project/i.test(x.g || "") ? 2 : /your/i.test(x.g || "") ? 3 : 4;
      AC.items = S.commands.filter(x => (x.v + " " + x.d).toLowerCase().includes(q))
        .map(x => [x, rank(x) * 2 + (x.v.toLowerCase().startsWith("/" + q) ? 0 : 1)]).sort((a, b) => a[1] - b[1] || a[0].v.localeCompare(b[0].v)).map(x => x[0]).slice(0, 60);
    } else {
      AC.items = S.files.filter(p => p.toLowerCase().includes(q)).sort((a, b) => a.length - b.length).slice(0, 30).map(p => ({ v: p, d: dirOf(p) }));
    }
    AC.at = 0;
    if (!AC.items.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = AC.items.map((x, i) => `<button data-i="${i}" class="${i === AC.at ? "on" : ""}">${AC.tok.kind === "@" ? glyph(x.v) + esc(base(x.v)) : cmdTag(x.v, x.g)}<span>${esc((x.d || "").slice(0, 90))}</span></button>`).join("");
    $$("button", box).forEach(b => b.onmousedown = e => { e.preventDefault(); acTake(+b.dataset.i); });
  }
  function acKey(e) {
    const box = acBox();
    if (!box || box.hidden || !AC.items.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      AC.at = (AC.at + (e.key === "ArrowDown" ? 1 : -1) + AC.items.length) % AC.items.length;
      $$("button", box).forEach((b, i) => b.classList.toggle("on", i === AC.at));
      $$("button", box)[AC.at].scrollIntoView({ block: "nearest" });
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); acTake(AC.at); return true; }
    if (e.key === "Escape") { box.hidden = true; return true; }
    return false;
  }
  function acTake(i) {
    const ta = acTa(), x = AC.items[i];
    if (!ta || !x || !AC.tok) return;
    const before = ta.value.slice(0, AC.tok.start), after = ta.value.slice(ta.selectionStart);
    const ins = (AC.tok.kind === "@" ? "@" : "") + x.v + " ";
    ta.value = before + ins + after;
    const at = before.length + ins.length;
    ta.setSelectionRange(at, at);
    if (!AC.home) S.draft = ta.value;
    acBox().hidden = true; AC.tok = null;
    ta.focus(); if (!AC.home) grow(ta);
  }

  /* ================================================================== the editor */
  function tabKey(t) { return t.kind + ":" + t.path; }
  async function openFile(path, opts) {
    opts = opts || {};
    const w = await openPage("editor");
    if (!w || !w.lfgEditor) return toast("The Editor didn't open");
    try { await w.lfgEditor.open(path, Object.assign({ preview: !!opts.preview }, opts.line ? { line: opts.line } : {})); } catch (e) { return fail(e); }
    edSync();
    if (S.panel === "explorer") reveal(path);
    if (S.panel === "agent" && !S.sess) drawConv();
  }
  async function loadHead(t) {
    try {
      const g = await api("editor_git", { path: t.path });
      t.head = g.tracked ? g.head : null;
      t.marks = null;
      if (S.tabs[S.active] === t) paintGutter(t);
    } catch (e) { /* not in git */ }
  }
  async function openDiff(path) {
    if (path) navRecord({ stack: "global", kind: "diff", path });
    let i = S.tabs.findIndex(t => t.kind === "diff" && t.path === path);
    if (i < 0) { S.tabs.push({ kind: "diff", path }); i = S.tabs.length - 1; }
    S.active = i;
    drawMain();
    const t = S.tabs[i];
    try {
      const [g, f] = await Promise.all([api("editor_git", { path }), api("editor_file", { path }).catch(() => ({ text: "" }))]);
      t.head = g.tracked ? g.head : "";
      t.now = g.exists === false ? "" : (f.text || "");
      t.ops = diffLines(t.head ? t.head.split("\n") : [], t.now ? t.now.split("\n") : []);
    } catch (e) { t.err = e.message; }
    if (S.tabs[S.active] === t) drawMain();
  }
  function closeTab(i) {
    const t = S.tabs[i];
    if (t && t.dirty && !confirm(`${base(t.path)} has unsaved changes. Close it anyway?`)) return;
    S.tabs.splice(i, 1);
    if (S.active >= S.tabs.length) S.active = S.tabs.length - 1;
    else if (S.active > i) S.active--;
    persist(); drawMain(); drawCtx(); drawRail();
  }
  // One review open: a way back to all of them (Waiting on me, Backlog, Closed)
  function pageBack(pg) {
    if (pg !== "review") return "";
    let h = "";
    try { h = hosts.review.contentWindow.location.hash; } catch (e) { return ""; }
    const m = /^#review\/(?:yours\/)?(\d+)/.exec(h || "");
    return m ? `<div class="pg-crumb"><button class="btn sm ghost" id="pg-back">${I("chev")}All reviews</button><span>PR #${m[1]}</span></div>` : "";
  }
  function drawTabs() {
    return `<div class="tabs" id="tabs" role="tablist">${S.tabs.map((t, i) => `<div class="tab${i === S.active ? " on" : ""}${t.dirty ? " dirty" : ""}${t.preview ? " preview" : ""}" data-t="${i}" role="tab" title="${esc(t.path)}">${t.kind === "diff" ? `<span class="kind">Diff</span>${glyph(t.path)}` : t.kind === "page" ? I((PAGE[t.path] || PAGE.lite)[1]) : glyph(t.path)}<span class="nm">${esc(t.kind === "page" ? pageTitle(t) : base(t.path))}</span><button class="x" data-close="${i}" aria-label="Close">${I("x")}</button></div>`).join("")}</div>`;
  }
  function drawMain() {
    const main = $("#mview");
    const t = S.tabs[S.active];
    const pg = t && t.kind === "page" ? t.path : "";
    $("#main").classList.toggle("on-page", !!pg);
    markChg();
    Object.entries(hosts).forEach(([k, f]) => f.classList.toggle("on", k === pg));
    if (pg) {
      main.innerHTML = drawTabs() + pageBack(pg);
      wireTabs(); hideSelTool(); drawStatus(); drawTree(); drawCtx(); drawRail();
      const bk = $("#pg-back");
      if (bk) bk.onclick = () => { try { hosts.review.contentWindow.location.hash = "#review"; } catch (e) { /* */ } };
      return;
    }
    if (S.welcome) { drawWelcome(); return; }
    if (!t) { main.innerHTML = (S.tabs.length ? drawTabs() : "") + home(); wireHome(); wireTabs(); drawStatus(); drawTree(); return; }
    if (t.kind === "diff") {
      main.innerHTML = drawTabs() + diffView(t);
      wireTabs();
      const bar = $(".diff-bar", main);
      if (bar) {
        $("[data-x=open]", bar).onclick = () => openFile(t.path);
        $("[data-x=ask]", bar).onclick = () => { setPanel("agent"); composerSet(`About my change to \`${t.path}\`: `); };
        $("[data-x=revert]", bar).onclick = () => revertFile(t.path);
      }
      wireThreads(t);
      drawStatus(); drawTree();
      return;
    }
    const parts = t.path.split("/");
    main.innerHTML = drawTabs() + `<div class="crumbs"><span class="p">${parts.slice(0, -1).map(esc).join(" <span>›</span> ")}${parts.length > 1 ? " <span>›</span> " : ""}<b>${esc(parts[parts.length - 1])}</b></span><span class="grow"></span>
        ${S.gst[t.path] ? `<button class="btn sm ghost" id="ed-diff">${I("diff")}View change</button>` : ""}
        <button class="btn sm ghost" id="ed-ask">${MARK()}Ask about this file</button></div>
      <div class="code"><pre class="gutter" id="gut" aria-hidden="true"></pre><div class="stage"><div class="curline" id="cl"></div><pre aria-hidden="true"><code id="hl"></code></pre><textarea id="ed" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="${esc(t.path)}"></textarea></div></div>`;
    wireTabs();
    if ($("#ed-diff")) $("#ed-diff").onclick = () => openDiff(t.path);
    $("#ed-ask").onclick = () => { S.ctxFile = true; setPanel("agent"); composerSet(""); };
    const ta = $("#ed");
    t.ta = ta;
    ta.value = t.text;
    paint(t);
    ta.scrollTop = t.scroll || 0;
    if (t.cursor) ta.setSelectionRange(t.cursor, t.cursor);
    syncScroll(t);
    ta.oninput = () => {
      t.text = ta.value;
      const dirty = t.text !== t.saved;
      if (dirty !== !!t.dirty) { t.dirty = dirty; t.preview = false; const tab = $(`.tab[data-t="${S.active}"]`); if (tab) { tab.classList.toggle("dirty", dirty); tab.classList.remove("preview"); } }
      t.marks = null;
      schedulePaint(t);
    };
    ta.onscroll = () => { t.scroll = ta.scrollTop; syncScroll(t); if ($(".seltool")) selTool(t); };
    ta.onkeydown = e => editKey(e, t);
    const onSel = () => { t.cursor = ta.selectionStart; curLine(t); drawStatus(); selTool(t); };
    ta.onkeyup = onSel; ta.onmouseup = onSel; ta.onclick = onSel;
    ta.onblur = () => setTimeout(() => { if (!$(".seltool:hover")) hideSelTool(); }, 150);
    drawStatus(); drawTree();
    requestAnimationFrame(() => ta.focus({ preventScroll: true }));
  }
  function wireTabs() {
    const el = $("#tabs");
    if (!el) return;
    el.onclick = e => {
      const x = e.target.closest("[data-close]");
      if (x) { e.stopPropagation(); return closeTab(+x.dataset.close); }
      const t = e.target.closest("[data-t]");
      if (t) { S.active = +t.dataset.t; persist(); drawMain(); drawCtx(); drawRail(); }
    };
    el.ondblclick = e => { const t = e.target.closest("[data-t]"); if (t) { S.tabs[+t.dataset.t].preview = false; drawMain(); } };
    el.onauxclick = e => { const t = e.target.closest("[data-t]"); if (t && e.button === 1) closeTab(+t.dataset.t); };
    const on = $(".tab.on", el); if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  let paintRaf = 0;
  function schedulePaint(t) { cancelAnimationFrame(paintRaf); paintRaf = requestAnimationFrame(() => paint(t)); }
  function paint(t) {
    const hl = $("#hl");
    if (!hl) return;
    hl.innerHTML = highlight(t.text, langOf(t.path)) + "\n";
    paintGutter(t);
    curLine(t);
  }
  function paintGutter(t) {
    const g = $("#gut");
    if (!g || S.tabs[S.active] !== t) return;
    const n = t.text.split("\n").length;
    if (!t.marks && t.head != null && t.text.length < 400000) {
      const ops = diffLines(t.head.split("\n"), t.text.split("\n"));
      t.marks = {};
      ops.forEach((o, i) => { if (o[0] === "+") t.marks[o[2]] = ops[i - 1] && ops[i - 1][0] === "-" ? "m" : "a"; });
    }
    const cur = t.ta ? caretPos(t).line : 0;
    let h = "";
    for (let i = 1; i <= n; i++) h += `<span class="${i === cur ? "cur" : ""}${t.marks && t.marks[i - 1] ? " ch-" + t.marks[i - 1] : ""}">${i}</span>`;
    g.innerHTML = h;
    syncScroll(t);
  }
  function syncScroll(t) {
    const ta = t.ta, pre = ta && ta.previousElementSibling, g = $("#gut");
    if (!ta) return;
    if (pre) { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; }
    if (g) g.scrollTop = ta.scrollTop;
    curLine(t);
  }
  const lineH = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--code-line")) || 21;
  function caretPos(t) {
    const v = t.ta.value, at = t.ta.selectionStart;
    const before = v.slice(0, at);
    const line = before.split("\n").length;
    return { line, col: at - before.lastIndexOf("\n") };
  }
  function curLine(t) {
    const cl = $("#cl");
    if (!cl || !t.ta) return;
    const { line } = caretPos(t);
    cl.style.top = (14 + (line - 1) * lineH() - t.ta.scrollTop) + "px";
    $$("#gut span.cur").forEach(s => s.classList.remove("cur"));
    const g = $("#gut"); if (g && g.children[line - 1]) g.children[line - 1].classList.add("cur");
  }
  function goLine(t, line) {
    if (!t.ta) return;
    const lines = t.text.split("\n");
    let at = 0;
    for (let i = 0; i < Math.min(line - 1, lines.length); i++) at += lines[i].length + 1;
    t.ta.focus();
    t.ta.setSelectionRange(at, at + (lines[line - 1] || "").length);
    t.ta.scrollTop = Math.max(0, (line - 1) * lineH() - t.ta.clientHeight / 3);
    syncScroll(t); drawStatus();
  }
  function editKey(e, t) {
    const ta = t.ta, mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); return saveTab(t); }
    if (mod && e.key.toLowerCase() === "l") { e.preventDefault(); return askSelection(t, ""); }
    if (e.key === "Tab" && !mod) {
      e.preventDefault();
      const ind = /\t/.test(t.text.slice(0, 4000)) && !/^ {2,}/m.test(t.text.slice(0, 4000)) ? "\t" : (/^ {4}\S/m.test(t.text) && !/^ {2}\S/m.test(t.text) ? "    " : "  ");
      const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
      if (s === en && !e.shiftKey) { document.execCommand("insertText", false, ind); return; }
      const ls = v.lastIndexOf("\n", s - 1) + 1, block = v.slice(ls, en);
      const nb = e.shiftKey ? block.replace(new RegExp("^(\\t| {1," + ind.length + "})", "gm"), "") : block.replace(/^/gm, ind);
      ta.setSelectionRange(ls, en);
      document.execCommand("insertText", false, nb);
      ta.setSelectionRange(ls, ls + nb.length);
      return;
    }
    if (e.key === "Enter" && !mod && !e.shiftKey && !e.altKey) {
      const s = ta.selectionStart, v = ta.value, ls = v.lastIndexOf("\n", s - 1) + 1;
      const ind = /^[\t ]*/.exec(v.slice(ls, s))[0];
      const extra = /[{([:]\s*$/.test(v.slice(ls, s)) ? (ind.includes("\t") ? "\t" : "  ".repeat(/^ {4}/m.test(v) && !/^ {2}\S/m.test(v) ? 2 : 1)) : "";
      e.preventDefault();
      document.execCommand("insertText", false, "\n" + ind + extra);
    }
  }
  async function saveTab(t) {
    if (!t || t.kind !== "file") return;
    try {
      const r = await act("editor_save", { path: t.path, text: t.text, mtime: t.mtime, format: store.get("lfg.luxe.format", true), eol: t.eol, encoding: t.encoding });
      t.mtime = r.mtime || t.mtime;
      if (typeof r.text === "string" && r.text !== t.text) { t.text = r.text; if (t.ta) { const c = t.ta.selectionStart; t.ta.value = r.text; t.ta.setSelectionRange(c, c); } paint(t); }
      t.saved = t.text; t.dirty = false; t.preview = false; t.marks = null;
      const tab = $(`.tab[data-t="${S.tabs.indexOf(t)}"]`); if (tab) tab.classList.remove("dirty", "preview");
      toast(`${I("check")} Saved ${esc(base(t.path))}${r.formatNote && /^missing:/.test(r.formatNote) ? ` · install ${esc(r.formatNote.slice(8))} to format on save` : ""}`, { ms: 1800 });
      paintGutter(t);
      refreshShip();
    } catch (e) {
      if (/changed on disk|modified/i.test(e.message) && confirm(`${base(t.path)} changed on disk (maybe the agent edited it). Overwrite it with yours?`)) {
        try { await act("editor_save", { path: t.path, text: t.text, force: true }); t.saved = t.text; t.dirty = false; drawMain(); } catch (err) { fail(err); }
      } else fail(e);
    }
  }
  async function refreshOpenTabs() {  // the agent edited files: show its versions (unsaved edits of yours stay)
    for (const t of S.tabs) {
      if (t.kind === "file" && !t.dirty) {
        try {
          const d = await api("editor_file", { path: t.path });
          if (typeof d.text === "string" && d.text !== t.text) { t.text = t.saved = d.text; t.mtime = d.mtime; t.marks = null; if (S.tabs[S.active] === t && t.ta) { const c = t.ta.selectionStart; t.ta.value = t.text; t.ta.setSelectionRange(c, c); paint(t); } }
        } catch (e) { /* gone */ }
      } else if (t.kind === "diff" && S.tabs[S.active] === t) openDiff(t.path);
    }
  }
  async function revertFile(path) {
    if (!confirm(`Throw away the changes to ${path}? This can't be undone.`)) return;
    try { await act("editor_revert", { path }); toast(`Reverted ${esc(base(path))}`); refreshShip(true); refreshOpenTabs(); closeTab(S.active); } catch (e) { fail(e); }
  }

  /* the selection toolbar: what you highlight, the agent can act on */
  let charW = 0;
  function measureChar() {
    const c = document.createElement("canvas").getContext("2d");
    const cs = getComputedStyle(document.documentElement);
    c.font = `${cs.getPropertyValue("--code-size")} ${cs.getPropertyValue("--mono")}`;
    charW = c.measureText("MMMMMMMMMM").width / 10;
  }
  function selTool(t) {
    const ta = t.ta;
    hideSelTool();
    if (!ta || ta.selectionStart === ta.selectionEnd) { if (S.sel) { S.sel = null; drawCtx(); } return; }
    const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
    const text = v.slice(a, b);
    if (!text.trim()) return;
    const from = v.slice(0, a).split("\n").length, to = v.slice(0, b).split("\n").length;
    S.sel = { path: t.path, from, to, text };
    drawCtx();
    if (!charW) measureChar();
    const col = b - v.lastIndexOf("\n", b - 1) - 1;
    const stage = ta.parentElement, rect = stage.getBoundingClientRect(), main = $("#main").getBoundingClientRect();
    const top = rect.top - main.top + 14 + to * lineH() - ta.scrollTop + 6;
    const left = Math.min(rect.left - main.left + 6 + col * charW - ta.scrollLeft, main.width - 380);
    const tool = document.createElement("div");
    tool.className = "seltool metal";
    tool.style.top = Math.max(40, Math.min(top, main.height - 50)) + "px";
    tool.style.left = Math.max(60, left) + "px";
    tool.innerHTML = `<button data-a="ask">${MARK()}Ask <kbd>${K}L</kbd></button><span class="sep"></span><button data-a="explain">${I("bulb")}Explain</button><button data-a="fix">${I("wand")}Fix</button><button data-a="test">${I("test")}Test</button><span class="sep"></span><button data-a="issue">${I("flag")}Issue</button>`;
    $("#main").appendChild(tool);
    tool.onmousedown = e => e.preventDefault();
    tool.onclick = e => {
      const a = e.target.closest("[data-a]");
      if (!a) return;
      const what = { explain: "Explain this code: what it does, why, and anything surprising.", fix: "Find and fix bugs in this code. Keep the change small.", test: "Write tests that pin down this code's behaviour, run them, and fix what they catch." }[a.dataset.a];
      hideSelTool();
      if (a.dataset.a === "issue") return issueSheet({ title: "", desc: `In \`${t.path}\` lines ${from}-${to}:\n\n\`\`\`\n${text.slice(0, 3000)}\n\`\`\`` });
      askSelection(t, what || "");
    };
  }
  function hideSelTool() { $$(".seltool").forEach(x => x.remove()); }
  // The selection in the hosted Editor is already attached to the chat; this toolbar acts on it in one click
  function showSelTool(top, left) {
    hideSelTool();
    const sel = S.sel, main = $("#main").getBoundingClientRect();
    if (!sel) return;
    const tool = document.createElement("div");
    tool.className = "seltool metal";
    tool.style.top = Math.max(40, Math.min(top, main.height - 50)) + "px";
    tool.style.left = Math.max(8, Math.min(left, main.width - 400)) + "px";
    tool.innerHTML = `<span class="lbl">${I("check")}Attached</span><span class="sep"></span><button data-a="ask">${MARK()}Ask <kbd>${K}L</kbd></button><button data-a="explain">${I("bulb")}Explain</button><button data-a="fix">${I("wand")}Fix</button><button data-a="test">${I("test")}Test</button><span class="sep"></span><button data-a="issue">${I("flag")}Issue</button>`;
    $("#main").appendChild(tool);
    tool.onmousedown = e => e.preventDefault();
    tool.onclick = e => {
      const a = e.target.closest("[data-a]");
      if (!a) return;
      hideSelTool();
      if (a.dataset.a === "issue") return issueSheet({ title: "", desc: `In \`${sel.path}\` lines ${sel.from}-${sel.to}:\n\n\`\`\`\n${sel.text.slice(0, 3000)}\n\`\`\`` });
      const what = { explain: "Explain this code: what it does, why, and anything surprising.", fix: "Find and fix bugs in this code. Keep the change small.", test: "Write tests that pin down this code's behaviour, run them, and fix what they catch." }[a.dataset.a];
      setPanel("agent");
      if (what) send(what); else { const ta = $("#ta"); if (ta) ta.focus(); }
    };
  }
  function askSelection(t, prompt) {
    if (t && t.ta && t.ta.selectionStart !== t.ta.selectionEnd) selTool(t);
    hideSelTool();
    setPanel("agent");
    if (prompt) send(prompt); else composerSet(S.draft || "");
  }

  function diffView(t) {
    if (t.err) return `<div class="lx-empty">${esc(t.err)}</div>`;
    if (!t.ops) return `<div class="lx-empty"><span class="shimmer">Reading the change…</span></div>`;
    const a = t.ops.filter(o => o[0] === "+").length, d = t.ops.filter(o => o[0] === "-").length;
    const A = t.head ? t.head.split("\n") : [], B = t.now ? t.now.split("\n") : [];
    const lang = langOf(t.path);
    const hs = hunks(t.ops, 3);
    const anchor = new Map();
    let lastNew = 0;
    t.ops.forEach(o => { if (o[2] >= 0) lastNew = o[2] + 1; anchor.set(o, o[2] >= 0 ? o[2] + 1 : Math.max(1, lastNew)); });
    const line = (o) => {
      const txt = o[0] === "-" ? A[o[1]] : B[o[2]];
      return `<div class="dl${o[0] === "+" ? " add" : o[0] === "-" ? " del" : ""}" data-ln="${anchor.get(o)}" data-o="${o[0]}"><span class="g"><button class="dl-add" title="Ask Claude about this line" tabindex="-1">+</button></span><span class="n${o[0] === "-" ? " old" : ""}">${o[0] === "-" ? o[1] + 1 : o[2] + 1}</span><span class="s">${o[0] === "=" ? "" : o[0] === "+" ? "+" : "−"}</span><span class="c">${highlight(txt || "", lang) || " "}</span></div>`;
    };
    return `<div class="diff-bar">${glyph(t.path)}<b>${esc(t.path)}</b><span class="stat"><span class="a">+${a}</span> <span class="d">−${d}</span></span><span class="grow"></span>
        <button class="btn sm ghost" data-x="revert">${I("history")}Revert</button><button class="btn sm" data-x="ask">${MARK()}Chat about this change</button><button class="btn sm" data-x="open">${I("edit")}Open file</button></div>
      <div class="diff" id="diff">${hs.length ? hs.map(h => { const f = h.find(o => o[0] !== "+") || h[0]; return `<div class="dl hunk"><span class="g"></span><span class="n"></span><span class="s"></span><span class="c">@@ line ${(f[1] >= 0 ? f[1] : f[2]) + 1}</span></div>` + h.map(line).join(""); }).join("") : `<div class="lx-empty">No differences from the last commit.</div>`}</div>`;
  }

  /* the canvas when no file is open */
  function home() {
    const sh = S.ship;
    const recent = store.get("lfg.luxe.recent." + S.repo, []).filter(p => S.files.includes(p)).slice(0, 8);
    return `<div class="home"><div class="home-in">
      ${MARK("mark")}
      <div><h1>Direct the work. <em>Ship the result.</em></h1></div>
      <div class="sub">${esc(repoName())}${sh ? ` · ${esc(sh.branch)} · ${sh.counts.changed ? plural(sh.counts.changed, "uncommitted change") : "clean"}` : ""}</div>
      ${S.sid ? "" : `<div class="home-ask metal"><div class="ac" id="h-ac" hidden></div><textarea id="h-ta" rows="2" placeholder="Describe what you want built, fixed or checked…"></textarea><button class="send" id="h-send" aria-label="Start">${I("up")}</button></div>`}
      <div class="flow">
        <button class="flow-c" data-f="build"><span class="n">01 · ORCHESTRATE</span>${MARK()}<b>Brief the agent</b><span>Say the outcome. It plans, edits and runs things while you watch.</span></button>
        <button class="flow-c" data-f="test"><span class="n">02 · TEST</span>${I("test")}<b>Prove it works</b><span>Have it run the tests, lint and types, and fix what fails.</span></button>
        <button class="flow-c" data-f="review"><span class="n">03 · REVIEW</span>${I("review")}<b>Read the diff</b><span>${sh && sh.counts.changed ? plural(sh.counts.changed, "changed file") + " waiting" : "Every change, side by side, with a second opinion."}</span></button>
        <button class="flow-c" data-f="ship"><span class="n">04 · SHIP</span>${I("rocket")}<b>One click done</b><span>Commit, push and open the pull request, written for you.</span></button>
      </div>
      ${recent.length ? `<div><div class="sect" style="padding-left:0">Recent files<span class="grow"></span></div><div class="recent">${recent.map(p => `<button class="chip" data-open="${esc(p)}">${glyph(p)}${esc(base(p))}</button>`).join("")}</div></div>` : ""}
    </div></div>`;
  }
  function wireHome() {
    const ta = $("#h-ta");
    if (!ta) { $$("[data-f]", $("#mview")).forEach(b => b.onclick = () => ({ build: () => { setPanel("agent"); $("#ta") && $("#ta").focus(); }, test: runTests, review: () => { setPanel("changes"); const f = S.ship && S.ship.files[0]; if (f) openDiff(f.path); }, ship: () => doneSheet() })[b.dataset.f]()); $$("[data-open]", $("#mview")).forEach(b => b.onclick = () => openFile(b.dataset.open)); return; }
    if (!ta) return;
    const go = () => { const v = ta.value.trim(); if (!v) return ta.focus(); setPanel("agent"); send(v); ta.value = ""; };
    ta.oninput = () => autocomplete(true);
    ta.onkeydown = e => { if (acKey(e)) return; if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } };
    $("#h-send").onclick = go;
    $$("[data-f]", $("#mview")).forEach(b => b.onclick = () => ({ build: () => { setPanel("agent"); $("#ta") && $("#ta").focus(); }, test: runTests, review: () => { setPanel("changes"); const f = S.ship && S.ship.files[0]; if (f) openDiff(f.path); }, ship: () => doneSheet() })[b.dataset.f]());
    $$("[data-open]", $("#mview")).forEach(b => b.onclick = () => openFile(b.dataset.open));
  }

  function startIssue(id) {
    const t = ((S.work && S.work.todos) || []).find(x => x.id === id);
    if (!t) return;
    setPanel("agent");
    if (S.sid) newSession(), setPanel("agent");
    composerSet(`Work on${t.linear && t.linear.key ? " " + t.linear.key + ":" : ":"} ${t.text}${t.notes ? "\n\n" + t.notes.slice(0, 2000) : ""}\n\nPlan it first, then build it test-first.`, true);
    if (t.status === "todo") act("todo_update", { id: t.id, status: "in_progress" }).then(() => { S.work = null; drawWork(); }).catch(() => {});
  }
  function runTests() {
    setPanel("agent");
    send("Run this project's tests, plus its lint and type checks if it has them. Fix anything that fails (don't weaken tests to make them pass), then give me a short summary of what ran and what you changed.");
  }
  async function aiReview() {
    setPanel("agent");
    const keep = S.sid;
    S.sid = ""; S.sess = null;
    try {
      const r = await act("sess_start", { text: "Review the changes on this branch (uncommitted work plus commits not yet on the base branch) like a senior engineer. Correctness bugs first, then security and risk, then readability. Don't edit anything. For each finding give file:line, what's wrong, and a concrete fix. End with a one-line verdict: ready to ship or not.", mode: "plan" });
      S.sid = r.id; persist();
      await loadSession(true); loadSessions();
      toast(`${MARK()} Review started in a new read-only session`);
    } catch (e) { S.sid = keep; fail(e); }
  }

  /* ================================================================== sheets: commit, PR / done, issue */
  function sheet(html, onClose) {
    closeSheet();
    const sc = document.createElement("div");
    sc.className = "scrim";
    sc.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(sc);
    sc.onmousedown = e => { if (e.target === sc) closeSheet(); };
    sc._onClose = onClose;
    return $(".sheet", sc);
  }
  function closeSheet() { $$(".scrim").forEach(s => { if (s._onClose) s._onClose(); s.remove(); }); }
  // No automatic AI writing: /lfg:ship writes COMMIT_MSG.md / PR_BODY.md in the run folder, and the sheets
  // read them. The "Write with Claude" button appears only when the packet is missing or stale, and its
  // session is hidden from the Sessions list like the change threads.
  function packetFor(kind) {
    // The ship packet rides on luxe_ship, so opening Commit/PR never needs a second request.
    return (S.ship && S.ship.packet) || {};
  }
  function fillPacket(sh, kind, d) {
    const ti = $(`[name=title]`, sh), bo = $(`[name=body]`, sh), by = $(".by", sh);
    const text = (kind === "commit" ? d.commit_msg : d.pr_body) || "";
    if (ti && !ti.value) ti.value = (kind === "commit" ? d.commit_title : d.pr_title) || "";
    if (bo) bo.value = text;
    if (by) {
      by.innerHTML = text
        ? `${MARK()}From your LFG run's ${kind === "commit" ? "COMMIT_MSG.md" : "PR_BODY.md"} · edit freely`
        : "";
    }
    return text;
  }
  function packetButton(sh, kind, label) {
    const foot = $(".sheet-f", sh);
    if (!foot) return;
    let btn = $(`[data-x=write]`, foot);
    if (!btn) {
      btn = document.createElement("button");
      btn.className = "btn ghost";
      btn.dataset.x = "write";
      foot.insertBefore(btn, $("[data-x=cancel]", foot));
    }
    btn.innerHTML = `${MARK()}${label || "Write with Claude"}`;
    btn.onclick = () => writeWithClaude(sh, kind, btn);
  }
  async function writeWithClaude(sh, kind, btn) {
    const ti = $(`[name=title]`, sh), bo = $(`[name=body]`, sh), by = $(".by", sh);
    btn.disabled = true;
    if (by) by.innerHTML = `${MARK()}<span class="shimmer">Claude is writing it in a hidden session…</span>`;
    try {
      const r = await act("luxe_draft_session", { kind });
      if (!r || !r.id) throw new Error(r && r.why ? r.why : "Claude couldn't start");
      // Poll the hidden session until it answers; it stays out of the Sessions list.
      let text = "", title = "";
      for (let i = 0; i < 90; i++) {
        await new Promise(res => setTimeout(res, 1500));
        if (!document.body.contains(sh)) return;
        const d = await api("session", { id: r.id }).catch(() => null);
        if (!d || d.available === false) continue;
        const items = (d.items || []).filter(x => x.k === "ai" && (x.text || "").trim());
        if (!items.length) { if (["ended", "saved"].includes(d.state)) break; continue; }
        const raw = items[items.length - 1].text;
        const m = /\{[\s\S]*\}/.exec(raw);
        let got = null;
        try { got = JSON.parse(m ? m[0] : raw); } catch (e) { got = null; }
        title = (got && got.title) || "";
        text = (got && got.body) || (m ? "" : raw);
        if (title || text) break;
        if (["ended", "saved"].includes(d.state)) break;
      }
      if (ti && title) ti.value = title;
      if (bo && text) bo.value = text;
      if (by) by.innerHTML = text || title ? `${MARK()}Written by Claude · edit freely` : "Claude didn't return text. Try again, or run /lfg:ship.";
    } catch (e) {
      if (by) by.textContent = e.message || "Couldn't write it";
    } finally {
      btn.disabled = false;
      if (ti) ti.focus();
    }
  }
  function commitSheet() {
    const sh0 = S.ship;
    if (!sh0 || !sh0.counts.changed) return toast("Nothing to commit");
    const sh = sheet(`<div class="sheet-h"><span class="ic">${I("commit")}</span><div><h3>Commit</h3><p>${plural(sh0.counts.changed, "file")} on <b>${esc(sh0.branch)}</b> · <span style="color:var(--green)">+${sh0.adds}</span> <span style="color:var(--red)">−${sh0.dels}</span></p></div></div>
      <div class="sheet-b"><label>Message<input class="lx-field" name="title" maxlength="200"></label><label>Details (optional)<textarea class="lx-field" name="body"></textarea></label><div class="err" id="sh-err"></div></div>
      <div class="sheet-f"><span class="by"></span><span class="grow"></span><button class="btn ghost" data-x="cancel">Cancel</button><button class="btn primary" data-x="go">${I("check")}Commit</button></div>`);
    $("[data-x=cancel]", sh).onclick = closeSheet;
    $("[data-x=go]", sh).onclick = async () => {
      const title = $("[name=title]", sh).value.trim();
      if (!title) return $("[name=title]", sh).focus();
      $("[data-x=go]", sh).disabled = true;
      try { const r = await act("luxe_commit", { title, body: $("[name=body]", sh).value }); closeSheet(); toast(`${I("check")} Committed <b>${esc(r.sha)}</b> · ${esc(r.title)}`); refreshShip(true); }
      catch (e) { $("#sh-err").textContent = e.message; $("[data-x=go]", sh).disabled = false; }
    };
    {
      const d = packetFor("commit");
      const text = fillPacket(sh, "commit", d);
      packetButton(sh, "commit", text ? "Rewrite with Claude" : "Write with Claude");
    }
  }
  function prSheet(opts) {
    opts = opts || {};
    const sh0 = S.ship;
    if (!sh0) return;
    if (sh0.pr) return window.open(sh0.pr.url, "_blank");
    if (!sh0.github) return toast("This project's origin isn't on GitHub", { err: true });
    if (!sh0.gh) return toast("Install the GitHub CLI (gh) and run gh auth login to open pull requests", { err: true, ms: 6000 });
    const done = !!opts.done;
    const sh = sheet(`<div class="sheet-h"><span class="ic">${done ? I("rocket") : I("pr")}</span><div><h3>${done ? "Done: ship it" : "Create pull request"}</h3><p>${done ? "Commit, push and open the pull request in one go." : `Into <b>${esc(sh0.base)}</b> from <b>${esc(sh0.on_base ? "a new branch" : sh0.branch)}</b>`}</p></div></div>
      <div class="sheet-b" id="sh-form">
        <label>Title<input class="lx-field" name="title" maxlength="200"></label>
        <label>Description<textarea class="lx-field" name="body"></textarea></label>
        <div class="row2">${sh0.on_base ? `<label>New branch<input class="lx-field" name="branch" placeholder="lfg/what-this-does"></label>` : `<label>Branch<input class="lx-field" value="${esc(sh0.branch)}" disabled></label>`}<label class="check" style="align-self:end;height:36px"><input type="checkbox" name="draft"> Open as a draft</label></div>
        <div class="info">${I("info")}<span>${sh0.counts.changed ? `Commits ${plural(sh0.counts.changed, "changed file")}, then p` : "P"}ushes ${sh0.on_base ? "a new branch" : `<b>${esc(sh0.branch)}</b>`} to origin and opens a pull request into <b>${esc(sh0.base)}</b> on GitHub. Nothing leaves your Mac until you click ${done ? "Ship it" : "Create"}.</span></div>
        <div class="err" id="sh-err"></div>
      </div>
      <div class="sheet-f"><span class="by"></span><span class="grow"></span><button class="btn ghost" data-x="cancel">Cancel</button><button class="btn gold" data-x="go">${done ? I("rocket") + '<span class="mt">Ship it</span>' : I("pr") + '<span class="mt">Create</span>'}</button></div>`);
    $("[data-x=cancel]", sh).onclick = closeSheet;
    $("[data-x=go]", sh).onclick = async () => {
      const title = $("[name=title]", sh).value.trim();
      if (!title) return $("[name=title]", sh).focus();
      const body = $("[name=body]", sh).value, draft = $("[name=draft]", sh).checked, branch = ($("[name=branch]", sh) || {}).value || "";
      const steps = [sh0.on_base && "Make the branch", sh0.counts.changed && "Commit the changes", "Push to origin", "Open the pull request"].filter(Boolean);
      $("#sh-form").innerHTML = `<div class="steps">${steps.map((s, i) => `<div class="${i === 0 ? "now" : ""}">${s}</div>`).join("")}</div><div class="err" id="sh-err"></div>`;
      $(".sheet-f", sh).hidden = true;
      let k = 0;
      const tick = setInterval(() => { const d = $$(".steps div", sh); if (k < d.length - 1) { d[k].className = "done"; d[++k].className = "now"; } }, 1100);
      try {
        const r = await act("luxe_pr", { title, body, draft, branch });
        clearInterval(tick);
        $("#sh-form").innerHTML = `<div class="done-big"><span class="ring">${I("check")}</span><b>${r.existing ? "It already has a pull request" : "Pull request opened"}</b><span style="color:var(--muted)">${(r.steps || []).map(esc).join(" · ")}</span>${r.url ? `<a class="btn primary" href="${esc(r.url)}" target="_blank" rel="noopener">${I("pr")}Open on GitHub</a>` : ""}</div>`;
        refreshShip(true);
      } catch (e) {
        clearInterval(tick);
        $$(".steps div", sh).forEach(d => { if (d.className === "now") d.className = ""; });
        $("#sh-err").textContent = e.message;
        $(".sheet-f", sh).hidden = false;
        $("[data-x=go]", sh).remove();
      }
    };
    {
      const d = packetFor("pr");
      const text = fillPacket(sh, "pr", d);
      packetButton(sh, "pr", text ? "Rewrite with Claude" : "Write with Claude");
    }
  }
  const doneSheet = () => {
    const sh0 = S.ship;
    if (!sh0) return;
    if (!sh0.counts.changed && !sh0.ahead) return toast(`${I("check")} Nothing to ship: the branch is clean`);
    if (sh0.pr) { if (sh0.counts.changed) return commitSheet(); return window.open(sh0.pr.url, "_blank"); }
    prSheet({ done: true });
  };
  async function issueSheet(pre) {
    pre = pre || {};
    const sh = sheet(`<div class="sheet-h"><span class="ic">${I("flag")}</span><div><h3>Create Linear issue</h3><p>Filed by Claude through your Linear connection, after you confirm.</p></div></div>
      <div class="sheet-b"><label>Title<input class="lx-field" name="title" maxlength="200" value="${esc(pre.title || "")}"></label><label>Description<textarea class="lx-field" name="body">${esc(pre.desc || "")}</textarea></label>
        <div class="row2"><label>Team<select class="lx-field" name="team"><option value="">Loading…</option></select></label><label>Project (optional)<select class="lx-field" name="project"><option value=""></option></select></label></div>
        <div class="err" id="sh-err"></div></div>
      <div class="sheet-f"><span class="by"></span><span class="grow"></span><button class="btn ghost" data-x="cancel">Cancel</button><button class="btn primary" data-x="go">${I("plus")}Create issue</button></div>`);
    $("[data-x=cancel]", sh).onclick = closeSheet;
    $("[name=title]", sh).focus();
    api("linear_options").then(o => {
      const teams = o.teams || [], projects = o.projects || [];
      const sel = $("[name=team]", sh);
      if (!sel) return;
      sel.innerHTML = teams.length ? teams.map(t => `<option value="${esc(t.key)}"${t.key === o.default_team ? " selected" : ""}>${esc(t.name || t.key)} (${esc(t.key)})</option>`).join("") : `<option value="${esc(o.default_team || "")}">${esc(o.default_team || "Set a team in LFG Lite → Settings → Linear")}</option>`;
      $("[name=project]", sh).innerHTML = `<option value=""></option>` + projects.map(p => `<option>${esc(p.name)}</option>`).join("");
    }).catch(() => {});
    $("[data-x=go]", sh).onclick = async () => {
      const title = $("[name=title]", sh).value.trim();
      if (!title) return $("[name=title]", sh).focus();
      $("[data-x=go]", sh).disabled = true;
      try {
        const t = pre && pre.todo ? { id: pre.todo } : await act("todo_add", { text: title, notes: $("[name=body]", sh).value });
        const tid = t.id || (t.todo && t.todo.id);
        await act("todo_linear", { id: tid, title, description: $("[name=body]", sh).value, team: $("[name=team]", sh).value, project: $("[name=project]", sh).value });
        closeSheet();
        toast(`${I("flag")} Filing it in Linear… it'll show in your todos with its key`, { ms: 5000 });
        S.work = null; if (S.panel === "work") setTimeout(() => drawWork(true), 2500);
      } catch (e) { $("#sh-err").textContent = e.message; $("[data-x=go]", sh).disabled = false; }
    };
  }

  /* ================================================================== menus + palette */
  function menu(anchor, items) {
    $$(".menu").forEach(m => m.remove());
    const m = document.createElement("div");
    m.className = "menu";
    m.innerHTML = items.map((it, i) => it === "-" ? "<hr>" : `<button data-i="${i}">${it[0]}<span class="mi-t">${esc(it[1])}</span>${it[2] ? `<small>${esc(it[2])}</small>` : ""}</button>`).join("");
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = r.bottom + 6 + "px";
    m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8)) + "px";
    m.onclick = e => { const b = e.target.closest("[data-i]"); if (b) { m.remove(); items[+b.dataset.i][3](); } };
    setTimeout(() => document.addEventListener("mousedown", function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("mousedown", off); } }), 0);
  }
  function shipMenu(a) {
    const sh = S.ship || { counts: {} };
    menu(a, [
      [I("rocket"), "Done: commit, push & open PR", "one click", doneSheet],
      "-",
      [I("commit"), "Commit…", sh.counts.changed ? plural(sh.counts.changed, "file") : "clean", commitSheet],
      [I("pr"), sh.pr ? `View PR #${sh.pr.number}` : "Create pull request…", "", () => prSheet()],
      [I("review"), "AI review of my changes", "read-only", aiReview],
      [I("test"), "Run tests & fix", "", runTests],
      "-",
      [I("flag"), "Create Linear issue…", "", () => issueSheet()],
    ]);
  }
  function repoMenu(a) {
    const rows = S.repos.map(r => {
      const open = (S.openTabs || []).some(t => t.repo === r.id);
      return [r.id === S.repo ? I("check") : `<span class="mi-sp" aria-hidden="true"></span>`, r.name,
        r.id === S.repo ? "current" : open ? "open" : "new tab", () => openRepoTab(r.id)];
    });
    rows.push("-", [I("plus"), "New repo tab", "", () => openRepoTab("")]);
    menu(a, rows);
  }
  // Desktop: a repo is a native tab. A browser has one page, so it switches in place.
  async function openRepoTab(id) {
    const desktop = !!(window.__TAURI__ && window.__TAURI__.core);
    if (!desktop) { if (id) return switchRepo(id); return; }
    try {
      const inv = window.__TAURI__.core.invoke;
      const r = await inv("open_workspace", { repo: id || "", branch: "", path: null });
      if (id) {
        toast(r && r.existing ? `Switched to ${repoName(id)}` : `Opened ${repoName(id)} in a new tab`);
        refreshTabs();
      } else {
        S.welcome = true;
        drawWelcome();
      }
    } catch (e) { toast(String((e && e.message) || e)); }
  }
  function palette(mode) {
    closeSheet();
    const sc = document.createElement("div");
    sc.className = "scrim";
    sc.innerHTML = `<div class="pal"><div class="pal-in">${MARK()}<input id="pq" placeholder="${mode === "files" ? "Go to file…" : "Search files, run a command, or type ? to ask the agent"}" autocomplete="off"></div><div class="pal-l" id="pl"></div><div class="pal-f"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>?</kbd> ask the agent</span><span><kbd>esc</kbd> close</span></div></div>`;
    document.body.appendChild(sc);
    sc.onmousedown = e => { if (e.target === sc) sc.remove(); };
    const ACTS = [
      [MARK(), "Ask the agent…", "⌘L", () => { setPanel("agent"); $("#ta") && $("#ta").focus(); }],
      [I("plus"), "New agent session", "", newSession],
      [I("rocket"), "Done: commit, push & open PR", "", doneSheet],
      [I("commit"), "Commit…", "", commitSheet],
      [I("pr"), "Create pull request…", "", () => prSheet()],
      [I("flag"), "Create Linear issue…", "", () => issueSheet()],
      [I("review"), "AI review of my changes", "", aiReview],
      [I("test"), "Run tests & fix", "", runTests],
      [I("diff"), "Show changes", "⌘3", () => setPanel("changes")],
      [I("files"), "Show Explorer", "⌘2", () => setPanel("explorer")],
      [I("search"), "Search in files", "⌘⇧F", () => setPanel("search")],
      [I("side"), "Toggle side panel", "⌘B", () => { S.side = !S.side; layout(); }],
      ...["gold", "silver", "copper", "graphite", "green", "blue"].map(a => [`<span class="lx-sw" data-a="${a}" style="width:13px;height:13px;display:inline-block"></span>`, `Finish: ${a[0].toUpperCase() + a.slice(1)}`, "", () => setFinish(a)]),
      [I("lite"), "Switch to LFG Lite", "", () => switchToLite()],
    ];
    let items = [], at = 0;
    const score = (s, q) => { s = s.toLowerCase(); let i = 0, sc2 = 0, last = -1; for (const c of q) { const j = s.indexOf(c, i); if (j < 0) return -1; sc2 += j === last + 1 ? 3 : 1; last = j; i = j + 1; } return sc2 + (s.includes(q) ? 12 + (s.startsWith(q) ? 6 : 0) : 0) - s.length / 100; };
    const draw = () => {
      const q = $("#pq").value.trim().toLowerCase();
      const pl = $("#pl");
      if (q.startsWith("?")) {
        items = [[MARK(), `Ask: ${q.slice(1).trim() || "…"}`, "↵", () => { setPanel("agent"); if (q.slice(1).trim()) send($("#pq").value.trim().slice(1).trim()); }]];
      } else {
        const files = (q ? S.files.map(p => [p, score(base(p), q) * 2 + Math.max(0, score(p, q))]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]) : store.get("lfg.luxe.recent." + S.repo, []).map(p => [p, 1])).slice(0, 30)
          .map(([p]) => [glyph(p), base(p), dirOf(p), () => openFile(p)]);
        const acts = mode === "files" ? [] : ACTS.filter(a => !q || score(a[1], q) > 0);
        items = [...(q ? files.concat(acts) : acts.concat(files))];
        if (q && mode !== "files") items.push([MARK(), `Ask the agent: ${q}`, "", () => { setPanel("agent"); send($("#pq").value.trim()); }]);
      }
      at = Math.min(at, Math.max(0, items.length - 1));
      pl.innerHTML = items.map((it, i) => `<button class="pal-i${i === at ? " on" : ""}" data-i="${i}">${it[0]}<span>${esc(it[1])}</span><small>${esc(it[2] || "")}</small></button>`).join("") || `<div class="lx-empty">Nothing found.</div>`;
    };
    const go = i => { const it = items[i]; if (!it) return; sc.remove(); it[3](); };
    $("#pq").oninput = () => { at = 0; draw(); };
    $("#pq").onkeydown = e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % Math.max(1, items.length); draw(); const on = $(".pal-i.on"); if (on) on.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "Enter") { e.preventDefault(); go(at); }
      else if (e.key === "Escape") sc.remove();
    };
    $("#pl").onclick = e => { const b = e.target.closest("[data-i]"); if (b) go(+b.dataset.i); };
    draw();
    $("#pq").focus();
  }

  /* ================================================================== data */
  async function loadRepos() {
    const d = await api("repos").catch(() => ({}));
    S.repos = (d.repos || []).filter(r => r && r.id);
    if (!S.repos.some(r => r.id === S.repo)) S.repo = (S.repos[0] || {}).id || "";
  }
  async function loadTree() {
    const t = await api("editor_tree").catch(() => ({}));
    S.files = t.files || [];
    fileSet = null;
  }
  async function refreshShip(force) {
    if (S.shipBusy) return;                       // a slow git status must not pile up behind itself
    if (!force && Date.now() - (S.shipAt || 0) < 4000) return;
    S.shipAt = Date.now();
    S.shipBusy = true;
    const repaint = () => { drawRail(); drawStatus(); drawTop();
      if (S.panel === "changes") drawChanges();
      if (S.panel === "explorer") drawTree();
      if (!S.tabs[S.active]) drawMain(); };
    try {
      const d = await api("luxe_ship", force ? { fresh: 1 } : {}).catch(() => null);
      if (!d || d.available === false) { S.shipError = (d && d.why) || "Can't read this project right now"; repaint(); return; }
      S.shipError = "";
      const sig = JSON.stringify(d);
      if (sig !== S.shipSig) {
        S.shipSig = sig;
        S.ship = d;
        S.gst = {}; (d.files || []).forEach(f => (S.gst[f.path] = f.status));
      }
      repaint();
    } finally {
      S.shipBusy = false;
    }
  }
  async function loadSessions() {
    const d = await api("sessions").catch(() => ({}));
    S.allSessions = d.sessions || [];
    S.sessions = S.allSessions.filter(x => !x.side);
    S.threads = d.threads || [];
    S.modes = d.modes || S.modes;
    S.models = d.models || S.models;
    drawTop(); drawRail();
    if (S.panel === "sessions") drawSessions();
  }
  async function switchRepo(id) {
    if ((S.tabs.some(t => t.dirty) || edDirty()) && !confirm("You have unsaved files. Switch project anyway?")) return;
    S.repo = id; S.nav = loadNav(id);
    if (!PINNED) try { localStorage.setItem("lfg.repo", id); } catch (e) { /* */ }
    Object.keys(hosts).forEach(k => { hosts[k].remove(); delete hosts[k]; }); S.edCur = null; S.sel = null;
    const termWasOpen = $("#lx-term") && !$("#lx-term").hidden;  // the terminal follows: this repo's shells
    if (termFrame) { termFrame.remove(); termFrame = null; }
    S.tabs = []; S.active = -1; S.sid = store.get("lfg.luxe.sid." + id, ""); S.sess = null; S.ship = null; S.shipSig = ""; S.work = null; S.commands = null; S.search = { q: "", res: null };
    persist();
    await boot(true);
    if (termWasOpen) setTerm(true);
  }

  /* recent files remember where you've been */
  const _openFile = openFile;
  openFile = async function (path, opts) {  // eslint-disable-line no-func-assign
    await _openFile(path, opts);
    const k = "lfg.luxe.recent." + S.repo, r = store.get(k, []).filter(p => p !== path);
    r.unshift(path); store.set(k, r.slice(0, 20));
  };


  /* ================================================================== LFG Lite's pages, hosted in Luxe's main area
     The Editor, Reviews, Brain, Usage and the rest are Lite's own pages (/?embed=luxe#page) in Luxe's finish:
     every feature they have, nothing copied. Luxe drives them: open a file, read the selection, take its keys. */
  const PAGE = { editor: ["Editor", "files"], sessions: ["Sessions", "history"], review: ["Reviews", "review"], todos: ["Todos", "flag"],
    brainpage: ["Brain", "brain"], usage: ["Usage", "usage"], lite: ["LFG", "grid"] };
  const hosts = {};
  const pageTitle = t => (t.path === "lite" && t.title) || (PAGE[t.path] || PAGE.lite)[0];
  const waitFor = (fn, ms) => new Promise(ok => {
    const t0 = Date.now();
    (function tick() { let v = false; try { v = fn(); } catch (e) { v = false; } if (v) ok(true); else if (Date.now() - t0 > ms) ok(false); else setTimeout(tick, 60); })();
  });
  function curPath() {
    const t = S.tabs[S.active];
    if (t && t.kind === "page") return t.path === "editor" && S.edCur ? S.edCur.path : "";
    return t ? t.path : "";
  }
  function hostFor(page, hash) {
    let f = hosts[page];
    const want = "#" + (String(hash || "").replace(/^#/, "") || (page === "lite" ? "settings" : page));
    if (!f) {
      f = document.createElement("iframe");
      f.className = "host";
      f.title = (PAGE[page] || PAGE.lite)[0];
      f.src = "/?embed=luxe&repo=" + encodeURIComponent(S.repo || "") + want;  // the page shows Luxe's repo, nothing else
      f.addEventListener("load", () => wireHost(f, page));
      $("#hosts").appendChild(f);
      hosts[page] = f;
    } else if (hash) { try { if (f.contentWindow.location.hash !== want) f.contentWindow.location.hash = want; } catch (e) { /* */ } }
    return f;
  }
  async function openPage(page, hash) {
    if (!PAGE[page]) page = "lite";
    let i = S.tabs.findIndex(t => t.kind === "page" && t.path === page);
    if (i < 0) { S.tabs.push({ kind: "page", path: page }); i = S.tabs.length - 1; }
    S.active = i; persist();
    navRecord({ stack: "global", kind: "page", path: page, hash: hash || "" });
    const f = hostFor(page, hash);
    drawMain();
    const ok = await waitFor(() => {
      const d = f.contentDocument, w = f.contentWindow;
      return d && d.readyState !== "loading" && (page === "editor" ? w.lfgEditor && d.querySelector(".ed-page") : d.querySelector("#view") && !d.querySelector("#view > .loading"));
    }, 12000);
    return ok ? f.contentWindow : null;
  }
  function setFinish(a) {
    document.documentElement.dataset.accent = a;
    try { localStorage.setItem("lfg.luxe.accent", a); } catch (e) { /* */ }
    drawTop(); syncAccent();
    Object.values(hosts).forEach(f => { try { f.contentWindow.dispatchEvent(new Event("lfg-luxe-finish")); } catch (e) { /* */ } });
  }
  // Density, text size, motion, glow and sky from Settings → Appearance; Luxe is always dark graphite
  function applyLook() {
    let a = {};
    try { a = JSON.parse(localStorage.getItem("lfg.appearance") || "{}") || {}; } catch (e) { a = {}; }
    const r = document.documentElement.dataset;
    r.mode = "dark"; r.theme = "graphite";
    r.density = a.density || "comfortable"; r.text = a.text || "m"; r.motion = a.motion || "on"; r.glow = a.glow || "on";
    r.sky = a.sky === undefined ? "milkyway" : (a.sky || "none");
  }
  window.addEventListener("storage", e => {
    if (e.key === "lfg.appearance") applyLook();
    if (e.key === "lfg.luxe.accent" && e.newValue && e.newValue !== document.documentElement.dataset.accent) setFinish(e.newValue);
  });
  window.__luxeFinish = a => setFinish(a);
  // the one ⌘F search reads the file open in the Editor and jumps to a line in it
  window.__lfgCurFile = () => {
    const ed = edWin(), cur = ed && ed.lfgEditor && ed.lfgEditor.current();
    if (!cur || !cur.path) return null;
    return { path: cur.path, text: ed.lfgEditor.text ? ed.lfgEditor.text() : "" };
  };
  window.__lfgOpenAt = (path, line) => openFile(path, { line });
  function syncAccent() {
    const cs = getComputedStyle(document.documentElement);
    Object.values(hosts).forEach(f => { try { const r = f.contentDocument.documentElement; ["--m", "--m-hi", "--m-rgb"].forEach(v => r.style.setProperty(v, cs.getPropertyValue(v).trim())); } catch (e) { /* loading */ } });
  }
  function wireHost(f, page) {
    let w, d;
    try { w = f.contentWindow; d = f.contentDocument; } catch (e) { return; }
    if (!d || !d.documentElement.classList.contains("luxe-embed")) return;
    syncAccent();
    d.addEventListener("keydown", e => { if (onKey(e, page)) { e.preventDefault(); e.stopPropagation(); } }, true);
    // links to other LFG pages open where they belong in Luxe: the Editor at a file, a session in the Agent, the rest in their own tab
    const mine = h => !h || h === "#" || page === "lite" || h === "#" + page || h.startsWith("#" + page + "/");
    d.addEventListener("click", e => {
      const a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a || mine(a.getAttribute("href")) || e.metaKey || e.ctrlKey) return;
      e.preventDefault(); e.stopPropagation(); goHash(a.getAttribute("href"));
    }, true);
    let home = w.location.hash;
    w.addEventListener("hashchange", () => {
      const h = w.location.hash;
      if (mine(h)) {
        home = h;
        if (page === "review" && S.tabs[S.active] && S.tabs[S.active].path === "review") drawMain();  // the ← Reviews button
        if (page === "lite") { const t = S.tabs.find(x => x.kind === "page" && x.path === "lite"); if (t) { t.title = ""; setTimeout(() => { t.title = liteTitle(d); if (S.tabs[S.active] === t) drawMain(); }, 400); } }
        return;
      }
      w.location.hash = home;  // this tab keeps its page; the link opens where it belongs
      goHash(h);
    });
    if (page === "lite") { const t = S.tabs.find(x => x.kind === "page" && x.path === "lite"); if (t) setTimeout(() => { t.title = liteTitle(d); if (S.tabs[S.active] === t) drawMain(); }, 600); }
    if (page === "editor") {
      let tm = 0;
      const on = () => { clearTimeout(tm); tm = setTimeout(() => edSync(), 40); };
      d.addEventListener("mouseup", ev => { S.selAt = { x: ev.clientX, y: ev.clientY }; on(); });
      d.addEventListener("keyup", () => { S.selAt = null; on(); });
      d.addEventListener("scroll", () => hideSelTool(), true);
    }
  }
  function liteTitle(d) {
    const h = d.querySelector("#view h1");
    return ((h && h.textContent) || "LFG").trim().slice(0, 28);
  }
  // The terminal: Lite's terminal in a frame of its own under the main area. It stays open while you move between
  // files, diffs and pages (they shrink to make room) until you close it; the shells keep running when hidden.
  let termFrame = null;
  async function termWin() {
    const box = $("#lx-term");
    if (!box) return null;
    if (!termFrame) {
      termFrame = document.createElement("iframe");
      termFrame.className = "lx-term-f";
      termFrame.title = "Terminal";
      termFrame.src = "/?embed=luxe&term=1&repo=" + encodeURIComponent(S.repo || "") + "#terminal";  // this repo's shells
      termFrame.addEventListener("load", () => {
        try {
          const w = termFrame.contentWindow;
          syncAccent();
          w.addEventListener("keydown", e => onKey(e, "term"), true);
          // closed from inside (its ⌄ button): fold the pane too
          new w.MutationObserver(() => { if (!w.document.body.classList.contains("term-open") && !box.hidden) setTerm(false, true); })
            .observe(w.document.body, { attributes: true, attributeFilter: ["class"] });
        } catch (e) { /* not ready */ }
      });
      box.appendChild(termFrame);
    }
    await waitFor(() => termFrame.contentWindow && typeof termFrame.contentWindow.termToggle === "function", 8000);
    return termFrame.contentWindow;
  }
  function switchToLite() {
    if (window.__LFG_EDITION__) return window.__LFG_EDITION__.set("lite");
    try { localStorage.setItem("lfg.edition", "lite"); } catch (e) { /* */ }
    location.href = "/?lite";
  }
  async function setTerm(on, fromInside) {
    const box = $("#lx-term");
    if (!box) return;
    box.hidden = !on;
    store.set("lfg.luxe.term.open", !!on);
    $$("#rail [data-x=term]").forEach(b => b.classList.toggle("on", !!on));
    if (fromInside) return;
    const w = await termWin();
    if (w) { await w.termToggle(!!on); if (on) setTimeout(() => { try { termFrame.focus(); } catch (e) { /* */ } }, 50); }
  }
  async function toggleTerminal() { const box = $("#lx-term"); await setTerm(!!box && box.hidden); }
  function edWin() { const f = hosts.editor; try { return f && f.contentWindow && f.contentWindow.lfgEditor ? f.contentWindow : null; } catch (e) { return null; } }
  function edDirty() { const f = hosts.editor; try { return !!(f && f.contentDocument.querySelector(".ed-tab.dirty, .ed-tab.is-dirty")); } catch (e) { return false; } }
  const selKey = s => (s ? `${s.path}:${s.from}:${s.to}:${s.text.length}` : "");
  // What the hosted Editor shows: the file (context chip, status bar) and the selection, attached to the chat by itself
  function edSync(force) {
    const w = edWin();
    let c = null;
    try { c = w && w.lfgEditor.current ? w.lfgEditor.current() : null; } catch (e) { c = null; }
    const before = JSON.stringify([S.edCur && S.edCur.path, selKey(S.sel)]);
    S.edCur = c ? { path: c.path, line: c.line || 1 } : null;
    if (c && c.sel && c.sel.text.trim()) {
      const sel = { path: c.path, from: c.sel.from, to: c.sel.to, text: c.sel.text };
      if (force || selKey(sel) !== S.selGone) { S.sel = sel; S.selGone = ""; }
      if (S.selAt && hosts.editor && S.sel) {
        const r = hosts.editor.getBoundingClientRect(), m = $("#main").getBoundingClientRect();
        showSelTool(S.selAt.y + r.top - m.top + 16, S.selAt.x + r.left - m.left - 60);
      }
    } else hideSelTool();
    if (JSON.stringify([S.edCur && S.edCur.path, selKey(S.sel)]) !== before) { drawCtx(); drawTree(); }
    drawStatus();
  }
  // Links from anywhere (global search, Lite pages, notifications) land in the right place in Luxe
  function goHash(h) {
    h = String(h || "");
    let m;
    if (/^#editor\b/.test(h)) {
      let want = "";
      try { want = sessionStorage.getItem("lfg.editor.open") || ""; sessionStorage.removeItem("lfg.editor.open"); } catch (e) { /* */ }
      if (want) {
        let p = want, line = 0;
        if (want.trim().startsWith("{")) { try { const o = JSON.parse(want); p = String(o.path || ""); line = +o.line || 0; } catch (e) { /* */ } }
        if (p) return openFile(p, line ? { line } : {});
      }
      return openPage("editor");
    }
    if ((m = /^#sessions\/([\w-]{8,})/.exec(h))) return openSession(m[1]);
    const pg = (/^#([a-z]+)/.exec(h) || [])[1] || "";
    if (pg === "issues" || pg === "todos") return openPage("todos", h.slice(1));
    if (PAGE[pg] && pg !== "lite") return openPage(pg, h.slice(1));
    if (pg) return openPage("lite", h.slice(1));
  }
  window.addEventListener("hashchange", () => { const h = location.hash; if (h && h !== "#") { history.replaceState(null, "", location.pathname + location.search); goHash(h); } });
  // ⌘F global search (gsearch.js) runs in Luxe too: it asks through window.api and switches projects through #repo
  window.api = (view, params) => api(view, params);
  window.toastText = t => toast(esc(t));
  Object.defineProperty(window, "__lfgState", { get: () => ({ repo: S.repo, repos: S.repos }) });
  (function repoProxy() {
    const sel = document.createElement("select");
    sel.id = "repo"; sel.hidden = true;
    sel.onchange = () => openRepoTab(sel.value);  // desktop: that repo's own tab; a browser switches in place
    document.body.appendChild(sel);
    const fill = () => { sel.innerHTML = S.repos.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join(""); sel.value = S.repo; };
    setTimeout(fill, 1500); setInterval(fill, 15000);
  })();



  /* ================================================================== threads on a change
     Like review comments on GitHub, but Claude answers (and fixes, if you ask). Each thread is its own agent
     session, kept out of the Sessions list; it shows under the lines it's about, and opens as a session from there. */
  S.thr = {};            // id → the session's detail, while polled
  S.threads = [];        // from the engine: sessions with a thread (who, which lines)
  S.thrPending = [];     // threads still starting (no session id yet)
  const THR_ASK = { explain: "Explain this change: what it does, why, and anything risky about it.",
    fix: "Find and fix problems in this change. Keep the fix small, and run the relevant tests.",
    test: "Write or update tests that cover this change, run them, and fix what they catch." };
  const THR_NAME = { ask: "Question", explain: "Explain", fix: "Fix", test: "Tests" };
  const thrFolded = id => store.get("lfg.luxe.thrFold", []).includes(id);
  const thrFold = (id, on) => { const f = store.get("lfg.luxe.thrFold", []).filter(x => x !== id); if (on) f.push(id); store.set("lfg.luxe.thrFold", f.slice(-200)); };
  const threadsFor = path => S.threads.filter(x => x.thread && x.thread.path === path)
    .map(x => Object.assign({ id: x.id, title: x.title }, x.thread))
    .concat(S.thrPending.filter(x => x.path === path));
  const lnLabel = th => `${th.from !== th.to ? "Lines " + th.from + "–" + th.to : "Line " + th.from}`;
  function markChg() {
    const t = S.tabs[S.active], p = t && (t.kind === "diff" ? t.path : t.kind === "page" && t.path === "editor" ? (S.edCur || {}).path : t.kind !== "page" ? t.path : "");
    $$("#ch-list .row").forEach(r => r.classList.toggle("on", !!p && r.dataset.f === p));
  }
  function diffSel() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return null;
    const dl = $$("#diff .dl[data-ln]").filter(el => sel.containsNode(el, true));
    if (!dl.length) return null;
    return { from: +dl[0].dataset.ln, to: +dl[dl.length - 1].dataset.ln, text: dl.map(el => ({ "+": "+", "-": "-" }[el.dataset.o] || " ") + el.querySelector(".c").textContent).join("\n") };
  }
  function linesText(from, to) {
    return $$("#diff .dl[data-ln]").filter(el => +el.dataset.ln >= from && +el.dataset.ln <= to)
      .map(el => ({ "+": "+", "-": "-" }[el.dataset.o] || " ") + el.querySelector(".c").textContent).join("\n");
  }
  function anchorFor(to) {
    let last = null;
    $$("#diff .dl[data-ln]").forEach(el => { if (+el.dataset.ln <= to) last = el; });
    return last;
  }
  function wireThreads(t) {
    const diff = $("#diff");
    if (!diff) return;
    diff.onmouseup = ev => setTimeout(() => {
      if (ev.target.closest(".thr-row, .dl-add")) return;
      const s = diffSel();
      if (!s) return hideSelTool();
      const m = $("#main").getBoundingClientRect();
      chgTool(t, s, ev.clientY - m.top + 16, ev.clientX - m.left - 80);
    }, 10);
    diff.onscroll = () => hideSelTool();
    diff.onclick = e => {
      const add = e.target.closest(".dl-add");
      if (add) { const n = +add.closest(".dl").dataset.ln; return newThreadBox(t, { from: n, to: n, text: linesText(n, n) }); }
      const g = e.target.closest(".dl-thr");
      if (g) { const id = g.dataset.thr, open = thrFolded(id); thrFold(id, !open); return drawThreads(t); }
    };
    drawThreads(t);
    pollThreads(true);
  }
  function chgTool(t, s, top, left) {
    hideSelTool();
    const main = $("#main").getBoundingClientRect();
    const tool = document.createElement("div");
    tool.className = "seltool metal";
    tool.style.top = Math.max(40, Math.min(top, main.height - 60)) + "px";
    tool.style.left = Math.max(8, Math.min(left, main.width - 420)) + "px";
    tool.innerHTML = `<span class="lbl">${lnLabel(s)}</span><span class="sep"></span><button data-a="ask">${I("chat")}Comment</button><button data-a="explain">${I("bulb")}Explain</button><button data-a="fix">${I("wand")}Fix</button><button data-a="test">${I("test")}Test</button>`;
    $("#main").appendChild(tool);
    tool.onmousedown = e => e.preventDefault();
    tool.onclick = e => {
      const a = e.target.closest("[data-a]");
      if (!a) return;
      hideSelTool();
      if (a.dataset.a === "ask") return newThreadBox(t, s);
      startThread(t, s, a.dataset.a);
    };
  }
  // GitHub's "add a comment" box, under the lines; Claude answers it
  function newThreadBox(t, s) {
    $$(".thr-row.new").forEach(x => x.remove());
    const at = anchorFor(s.to);
    if (!at) return;
    const row = document.createElement("div");
    row.className = "thr-row new";
    row.innerHTML = `<div class="thr-card">
      <div class="thr-top">${MARK()}<b>Ask Claude about ${lnLabel(s).toLowerCase()}</b></div>
      <textarea class="thr-new" rows="3" placeholder="Ask a question, or say what to change…"></textarea>
      <div class="thr-acts"><button class="btn sm ghost" data-k="explain">${I("bulb")}Explain</button><button class="btn sm ghost" data-k="fix">${I("wand")}Fix</button><button class="btn sm ghost" data-k="test">${I("test")}Test</button>
        <span class="grow"></span><button class="btn sm ghost" data-k="cancel">Cancel</button><button class="btn sm ai" data-k="ask">${MARK()}Comment</button></div></div>`;
    at.after(row);
    const ta = $(".thr-new", row);
    ta.focus();
    try { window.getSelection().removeAllRanges(); } catch (e) { /* */ }
    const go = k => {
      if (k === "cancel") return row.remove();
      if (k === "ask" && !ta.value.trim()) return ta.focus();
      row.remove();
      startThread(t, s, k, k === "ask" ? ta.value.trim() : (ta.value.trim() ? THR_ASK[k] + "\n\n" + ta.value.trim() : ""));
    };
    row.onclick = e => { const b = e.target.closest("[data-k]"); if (b) go(b.dataset.k); };
    ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go("ask"); if (e.key === "Escape") row.remove(); };
  }
  async function startThread(t, s, kind, q) {
    hideSelTool();
    try { window.getSelection().removeAllRanges(); } catch (e) { /* */ }
    const what = q || THR_ASK[kind];
    const text = `${what}\n\nAbout my uncommitted change to \`${t.path}\`, ${lnLabel(s).toLowerCase()}:\n\`\`\`diff\n${(s.text || linesText(s.from, s.to)).slice(0, 8000)}\n\`\`\``;
    const th = { path: t.path, from: s.from, to: s.to, kind, q: what };
    const pend = Object.assign({ id: "", at: Date.now() }, th);
    S.thrPending.push(pend);
    drawThreads(t);
    try {
      const r = await act("sess_start", { text, mode: kind === "fix" || kind === "test" ? "acceptEdits" : "default", model: store.get("lfg.luxe.model", ""), thread: th });
      S.threads.push({ id: r.id, title: "", thread: th });
    } catch (e) { fail(e); }
    S.thrPending = S.thrPending.filter(x => x !== pend);
    drawThreads(t);
    pollThreads(true);
  }
  function thrBody(th) {
    const d = S.thr[th.id], items = (d && d.items) || [];
    let seenFirst = false, steps = 0;
    const out = [];
    const flush = () => { if (steps) out.push(`<div class="thr-steps">${I("check")}${plural(steps, "step")}</div>`); steps = 0; };
    items.forEach(it => {
      if (it.k === "me") {
        if (!seenFirst) { seenFirst = true; return; }
        flush();
        out.push(`<div class="thr-c me"><div class="who"><span class="av you">Y</span><b>You</b></div><div class="tx">${esc(String(it.text || "").split(CTX_MARK)[0])}</div></div>`);
        return;
      }
      if (it.k === "tool") { steps++; return; }
      if (it.k === "ai" && (it.text || "").trim()) {
        flush();
        out.push(`<div class="thr-c ai"><div class="who"><span class="av">${MARK()}</span><b>Claude</b></div><div class="tx msg-ai">${md(it.text)}</div></div>`);
      }
    });
    flush();
    return out.join("");
  }
  function lastWords(th) {
    const items = ((S.thr[th.id] || {}).items || []).filter(i => i.k === "ai" && (i.text || "").trim());
    const t = items.length ? items[items.length - 1].text : th.q;
    return String(t || "").replace(/[`*#>_]/g, "").replace(/\s+/g, " ").slice(0, 140);
  }
  function drawThreads(t) {
    const diff = $("#diff");
    if (!diff) return;
    const list = threadsFor(t.path);
    $$(".thr-row:not(.new)", diff).forEach(x => x.remove());
    $$(".dl.thr-on", diff).forEach(x => x.classList.remove("thr-on"));
    $$(".dl .dl-thr", diff).forEach(x => x.remove());
    list.forEach(th => $$(".dl[data-ln]", diff).forEach(x => { const n = +x.dataset.ln; if (n >= th.from && n <= th.to) x.classList.add("thr-on"); }));
    list.forEach(th => {
      const at = anchorFor(th.to);
      if (!at) return;
      const key = th.id || "p" + th.at;
      const d = S.thr[th.id], st = !th.id ? "starting" : d ? d.state : "starting", pend = d && (d.pending || []).length;
      const busyNow = st === "working" || st === "starting";
      const folded = th.id && thrFolded(th.id) && !busyNow && !pend;
      const g = document.createElement("button");
      g.className = "dl-thr" + (folded ? " folded" : "");
      g.dataset.thr = key;
      g.title = folded ? "Show the thread" : "Hide the thread";
      g.innerHTML = I("chat");
      at.querySelector(".g").appendChild(g);
      const row = document.createElement("div");
      row.className = "thr-row" + (folded ? " folded" : "");
      row.dataset.key = key;
      row.innerHTML = `<div class="thr-card${busyNow ? " live" : ""}">
        <div class="thr-top"><button class="thr-fold" data-fold="${esc(key)}" title="${folded ? "Show" : "Hide"}">${I("chev")}</button>${MARK()}<b>${esc(THR_NAME[th.kind] || "Question")}</b><span class="thr-ln">${lnLabel(th)}</span>
          <span class="st ${esc(st)}">${esc(stateWord(st))}</span>${folded ? `<span class="thr-peek">${esc(lastWords(th))}</span>` : ""}<span class="grow"></span>
          ${th.id ? `<button class="icon-btn" data-open="${esc(th.id)}" title="Open as a session">${I("side")}</button><button class="icon-btn" data-del="${esc(th.id)}" title="Delete this thread and its session">${I("trash")}</button>` : ""}</div>
        ${folded ? "" : `<div class="thr-c me first"><div class="who"><span class="av you">Y</span><b>You</b></div><div class="tx">${esc(th.q)}</div></div>
        ${thrBody(th)}
        ${busyNow ? `<div class="thr-wait"><span class="shimmer">${st === "starting" ? "Starting…" : "Claude is working…"}</span></div>` : ""}
        ${pend ? `<div class="thr-pend">${I("lock")}Claude needs your OK to go on<button class="btn sm ai" data-open="${esc(th.id)}">${MARK()}Answer</button></div>` : ""}
        ${th.id ? `<div class="thr-replybar"><input class="thr-reply" data-reply="${esc(th.id)}" placeholder="Reply to Claude…" autocomplete="off">${th.kind === "explain" || th.kind === "ask" ? `<button class="btn sm ghost" data-fixit="${esc(th.id)}">${I("wand")}Fix it</button>` : ""}</div>` : ""}`}
      </div>`;
      at.after(row);
    });
    diff.onkeydown = async e => {
      const r = e.target.closest("[data-reply]");
      if (!r || e.key !== "Enter" || !r.value.trim()) return;
      await thrSay(r.dataset.reply, r.value.trim(), r);
    };
    $$(".thr-row:not(.new)", diff).forEach(row => row.onclick = async e => {
      const o = e.target.closest("[data-open]"), del = e.target.closest("[data-del]"), f = e.target.closest("[data-fold]"), fx = e.target.closest("[data-fixit]");
      if (o) return openSession(o.dataset.open);
      if (f) { thrFold(f.dataset.fold, !thrFolded(f.dataset.fold)); return drawThreads(t); }
      if (fx) return thrSay(fx.dataset.fixit, "Go ahead and fix it. Keep the change small, and run the relevant tests.");
      if (del) {
        if (!confirm("Delete this thread? Its session is ended if it's running, then moved to LFG's trash (~/.lfg/trash/sessions).")) return;
        try { await act("thread_delete", { id: del.dataset.del }); } catch (err) { return fail(err); }
        S.threads = S.threads.filter(x => x.id !== del.dataset.del);
        delete S.thr[del.dataset.del];
        drawThreads(t);
      }
    });
  }
  async function thrSay(id, text, input) {
    if (input) { input.value = ""; input.disabled = true; }
    try {
      const d = S.thr[id];
      if (!d || !live(d.state)) await act("sess_resume", { id });
      await act("sess_say", { id, text });
    } catch (err) { fail(err); }
    if (input) input.disabled = false;
    thrFold(id, false);
    pollThreads(true);
  }
  let thrTimer = 0;
  async function pollThreads(now) {
    clearTimeout(thrTimer);
    const t = S.tabs[S.active];
    if (!t || t.kind !== "diff" || !$("#diff")) return;
    const list = threadsFor(t.path).filter(x => x.id);
    let busyAny = S.thrPending.some(x => x.path === t.path), changed = false;
    if (!document.hidden || now) {
      await Promise.all(list.map(async th => {
        try {
          const d = await api("session", { id: th.id });
          if (!d || d.available === false) return;
          const sig = (d.items || []).length + d.state + (d.pending || []).length;
          if ((S.thr[th.id] || {}).sig !== sig) { d.sig = sig; S.thr[th.id] = d; changed = true; }
          if (["working", "starting"].includes(d.state)) busyAny = true;
        } catch (e) { /* gone */ }
      }));
    }
    if ((changed || now) && S.tabs[S.active] === t && !$(".thr-reply:focus")) drawThreads(t);
    if (list.length || busyAny) thrTimer = setTimeout(pollThreads, busyAny ? 1500 : 6000);
  }

  /* ------------------------------------------------------------------ back / forward
     Two stacks, like VS Code: the Editor keeps its own cursor/file history; Luxe keeps a separate stack of
     places (panel, session, page, diff) for everywhere else. ⌘[ / ⌘] follows the stack of where you are now. */
  function navState(tab) {
    if (!tab) return null;
    if (tab.kind === "diff") return { stack: "global", kind: "diff", path: tab.path };
    if (tab.kind === "page") return { stack: "global", kind: "page", path: tab.path, hash: tab.hash || "" };
    return { stack: "global", kind: "home" };
  }
  function navRecord(entry, replace) {
    if (!entry || S.navRestoring) return;
    const st = S.nav;
    if (replace) {
      if (st.items.length) st.items[st.at] = entry;
    } else {
      const cur = JSON.stringify(st.items[st.at]);
      if (cur === JSON.stringify(entry)) return;
      st.items = st.items.slice(0, st.at + 1);
      st.items.push(entry);
      if (st.items.length > NAV_MAX) st.items.shift();
      st.at = st.items.length - 1;
    }
    store.set("lfg.luxe.nav." + S.repo, { items: st.items.slice(-NAV_MAX), at: st.at });
  }
  function navGo(entry) {
    if (!entry) return;
    S.navRestoring = true;
    try {
      if (entry.kind === "diff") return openDiff(entry.path);
      if (entry.kind === "page") return openPage(entry.path, entry.hash || "");
      if (entry.kind === "panel") return drawNavPanel(entry.panel);
      if (entry.kind === "session") return openSession(entry.id);
      return goHome();
    } finally {
      setTimeout(() => { S.navRestoring = false; }, 0);
    }
  }
  function navStep(dir) {
    const st = S.nav;
    const next = st.at + dir;
    if (next < 0 || next >= st.items.length) return false;
    st.at = next;
    store.set("lfg.luxe.nav." + S.repo, { items: st.items.slice(-NAV_MAX), at: st.at });
    navGo(st.items[st.at]);
    return true;
  }
  /* ================================================================== keys, resizing, polling */
  document.addEventListener("keydown", e => onKey(e, ""));
  // A key from Luxe itself (host "") or from a hosted LFG page; true when Luxe took it
  function onKey(e, host) {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (e.key === "Escape") { hideSelTool(); if (host) return false; if ($(".scrim")) { closeSheet(); $$(".scrim").forEach(s => s.remove()); } $$(".menu").forEach(m => m.remove()); return false; }
    if (!mod || e.altKey) return false;
    if (k === "[" || k === "]") {
      const dir = k === "[" ? -1 : 1;
      const ed = edWin();
      // The Editor keeps its own history while you're in it; outside it, Luxe's global stack navigates.
      if (host === "editor" && ed && ed.lfgEditor && ed.lfgEditor.active()) {
        const moved = dir < 0 ? ed.lfgEditor.back() : ed.lfgEditor.forward();
        if (moved) { e.preventDefault(); return true; }
      }
      if (navStep(dir)) { e.preventDefault(); return true; }
      if (host) return false;  // let Lite's own history handle it (embedded pages)
      return false;
    }
    if (host) {  // the hosted page keeps its own keys: ⌘F finds in the Editor, ⌘S saves, ⌘W closes its file, ⌘P is the Editor's
      if (k === "f" && e.shiftKey && host !== "editor") return false;
      if (!["k", "j", "b", "l", "1", "2", "3", "f", "enter", "`"].includes(k)) return false;
    }
    if (k === "f" && !e.shiftKey) {
      e.preventDefault();
      const inFile = host === "editor" || (S.tabs[S.active] || {}).path === "editor";
      if (window.__lfgGlobalSearch) window.__lfgGlobalSearch.open(inFile && edWin() ? { kind: "file" } : {});
      return true;
    }
    if (k === "`" || e.code === "Backquote") { e.preventDefault(); toggleTerminal(); return true; }
    if (k === "k") { e.preventDefault(); palette(); }
    else if (k === "p") { e.preventDefault(); palette("files"); }
    else if (k === "b") { e.preventDefault(); S.side = !S.side; layout(); }
    else if (k === "l") { e.preventDefault(); if (host === "editor") edSync(true); setPanel("agent"); $("#ta") && $("#ta").focus(); }
    else if (k === "f" && e.shiftKey) { e.preventDefault(); setPanel("search"); }
    else if (k === "1") { e.preventDefault(); setPanel("agent"); }
    else if (k === "2") { e.preventDefault(); setPanel("explorer"); }
    else if (k === "3") { e.preventDefault(); setPanel("changes"); }
    else if (k === "w" && S.tabs[S.active]) { e.preventDefault(); closeTab(S.active); }
    else if (k === "enter" && e.shiftKey) { e.preventDefault(); doneSheet(); }
    else return false;
    return true;
  }
  window.addEventListener("beforeunload", e => { if (S.tabs.some(t => t.dirty) || edDirty()) { e.preventDefault(); e.returnValue = ""; } });
  const clampSide = w => Math.round(Math.max(280, Math.min(720, w, window.innerWidth - 56 - 560)));
  window.addEventListener("resize", () => { const w = clampSide(S.sideW); if (w !== S.sideW) { S.sideW = w; $("#lx").style.setProperty("--side-w", w + "px"); } });
  (function resizer() {
    const h = $("#resize");
    h.onmousedown = e => {
      e.preventDefault();
      h.classList.add("drag");
      document.body.classList.add("lx-dragging");
      const x0 = e.clientX, w0 = S.sideW;
      const mv = ev => { S.sideW = clampSide(w0 + ev.clientX - x0); $("#lx").style.setProperty("--side-w", S.sideW + "px"); };
      const up = () => { h.classList.remove("drag"); document.body.classList.remove("lx-dragging"); store.set("lfg.luxe.sideW", S.sideW); document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); };
      document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up);
    };
  })();
  function poll() {
    const fast = busy() || S.sending;
    if (S.sid && !document.hidden) loadSession(false);
    setTimeout(poll, fast ? 1200 : 4000);
  }
  setInterval(() => { if (!document.hidden) { refreshShip(); loadSessions(); } }, 12000);
  setInterval(() => { if (!document.hidden) api("desktop_status").then(d => { if (d && d.limits) { S.limits = d.limits; drawTop(); } }).catch(() => {}); }, 60000);
  window.addEventListener("focus", () => { refreshShip(true); refreshTabs(); });
  if (window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen) {
    const ev = window.__TAURI__.event;
    ev.listen("lfg-workspaces-changed", e => { S.openTabs = (e && e.payload) || []; refreshTabs(); }).catch(() => {});
    ev.listen("lfg-welcome", () => { if (!(window.__LFG_DESKTOP_WORKSPACE__ || {}).repo) { S.welcome = true; drawWelcome(); } }).catch(() => {});
  }
  async function refreshTabs() {
    if (!(window.__LFG_DESKTOP__ && window.__TAURI__ && window.__TAURI__.core)) return;
    try {
      const tabs = await window.__TAURI__.core.invoke("list_workspaces") || [];
      S.openTabs = tabs;
      const own = (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo || "";
      if (!own) {
        // The main window is the welcome tab, as in Lite: projects open in tabs of their own, so it never turns
        // into a second copy of one of them
        if (!S.welcome) { S.welcome = true; drawWelcome(); }
      }
    } catch (e) { /* older shell */ }
  }

  /* ================================================================== start */
  async function boot(again) {
    applyLook();
    if (window.__TAURI__) document.documentElement.classList.add("tauri");
    try { localStorage.setItem("lfg.edition", "luxe"); } catch (e) { /* */ }
    if (!again) await loadRepos();
    if (!again) loadModels(false);
    // Which repos are open in their own tabs? With none, Luxe opens the welcome page, not the first repo.
    S.openTabs = [];
    if (window.__LFG_DESKTOP__ && window.__TAURI__ && window.__TAURI__.core) {
      try { S.openTabs = await window.__TAURI__.core.invoke("list_workspaces") || []; } catch (e) { S.openTabs = []; }
    }
    const own = (window.__LFG_DESKTOP_WORKSPACE__ || {}).repo || "";
    // The welcome tab is a desktop idea: a browser has one page, so it just opens the repo it knows.
    S.welcome = !!window.__LFG_DESKTOP__ && !own && S.openTabs.length === 0;
    if (!S.welcome && !own && S.openTabs.length && !S.openTabs.some(t => t.repo === S.repo)) S.repo = S.openTabs[0].repo;
    layout();
    if (!$("#mview")) $("#main").innerHTML = `<div class="mview" id="mview"></div><div class="hosts" id="hosts"></div><div class="lx-term" id="lx-term" hidden><div class="lx-term-grip" id="lx-term-grip" title="Drag to resize"></div></div>`;
    (function termGrip() {
      const g = $("#lx-term-grip"), box = $("#lx-term");
      if (!g || g.dataset.on) return;
      g.dataset.on = "1";
      box.style.setProperty("--lx-term-h", Math.max(140, store.get("lfg.luxe.term.h", 280)) + "px");
      g.onmousedown = e => {
        e.preventDefault();
        document.body.classList.add("lx-dragging", "lx-vdrag");
        const y0 = e.clientY, h0 = box.getBoundingClientRect().height;
        let h = h0;
        const mv = ev => { h = Math.round(Math.max(120, Math.min(window.innerHeight - 200, h0 + y0 - ev.clientY))); box.style.setProperty("--lx-term-h", h + "px"); };
        const up = () => { document.body.classList.remove("lx-dragging", "lx-vdrag"); store.set("lfg.luxe.term.h", h); document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); };
        document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up);
      };
      if (store.get("lfg.luxe.term.open", false)) setTimeout(() => setTerm(true), 400);
    })();
    drawTop(); drawRail(); drawStatus();
    if (S.welcome) { drawWelcome(); return; }
    if (!PINNED) try { localStorage.setItem("lfg.repo", S.repo); } catch (e) { /* */ }
    $("#mview").innerHTML = `<div class="home"><div class="home-in" style="align-items:center">${MARK("mark")}<span class="shimmer">Opening ${esc(repoName())}…</span></div></div>`;
    await Promise.all([loadTree(), refreshShip(true), loadSessions()]);
    api("desktop_status").then(d => { if (d && d.limits) { S.limits = d.limits; drawTop(); } }).catch(() => {});
    if (!again) S.sid = store.get("lfg.luxe.sid." + S.repo, "");
    if (!S.sid && S.panel === "agent") S.panel = "explorer";
    if (S.sid) await loadSession(true);
    const pages = store.get("lfg.luxe.pages." + S.repo, []).filter(p => PAGE[p]);
    S.active = -1; drawMain();
    for (const p of pages.slice(0, 6)) S.tabs.push({ kind: "page", path: p });
    if (pages.length) openPage(pages[0]);
    drawPanel(); drawTop();
    if (!again) poll();
  }
  /* LFG Desktop: a notification (or another tab) sends a page; in Luxe a session link opens that session */
  (function desktopLinks() {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    const go = async (href, repo) => {
      if (repo && repo !== S.repo && S.repos.some(r => r.id === repo)) await switchRepo(repo);
      const m = /^#sessions\/([\w-]{8,})/.exec(String(href || ""));
      if (m) openSession(m[1]);
    };
    ev.listen("lfg-notification-click", e => { const p = (e && e.payload) || {}; go(p.href, p.repo); }).catch(() => {});
    ev.listen("lfg-go", e => go(e && e.payload)).catch(() => {});
  })();
  window.__luxe = { S, openPage, switchRepo, openSession, openFile: (p, o) => openFile(p, o), openDiff, palette, setPanel, commitSheet, prSheet, issueSheet };  // for scripts and debugging
  boot();
})();
