/* LFG Desktop's Quick Ask: a small box at the bottom centre of the screen, over any app. Pick a project, ask, and the
   question starts a new LFG session; the main window then opens on that session. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const form = $("qa"), ta = $("qa-text"), sel = $("qa-repo"), send = $("qa-send"), msg = $("qa-msg");
  const T = window.__TAURI__ || {}, invoke = T.core && T.core.invoke;
  const headers = extra => Object.assign({ "X-LFG": "1" },
    window.__LFG_DESKTOP_TOKEN__ ? { "X-LFG-Desktop": window.__LFG_DESKTOP_TOKEN__ } : {}, extra || {});
  const say = (text, err) => { msg.textContent = text || ""; msg.classList.toggle("err", !!err); fit(); };
  const hide = () => { if (invoke) invoke("quick_hide").catch(() => {}); };

  function fit() {  // grow with the text, and tell the window its height
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
    send.disabled = !ta.value.trim() || !sel.value;
    if (invoke) invoke("quick_resize", { height: Math.ceil(form.getBoundingClientRect().height + 12) }).catch(() => {});
  }

  async function loadRepos() {
    try {
      const r = await fetch("/api/repos", { headers: headers() });
      const d = await r.json();
      const repos = (d.repos || []).filter(x => x && x.id);
      const last = localStorage.getItem("lfg.quick.repo") || localStorage.getItem("lfg.repo") || "";
      sel.innerHTML = repos.map(x => `<option value="${x.id.replace(/"/g, "&quot;")}">${String(x.name || x.id).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</option>`).join("");
      if (repos.some(x => x.id === last)) sel.value = last;
      if (!repos.length) say("No projects yet: turn LFG on in a repo first.", true);
    } catch (e) { say("LFG isn't answering: " + e.message, true); }
    fit();
  }

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const text = ta.value.trim(), repo = sel.value;
    if (!text || !repo || send.disabled) return;
    send.disabled = true;
    say("Starting a session…");
    try {
      const r = await fetch("/api/save/sess_start", { method: "POST", headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({ repo, text, mode: "default" }) });
      const d = await r.json();
      if (!d || d.ok === false || !d.id) throw new Error((d && (d.why || d.error)) || "LFG couldn't start the session");
      localStorage.setItem("lfg.quick.repo", repo);
      ta.value = "";
      say("");
      if (invoke) await invoke("quick_open", { repo, href: "#sessions/" + d.id });
    } catch (err) { say(err.message, true); send.disabled = false; }
  });
  ta.addEventListener("input", fit);
  sel.addEventListener("change", () => { localStorage.setItem("lfg.quick.repo", sel.value); fit(); ta.focus(); });
  ta.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); hide(); } });
  // Shown again: fresh project list, cursor in the box.
  if (T.event && T.event.listen) T.event.listen("lfg-quick-show", () => { say(""); loadRepos(); setTimeout(() => ta.focus(), 30); });
  window.addEventListener("focus", () => ta.focus());
  loadRepos();
  ta.focus();
})();
