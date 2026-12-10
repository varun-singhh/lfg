/* Two small first-time moments.
   - In a browser on a Mac: a one-time card offering LFG Desktop, installed from its GitHub release after a confirm.
   - In LFG Desktop, the first launch: a short welcome with only the features that matter, then out of the way. */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } };
  const desktop = !!window.__LFG_DESKTOP__;
  const mac = /Mac/.test(navigator.platform);
  const I = {
    tabs: "M3 7h7l2 2h9v10H3zM3 7V5h7l2 2",
    overview: "M3 13h5l1.5 3h5l1.5-3h5M5.5 5h13L21 13v6H3v-6z",
    studio: "M4 5h16v14H4zM7.5 10l2.5 2-2.5 2M12 15h4",
    menu: "M3 4h18M7 8h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 17l3-4 2 2 3-5",
    keys: "M4 7h16v10H4zM7 10h.01M10 10h.01M13 10h.01M16 10h.01M8 14h8",
    lock: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
  };
  const ico = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[k]}"/></svg>`;
  const logo = () => (typeof logoSvg === "function" ? logoSvg(36) : "");

  /* ---------------------------------------------------------------- desktop: first-run welcome */
  function welcome() {
    if (get("lfg.desktop.welcomed") === "1") return;
    const F = [
      ["studio", "Studio", "Describe a change; Claude plans, builds and checks it. ⌘N for a new session."],
      ["overview", "Overview", "Every repo and branch with its PRs, sessions and runs, and what needs you first."],
      ["tabs", "A tab per repo", "⌘T opens another repo in its own tab, with its own branch and terminal."],
      ["menu", "Menu bar", "Memory pressure and Claude usage at a glance, Keep Awake, and Quick Ask (⌘⇧Space)."],
      ["keys", "Everything from the keyboard", "⌘K finds any page, session or action. ⌘/ lists every shortcut."],
    ];
    const el = document.createElement("div");
    el.className = "wl-modal";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Welcome to LFG Desktop");
    el.innerHTML = `<div class="wl-card">
      <div class="wl-top">${logo()}<div><h2>Welcome to LFG Desktop</h2><p>Your existing LFG, now a Mac app. Here's what's new.</p></div></div>
      <div class="wl-feats">${F.map(([k, t, d]) => `<div class="wl-feat">${ico(k)}<div><b>${esc(t)}</b><span>${esc(d)}</span></div></div>`).join("")}</div>
      <div class="wl-foot"><span class="wl-priv">${ico("lock")}Local only: no account, server or telemetry.</span><button class="btn primary" data-wl-go>Get started</button></div>
    </div>`;
    document.body.append(el);
    const close = () => { set("lfg.desktop.welcomed", "1"); el.classList.add("out"); setTimeout(() => el.remove(), 160); document.removeEventListener("keydown", key, true); };
    const key = e => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); close(); } };
    el.addEventListener("click", e => { if (e.target === el || e.target.closest("[data-wl-go]")) close(); });
    document.addEventListener("keydown", key, true);
    setTimeout(() => { const b = $("[data-wl-go]", el); if (b) b.focus(); }, 60);
  }

  /* ---------------------------------------------------------------- browser: offer the app */
  /* Shown first, once per release, to people on the browser dashboard. One click installs it (the click is the
     consent: it downloads the app from LFG's GitHub release and copies it to Applications), then opens it. The
     browser dashboard keeps working exactly as before either way. */
  const GATEKEEPER = `<details class="dk-help"><summary>If macOS says it can't be opened</summary>
      <ol><li>Open <b>System Settings → Privacy &amp; Security</b>.</li>
      <li>Scroll to <b>Security</b>: next to “LFG was blocked”, click <b>Open Anyway</b>, then confirm.</li>
      <li>Or in Finder, open <b>Applications</b>, Control-click <b>LFG</b> and choose <b>Open</b>.</li></ol>
      <p>This happens once: LFG Desktop isn't notarized by Apple yet.</p></details>`;
  async function offer() {
    let o;
    try { o = await window.api("desktop_offer"); } catch (e) { return; }
    if (!o || (o.available === false && !o.installed)) return;
    const rel = o.release || {};
    const newer = o.installed && rel.version && o.installed_version && rel.version !== o.installed_version;
    const key = "lfg.desktop.offer." + (o.installed && !newer ? "open" : rel.version || "");
    if (get(key) === "no" || (!o.installed && !rel.version)) return;
    const card = document.createElement("aside");
    card.className = "dk-offer";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "LFG Desktop");
    const head = (title, sub) => `<button class="dk-x" data-dk="close" aria-label="Not now">×</button>
        <div class="dk-head">${logo()}<div><b>${title}</b><span>${sub}</span></div></div>`;
    const draw = (title, sub, body, actions) => { card.innerHTML = head(title, sub) + body + `<div class="dk-actions">${actions}</div>`; };
    const pitch = `<ul class="dk-list"><li>${ico("tabs")}A tab per repo, each with its own terminal</li>
        <li>${ico("menu")}Memory and Claude usage in your menu bar</li><li>${ico("keys")}Native notifications and shortcuts</li></ul>
        <p class="dk-note">Uses the LFG you already have. This browser dashboard keeps working too.</p>`;
    const size = rel.size ? ` · ${Math.round(rel.size / 1e6)} MB` : "";
    if (o.installed && !newer) draw("Open LFG in its app", "LFG Desktop is already on this Mac.", "",
      `<button class="btn small" data-dk="close">Not now</button><button class="btn small primary" data-dk="open">Open LFG Desktop</button>`);
    else draw(newer ? `LFG Desktop ${esc(rel.version)} is out` : "Get LFG Desktop", `Free for macOS · Apple Silicon and Intel${size}`, pitch,
      `<button class="btn small" data-dk="close">Not now</button><button class="btn small primary" data-dk="install">${newer ? "Update" : "Install"} LFG Desktop</button>`);
    document.body.append(card);
    const done = path => draw("LFG Desktop is installed", esc(String(path || "").replace(/\/LFG\.app$/, "")),
      `<p class="dk-note">It's opening now. You'll find it in Applications and in your menu bar.</p>${GATEKEEPER}`,
      `<button class="btn small" data-dk="close">Done</button><button class="btn small primary" data-dk="open">Open again</button>`);
    const poll = async () => {
      let s; try { s = await window.api("desktop_offer"); } catch (e) { return setTimeout(poll, 2000); }
      const j = s.job || {};
      if (j.status === "running") {
        draw("Installing LFG Desktop", esc(rel.version ? "Version " + rel.version : ""), `<div class="dk-progress"><span class="spin"></span>${esc(j.step || "Installing…")}</div>`, "");
        return setTimeout(poll, 1000);
      }
      if (j.status === "done") { set(key, "no"); done(j.path); try { await window.save("desktop_install_open", {}); } catch (e) { /* it can be opened from the card */ } return; }
      if (j.status === "error") draw("It didn't install", "Nothing on your Mac was changed.", `<p class="dk-note bad">${esc(j.error || "Unknown error.")}</p>
        <p class="dk-note">You can also run <code>lfg desktop install</code> in a terminal.</p>`,
        `<button class="btn small" data-dk="close">Close</button><button class="btn small primary" data-dk="install">Try again</button>`);
    };
    card.addEventListener("click", async e => {
      const b = e.target.closest("[data-dk]"); if (!b) return;
      const a = b.dataset.dk;
      if (a === "close") { set(key, "no"); card.remove(); return; }
      if (a === "open") { await window.save("desktop_install_open", {}); return; }
      if (a === "install") {
        b.disabled = true;
        const r = await window.save("desktop_install", { confirmed: true });  // the click is the consent
        if (r && r.ok === false) { draw("It didn't start", "", `<p class="dk-note bad">${esc(r.why || "Unknown error.")}</p>`, `<button class="btn small" data-dk="close">Close</button>`); return; }
        poll();
      }
    });
  }

  /* ---------------------------------------------------------------- desktop: a newer LFG Desktop */
  /* Inside the app (main window only): when a newer LFG Desktop is out, one click installs it in place and
     restarts the app. Checked at launch and every few hours; "Later" hides it until the next version. */
  async function appUpdate() {
    if ((window.__LFG_DESKTOP_WORKSPACE__ || {}).repo || document.querySelector(".dk-offer")) return;
    let o;
    try { o = await window.api("desktop_offer"); } catch (e) { return; }
    const rel = (o && o.release) || {};
    if (!o || !o.update_available || !rel.version) return;
    const key = "lfg.desktop.update." + rel.version;
    if (get(key) === "later") return;
    const card = document.createElement("aside");
    card.className = "dk-offer";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "LFG Desktop update");
    const draw = (title, sub, body, actions) => {
      card.innerHTML = `<button class="dk-x" data-dk="later" aria-label="Later">×</button>
        <div class="dk-head">${logo()}<div><b>${title}</b><span>${sub}</span></div></div>${body}<div class="dk-actions">${actions}</div>`;
    };
    draw(`LFG Desktop ${esc(rel.version)} is available`, `You have ${esc(o.installed_version || "an older version")}`,
      `<p class="dk-note">Installs in place and restarts LFG. Your sessions and settings stay as they are.${rel.notes_url ? ` <a href="${esc(rel.notes_url)}" target="_blank" rel="noopener">What's new</a>` : ""}</p>`,
      `<button class="btn small" data-dk="later">Later</button><button class="btn small primary" data-dk="update">Update and restart</button>`);
    document.body.append(card);
    const poll = async () => {
      let s; try { s = await window.api("desktop_offer"); } catch (e) { return setTimeout(poll, 1500); }
      const j = s.job || {};
      if (j.status === "running") { draw("Updating LFG Desktop", `Version ${esc(rel.version)}`, `<div class="dk-progress"><span class="spin"></span>${esc(j.step || "Updating…")}</div>`, ""); return setTimeout(poll, 1000); }
      if (j.status === "done") {
        draw("Restarting LFG…", `Version ${esc(rel.version)} is installed`, `<p class="dk-note">LFG closes and opens again in a few seconds.</p>`, "");
        // restart_app reopens the replaced app; older apps fall back to the engine's relaunch helper
        const stuck = () => draw("Updated", `Version ${esc(rel.version)} is installed`,
          `<p class="dk-note">LFG didn't reopen on its own. Quit and reopen to finish.</p>`,
          `<button class="btn small" data-dk="later">Later</button><button class="btn small primary" data-dk="relaunch">Quit and reopen</button>`);
        if (!(window.lfgRestart && await window.lfgRestart(j.path))) stuck();
        else setTimeout(stuck, 20000);  // still here: the app didn't quit, so offer the engine's relaunch
        return;
      }
      if (j.status === "error") draw("It didn't update", "LFG Desktop is unchanged.", `<p class="dk-note bad">${esc(j.error || "Unknown error.")}</p>`,
        `<button class="btn small" data-dk="later">Close</button><button class="btn small primary" data-dk="update">Try again</button>`);
    };
    card.addEventListener("click", async e => {
      const b = e.target.closest("[data-dk]"); if (!b) return;
      if (b.dataset.dk === "later") { set(key, "later"); card.remove(); return; }
      if (b.dataset.dk === "relaunch") {
        b.disabled = true;
        const r = await window.save("desktop_relaunch", {});
        if (r && r.ok === false) draw("Couldn't reopen", "", `<p class="dk-note bad">${esc(r.why || "Quit LFG from the menu bar and open it again.")}</p>`, `<button class="btn small" data-dk="later">Close</button>`);
        return;
      }
      if (b.dataset.dk === "update") {
        b.disabled = true;
        const r = await window.save("desktop_install", { confirmed: true });  // the click is the consent
        if (r && r.ok === false) { draw("It didn't start", "", `<p class="dk-note bad">${esc(r.why || "Unknown error.")}</p>`, `<button class="btn small" data-dk="later">Close</button>`); return; }
        poll();
      }
    });
  }

  function start() {
    if (desktop) {
      setTimeout(welcome, 700);
      setTimeout(appUpdate, 5000);
      setInterval(appUpdate, 6 * 3600 * 1000);
      return;
    }
    if (mac) setTimeout(offer, 1200);  // first thing, before tours or promos
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
