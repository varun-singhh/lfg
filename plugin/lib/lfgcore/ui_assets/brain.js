/* Personal Brain: local, verified decisions and learnings. Loaded after app.js.
   Export/import is manual only; personal scope is never exported. */
(function () {
  "use strict";
  if (typeof PAGES === "undefined") return;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (view, params = {}) => window.api(view, params);
  const save = async (what, body) => {  // window.save reports failures as {ok:false, why}; surface them as errors
    const r = await window.save(what, body);
    if (r && r.ok === false) throw new Error(String(r.why || "That didn't work"));
    return r;
  };
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : console.log(t));
  const ago = window.ago || (t => t || "");
  const desktop = () => !!window.__LFG_DESKTOP__;

  const TYPES = ["decision", "contract", "invariant", "learning", "suppression", "source", "question", "preference"];
  const SCOPES = ["personal", "repository", "shareable"];
  const STATUSES = ["proposed", "accepted", "superseded", "rejected", "archived"];
  const toneFor = s => s === "accepted" ? "ok" : s === "proposed" ? "warn" : s === "superseded" ? "" : "bad";

  function statCards(s) {
    const stat = (label, value, sub) => `<div class="stat"><div class="k">${esc(label)}</div><div class="v">${value}</div><div class="s">${esc(sub || "")}</div></div>`;
    return `<div class="cols">
      ${stat("Knowledge", s.count || 0, "on this Mac")}
      ${stat("Accepted", s.accepted || 0, "usable by LFG")}
      ${stat("Proposed", s.proposed || 0, "waiting for you")}
      ${stat("Shareable", s.shareable || 0, "manual export only")}
      ${stat("Stale", s.stale || 0, "needs re-verifying")}
    </div>`;
  }

  /* Your own knowledge first, then one section per person a bundle came from ("varun@Varuns-MacBook"). With
     nothing imported the list stays flat. */
  function listHtml(items) {
    const from = new Map();
    items.forEach(i => { const k = i.imported_from || ""; if (!from.has(k)) from.set(k, []); from.get(k).push(i); });
    if (from.size === 1 && from.has("")) return items.map(itemRow).join("");
    const keys = [...from.keys()].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));
    return keys.map(k => `<section class="brain-group">
      <h3 class="brain-group-h">${k ? `From <b>${esc(k)}</b>` : "Yours"}<span class="muted"> · ${from.get(k).length}</span></h3>
      ${from.get(k).map(itemRow).join("")}</section>`).join("");
  }

  function itemRow(i) {
    const evidence = (i.evidence || []).map(e => `<span class="tag">${esc(e.type || "evidence")}: ${esc(e.ref || "")}</span>`).join(" ");
    return `<div class="brain-item" data-brain-id="${esc(i.id)}">
      <div class="brain-item-top">
        <span class="tag ${toneFor(i.status)}">${esc(i.status)}</span>
        <span class="tag">${esc(i.type)}</span>
        <span class="tag ${i.scope === "shareable" ? "blue" : ""}">${esc(i.scope)}</span>
        ${i.stale && i.stale.length ? '<span class="tag bad">stale</span>' : ""}
        <span class="grow"></span>
        <span class="muted small">${esc(i.confidence)}${i.updated_at ? ` · ${ago(i.updated_at)}` : ""}</span>
      </div>
      <div class="brain-statement">${esc(i.statement)}</div>
      ${i.rationale ? `<div class="brain-rationale">${esc(i.rationale)}</div>` : ""}
      <div class="brain-meta">
        ${i.source ? `<span>${esc(i.source)}</span>` : ""}
        ${i.paths && i.paths.length ? `<span class="mono">${esc(i.paths.join(", "))}</span>` : ""}
        ${evidence}
      </div>
      <div class="brain-actions">
        ${i.status === "proposed" ? '<button class="btn tiny primary" data-brain="accept">Accept</button>' : ""}
        ${i.status === "accepted" && i.scope !== "shareable" ? '<button class="btn tiny" data-brain="shareable">Make shareable</button>' : ""}
        ${i.scope === "shareable" ? '<button class="btn tiny" data-brain="share">Share…</button>' : ""}
        <button class="btn tiny" data-brain="verify">Verify</button>
        ${i.status !== "archived" ? '<button class="btn tiny" data-brain="archive">Archive</button>' : ""}
      </div>
    </div>`;
  }

  function formHtml() {
    return `<div class="brain-form">
      <div class="row"><input id="br-statement" class="grow" placeholder="Decision or learning, in one sentence">
        <select id="br-type">${TYPES.map(t => `<option>${t}</option>`).join("")}</select></div>
      <textarea id="br-rationale" rows="3" placeholder="Why, evidence, and what it applies to"></textarea>
      <div class="row">
        <select id="br-scope">${SCOPES.map(s => `<option value="${s}">${s}</option>`).join("")}</select>
        <input id="br-paths" class="grow" placeholder="Paths (optional, comma separated)">
        <button class="btn primary small" id="br-save">Save proposal</button>
      </div>
      <p class="muted small">Proposals are private by default. A person accepts and reclassifies before anything is shared.</p>
    </div>`;
  }

  async function brainPage() {
    const d = await api("desktop_brain");
    const items = d.items || [];
    return `${head("Brain", "Decisions, contracts and lessons from your work — private on this Mac, verified against the code, shared only when you export them.")}
      <div class="brain-toolbar">
        <input id="br-q" type="search" placeholder="Search decisions, paths, symbols…">
        <select id="br-scope-filter"><option value="">All scopes</option>${SCOPES.map(s => `<option>${s}</option>`).join("")}</select>
        <select id="br-status-filter"><option value="">All statuses</option>${STATUSES.map(s => `<option>${s}</option>`).join("")}</select>
        <span class="grow"></span>
        <button class="btn small" id="br-refresh">Rebuild index</button>
        <button class="btn small primary" id="br-add">Add knowledge</button>
      </div>
      ${statCards(d.stats || {})}
      <div id="br-form" hidden>${formHtml()}</div>
      <div class="section">
        <div class="brain-io">
          <button class="btn small" id="br-share-all" data-tip="Accept every item and mark it shareable, so Export includes it">Make all shareable</button>
          <button class="btn small" id="br-export">Export .lfgbrain…</button>
          <button class="btn small" id="br-import" data-tip="Choose a .lfgbrain zip file">Import .lfgbrain…</button>
          <button class="btn small" id="br-import-dir" data-tip="Choose an exported .lfgbrain folder">Import folder…</button>
          <input type="file" id="br-file" accept=".zip,application/zip" hidden>
          <input type="file" id="br-dir" webkitdirectory hidden>
          <span class="muted small">Manual only. Personal knowledge never leaves the Mac.</span>
        </div>
        <div id="br-list">${items.length ? listHtml(items) : empty("No knowledge yet", "Add a decision or let LFG learn from your reviews and runs.")}</div>
      </div>`;
  }

  PAGES.brainpage = brainPage;
  if (typeof TITLES !== "undefined") TITLES.brainpage = "Brain";
  if (Array.isArray(NAV_GROUPS)) {
    const g = NAV_GROUPS.find(([, ks]) => ks.includes("knowledge"));
    if (g && !g[1].includes("brainpage")) g[1].push("brainpage");
  }

  window.wireBrain = function (root) {
    const reload = async () => { const d = await api("desktop_brain");
      const list = $("#br-list", root); if (list) list.innerHTML = (d.items || []).length ? listHtml(d.items) : empty("No knowledge yet", "Add a decision or let LFG learn from your reviews and runs."); };
    const filter = async () => {
      const q = $("#br-q", root).value.trim();
      const scope = $("#br-scope-filter", root).value;
      const status = $("#br-status-filter", root).value;
      const d = await api("desktop_brain", { q, scope, status });
      $("#br-list", root).innerHTML = (d.items || []).length ? listHtml(d.items) : empty("Nothing matches", "Try another search or filter.");
    };
    ["#br-q", "#br-scope-filter", "#br-status-filter"].forEach(s => { const el = $(s, root); if (el) el.oninput = filter; });
    $("#br-refresh", root)?.addEventListener("click", async () => { await api("desktop_brain", { refresh: 1 }); await reload(); toast("Index rebuilt"); });
    $("#br-add", root)?.addEventListener("click", () => { const f = $("#br-form", root); f.hidden = !f.hidden; });
    $("#br-save", root)?.addEventListener("click", async () => {
      const statement = $("#br-statement", root).value.trim();
      if (!statement) return toast("Write the decision first");
      const paths = $("#br-paths", root).value.split(",").map(s => s.trim()).filter(Boolean);
      await save("desktop_brain_propose", { item: {
        statement,
        type: $("#br-type", root).value,
        scope: $("#br-scope", root).value,
        rationale: $("#br-rationale", root).value,
        paths,
        repo: window.__lfgState?.repo || "",
      }});
      $("#br-form", root).hidden = true;
      await reload();
      toast("Saved as a proposal");
    });
    $("#br-share-all", root)?.addEventListener("click", async () => {
      const repo = window.__lfgState?.repo || "";
      try {
        const plan = await save("desktop_brain_share_all", { repo, dry_run: true });
        if (!plan.changed) return toast(plan.skipped_secret ? `Nothing to change (${plan.skipped_secret} held back: they look like they contain a secret)` : "Everything is already shareable");
        const notes = [plan.proposed ? `${plan.proposed} proposed will be accepted` : "", plan.personal ? `${plan.personal} personal will become shareable` : ""].filter(Boolean);
        if (!confirm(`Make ${plan.changed} item${plan.changed === 1 ? "" : "s"} shareable?${notes.length ? "\n\n" + notes.join("\n") : ""}\n\nShareable items are included when you export a .lfgbrain bundle.`)) return;
        const r = await save("desktop_brain_share_all", { repo });
        toast(`${r.changed} item${r.changed === 1 ? "" : "s"} now shareable${r.skipped_secret ? ` · ${r.skipped_secret} held back (possible secret)` : ""}`);
        if (typeof refresh === "function") refresh(); else await reload();
      } catch (e) { toast(e.message || "Couldn't change them"); }
    });
    $("#br-export", root)?.addEventListener("click", async () => {
      const dest = prompt("Save the .lfgbrain bundle in which folder? Only accepted, shareable items are exported.", "~/Desktop");
      if (!dest) return;
      const zip = confirm("Make a zip file? OK = zip, Cancel = folder");
      try {
        const r = await save("desktop_brain_export", { dest, repo: window.__lfgState?.repo || "", zip, ids: [] });
        toast(`Exported ${r.count} item${r.count === 1 ? "" : "s"} to ${r.path}`);
      } catch (e) { toast(e.message || "Export failed"); }
    });
    const readB64 = f => new Promise((ok, bad) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1] || "");
      r.onerror = () => bad(new Error("Couldn't read " + f.name));
      r.readAsDataURL(f);
    });
    const importPicked = async list => {
      const files = [...(list || [])];
      if (!files.length) return;
      try {
        const payload = [];
        for (const f of files) payload.push({ path: f.webkitRelativePath || f.name, b64: await readB64(f) });
        const { path } = await save("desktop_brain_receive", { files: payload });
        const plan = await save("desktop_brain_import_preview", { path });
        if (plan.available === false) return toast(plan.why || "Couldn't read that bundle");
        const s = plan.summary || {};
        if (!(s.add || s.update || s.conflict)) return toast(s.duplicate ? "You already have everything in that bundle" : "That bundle has nothing to import");
        if (!confirm(`Import ${s.add || 0} new, ${s.update || 0} updated, ${s.conflict || 0} conflicting items?${s.duplicate ? ` (${s.duplicate} you already have are skipped)` : ""}`)) return;
        const r = await save("desktop_brain_import", { path, choices: {} });
        toast(`Imported ${r.imported || 0} item${r.imported === 1 ? "" : "s"}`);
        if (typeof refresh === "function") refresh(); else await reload();
      } catch (e) { toast(e.message || "Import failed"); }
    };
    const fileIn = $("#br-file", root), dirIn = $("#br-dir", root);
    $("#br-import", root)?.addEventListener("click", () => { fileIn.value = ""; fileIn.click(); });
    $("#br-import-dir", root)?.addEventListener("click", () => { dirIn.value = ""; dirIn.click(); });
    fileIn?.addEventListener("change", () => importPicked(fileIn.files));
    dirIn?.addEventListener("change", () => importPicked(dirIn.files));
    // One delegated listener: the list is redrawn after every action, so per-button handlers would go dead.
    if (root.__brainClicks) root.removeEventListener("click", root.__brainClicks);
    root.__brainClicks = async ev => {
      const b = ev.target.closest("[data-brain]");
      if (!b || !root.contains(b) || b.disabled) return;
      const card = b.closest("[data-brain-id]");
      const id = card.dataset.brainId;
      const action = b.dataset.brain;
      b.disabled = true;
      try {
        if (action === "accept") await save("desktop_brain_accept", { id });
        if (action === "shareable") await save("desktop_brain_accept", { id, scope: "shareable" });
        if (action === "archive") await save("desktop_brain_status", { id, status: "archived" });
        if (action === "verify") {
          const r = await save("desktop_brain_verify", { id, root: "" });
          toast(r.stale && r.stale.length ? `Stale: ${r.stale.join(", ")}` : "Verified against the code");
        }
        if (action === "share") {
          const channel = prompt("Share to Slack or Teams? Type slack or teams", "slack");
          if (!channel) return;
          const r = await save("desktop_share", { id, channel });
          if (r.text) {
            await navigator.clipboard.writeText(r.text).catch(() => {});
            toast("Copied to clipboard. Paste it in " + (channel === "teams" ? "Teams" : "Slack"));
          }
        }
        if (action === "accept") toast("Accepted");
        if (action === "shareable") toast("Marked shareable");
        if (action === "archive") toast("Archived");
        if (action !== "share") { if (typeof refresh === "function") refresh(); else await reload(); }
      } catch (e) { toast(e.message || "That didn't work"); } finally { b.disabled = false; }
    };
    root.addEventListener("click", root.__brainClicks);
  };
})();