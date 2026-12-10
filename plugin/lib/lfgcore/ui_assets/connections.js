/* Connections: GitHub, Linear/Jira, Actions, SonarQube, Vercel, Docker, Slack/Teams.
   Read-first. All external writes require an explicit confirmation in this page.
   Rendered inside Integrations → Tools & connections. */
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

  /* One quiet row per tool, styled like Feature packs: icon, name, one status line, and a single action. A tool's
     form or detail opens inline, under its row, only when asked for. */
  const IC = {
    github: "M6 3v12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
    linear: "M4 14l6 6M4 9l11 11M6 5l13 13M11 4l9 9",
    jira: "M12 3l9 9-9 9-9-9zM12 8l4 4-4 4-4-4z",
    sonar: "M12 3l8 3v6c0 5-3.4 8.3-8 9-4.6-.7-8-4-8-9V6zM9 12l2 2 4-4",
    vercel: "M12 4l9 16H3z",
    docker: "M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM6 9h3v3H6zM9 9h3v3H9zM12 9h3v3h-3zM9 6h3v3H9z",
    share: "M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13",
  };
  const ico = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[k] || ""}"/></svg>`;
  const OPEN = (window.__connOpen = window.__connOpen || new Set());
  const dot = (ok, warn) => `<span class="cx-dot ${ok ? "ok" : warn ? "warn" : ""}"></span>`;

  function row(key, name, ok, status, action, panel) {
    const open = OPEN.has(key) && panel;
    return `<div class="int-item cx-item${open ? " open" : ""}" data-cx="${key}">
      <div class="int-row"><button class="int-main" ${panel ? `data-cx-open="${key}" aria-expanded="${!!open}"` : 'tabindex="-1"'}>${ico(key)}
        <span class="grow"><span class="int-nm">${esc(name)}</span><span class="int-st">${status}</span></span>${panel ? `<svg class="ico chev" viewBox="0 0 24 24" aria-hidden="true"><path d="${open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}"/></svg>` : ""}</button>
        <span class="cx-state">${dot(ok)}${ok ? "Connected" : "Not connected"}</span><span class="cx-act">${action || ""}</span></div>
      ${open ? `<div class="int-panel cx-panel">${panel}</div>` : ""}</div>`;
  }
  const field = (id, label, type, value, ph) => `<label class="cx-field"><span>${esc(label)}</span>
      <input id="${id}" type="${type}" value="${esc(value || "")}" placeholder="${esc(ph || "")}" autocomplete="off" spellcheck="false"></label>`;

  function rows(d) {
    const g = d.github || {}, l = d.linear || {}, j = d.jira || {}, v = d.vercel || {}, dk = d.docker || {}, sq = d.sonarqube || {};
    const last = (sq.status || {}).last || {};
    const containers = dk.containers || [];
    const out = [];
    out.push(row("github", "GitHub & Actions", !!g.available,
      g.available ? esc((g.repo || {}).name || "Signed in with gh") + " · pull requests, checks and workflow runs" : esc(g.why || "Sign in with `gh auth login`"),
      g.available ? `<button class="btn small" data-conn="github-refresh">Refresh</button>`
        : `<button class="btn small primary" data-run="gh auth login">Sign in</button>`, ""));
    out.push(row("linear", "Linear", !!l.configured,
      l.configured ? esc([l.team, l.workspace].filter(Boolean).join(" · ") || "Connected through Claude Code") : "Read Linear issues in LFG; you sign in once in Claude Code",
      l.configured ? "" : `<button class="btn small primary" data-pack-go="linear">Set up</button>`, ""));
    const jiraOk = !!(j.configured && j.has_token);
    out.push(row("jira", "Jira", jiraOk, jiraOk ? esc(j.base_url || "") : "Read issues and comment, with an API token kept in Keychain",
      `<button class="btn small${jiraOk ? "" : " primary"}" data-cx-open="jira">${jiraOk ? "Edit" : "Connect"}</button>`,
      `${field("jira-url", "Site", "url", j.base_url, "https://your-team.atlassian.net")}
       ${field("jira-email", "Email", "email", j.email, "you@company.com")}
       ${field("jira-token", "API token", "password", "", jiraOk ? "Saved in Keychain · paste to replace" : "Paste an Atlassian API token")}
       <div class="cx-actions"><span class="muted small grow">The token goes to macOS Keychain, never to LFG's files or exports.</span><button class="btn small primary" data-conn="jira-save">Save</button></div>`));
    out.push(row("sonar", "SonarQube", !!sq.configured,
      sq.configured ? (last.gate ? `Quality gate ${esc(last.gate)}` : "Running locally") + " · details on the Checks page" : "Find what SonarCloud would fail, locally, before you push (needs Docker)",
      sq.configured ? `<a class="btn small" href="#checks">Open Checks</a>` : `<button class="btn small primary" data-pack-go="sonarqube">Set up</button>`, ""));
    out.push(row("vercel", "Vercel", !!v.configured, v.configured ? "Deployments matched to each pull request's commit" : "See the deployment for each pull request. Read-only.",
      `<button class="btn small${v.configured ? "" : " primary"}" data-cx-open="vercel">${v.configured ? "Edit" : "Connect"}</button>`,
      `${field("vercel-token", "Access token", "password", "", v.configured ? "Saved in Keychain · paste to replace" : "Paste a Vercel access token")}
       <div class="cx-actions"><span class="muted small grow">Read-only: LFG never changes deployments or environment variables.</span><button class="btn small primary" data-conn="vercel-save">Save</button></div>`));
    const running = containers.filter(c => c.state === "running").length;
    out.push(row("docker", "Docker", !!dk.available,
      dk.available ? `${containers.length ? `${running} of ${containers.length} containers running` : "No containers"}${dk.version ? ` · v${esc(dk.version)}` : ""}` : esc(dk.why || "Docker isn't running"),
      dk.available ? (containers.length ? `<button class="btn small" data-cx-open="docker">Containers</button>` : "")
        : `<button class="btn small primary" data-conn="docker-open">Open Docker</button>`,
      containers.length ? `<div class="cx-list">${containers.map(c => `<div class="cx-c"><span class="cx-dot ${c.state === "running" ? "ok" : ""}"></span>
          <span class="grow"><b>${esc(c.name)}</b><span class="muted small">${esc(c.image || "")}${c.stats ? ` · ${esc(c.stats.cpu)} CPU · ${esc(c.stats.memory)}` : ""}</span></span>
          <button class="btn tiny" data-docker="logs" data-name="${esc(c.name)}">Logs</button>
          <button class="btn tiny" data-docker="${c.state === "running" ? "stop" : "start"}" data-name="${esc(c.name)}">${c.state === "running" ? "Stop" : "Start"}</button></div>`).join("")}
          <p class="muted small">Start and stop ask first. LFG never deletes containers, images or volumes.</p></div>` : ""));
    out.push(`<div class="int-item cx-item"><div class="int-row"><span class="int-main" tabindex="-1">${ico("share")}
      <span class="grow"><span class="int-nm">Slack & Teams</span><span class="int-st">Share a decision from Brain: LFG copies a readable card, you pick the channel and press send</span></span></span>
      <span class="cx-state">${dot(false)}Manual</span><span class="cx-act"><a class="btn small" href="#brainpage">Open Brain</a></span></div></div>`);
    return out.join("");
  }
  window.connectionsTitle = "Tools & connections";
  window.connectionsBody = async function () {
    const d = await api("desktop_integrations");
    window.__connData = d;
    return `<div class="int-list cx">${rows(d)}</div>
      <p class="muted small conn-foot">Everything runs from this Mac: no LFG server, no telemetry, no sync. Tokens live in macOS Keychain.</p>`;
  };

  async function connectionsPage() {
    return `${head("Connections", "Your tools, connected directly from this Mac. Reads are local; external writes always ask first.")}
      ${await window.connectionsBody()}`;
  }

  PAGES.connections = connectionsPage;
  if (typeof TITLES !== "undefined") TITLES.connections = "Connections";
  // Old links keep working: Connections lives inside Integrations now.
  window.addEventListener("hashchange", () => {
    if ((location.hash || "") === "#connections") location.hash = "#integrations";
  });
  if (Array.isArray(NAV_GROUPS)) {
    for (const [, ks] of NAV_GROUPS) {
      const i = ks.indexOf("connections");
      if (i >= 0) ks.splice(i, 1);
    }
  }

  window.wireConnections = function (root) {
    const reload = () => {
      if ((location.hash || "").startsWith("#integrations") || (location.hash || "") === "#connections") route({ soft: true });
    };
    const click = async (sel, fn) => { const b = $(sel, root); if (b) b.onclick = fn; };
    const redraw = () => { const box = root.closest("#conn-box") || root; box.innerHTML = `<div class="int-list cx">${rows(window.__connData || {})}</div>`; window.wireConnections(box); };
    $$("[data-cx-open]", root).forEach(b => b.onclick = () => {
      const k = b.dataset.cxOpen; if (OPEN.has(k)) OPEN.delete(k); else OPEN.add(k);
      redraw();
      const f = $(`[data-cx="${k}"] input`, root.closest("#conn-box") || root); if (f && OPEN.has(k)) f.focus();
    });
    click('[data-conn="jira-save"]', async () => {
      try {
        await save("desktop_jira_config", { base_url: $("#jira-url", root).value,
          email: $("#jira-email", root).value, token: $("#jira-token", root).value });
        toast("Jira saved (token in Keychain)");
        reload();
      } catch (e) { toast(e.message || "Jira not saved"); }
    });
    click('[data-conn="vercel-save"]', async () => {
      try {
        await save("desktop_vercel_token", { token: $("#vercel-token", root).value });
        toast("Vercel token saved to Keychain");
        reload();
      } catch (e) { toast(e.message || "Vercel token not saved"); }
    });
    click('[data-conn="github-refresh"]', () => { toast("Refreshing GitHub state…"); reload(); });
    click('[data-conn="docker-refresh"]', () => reload());
    $$("[data-run]", root).forEach(b => b.onclick = () => {
      if (typeof window.termRun !== "function") return toast("Run `" + b.dataset.run + "` in a terminal");
      window.termRun(b.dataset.run);
      toast("Finish signing in in the terminal below, then press Refresh");
    });
    $$("[data-pack-go]", root).forEach(b => b.onclick = () => {
      const name = b.dataset.packGo;
      const tab = $$('[data-tabs="integrations"] .tab').find(x => /pack/i.test(x.textContent));
      if (tab) tab.click();
      setTimeout(() => {
        const el = document.querySelector(`[data-pack="${name}"]`);
        if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("cx-flash"); setTimeout(() => el.classList.remove("cx-flash"), 1800); }
      }, 700);
    });
    click('[data-conn="docker-open"]', async () => {
      const r = await save("desktop_open_docker", {});
      toast(r && r.ok === false ? (r.why || "Couldn't open Docker") : "Opening Docker… press Refresh when it's running");
    });
    $$("[data-docker]", root).forEach(b => b.onclick = async () => {
      const name = b.dataset.name;
      const action = b.dataset.docker;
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
        reload();
      } catch (e) { toast(e.message || "Docker action failed"); }
    });
  };
})();