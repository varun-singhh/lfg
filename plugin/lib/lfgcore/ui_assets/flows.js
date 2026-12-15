/* LFG Flows — the Luxe workflow builder.
   A visual canvas for flight decks: ticket → agent → test → review → ship, with a model, mode, tools and
   settings per node. The engine lives in lfgcore/workflows.py; this file is the editor and the run view.

   Design rules (same as Luxe):
   - graphite surfaces, small corners, metal only where AI acts (agent nodes, Run).
   - Everything local: workflows are saved to ~/.lfg/workflows by the engine.
   - No inline scripts, no external resources.
*/
(function () {
  "use strict";
  if (window.LuxeFlow) return;

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => "n" + Math.random().toString(16).slice(2, 10);
  const headers = extra => Object.assign({ "X-LFG": "1" },
    window.__LFG_DESKTOP_TOKEN__ ? { "X-LFG-Desktop": window.__LFG_DESKTOP_TOKEN__ } : {}, extra || {});
  const repoOf = () => (window.__luxe && window.__luxe.S && window.__luxe.S.repo) || "";
  async function api(view, params) {
    const q = new URLSearchParams(Object.assign({ repo: repoOf() }, params || {}));
    const r = await fetch(`/api/${view}?${q}`, { headers: headers() });
    const d = await r.json();
    if (d && d.error) throw new Error(d.error);
    return d;
  }
  async function act(what, body) {
    const r = await fetch(`/api/save/${what}`, { method: "POST", headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(Object.assign({ repo: repoOf() }, body || {})) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.why || d.error || "That didn't work");
    return d;
  }
  const toast = (msg, err) => {
    if (window.__luxe && window.__luxe.S) {
      const t = document.createElement("div");
      t.className = "toast" + (err ? " err" : "");
      t.textContent = msg;
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 4200);
      return;
    }
    console.log(msg);
  };
  const fail = e => toast(e && e.message ? e.message : String(e), true);

  /* ------------------------------------------------------------------ node catalogue */
  const CATS = [
    ["Triggers", [
      ["trigger.manual", "Manual", "Run from here"],
      ["trigger.issue", "Issue", "Linear / GitHub issue"],
      ["trigger.schedule", "Schedule", "Cron (stored)"],
    ]],
    ["AI", [
      ["agent", "Agent", "Claude Code session"],
      ["review", "AI review", "Read-only review"],
      ["decision", "Decision", "Route on a condition"],
    ]],
    ["Checks", [
      ["test", "Test", "Run the test suite"],
      ["ci", "CI status", "GitHub Actions"],
      ["docker", "Docker", "Build / test / ps"],
    ]],
    ["Ship", [
      ["git.commit", "Commit", "Local commit"],
      ["git.pr", "Pull request", "Push + open PR"],
      ["deploy", "Deploy", "Your command"],
    ]],
    ["Flow", [
      ["human", "Approval", "Ask a person"],
      ["parallel", "Parallel", "Fan out"],
      ["subflow", "Subflow", "Run a flow"],
      ["notify", "Notify", "Tell yourself"],
      ["http", "HTTP", "GET / POST"],
      ["end", "End", "Stop this branch"],
    ]],
  ];
  const TYPES = {};
  for (const [cat, items] of CATS) for (const [type, name, desc] of items) TYPES[type] = { type, name, desc, cat };
  const ICON = {
    "trigger.manual": "play", "trigger.issue": "flag", "trigger.schedule": "history",
    agent: "spark", review: "review", decision: "fork", test: "test", ci: "check", docker: "box",
    "git.commit": "commit", "git.pr": "pr", deploy: "rocket", human: "lock", parallel: "swap",
    subflow: "flow", notify: "bell", http: "globe", end: "stop",
  };
  const isAI = t => t === "agent" || t === "review";
  const isTrigger = t => t.startsWith("trigger.");

  const DEFAULT = {
    agent: { prompt: "Work on {{issue}}. Plan, then implement it test-first.", mode: "acceptEdits", model: "", title: "" },
    review: { prompt: "Review the changes on this branch like a senior engineer. Report findings with file:line and a concrete fix. Do not edit files.", model: "", mode: "plan" },
    test: { command: "" },
    ci: { branch: "" },
    docker: { action: "build", tag: "", dockerfile: "" },
    "git.commit": { message: "" },
    "git.pr": { title: "", body: "", base: "", draft: false, confirmed: false },
    deploy: { command: "", confirmed: false },
    human: { prompt: "Approve this step?", choices: ["Approve", "Reject"] },
    parallel: { count: 2 },
    subflow: { workflow: "" },
    notify: { title: "LFG", body: "{{nodes.previous.output}}" },
    http: { url: "https://", method: "GET" },
    decision: { left: "{{nodes.previous.output}}", op: "contains", right: "" },
    "trigger.issue": { issue: "", title: "", url: "" },
    "trigger.schedule": { cron: "0 9 * * 1-5" },
    "trigger.manual": {},
    end: {},
  };

  /* ------------------------------------------------------------------ state */
  const S = {
    open: false, wf: null, selected: null, selectedEdge: null, dirty: false,
    zoom: 1, pan: { x: 0, y: 0 }, list: [], runs: [], run: null, runTimer: 0,
    undo: [], redo: [], drag: null, connect: null, panStart: null, search: "",
  };

  function blankWorkflow() {
    const id = "wf_" + Math.random().toString(16).slice(2, 12);
    return {
      v: 1, id, name: "Untitled flight deck", description: "", scope: "repo", repo: repoOf(),
      nodes: [], edges: [], settings: { max_parallel: 2, stop_on_fail: true }, tags: [],
    };
  }

  const TEMPLATES = [
    {
      name: "Issue → PR", description: "Plan, build, test, review and open a pull request from an issue.",
      nodes: [
        { type: "trigger.issue", x: 40, y: 180, name: "Issue" },
        { type: "agent", x: 290, y: 60, name: "Plan", config: { prompt: "Read issue {{issue}} and write a short implementation plan. Do not edit files yet.", mode: "plan" } },
        { type: "agent", x: 550, y: 60, name: "Build", config: { prompt: "Implement the plan for {{issue}}, test-first. Keep the change small.", mode: "acceptEdits" } },
        { type: "test", x: 810, y: 60, name: "Test" },
        { type: "review", x: 810, y: 250, name: "Review" },
        { type: "git.commit", x: 1070, y: 60, name: "Commit", config: { message: "" } },
        { type: "git.pr", x: 1070, y: 250, name: "Open PR", config: { confirmed: false } },
        { type: "end", x: 1310, y: 150, name: "Done" },
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4, "always"], [4, 5], [5, 6], [6, 7]],
    },
    {
      name: "Fix & prove", description: "An agent fixes a bug, then tests run; loop back on failure.",
      nodes: [
        { type: "trigger.manual", x: 40, y: 140, name: "Start" },
        { type: "agent", x: 290, y: 140, name: "Fix", config: { prompt: "Fix the bug described here: {{input}}", mode: "acceptEdits" } },
        { type: "test", x: 560, y: 140, name: "Test" },
        { type: "human", x: 810, y: 140, name: "Approve" },
        { type: "end", x: 1050, y: 140, name: "Done" },
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4]],
    },
    {
      name: "Nightly review", description: "Every morning, review the branch and notify with findings.",
      nodes: [
        { type: "trigger.schedule", x: 40, y: 140, name: "9am weekdays" },
        { type: "review", x: 300, y: 140, name: "Review" },
        { type: "notify", x: 580, y: 140, name: "Notify", config: { title: "Nightly review", body: "{{nodes.review.output}}" } },
      ],
      edges: [[0, 1], [1, 2]],
    },
    {
      name: "Parallel agents", description: "Two agents explore the same problem, then a third picks the best.",
      nodes: [
        { type: "trigger.manual", x: 40, y: 180, name: "Start" },
        { type: "parallel", x: 250, y: 180, name: "Fan out" },
        { type: "agent", x: 470, y: 60, name: "Approach A", config: { prompt: "Solve {{input}} with approach A.", mode: "plan" } },
        { type: "agent", x: 470, y: 300, name: "Approach B", config: { prompt: "Solve {{input}} with approach B.", mode: "plan" } },
        { type: "agent", x: 740, y: 180, name: "Choose", config: { prompt: "Pick the better approach and implement it.\nA: {{nodes.agentA.output}}\nB: {{nodes.agentB.output}}", mode: "acceptEdits" } },
        { type: "end", x: 1000, y: 180, name: "Done" },
      ],
      edges: [[0, 1], [1, 2], [1, 3], [2, 4], [3, 4], [4, 5]],
    },
  ];

  /* ------------------------------------------------------------------ workflow ops */
  function snapshot() {
    if (!S.wf) return;
    S.undo.push(JSON.stringify(S.wf));
    if (S.undo.length > 60) S.undo.shift();
    S.redo.length = 0;
    S.dirty = true;
  }
  function restore(blob) {
    S.wf = JSON.parse(blob);
    S.selected = null; S.selectedEdge = null;
    draw();
  }
  function undo() { if (!S.undo.length) return; S.redo.push(JSON.stringify(S.wf)); restore(S.undo.pop()); S.dirty = true; }
  function redo() { if (!S.redo.length) return; S.undo.push(JSON.stringify(S.wf)); restore(S.redo.pop()); S.dirty = true; }
  function node(id) { return (S.wf && S.wf.nodes || []).find(n => n.id === id); }
  function edgeId(e) { return `${e.from}>${e.to}>${e.on || "success"}`; }

  function addNode(type, x, y, name) {
    snapshot();
    const n = { id: uid(), type, name: name || TYPES[type].name, x: Math.round(x), y: Math.round(y),
      config: JSON.parse(JSON.stringify(DEFAULT[type] || {})), model: "", mode: "", timeout: 1800, retries: 0,
      continue_on_error: false };
    if (type === "agent") { n.model = ""; n.mode = n.config.mode || "default"; }
    S.wf.nodes.push(n);
    S.selected = n.id; S.selectedEdge = null;
    draw();
    return n;
  }
  function deleteSelected() {
    if (!S.wf) return;
    if (S.selectedEdge) {
      snapshot();
      const [f, t, on] = S.selectedEdge.split(">");
      S.wf.edges = S.wf.edges.filter(e => edgeId(e) !== S.selectedEdge);
      S.selectedEdge = null;
      return draw();
    }
    if (!S.selected) return;
    snapshot();
    S.wf.nodes = S.wf.nodes.filter(n => n.id !== S.selected);
    S.wf.edges = S.wf.edges.filter(e => e.from !== S.selected && e.to !== S.selected);
    S.selected = null;
    draw();
  }
  function connect(from, to, on) {
    if (from === to) return;
    const exists = S.wf.edges.some(e => e.from === from && e.to === to && (e.on || "success") === (on || "success"));
    if (exists) return;
    snapshot();
    S.wf.edges.push({ from, to, on: on || "success" });
    draw();
  }

  /* ------------------------------------------------------------------ persistence */
  async function loadList() {
    try {
      const d = await api("workflows");
      S.list = d.workflows || [];
    } catch (e) {
      try { const d = await api("workflow_list"); S.list = d.workflows || []; } catch (e2) { S.list = []; }
    }
  }
  async function loadWorkflow(id) {
    const d = await api("workflow", { id });
    S.wf = d.workflow || d;
    if (!S.wf.nodes) S.wf.nodes = [];
    if (!S.wf.edges) S.wf.edges = [];
    if (!S.wf.settings) S.wf.settings = { max_parallel: 2 };
    S.dirty = false; S.selected = null; S.undo = []; S.redo = [];
    draw();
  }
  async function save() {
    if (!S.wf) return;
    try {
      const d = await act("workflow_save", { workflow: S.wf });
      if (!d || !d.workflow) throw new Error((d && d.why) || "Couldn't save the flow");
      S.wf = d.workflow;
      S.dirty = false;
      toast("Saved");
      loadList();
    } catch (e) { fail(e); }
  }
  async function run(params) {
    if (!S.wf) return;
    await save();
    try {
      const d = await act("workflow_run", { id: S.wf.id, params: params || {} });
      S.run = { id: (d && (d.run || d.run_id || d.id)) || "", since: 0 };
      openRunPanel();
      pollRun(true);
    } catch (e) { fail(e); }
  }
  async function cancelRun() {
    if (!S.run) return;
    try { await act("workflow_cancel", { run: S.run.id }); } catch (e) { fail(e); }
    pollRun(true);
  }
  async function resumeRun(choice, confirm) {
    if (!S.run) return;
    try { await act("workflow_resume", { run: S.run.id, choice: choice || "", confirm: !!confirm }); } catch (e) { fail(e); }
    pollRun(true);
  }
  async function pollRun(now) {
    clearTimeout(S.runTimer);
    if (!S.run || !S.open) return;
    try {
      const d = await api("workflow_run", { id: S.run.id, since: S.run.since || 0 });
      const r = d.run || d;
      S.run.data = r;
      S.run.since = (r.log || []).length;
      renderRun();
      drawRunBadges();
      if (["running", "waiting"].includes(r.status)) S.runTimer = setTimeout(() => pollRun(false), r.status === "waiting" ? 2500 : 1200);
    } catch (e) {
      S.runTimer = setTimeout(() => pollRun(false), 3000);
    }
  }

  /* ------------------------------------------------------------------ rendering */
  function draw() {
    if (!S.open) return;
    drawPalette();
    drawCanvas();
    drawInspector();
    drawToolbar();
  }

  function drawToolbar() {
    const el = $("#fw-toolbar");
    if (!el || !S.wf) return;
    el.innerHTML = `
      <button class="btn sm ghost" id="fw-back" title="All flows">${ico("chev", "flip")}Flows</button>
      <input id="fw-name" class="fw-name" value="${esc(S.wf.name)}" maxlength="80" aria-label="Flow name">
      <span class="fw-scope">${S.wf.scope === "repo" ? "This repo" : "All repos"}</span>
      <span class="grow"></span>
      <span class="fw-saved" id="fw-saved">${S.dirty ? "Unsaved" : "Saved"}</span>
      <button class="btn sm ghost" id="fw-undo" title="Undo (⌘Z)">↶</button>
      <button class="btn sm ghost" id="fw-redo" title="Redo (⇧⌘Z)">↷</button>
      <button class="btn sm ghost" id="fw-export" title="Export JSON">Export</button>
      <button class="btn sm" id="fw-run">${ico("play")}Run</button>
      <button class="btn sm primary" id="fw-save">Save</button>`;
    $("#fw-back").onclick = () => { S.wf = null; showList(); };
    $("#fw-name").onchange = e => { snapshot(); S.wf.name = e.target.value.trim() || "Untitled flight deck"; draw(); };
    $("#fw-undo").onclick = undo;
    $("#fw-redo").onclick = redo;
    $("#fw-export").onclick = exportJSON;
    $("#fw-save").onclick = save;
    $("#fw-run").onclick = () => run({});
  }

  function drawPalette() {
    const el = $("#fw-palette");
    if (!el) return;
    const q = S.search.toLowerCase();
    el.innerHTML = `<div class="fw-pal-h"><input id="fw-search" placeholder="Add a node…" value="${esc(S.search)}" autocomplete="off"></div>
      <div class="fw-pal-list">${CATS.map(([cat, items]) => {
        const shown = items.filter(([t, n, d]) => !q || (n + " " + d + " " + t).toLowerCase().includes(q));
        if (!shown.length) return "";
        return `<div class="fw-cat">${cat}</div>` + shown.map(([t, n, d]) =>
          `<button class="fw-node-btn" draggable="true" data-type="${t}"><span class="fw-ni">${ico(ICON[t])}</span><span><b>${n}</b><small>${d}</small></span></button>`).join("");
      }).join("")}</div>
      <div class="fw-pal-foot"><button class="btn sm ghost" id="fw-templates">Templates</button><button class="btn sm ghost" id="fw-import">Import</button></div>`;
    $("#fw-search").oninput = e => { S.search = e.target.value; drawPalette(); };
    $$(".fw-node-btn", el).forEach(b => {
      b.onclick = () => {
        const r = canvasRect();
        addNode(b.dataset.type, (r.width / 2 - S.pan.x) / S.zoom - 100, (r.height / 2 - S.pan.y) / S.zoom - 40);
      };
      b.ondragstart = e => { e.dataTransfer.setData("text/lfg-node", b.dataset.type); e.dataTransfer.effectAllowed = "copy"; };
    });
    $("#fw-templates").onclick = templates;
    $("#fw-import").onclick = importJSON;
  }

  function ico(name) {
    const PATHS = {
      play: "M7 5v14l11-7z", chev: "M9 6l6 6-6 6", spark: "M12 2.5c.5 4.6 2.9 7 9.5 9.5-6.6 2.5-9 4.9-9.5 9.5-.5-4.6-2.9-7-9.5-9.5 6.6-2.5 9-4.9 9.5-9.5Z",
      flag: "M5 21V4M5 4h11l-2 4 2 4H5", history: "M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2",
      review: "M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7Z", fork: "M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 1 3 3v6M6 21v-6M18 3v3",
      test: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3", check: "M5 12.5l4.5 4.5L19 7",
      box: "M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10", commit: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM3 12h5M16 12h5",
      pr: "M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM6 9v12M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 15V8a2 2 0 0 0-2-2h-5",
      rocket: "M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M14 4c3-1 6-1 6-1s0 3-1 6l-6 6-5-5 6-6Z",
      lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3", swap: "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
      flow: "M4 5h6v6H4zM14 13h6v6h-6zM10 8h4M17 8v5M7 11v5", bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
      globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18", stop: "M7 7h10v10H7z",
    };
    const p = PATHS[name] || PATHS.spark;
    const fill = ["play", "spark"].includes(name) ? ' fill="currentColor" stroke="none"' : ' fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
    return `<svg viewBox="0 0 24 24"${fill} aria-hidden="true"><path d="${p}"/></svg>`;
  }

  const NODE_W = 208, NODE_H = 76;
  function canvasRect() { const c = $("#fw-canvas"); return c ? c.getBoundingClientRect() : { width: 800, height: 600 }; }
  function nodeEl(id) { return $(".fw-node[data-id='" + id + "']"); }

  function drawCanvas() {
    const c = $("#fw-canvas");
    if (!c || !S.wf) return;
    const z = S.zoom;
    c.innerHTML = `<div class="fw-world" style="transform:translate(${S.pan.x}px,${S.pan.y}px) scale(${z});transform-origin:0 0">
      <svg class="fw-edges" width="4000" height="3000">${S.wf.edges.map(e => edgePath(e)).join("")}</svg>
      ${S.wf.nodes.map(n => nodeHtml(n)).join("")}</div>
      <div class="fw-zoom"><button data-z="in">+</button><button data-z="out">−</button><button data-z="fit">Fit</button></div>
      <div class="fw-hint">Drag to move · drag from a port to connect · ⌘↵ to run</div>`;
    wireCanvas(c);
  }

  function nodeHtml(n) {
    const st = S.run && S.run.data && S.run.data.nodes && S.run.data.nodes[n.id];
    const cls = ["fw-node", n.type, isAI(n.type) ? "ai" : "", S.selected === n.id ? "on" : "", st ? "st-" + st.status : ""].join(" ");
    const sub = n.type === "agent" || n.type === "review" ? (n.model || n.config.model || "default model") : TYPES[n.type].desc;
    return `<div class="${cls}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px;width:${NODE_W}px">
      <div class="fw-node-h"><span class="fw-node-ic">${ico(ICON[n.type] || "spark")}</span><b>${esc(n.name)}</b>
        ${st ? `<span class="fw-st ${st.status}" title="${esc(st.status)}"></span>` : ""}</div>
      <div class="fw-node-b"><span class="fw-node-type">${esc(TYPES[n.type].name)}</span><span class="fw-node-sub">${esc(sub)}</span></div>
      <span class="fw-port in" data-port="in" data-id="${n.id}" title="Input"></span>
      <span class="fw-port out" data-port="out" data-id="${n.id}" title="Drag to connect"></span>
    </div>`;
  }

  function edgePath(e) {
    const a = node(e.from), b = node(e.to);
    if (!a || !b) return "";
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    const d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    const on = e.on || "success";
    const sel = S.selectedEdge === edgeId(e) ? " sel" : "";
    const st = S.run && S.run.data && S.run.data.nodes && S.run.data.nodes[e.from];
    const live = st && st.status === "running" ? " live" : "";
    return `<path class="fw-edge ${on}${sel}${live}" d="${d}" data-edge="${esc(edgeId(e))}"><title>${esc(on)}</title></path>`;
  }

  function wireCanvas(c) {
    // pan/zoom
    $$("[data-z]", c).forEach(b => b.onclick = () => {
      if (b.dataset.z === "in") S.zoom = Math.min(1.8, S.zoom + 0.1);
      if (b.dataset.z === "out") S.zoom = Math.max(0.35, S.zoom - 0.1);
      if (b.dataset.z === "fit") fit();
      drawCanvas();
    });
    c.onwheel = e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const next = Math.max(0.35, Math.min(1.8, S.zoom * (e.deltaY > 0 ? 0.94 : 1.06)));
      S.zoom = next;
      drawCanvas();
    };
    c.ondragover = e => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; };
    c.ondrop = e => {
      const type = e.dataTransfer.getData("text/lfg-node");
      if (!type || !TYPES[type]) return;
      const r = c.getBoundingClientRect();
      const x = (e.clientX - r.left - S.pan.x) / S.zoom - NODE_W / 2;
      const y = (e.clientY - r.top - S.pan.y) / S.zoom - NODE_H / 2;
      addNode(type, Math.round(x / 10) * 10, Math.round(y / 10) * 10);
    };
    // canvas background: deselect / pan
    c.onmousedown = e => {
      if (e.target.closest(".fw-node") || e.target.closest(".fw-edge") || e.target.closest(".fw-zoom")) return;
      S.selected = null; S.selectedEdge = null;
      S.panStart = { x: e.clientX - S.pan.x, y: e.clientY - S.pan.y, moved: false };
      draw();
    };
    c.onmousemove = e => {
      if (S.panStart) {
        S.pan = { x: e.clientX - S.panStart.x, y: e.clientY - S.panStart.y };
        S.panStart.moved = true;
        const world = $(".fw-world", c);
        if (world) world.style.transform = `translate(${S.pan.x}px,${S.pan.y}px) scale(${S.zoom})`;
      }
      if (S.drag) {
        const n = node(S.drag.id);
        if (!n) return;
        const nx = Math.round((e.clientX - S.drag.dx - S.pan.x) / S.zoom);
        const ny = Math.round((e.clientY - S.drag.dy - S.pan.y) / S.zoom);
        if (nx !== n.x || ny !== n.y) S.drag.moved = true;
        n.x = nx;
        n.y = ny;
        const el = nodeEl(n.id);
        if (el) { el.style.left = n.x + "px"; el.style.top = n.y + "px"; }
        const svg = $(".fw-edges", c);
        if (svg) svg.innerHTML = S.wf.edges.map(ed => edgePath(ed)).join("");
      }
      if (S.connect) {
        S.connect.x = e.clientX; S.connect.y = e.clientY;
        drawConnectLine(c);
      }
    };
    window.addEventListener("mouseup", () => {
      if (S.drag) { S.drag = null; draw(); }
      if (S.panStart) { S.panStart = null; }
      if (S.connect) {
        const target = document.elementFromPoint(S.connect.x, S.connect.y);
        const port = target && target.closest && target.closest(".fw-port.in");
        if (port && port.dataset.id !== S.connect.from) connect(S.connect.from, port.dataset.id);
        S.connect = null;
        const line = $(".fw-connect"); if (line) line.remove();
        draw();
      }
    }, { once: false });
    // node interactions
    $$(".fw-node", c).forEach(el => {
      const id = el.dataset.id;
      el.onmousedown = e => {
        if (e.target.closest(".fw-port")) return;
        const n = node(id);
        S.selected = id; S.selectedEdge = null;
        S.drag = { id, dx: e.clientX - (n.x * S.zoom + S.pan.x), dy: e.clientY - (n.y * S.zoom + S.pan.y), moved: false };
        snapshot();
        // Don't redraw on mousedown: replacing the node under the pointer breaks the click and the drag.
        // The inspector updates on mouseup/click below; dragging redraws once it moves.
        $$(".fw-node", c).forEach(x => x.classList.toggle("on", x.dataset.id === id));
      };
      el.onmouseup = e => {
        if (e.target.closest(".fw-port")) return;
        if (!S.drag || !S.drag.moved) draw();
      };
      el.ondblclick = () => { S.selected = id; draw(); const inp = $("#fw-i-name"); if (inp) inp.focus(); };
    });
    $$(".fw-port.out", c).forEach(p => p.onmousedown = e => {
      e.preventDefault(); e.stopPropagation();
      S.connect = { from: p.dataset.id, x: e.clientX, y: e.clientY };
    });
    $$(".fw-edge", c).forEach(p => p.onclick = e => {
      e.stopPropagation();
      S.selectedEdge = p.dataset.edge; S.selected = null;
      draw();
    });
  }

  function drawConnectLine(c) {
    let line = $(".fw-connect");
    if (!line) {
      line = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      line.setAttribute("class", "fw-connect");
      $(".fw-world", c).appendChild(line);
    }
    const a = node(S.connect.from);
    if (!a) return;
    const r = c.getBoundingClientRect();
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2;
    const x2 = (S.connect.x - r.left - S.pan.x) / S.zoom, y2 = (S.connect.y - r.top - S.pan.y) / S.zoom;
    line.setAttribute("width", 4000); line.setAttribute("height", 3000);
    line.innerHTML = `<path d="M${x1},${y1} C${x1 + 50},${y1} ${x2 - 50},${y2} ${x2},${y2}"/>`;
  }

  function fit() {
    if (!S.wf || !S.wf.nodes.length) { S.zoom = 1; S.pan = { x: 0, y: 0 }; return; }
    const r = canvasRect();
    const xs = S.wf.nodes.map(n => n.x), ys = S.wf.nodes.map(n => n.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const maxX = Math.max(...xs) + NODE_W, maxY = Math.max(...ys) + NODE_H;
    const z = Math.max(0.35, Math.min(1.1, (r.width - 100) / (maxX - minX + 1), (r.height - 100) / (maxY - minY + 1)));
    S.zoom = z;
    S.pan = { x: (r.width - (maxX - minX) * z) / 2 - minX * z, y: (r.height - (maxY - minY) * z) / 2 - minY * z };
  }

  /* ------------------------------------------------------------------ inspector */
  function drawInspector() {
    const el = $("#fw-inspector");
    if (!el) return;
    if (S.selectedEdge) {
      const e = S.wf.edges.find(x => edgeId(x) === S.selectedEdge);
      if (!e) { el.innerHTML = ""; return; }
      el.innerHTML = `<div class="fw-i-h"><h3>Connection</h3><button class="btn sm ghost" id="fw-del">Delete</button></div>
        <div class="fw-i-b"><label>When<select id="fw-e-on">
          ${["success", "failure", "always"].map(o => `<option ${o === (e.on || "success") ? "selected" : ""}>${o}</option>`).join("")}
        </select></label><p class="muted">${esc(node(e.from).name)} → ${esc(node(e.to).name)}</p></div>`;
      $("#fw-del").onclick = deleteSelected;
      $("#fw-e-on").onchange = ev => { snapshot(); e.on = ev.target.value; S.selectedEdge = edgeId(e); draw(); };
      return;
    }
    const n = node(S.selected);
    if (!n) {
      el.innerHTML = `<div class="fw-i-empty"><b>No node selected</b><span>Select a node to set its model, tools and instructions. Drag from the left to add one.</span></div>`;
      return;
    }
    const cfg = n.config || {};
    const field = (k, label, val, type) => `<label>${label}${type === "textarea"
      ? `<textarea data-cfg="${k}" rows="5">${esc(val)}</textarea>`
      : `<input data-cfg="${k}" value="${esc(val)}" ${type === "number" ? 'type="number"' : ""}>`}</label>`;
    let fields = "";
    if (n.type === "agent" || n.type === "review") {
      fields = field("prompt", n.type === "agent" ? "Instructions" : "Review instructions", cfg.prompt || "", "textarea") +
        `<label>Model<select data-field="model"><option value="">Claude Code default</option>
          ${["opus", "sonnet", "haiku"].map(m => `<option value="${m}" ${n.model === m ? "selected" : ""}>${m[0].toUpperCase() + m.slice(1)}</option>`).join("")}
          <option value="claude-opus-5-5" ${n.model === "claude-opus-5-5" ? "selected" : ""}>Opus 5.5</option>
          <option value="claude-sonnet-5-5" ${n.model === "claude-sonnet-5-5" ? "selected" : ""}>Sonnet 5.5</option></select></label>
        <label>Mode<select data-field="mode">${["default", "acceptEdits", "plan", "bypassPermissions"].map(m => `<option ${m === (n.mode || "default") ? "selected" : ""}>${m}</option>`).join("")}</select></label>
        <label>Tools<input data-field="tools" value="${esc((n.tools && n.tools.allow || []).join(", "))}" placeholder="Allow only: Read, Grep, Bash(git:*)"></label>
        <p class="muted small">Tools are passed to Claude Code as an allowlist. Leave empty for the mode's normal tools.</p>`;
    } else if (n.type === "test") fields = field("command", "Command (empty = detect)", cfg.command || "");
    else if (n.type === "ci") fields = field("branch", "Branch (empty = current)", cfg.branch || "");
    else if (n.type === "docker") fields = `<label>Action<select data-cfg="action">${["build", "test", "ps"].map(a => `<option ${a === cfg.action ? "selected" : ""}>${a}</option>`).join("")}</select></label>` +
      field("tag", "Image tag", cfg.tag || "") + field("dockerfile", "Dockerfile", cfg.dockerfile || "");
    else if (n.type === "git.commit") fields = field("message", "Commit message (empty = run's COMMIT_MSG.md)", cfg.message || "", "textarea");
    else if (n.type === "git.pr") fields = field("title", "Title (empty = run's PR_BODY.md)", cfg.title || "") +
      field("body", "Body (empty = run's PR_BODY.md)", cfg.body || "", "textarea") +
      `<label>Base branch<input data-cfg="base" value="${esc(cfg.base || "")}" placeholder="main"></label>
       <label class="check"><input type="checkbox" data-cfg="draft" ${cfg.draft ? "checked" : ""}> Draft PR</label>
       <label class="check"><input type="checkbox" data-cfg="confirmed" ${cfg.confirmed ? "checked" : ""}> Run without asking (push + open PR)</label>`;
    else if (n.type === "deploy") fields = field("command", "Deploy command", cfg.command || "") +
      `<label class="check"><input type="checkbox" data-cfg="confirmed" ${cfg.confirmed ? "checked" : ""}> Run without asking</label>`;
    else if (n.type === "human") fields = field("prompt", "Question", cfg.prompt || "") +
      field("choices", "Choices (comma separated)", (cfg.choices || []).join(", "));
    else if (n.type === "parallel") fields = field("count", "Parallel branches", cfg.count || 2, "number");
    else if (n.type === "subflow") fields = `<label>Flow<select data-cfg="workflow"><option value="">Pick a flow</option>
      ${S.list.map(w => `<option value="${esc(w.id)}" ${w.id === cfg.workflow ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>`;
    else if (n.type === "notify") fields = field("title", "Title", cfg.title || "") + field("body", "Body", cfg.body || "", "textarea");
    else if (n.type === "http") fields = `<label>Method<select data-cfg="method">${["GET", "POST"].map(m => `<option ${m === cfg.method ? "selected" : ""}>${m}</option>`).join("")}</select></label>` + field("url", "URL", cfg.url || "");
    else if (n.type === "decision") fields = field("left", "Left", cfg.left || "", "textarea") +
      `<label>Operator<select data-cfg="op">${["==", "!=", "contains", "empty", "not_empty"].map(o => `<option ${o === cfg.op ? "selected" : ""}>${o}</option>`).join("")}</select></label>` + field("right", "Right", cfg.right || "");
    else if (n.type === "trigger.issue") fields = field("issue", "Issue key / link", cfg.issue || "") + field("title", "Title (optional)", cfg.title || "");
    else if (n.type === "trigger.schedule") fields = field("cron", "Cron", cfg.cron || "");

    el.innerHTML = `<div class="fw-i-h"><h3>${esc(TYPES[n.type].name)}</h3><button class="btn sm ghost" id="fw-del">Delete</button></div>
      <div class="fw-i-b">
        <label>Name<input id="fw-i-name" value="${esc(n.name)}" maxlength="80"></label>
        ${fields}
        <div class="fw-row"><label>Timeout (s)<input data-field="timeout" type="number" min="10" max="86400" value="${n.timeout || 1800}"></label>
          <label>Retries<input data-field="retries" type="number" min="0" max="10" value="${n.retries || 0}"></label></div>
        <label class="check"><input type="checkbox" data-field="continue_on_error" ${n.continue_on_error ? "checked" : ""}> Continue the flow if this fails</label>
        <p class="muted small">Node id: <code>${esc(n.id)}</code></p>
      </div>`;
    $("#fw-del").onclick = deleteSelected;
    $("#fw-i-name").onchange = e => { snapshot(); n.name = e.target.value.trim() || TYPES[n.type].name; draw(); };
    $$("[data-cfg]", el).forEach(inp => {
      inp.onchange = () => {
        snapshot();
        const k = inp.dataset.cfg;
        let v = inp.type === "checkbox" ? inp.checked : inp.value;
        if (k === "choices") v = v.split(",").map(x => x.trim()).filter(Boolean);
        if (k === "count") v = +v || 2;
        n.config[k] = v;
        draw();
      };
    });
    $$("[data-field]", el).forEach(inp => {
      inp.onchange = () => {
        snapshot();
        const k = inp.dataset.field;
        if (k === "tools") n.tools = { allow: inp.value.split(",").map(x => x.trim()).filter(Boolean), deny: (n.tools && n.tools.deny) || [] };
        else if (k === "continue_on_error") n.continue_on_error = inp.checked;
        else n[k] = inp.type === "number" ? (+inp.value || 0) : inp.value;
        draw();
      };
    });
  }

  /* ------------------------------------------------------------------ run panel */
  function openRunPanel() {
    let p = $("#fw-runpanel");
    if (!p) {
      p = document.createElement("div");
      p.id = "fw-runpanel";
      p.className = "fw-runpanel";
      if ($("#fw-main")) $("#fw-main").appendChild(p);
    }
    p.hidden = false;
    renderRun();
  }
  function closeRunPanel() {
    const p = $("#fw-runpanel");
    if (p) p.hidden = true;
    clearTimeout(S.runTimer);
  }
  function renderRun() {
    const p = $("#fw-runpanel");
    if (!p || !S.run || !S.run.data) { if (p) p.innerHTML = `<div class="fw-run-h"><b>Starting…</b></div>`; return; }
    const r = S.run.data;
    const wait = r.waiting;
    const rows = (S.wf.nodes || []).map(n => {
      const st = (r.nodes || {})[n.id] || {};
      const t = st.started && st.ended ? Math.round((new Date(st.ended) - new Date(st.started)) / 1000) +
        "s" : st.started ? "running" : "";
      return `<div class="fw-run-row ${st.status || "pending"}"><span class="fw-st ${st.status || "pending"}"></span>
        <span class="grow"><b>${esc(n.name)}</b>${st.error ? `<small class="err">${esc(st.error)}</small>` : st.output ? `<small>${esc(String(st.output).slice(0, 140))}</small>` : ""}</span>
        <span class="muted">${t}</span>${st.session ? `<button class="btn sm ghost" data-open-session="${esc(st.session)}">Open</button>` : ""}</div>`;
    }).join("");
    p.innerHTML = `<div class="fw-run-h"><b>${esc(r.name || S.wf.name)}</b><span class="fw-run-status ${r.status}">${esc(r.status)}</span><span class="grow"></span>
        <button class="btn sm ghost" id="fw-run-close">Hide</button>
        ${["running", "waiting"].includes(r.status) ? `<button class="btn sm" id="fw-run-stop">Stop</button>` : ""}</div>
      ${wait ? `<div class="fw-wait"><b>${esc(wait.kind === "human" ? "Your approval" : "Confirmation")}</b><p>${esc(wait.prompt || "")}</p>
        <div class="fw-wait-acts">${(wait.kind === "human" ? (wait.choices || ["Approve", "Reject"]) : ["Confirm", "Cancel"]).map(c =>
          `<button class="btn sm ${c === "Approve" || c === "Confirm" ? "primary" : "ghost"}" data-choice="${esc(c)}">${esc(c)}</button>`).join("")}</div></div>` : ""}
      <div class="fw-run-list">${rows}</div>
      <div class="fw-run-log">${(r.log || []).slice(-30).map(l => `<div><span>${esc((l.at || "").slice(11, 19))}</span> ${esc(l.event)}${l.detail ? ` · ${esc(l.detail).slice(0, 180)}` : ""}</div>`).join("")}</div>`;
    $("#fw-run-close").onclick = closeRunPanel;
    const stop = $("#fw-run-stop"); if (stop) stop.onclick = cancelRun;
    $$("[data-choice]", p).forEach(b => b.onclick = () => {
      const c = b.dataset.choice;
      if (wait && wait.kind === "human") resumeRun(c, false);
      else resumeRun("", c === "Confirm");
    });
    $$("[data-open-session]", p).forEach(b => b.onclick = () => {
      if (window.__luxe && window.__luxe.openSession) window.__luxe.openSession(b.dataset.openSession);
    });
  }
  function drawRunBadges() {
    if (!S.open || !S.wf) return;
    const c = $("#fw-canvas");
    if (!c) return;
    const nodes = (S.run && S.run.data && S.run.data.nodes) || {};
    $$(".fw-node", c).forEach(el => {
      const st = nodes[el.dataset.id];
      el.className = el.className.replace(/ ?st-\w+/g, "");
      if (st) el.classList.add("st-" + st.status);
      const dot = el.querySelector(".fw-st");
      if (dot) dot.className = "fw-st " + (st ? st.status : "");
    });
  }

  /* ------------------------------------------------------------------ templates & import/export */
  function templates() {
    const sh = sheet(`<div class="sheet-h"><span class="ic">${ico("spark")}</span><div><h3>Start from a template</h3><p>A complete flight deck you can edit.</p></div></div>
      <div class="sheet-b fw-tpls">${TEMPLATES.map((t, i) => `<button class="fw-tpl" data-t="${i}"><b>${esc(t.name)}</b><span>${esc(t.description)}</span><small>${t.nodes.length} nodes</small></button>`).join("")}</div>`);
    $$("[data-t]", sh).forEach(b => b.onclick = () => {
      closeSheet();
      const t = TEMPLATES[+b.dataset.t];
      S.wf = blankWorkflow();
      S.wf.name = t.name;
      S.wf.description = t.description;
      S.wf.nodes = t.nodes.map((n, i) => ({ id: "n" + i, type: n.type, name: n.name, x: n.x, y: n.y,
        config: Object.assign(JSON.parse(JSON.stringify(DEFAULT[n.type] || {})), n.config || {}),
        model: "", mode: (n.config && n.config.mode) || "", timeout: 1800, retries: 0, continue_on_error: false }));
      S.wf.edges = t.edges.map(([f, to, on]) => ({ from: "n" + f, to: "n" + to, on: on || "success" }));
      S.selected = null; S.undo = []; S.redo = [];
      S.dirty = true;
      if (!S.open) openEditor();
      fit(); draw();
      setTimeout(fit, 50);
    });
  }
  function exportJSON() {
    const blob = new Blob([JSON.stringify(S.wf, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (S.wf.name || "flow").replace(/[^a-z0-9]+/gi, "-").toLowerCase() + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function importJSON() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".json,application/json";
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const wf = JSON.parse(rd.result);
          if (!wf || !Array.isArray(wf.nodes)) throw new Error("Not a flow file");
          wf.id = wf.id || ("wf_" + Math.random().toString(16).slice(2, 12));
          S.wf = wf;
          S.dirty = true; S.undo = []; S.redo = []; S.selected = null;
          fit(); draw();
        } catch (e) { fail(e); }
      };
      rd.readAsText(f);
    };
    inp.click();
  }
  function sheet(html) {
    $$(".scrim").forEach(x => x.remove());
    const sc = document.createElement("div");
    sc.className = "scrim";
    sc.innerHTML = `<div class="sheet">${html}</div>`;
    document.body.appendChild(sc);
    sc.onmousedown = e => { if (e.target === sc) closeSheet(); };
    return $(".sheet", sc);
  }
  function closeSheet() { $$(".scrim").forEach(x => x.remove()); }

  /* ------------------------------------------------------------------ open / close / list
     The builder is a Luxe side panel (like Changes or Issues), not a modal: the canvas lives in the panel and
     the run log slides up inside it. Luxe calls open() when the Flows panel is selected and close() when the
     panel goes away. */
  function open(id, mount) {
    S.open = true;
    const host = ensureHost(mount);
    host.hidden = false;
    host.innerHTML = `<div id="fw-main"><div id="fw-toolbar"></div><div class="fw-body"><div id="fw-palette"></div><div id="fw-canvas"></div><div id="fw-inspector"></div></div></div>`;
    loadList().then(() => {
      if (id) return loadWorkflow(id);
      if (S.wf) { draw(); return; }
      showList();
    });
    bindKeys();
  }
  // The editor shell (toolbar + palette + canvas + inspector), without touching the list.
  function openEditor() {
    S.open = true;
    const host = ensureHost($("#pbody") || $("#main"));
    host.hidden = false;
    host.innerHTML = `<div id="fw-main"><div id="fw-toolbar"></div><div class="fw-body"><div id="fw-palette"></div><div id="fw-canvas"></div><div id="fw-inspector"></div></div></div>`;
    bindKeys();
    draw();
  }
  function ensureHost(mount) {
    let h = $("#fw-host");
    const parent = mount || ($("#pbody") || $("#main"));
    if (!h) {
      h = document.createElement("div");
      h.id = "fw-host";
      h.className = "fw-host";
      parent.appendChild(h);
    } else if (parent && h.parentElement !== parent) parent.appendChild(h);
    return h;
  }
  function close() {
    S.open = false;
    clearTimeout(S.runTimer);
    const h = $("#fw-host");
    if (h) { h.hidden = true; h.innerHTML = ""; }
  }
  function showList() {
    const host = ensureHost();
    host.innerHTML = `<div id="fw-main"><div class="fw-list-h"><h1>Flows</h1><span class="grow"></span>
      <button class="btn sm" id="fw-new">${ico("spark")}New flow</button></div>
      <div class="fw-list">${S.list.length ? S.list.map(w => `<div class="fw-card" data-id="${esc(w.id)}">
        <div class="grow"><b>${esc(w.name)}</b><span>${esc(w.description || "")}</span><small>${(w.nodes || []).length} nodes · ${w.scope === "repo" ? "This repo" : "All repos"} · updated ${esc(w.updated || "")}</small></div>
        <button class="btn sm ghost" data-run="${esc(w.id)}">Run</button>
        <button class="btn sm ghost" data-del="${esc(w.id)}">Delete</button></div>`).join("")
        : `<div class="fw-empty"><b>No flows yet</b><span>Build a flight deck once, then run it for any ticket. Start blank or from a template.</span>
           <button class="btn primary" id="fw-first">${ico("spark")}New flow</button></div>`}</div>`;
    const newFlow = () => { S.wf = blankWorkflow(); S.dirty = true; S.undo = []; S.redo = []; S.selected = null; openEditor(); fit(); draw(); };
    const nb = $("#fw-new") || $("#fw-first");
    if (nb) nb.onclick = newFlow;
    $$(".fw-card", host).forEach(c => c.onclick = e => {
      const runId = e.target.closest("[data-run]");
      const del = e.target.closest("[data-del]");
      if (del) {
        if (!confirm("Delete this flow? Its run history is kept.")) return;
        act("workflow_delete", { id: c.dataset.id }).then(() => loadList().then(showList)).catch(fail);
        return;
      }
      if (runId) {
        act("workflow_run", { id: c.dataset.id, params: {} }).then(d => {
          S.run = { id: (d && (d.run || d.run_id || d.id)) || "", since: 0 };
          open(c.dataset.id).then(() => { openRunPanel(); pollRun(true); });
        }).catch(fail);
        return;
      }
      open(c.dataset.id);
    });
  }

  /* ------------------------------------------------------------------ keys */
  let keysBound = false;
  function bindKeys() {
    if (keysBound) return;
    keysBound = true;
    document.addEventListener("keydown", e => {
      if (!S.open) return;
      const mod = e.metaKey || e.ctrlKey;
      const typing = e.target && e.target.closest && e.target.closest("input, textarea, select");
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); return save(); }
      if (mod && e.key === "Enter") { e.preventDefault(); return run({}); }
      if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
      if ((e.key === "Delete" || e.key === "Backspace") && !typing) { e.preventDefault(); return deleteSelected(); }
      if (e.key === "Escape") { S.selected = null; S.selectedEdge = null; draw(); }
    }, true);
  }

  window.LuxeFlow = { open, close, save, run, get workflow() { return S.wf; } };
})();