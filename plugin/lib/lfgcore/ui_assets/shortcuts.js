/* Keyboard shortcuts: one list, one place.

   In LFG Desktop every shortcut is a native menu item (File, View, Go, Window), so it shows in the menu bar and
   works from any workspace tab; the shell sends its action here as an `lfg-shortcut` event. In a browser, the
   same actions run from the keyboard where the browser allows it (⌥1…⌥9 instead of ⌘1…⌘9, which switch browser
   tabs). ⌘/ shows the whole list. */
(function () {
  "use strict";
  const desktop = !!window.__LFG_DESKTOP__;
  const mac = /Mac/.test(navigator.platform);
  const M = mac ? "⌘" : "Ctrl+", S = mac ? "⇧" : "Shift+", A = mac ? "⌥" : "Alt+";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = t => (typeof window.toastText === "function" ? window.toastText(t) : undefined);
  const go = k => { location.hash = "#" + k; };

  /* [keys, what it does, desktop only] */
  const SHEET = [
    ["Everywhere", [
      [`${M}K`, "Command palette: any page, session, work item or action"],
      [`${M}/`, "This list"],
      [`${M}${S}Space`, "Quick Ask from any app (LFG Desktop)", true],
      [`${M}N`, "New Claude session"],
      [`${M}R`, "Refresh this page's data", true],
      [`${M},`, "Settings"],
    ]],
    ["Repo tabs", [
      [`${M}T`, "Open another repo in a new tab (its branch is picked inside the tab)", true],
      [`${M}${S}]  /  ${M}${S}[`, "Next / previous tab", true],
      [`${M}W`, "Close this tab (the main window hides to the menu bar)", true],
      ["Overview → Open in new tab", "Open any repo as a tab", true],
    ]],
    ["Pages", [
      [desktop ? `${M}1 … ${M}9` : `${A}1 … ${A}9`, "The pages in your sidebar, in your order"],
      [`${M}${S}H`, "Overview: every repo and branch", true],
      [`${M}${S}M`, "Memory & Power", true],
      [`${M}[  /  ${M}]`, "Back / forward"],
    ]],
    ["Panels", [
      [`${M}\``, "Terminal"],
      [`${M}\\`, "Collapse or expand the sidebar"],
      [`${M}S`, "Save the open file (Editor)"],
      [`${M}F`, "Find in the open file (Editor)"],
      [`${M}${S}F`, "Search across the project (Editor)"],
      ["Esc", "Close a panel, palette or sheet"],
    ]],
  ];

  function showSheet() {
    const rows = SHEET.map(([group, items]) => {
      const list = items.filter(([, , d]) => desktop || !d);
      if (!list.length) return "";
      return `<h3 class="kb-h">${esc(group)}</h3><div class="kb-list">${list.map(([k, what]) =>
        `<div class="kb-row"><span class="kb-what">${esc(what)}</span><kbd class="kb-key">${esc(k)}</kbd></div>`).join("")}</div>`;
    }).join("");
    const order = typeof window.sidebarOrder === "function" ? window.sidebarOrder() : [];
    const titles = typeof TITLES !== "undefined" ? TITLES : {};
    const pages = order.slice(0, 9).map((k, i) =>
      `<div class="kb-row"><span class="kb-what">${esc(titles[k] || k)}</span><kbd class="kb-key">${desktop ? M : A}${i + 1}</kbd></div>`).join("");
    const html = `<div class="readable kb">${rows}
      ${pages ? `<h3 class="kb-h">Your sidebar right now</h3><div class="kb-list">${pages}</div>
        <p class="muted small">Reorder the sidebar in <a href="#settings/general">Settings → General → Sidebar</a> and these follow.</p>` : ""}
      ${desktop ? "" : `<p class="muted small">Repo tabs, Quick Ask from any app and the menu-bar item are in the LFG Desktop app.</p>`}</div>`;
    if (typeof openDrawer === "function") openDrawer("Keyboard shortcuts", html);
  }

  function run(action) {
    const st = window.__lfgState || {};
    const m = /^goto-(\d)$/.exec(action || "");
    if (m) {
      const order = typeof window.sidebarOrder === "function" ? window.sidebarOrder() : [];
      const k = order[Number(m[1]) - 1];
      if (k) go(k); else toast(`No page ${m[1]} in your sidebar`);
      return;
    }
    switch (action) {
      case "settings": return go("settings");
      case "overview": return go("inbox");
      case "power": return go("power");
      case "shortcuts": return showSheet();
      case "back": return nav(-1);
      case "forward": return nav(1);
      case "palette": return window.__lfgCommandPalette ? window.__lfgCommandPalette.open() : undefined;
      case "terminal": return typeof termToggle === "function" ? termToggle() : undefined;
      case "sidebar": return typeof setRail === "function" ? setRail(!document.body.classList.contains("rail")) : undefined;
      case "refresh":
        if (st.cache) st.cache = {};
        if (typeof route === "function") route({ soft: true });
        return toast("Refreshed");
      case "new-session":
        go("sessions");
        return window.dispatchEvent(new CustomEvent("lfg-quick-ask"));
      case "new-workspace":
        if (window.openWorkspaceDialog) return window.openWorkspaceDialog(st.repo || "", "");
        return toast("Repo tabs are in the LFG Desktop app");
      default:
        return undefined;
    }
  }
  /* ⌘[ / ⌘]: inside the Editor, with a file open, they move through the places you've been in your code (the
     editor's own history); everywhere else, through the pages you've visited. */
  function nav(dir) {
    const ed = window.lfgEditor;
    try {
      if (ed && ed.active && ed.active() && (dir < 0 ? ed.back() : ed.forward())) return;
    } catch (e) { /* fall through to page history */ }
    return dir < 0 ? history.back() : history.forward();
  }

  /* A quiet reminder in the corner: shown for a few seconds after LFG opens, then a faint ghost until hovered.
     › tucks it against the right edge as a small tab (remembered); clicking the tab brings it back. */
  function navHint() {
    const k = mac ? "⌘" : "Ctrl+";
    const el = document.createElement("div");
    el.className = "nav-hint show";
    el.setAttribute("role", "note");
    el.innerHTML = `<button type="button" class="nh-x" aria-label="Tuck this hint away" title="Tuck away">›</button>` +
      `<button type="button" class="nh-k" data-nh="-1" title="Back">${k}[</button><span>Back</span><i></i>` +
      `<button type="button" class="nh-k" data-nh="1" title="Forward">${k}]</button><span>Forward</span>`;
    const tuck = on => { el.classList.toggle("tucked", on); try { localStorage.setItem("lfg.navhint.tucked", on ? "1" : ""); } catch (x) { /* ignore */ } };
    try { if (localStorage.getItem("lfg.navhint.tucked") === "1") el.classList.add("tucked"); } catch (x) { /* ignore */ }
    document.body.appendChild(el);
    let t = setTimeout(() => el.classList.remove("show"), 4500);
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-nh]");
      if (el.classList.contains("tucked")) return tuck(false);  // the tab: bring it back
      if (b) return nav(+b.dataset.nh);
      if (e.target.closest(".nh-x")) tuck(true);
    });
    // after a jump, show it again briefly, so the way back is obvious
    window.addEventListener("hashchange", () => { if (el.classList.contains("tucked")) return; el.classList.add("show"); clearTimeout(t); t = setTimeout(() => el.classList.remove("show"), 2500); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", navHint); else navHint();

  window.lfgShortcut = run;
  window.addEventListener("lfg-shortcut", e => run(e.detail));

  /* Keys the page handles itself. In Desktop only ⌘/ is needed here (the menu handles the rest); in a browser,
     the ones a browser lets a page have. */
  document.addEventListener("keydown", e => {
    const typing = e.target && e.target.closest && e.target.closest("input, textarea, select, [contenteditable], .xterm");
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.key === "/") { e.preventDefault(); return showSheet(); }
    if (desktop) return;  // LFG Desktop's menu sends ⌘[ / ⌘] as "back" / "forward"
    if (mod && !e.altKey && !e.shiftKey && (e.key === "[" || e.key === "]")) {
      e.preventDefault();
      return nav(e.key === "[" ? -1 : 1);
    }
    if (mod && !e.altKey && !e.shiftKey && e.key === ",") { e.preventDefault(); return run("settings"); }
    if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code) && !typing) {
      e.preventDefault();
      return run("goto-" + e.code.slice(5));
    }
  });
})();
