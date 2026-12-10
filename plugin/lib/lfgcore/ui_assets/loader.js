/* One loader for all of LFG: the Lottie animation in loader-data.js, drawn in the theme's accent colour.

   Anything with class "spin" (the old inline spinner) or "lfg-loader" becomes this animation automatically, so
   every place that already shows a spinner gets it with no other change. Until the player has loaded (or if it
   can't), the plain CSS spinner shows instead. The colour follows Settings → Appearance live; with Reduce Motion
   (macOS) or LFG's motion off it holds still and pulses gently. The player is lottie-web's "light" build
   (vendored, SVG only, no expression evaluation), loaded the first time a loader is needed. */
(function () {
  "use strict";
  const PLAYER = "/assets/vendor/lottie-light-5.13.0.min.js";
  const SEL = ".spin, .lfg-loader";
  const live = new Map();  // element -> lottie animation
  let player = null, colour = "", data = null;

  function loadPlayer() {
    if (player) return player;
    player = new Promise((ok, no) => {
      if (window.lottie) return ok(window.lottie);
      const s = document.createElement("script");
      s.src = PLAYER; s.async = true;
      s.onload = () => (window.lottie ? ok(window.lottie) : no(new Error("no lottie")));
      s.onerror = no;
      document.head.appendChild(s);
    });
    return player;
  }

  // The accent as [r, g, b] in 0..1, read through the browser so any CSS colour form works.
  function accent() {
    const probe = document.createElement("i");
    probe.style.cssText = "position:absolute;width:0;height:0;color:var(--blue)";
    document.body.appendChild(probe);
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) || ["37", "99", "235"];
    probe.remove();
    return m.slice(0, 3).map(v => Math.round(+v) / 255);
  }

  // A copy of the animation with every fill and stroke colour set to the accent.
  function tinted(rgb) {
    const out = JSON.parse(JSON.stringify(window.LFG_LOADER_DATA));
    (function walk(o) {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== "object") return;
      if ((o.ty === "fl" || o.ty === "st") && o.c && Array.isArray(o.c.k) && typeof o.c.k[0] === "number") {
        o.c.k = [rgb[0], rgb[1], rgb[2], o.c.k[3] == null ? 1 : o.c.k[3]];
      }
      for (const k in o) walk(o[k]);
    })(out);
    return out;
  }

  const still = () => document.documentElement.dataset.motion === "off" ||
    (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  function mount(el, lottie) {
    if (live.has(el) || !el.isConnected || !window.LFG_LOADER_DATA) return;
    const c = accent().join(",");
    if (c !== colour) { colour = c; data = tinted(c.split(",").map(Number)); }
    el.classList.add("lfg-lot");
    el.setAttribute("role", el.getAttribute("role") || "progressbar");
    if (!el.hasAttribute("aria-label")) el.setAttribute("aria-label", "Loading");
    const a = lottie.loadAnimation({ container: el, renderer: "svg", loop: true, autoplay: false, animationData: data,
                                     rendererSettings: { preserveAspectRatio: "xMidYMid meet", progressiveLoad: true } });
    a.addEventListener("DOMLoaded", () => fit(el, a));
    live.set(el, a);
  }

  /* The artwork fills only part of its canvas, so crop to the area it moves through (measured once over the
     whole loop, then reused), so the loader is drawn as large as its box allows. */
  let box = null;
  function fit(el, a) {
    const svg = el.querySelector("svg");
    if (!svg) return;
    if (!box) {
      const frames = Math.max(1, data.op - data.ip);
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (let i = 0; i < 16; i++) {
        a.goToAndStop(Math.floor((i / 16) * frames), true);
        const g = svg.querySelector("g"), b = g && g.getBBox();
        if (b && b.width && b.height) { x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.width); y2 = Math.max(y2, b.y + b.height); }
      }
      if (x2 > x1) { const p = Math.max(x2 - x1, y2 - y1) * 0.08; box = [x1 - p, y1 - p, x2 - x1 + 2 * p, y2 - y1 + 2 * p].map(v => Math.round(v)).join(" "); }
      else box = "0 0 " + data.w + " " + data.h;
    }
    svg.setAttribute("viewBox", box);
    if (still()) { a.goToAndStop(Math.round(frames2() / 2), true); el.classList.add("lfg-still"); }
    else a.goToAndPlay(0, true);
  }
  const frames2 = () => Math.max(1, data.op - data.ip);

  function unmount(el) {
    const a = live.get(el);
    if (a) { try { a.destroy(); } catch (e) { /* already gone */ } }
    live.delete(el);
    el.classList.remove("lfg-lot", "lfg-still");
  }

  /* Boxes that only say "Checking…" (class "loading") or hold a grey placeholder ("skeleton") get the loader
     too: put in front of the text, or centred in the placeholder. */
  const HOSTS = ".loading, .skeleton";
  function adopt(root) {
    const hosts = [];
    if (root.matches && root.matches(HOSTS)) hosts.push(root);
    if (root.querySelectorAll) hosts.push(...root.querySelectorAll(HOSTS));
    for (const h of hosts) {
      if (h.dataset.lfgLd) continue;
      h.dataset.lfgLd = "1";
      const l = document.createElement("span");
      l.className = "lfg-loader" + (h.classList.contains("skeleton") ? " in-skel" : "");
      h.prepend(l);
    }
  }

  function scan(root) {
    adopt(root);
    const els = [];
    if (root.matches && root.matches(SEL)) els.push(root);
    if (root.querySelectorAll) els.push(...root.querySelectorAll(SEL));
    if (!els.length || !window.LFG_LOADER_DATA) return;
    loadPlayer().then(lottie => els.forEach(el => mount(el, lottie))).catch(() => { /* CSS spinner stays */ });
  }

  function sweep() { for (const el of [...live.keys()]) if (!el.isConnected) unmount(el); }

  // Theme, accent or motion changed: redraw the loaders that are showing.
  function retheme() {
    colour = "";
    const els = [...live.keys()];
    els.forEach(unmount);
    if (els.length) loadPlayer().then(lottie => els.forEach(el => mount(el, lottie)));
  }

  function start() {
    new MutationObserver(muts => {
      let removed = false;
      for (const m of muts) {
        m.addedNodes.forEach(n => n.nodeType === 1 && scan(n));
        if (m.removedNodes.length) removed = true;
      }
      if (removed) sweep();
    }).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(retheme).observe(document.documentElement,
      { attributes: true, attributeFilter: ["data-accent", "data-theme", "data-mode", "data-motion"] });
    if (window.matchMedia) {
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme);
      matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", retheme);
    }
    scan(document.body);
  }

  /* For code that wants a loader: lfgLoader("lg") -> '<span class="lfg-loader lg"></span>'. */
  window.lfgLoader = size => `<span class="lfg-loader${size ? " " + size : ""}" aria-label="Loading"></span>`;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
