/* Work Graph: issue ↔ branch ↔ worktree ↔ PR ↔ sessions/runs/checks, in one place.
   Loaded after app.js. Uses the same API and helpers; desktop-only native actions are gated on
   window.__LFG_DESKTOP__. */
(function () {
  "use strict";
  if (typeof PAGES === "undefined") return;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ago = window.ago || (t => t || "");
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const desktop = () => !!window.__LFG_DESKTOP__;
  const api = (view, params = {}) => window.api(view, params);
  const save = (what, body) => window.save(what, body);
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : console.log(t));

  const STATUS = {
    "needs-you": ["Needs you", "warn"],
    working: ["Working", "on"],
    failing: ["Checks failing", "bad"],
    active: ["Active", "blue"],
    done: ["Merged", "ok"],
    quiet: ["Quiet", ""],
  };
  const pill = st => {
    const [label, tone] = STATUS[st] || [st, ""];
    return `<span class="st"><span class="dot ${tone}"></span>${esc(label)}</span>`;
  };
  const count = (n, label, icon) => n
    ? `<span class="work-count" title="${esc(label)}">${icon ? `<svg class="ico" viewBox="0 0 24 24"><path d="${icon}"/></svg>` : ""}${n}</span>`
    : "";

  const ICONS = {
    sessions: "M4 5h16v14H4zM7.5 10l2.5 2-2.5 2M12 15h4",
    runs: "M5 4l14 8-14 8z",
    checks: "M12 3l8 3v6c0 5-3.4 8.3-8 9-4.6-.7-8-4-8-9V6zM9 12l2 2 4-4",
    pr: "M6 3v6M6 15v6M18 3v6M18 15v6M6 9a6 6 0 0 0 6 6 6 6 0 0 1 6-6M6 15h0",
    branch: "M6 3v12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
    folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z",
  };
  const icon = k => `<svg class="ico" viewBox="0 0 24 24"><path d="${ICONS[k] || ""}"/></svg>`;

  function workCard(it) {
    const c = it.counts || {};
    const pr = (it.prs || [])[0];
    const issue = (it.issues || [])[0];
    const meta = [
      count(c.sessions, "sessions", ICONS.sessions),
      count(c.runs, "runs", ICONS.runs),
      count(c.checks, "checks", ICONS.checks),
      count(c.worktrees, "worktrees", ICONS.folder),
      count(c.prs, "pull requests", ICONS.pr),
    ].join("");
    return `<a class="work-card" href="${esc(it.url)}">
      <div class="work-card-top">
        ${pill(it.status)}
        ${it.confidence === "manual" ? '<span class="tag">Linked by you</span>' : ""}
        ${it.confidence === "inferred" ? '<span class="tag">Suggested</span>' : ""}
        <span class="grow"></span>
        <span class="work-card-time">${esc(ago(it.updated))}</span>
      </div>
      <div class="work-card-title">${esc(it.title)}</div>
      <div class="work-card-sub">
        ${it.key ? `<span class="work-key">${esc(it.key)}</span>` : ""}
        ${it.branch ? `<span class="brtag">${esc(it.branch)}</span>` : ""}
        ${pr ? `<span class="work-pr">#${pr.number}</span>` : ""}
      </div>
      <div class="work-card-foot">
        <span class="work-counts">${meta || '<span class="muted">No activity yet</span>'}</span>
        ${issue ? `<span class="work-issue-status">${esc(issue.status || "")}</span>` : ""}
      </div>
    </a>`;
  }

  async function workList() {
    const d = await api("desktop_work");
    const items = d.items || [];
    const groups = [
      ["needs-you", "Needs you"],
      ["working", "Working now"],
      ["failing", "Checks failing"],
      ["active", "Active"],
      ["done", "Merged"],
      ["quiet", "Quiet"],
    ];
    const body = groups.map(([k, label]) => {
      const rows = items.filter(i => i.status === k);
      if (!rows.length) return "";
      return `<section class="work-group"><div class="work-group-h"><h2>${label}</h2><span class="muted">${rows.length}</span></div>
        <div class="work-grid">${rows.map(workCard).join("")}</div></section>`;
    }).join("");
    return `${head("Work", "Issues, branches, worktrees, PRs, sessions and checks — grouped by what you’re actually shipping.")}
      ${items.length ? body : empty("No work yet", "Start a Claude session, create a branch, or open a PR. LFG groups them here automatically.")}`;
  }

  function actionButtons(it, root) {
    const wt = (it.worktrees || [])[0];
    const pr = (it.prs || [])[0];
    const session = (it.sessions || [])[0];
    const btns = [];
    if (session) btns.push(`<a class="btn small primary" href="#sessions/${esc(session.id)}">Resume session</a>`);
    if (pr) btns.push(`<a class="btn small" href="#review/yours/${pr.number}">Open PR review</a>`);
    if (it.runs && it.runs[0]) btns.push(`<a class="btn small" href="#runs/${esc(it.runs[0].run)}">Open run</a>`);
    if (desktop() && root) {
      btns.push(`<button class="btn small" data-work-open="editor">Open in editor</button>`);
      btns.push(`<button class="btn small" data-work-open="iterm">Open in iTerm2</button>`);
      btns.push(`<button class="btn small" data-work-open="reveal">Reveal in Finder</button>`);
    }
    return btns.join("");
  }

  function overviewTab(it) {
    const c = it.counts || {};
    const stat = (label, value, sub) => `<div class="stat"><div class="k">${esc(label)}</div><div class="v">${value}</div><div class="s">${esc(sub || "")}</div></div>`;
    const next = it.status === "needs-you" ? "Claude needs your answer."
      : it.status === "failing" ? "Checks are failing. Open the run to see why."
      : it.status === "working" ? "Claude is working. You can watch the session." :
        it.status === "done" ? "Merged. Save any decisions or learnings from this work." :
        "Nothing is blocked. Pick the next task or open the PR.";
    return `<div class="callout ${it.status === "failing" ? "bad" : it.status === "needs-you" ? "warn" : "ok"}">${esc(next)}</div>
      <div class="cols work-stats">
        ${stat("Sessions", c.sessions || 0, "Claude conversations")}
        ${stat("Runs", c.runs || 0, "pipeline runs")}
        ${stat("Checks", c.checks || 0, "gate results")}
        ${stat("Worktrees", c.worktrees || 0, "isolated checkouts")}
        ${stat("PRs", c.prs || 0, "pull requests")}
      </div>`;
  }

  function sessionsTab(it) {
    if (!it.sessions.length) return empty("No sessions", "Start Claude in this branch or worktree and it will appear here.");
    return `<div class="box"><ul class="list">${it.sessions.map(s => `<li><span class="grow"><a class="title" href="#sessions/${esc(s.id)}">${esc(s.title)}</a>
      <div class="meta">${esc(s.state)}${s.worktree ? ` · ${esc(s.worktree)}` : ""}${s.updated ? ` · ${ago(s.updated)}` : ""}</div></span>
      <span class="tag ${s.state === "needs-you" ? "warn" : s.state === "working" ? "on" : ""}">${esc(s.state)}</span></li>`).join("")}</ul></div>`;
  }

  function changesTab(it) {
    const wts = it.worktrees.map(w => `<li><span class="grow"><span class="title">${esc(w.branch || "worktree")}</span>
      <div class="meta mono">${esc(w.path)}</div></span>${w.lfg ? '<span class="tag blue">LFG</span>' : ""}</li>`).join("");
    const prs = it.prs.map(p => `<li><span class="grow"><a class="title" href="#review/yours/${p.number}">#${p.number} ${esc(p.title || "")}</a>
      <div class="meta">${esc(p.head || "")} → ${esc(p.base || "")} · ${esc(p.state || "")}</div></span>
      ${p.url ? `<a class="muted small" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>` : ""}</li>`).join("");
    return `${wts ? `<div class="section"><h2>Worktrees</h2><div class="box"><ul class="list">${wts}</ul></div></div>` : ""}
      ${prs ? `<div class="section"><h2>Pull requests</h2><div class="box"><ul class="list">${prs}</ul></div></div>` : ""}
      ${!wts && !prs ? empty("No worktrees or PRs", "This work is on the main checkout, or hasn't reached a PR yet.") : ""}`;
  }

  function deliveryTab(it) {
    const d = it.delivery || {};
    const runs = (d.actions?.runs || []).map(r => `<li><span class="grow"><span class="title">${esc(r.workflowName || r.name || "Workflow")}</span>
      <div class="meta">${esc(r.headBranch || "")} · ${esc(r.status || "")}${r.conclusion ? ` · ${esc(r.conclusion)}` : ""}</div></span>
      ${r.url ? `<a class="muted small" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}</li>`).join("");
    const checks = (d.checks?.check_runs || []).map(c => `<li><span class="grow"><span class="title">${esc(c.name || "check")}</span>
      <div class="meta">${esc(c.status || "")}${c.conclusion ? ` · ${esc(c.conclusion)}` : ""}</div></span></li>`).join("");
    const deploys = (d.vercel?.deployments || []).map(v => `<li><span class="grow"><span class="title">${esc(v.project || "Deployment")}</span>
      <div class="meta">${esc(v.state || "")}${v.target ? ` · ${esc(v.target)}` : ""}${v.branch ? ` · ${esc(v.branch)}` : ""}</div></span>
      ${v.url ? `<a class="muted small" href="https://${esc(v.url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}</li>`).join("");
    const containers = (d.docker?.containers || []).map(c => `<li><span class="grow"><span class="title">${esc(c.name)}</span>
      <div class="meta">${esc(c.image || "")} · ${esc(c.status || c.state || "")}${c.stats ? ` · ${esc(c.stats.cpu)} CPU · ${esc(c.stats.memory)}` : ""}</div></span>
      <button class="btn tiny" data-delivery-action="logs" data-name="${esc(c.name)}">Logs</button>
      <button class="btn tiny" data-delivery-action="${c.state === "running" ? "stop" : "start"}" data-name="${esc(c.name)}">${c.state === "running" ? "Stop" : "Start"}</button></li>`).join("");
    const issue = d.issue ? `<div class="callout">${esc(d.issue.key || "")} · ${esc(d.issue.title || "")} <span class="muted">${esc(d.issue.status || "")}</span></div>` : "";
    const sonar = d.sonar?.last ? `<div class="callout ${d.sonar.last.gate === "OK" ? "ok" : "warn"}">SonarQube gate: ${esc(d.sonar.last.gate || "unknown")}</div>` : "";
    return `${issue}${sonar}
      <div class="section"><h2>GitHub Actions</h2>${runs ? `<div class="box"><ul class="list">${runs}</ul></div>` : '<div class="empty"><h3>No workflow runs</h3><div>Push this branch to GitHub to see Actions here.</div></div>'}</div>
      <div class="section"><h2>Checks on the PR</h2>${checks ? `<div class="box"><ul class="list">${checks}</ul></div>` : '<div class="empty"><h3>No checks found</h3><div>Checks appear after a commit is pushed.</div></div>'}</div>
      <div class="section"><h2>Vercel</h2>${deploys ? `<div class="box"><ul class="list">${deploys}</ul></div>` : '<div class="empty"><h3>No deployment</h3><div>Add a Vercel token in Connections to match deployments by commit.</div></div>'}</div>
      <div class="section"><h2>Docker</h2>${containers ? `<div class="box"><ul class="list">${containers}</ul></div>` : '<div class="empty"><h3>No containers for this project</h3><div>Containers from this folder’s Compose project show here.</div></div>'}</div>`;
  }

  function brainTab(it) {
    const items = (it.brain || []);
    if (!items.length) return empty("No related knowledge", "Decisions and learnings linked to this branch, issue or files will appear here.");
    return `<div class="box"><ul class="list">${items.map(i => `<li><span class="grow"><span class="title">${esc(i.statement)}</span>
      <div class="meta">${esc(i.type)} · ${esc(i.confidence)} · ${esc(i.source || "")}</div></span></li>`).join("")}</ul></div>`;
  }
    function checksTab(it) {
    if (!it.checks.length) return empty("No checks yet", "Run /lfg:check in this work's run to see lint, types, tests and build here.");
    return `<div class="box"><ul class="list">${it.checks.map(c => `<li><span class="grow"><a class="title" href="#runs/${esc(c.run)}">${esc(c.run)}</a>
      <div class="meta">${(c.checks || []).map(esc).join(" · ")}${c.at ? ` · ${ago(c.at)}` : ""}</div></span>
      ${c.green === true ? '<span class="st"><span class="dot ok"></span>Passed</span>' :
        c.green === false ? '<span class="st"><span class="dot bad"></span>Failed</span>' : '<span class="tag">Ran</span>'}</li>`).join("")}</ul></div>`;
  }

  function timelineTab(it) {
    const events = it.timeline || [];
    if (!events.length) return empty("No timeline yet", "Activity from issues, sessions, runs, PRs and checks appears here.");
    return `<div class="box work-timeline">${events.map(e => `<div class="work-event">
      <span class="work-event-dot ${esc(e.kind)}"></span>
      <span class="grow"><span class="work-event-title">${esc(e.title || e.ref || "")}</span>
        <span class="work-event-meta">${esc(e.kind)}${e.ref ? ` · ${esc(e.ref)}` : ""}${e.at ? ` · ${ago(e.at)}` : ""}</span></span>
      ${e.url ? `<a class="muted small" href="${esc(e.url)}${e.url.startsWith("http") ? '" target="_blank" rel="noopener noreferrer' : ""}">Open</a>` : ""}
    </div>`).join("")}</div>`;
  }

  async function workItem(id) {
    const it = await api("desktop_work_item", { id });
    if (!it || it.available === false) return unavailable(it || { why: "Work item not found" });
    try { it.delivery = await api("desktop_work_integrations", { id }); } catch (e) { it.delivery = {}; }
    try { it.brain = await api("desktop_brain_for_work", { id }); } catch (e) { it.brain = []; }
    crumbs("work", it.title, `#work/${it.id}`);
    const issue = (it.issues || [])[0];
    const root = (it.worktrees || [])[0]?.path || it.root || "";
    const sub = [it.key, it.branch, issue ? issue.status : "", it.confidence === "manual" ? "linked by you" : ""]
      .filter(Boolean).map(esc).join(" · ");
    return `<div class="work-item">
      <div class="work-item-head">
        <div class="work-item-title">${pill(it.status)}<h1>${esc(it.title)}</h1></div>
        <p class="muted">${sub}</p>
        <div class="work-item-actions">${actionButtons(it, root)}</div>
      </div>
      ${tabs("work", [
        ["overview", "Overview", null, () => overviewTab(it)],
        ["sessions", "Conversation", it.sessions.length, () => sessionsTab(it)],
        ["changes", "Changes", it.worktrees.length + it.prs.length, () => changesTab(it)],
        ["delivery", "Delivery", null, () => deliveryTab(it)],
        ["checks", "Checks", it.checks.length, () => checksTab(it)],
        ["brain", "Brain", (it.brain || []).length, () => brainTab(it)],
        ["timeline", "Timeline", (it.timeline || []).length, () => timelineTab(it)],
      ])}
    </div>`;
  }

  PAGES.work = async arg => (arg ? workItem(arg) : workList());
  if (typeof TITLES !== "undefined") TITLES.work = "Work";
  if (Array.isArray(NAV_GROUPS)) {
    const g = NAV_GROUPS.find(([, ks]) => ks.includes("runs"));
    if (g && !g[1].includes("work")) g[1].splice(g[1].indexOf("runs") + 1, 0, "work");
  }

  window.wireWork = function (root) {
    mountTabs(root);
    $$("[data-delivery-action]", root).forEach(b => b.onclick = async () => {
      const action = b.dataset.deliveryAction;
      const name = b.dataset.name;
      if (action === "logs") {
        try {
          const r = await save("desktop_docker", { action: "logs", name, tail: 200 });
          openDrawer("Docker logs · " + name, `<pre class="raw">${esc((r.lines || []).join("\n"))}</pre>`,
            { title: "Docker logs · " + name, md: "```\n" + (r.lines || []).join("\n") + "\n```" });
        } catch (e) { toast(e.message || "Couldn't read logs"); }
        return;
      }
      if (!confirm(`${action === "stop" ? "Stop" : "Start"} container “${name}”?`)) return;
      try {
        await save("desktop_docker_action", { name, action, confirmed: true });
        toast(`Container ${action}ed`);
        route({ soft: true });
      } catch (e) { toast(e.message || "Docker action failed"); }
    });
    $$("[data-work-open]", root).forEach(b => {
      b.onclick = async () => {
        const it = await api("desktop_work_item", { id: location.hash.split("/")[1] });
        const path = (it.worktrees || [])[0]?.path || it.root || "";
        if (!path) return toast("No project folder for this item yet");
        const action = b.dataset.workOpen;
        try {
          if (action === "editor") {
            const r = await save("desktop_open_editor", { root: path });
            toast(`Opened in ${r.opened === "code" ? "VS Code" : "Cursor"}`);
          } else if (action === "iterm") {
            await save("desktop_open_iterm", { root: path });
            toast("Opened in iTerm2");
          } else if (action === "reveal") {
            await save("desktop_reveal", { path });
            toast("Revealed in Finder");
          }
        } catch (e) { toast(e.message || "That didn't work"); }
      };
    });
  };
})();