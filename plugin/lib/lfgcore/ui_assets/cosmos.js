/* Sky: a very faint backdrop behind the pages, chosen in Settings → Appearance.
   Drawn once to a canvas (seeded, so it never jumps between visits), tinted with the accent colour. The only
   motion is a slow drift done by the GPU, and none when Motion is Reduced. The Appearance previews are drawn by
   the same code, so what you pick is what you get. */
(function () {
  "use strict";
  let canvas = null, kind = "none", raf = 0;

  function rng(seed) { // mulberry32
    return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function colors() {
    const cs = getComputedStyle(document.documentElement);
    const dark = document.documentElement.dataset.mode === "dark";
    const luxe = location.pathname === "/luxe" || document.documentElement.classList.contains("luxe-embed");  // Luxe's sky is always silver
    return { accent: luxe ? "#c3c7cf" : cs.getPropertyValue("--blue").trim() || "#3b82f6", page: cs.getPropertyValue("--page").trim() || "#111",
      ink: dark ? "255,255,255" : "15,23,42", dark };
  }
  function rgba(hex, a) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex).trim());
    return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : `rgba(59,130,246,${a})`;
  }
  const dot = (g, x, y, r, style) => { g.fillStyle = style; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };

  function stars(g, w, h, r, c, density, maxA) {
    const n = Math.round(w * h / density);
    for (let i = 0; i < n; i++) {
      const s = r() < .93 ? .5 + r() * .6 : 1.1 + r() * .8;
      dot(g, r() * w, r() * h, s, `rgba(${c.ink},${(.15 + r() * .85) * maxA})`);
    }
  }
  /* A constellation: points in a unit box scaled to (sw, sh) at (x, y), joined in order, plus extra pairs. */
  function figure(g, c, pts, x, y, sw, sh, extra) {
    const P = pts.map(([px, py]) => [x + px * sw, y + py * sh]);
    g.strokeStyle = rgba(c.accent, c.dark ? .13 : .1); g.lineWidth = 1;
    g.beginPath(); P.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    (extra || []).forEach(([a, b]) => { g.moveTo(P[a][0], P[a][1]); g.lineTo(P[b][0], P[b][1]); });
    g.stroke();
    P.forEach(([px, py]) => { dot(g, px, py, 4.5, rgba(c.accent, .05)); dot(g, px, py, 1.5, rgba(c.accent, c.dark ? .5 : .35)); });
  }
  function glow(g, x, y, rad, color, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, rgba(color, a)); gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  const SKIES = {
    stars(g, w, h, c) {
      stars(g, w, h, rng(3), c, 5200, c.dark ? .5 : .3);
    },
    constellations(g, w, h, c) {
      stars(g, w, h, rng(7), c, 9000, c.dark ? .5 : .32);
      const k = Math.min(1, w / 1300);
      figure(g, c, [[0, .2], [.12, 0], [.3, .06], [.42, .22], [.62, .28], [.78, .2], [1, .34]], w * .68, h * .1, 260 * k, 120 * k);
      figure(g, c, [[0, .5], [.25, 0], [.5, .45], [.75, .05], [1, .5]], w * .06, h * .66, 170 * k, 90 * k);
      figure(g, c, [[.2, 0], [.8, .05], [.55, .45], [.5, .52], [.45, .6], [.15, 1], [.85, .95]], w * .8, h * .66, 150 * k, 200 * k, [[0, 4], [1, 2]]);
    },
    zodiac(g, w, h, c) {
      stars(g, w, h, rng(17), c, 9000, c.dark ? .5 : .32);
      const k = Math.min(1, w / 1300);
      // Leo, Scorpius, Cygnus
      figure(g, c, [[.1, .3], [0, .1], [.15, 0], [.3, .15], [.35, .45], [.7, .5], [1, .8], [.75, .25], [.35, .45]], w * .7, h * .08, 240 * k, 130 * k);
      figure(g, c, [[0, 0], [.15, .1], [.3, .25], [.38, .45], [.45, .65], [.6, .8], [.8, .85], [.95, .7], [.9, .55]], w * .04, h * .58, 200 * k, 190 * k);
      figure(g, c, [[.5, 0], [.5, .4], [.5, 1], [0, .35], [.5, .4], [1, .45]], w * .84, h * .62, 130 * k, 170 * k);
    },
    milkyway(g, w, h, c) {
      const r = rng(29);
      stars(g, w, h, r, c, 9000, c.dark ? .4 : .26);
      const ang = -.42, cx = w * .55, cy = h * .5, len = Math.hypot(w, h);
      for (let i = 0; i < 5200; i++) {
        const t = (r() - .5) * len, off = (r() + r() + r() - 1.5) * h * .16;
        const x = cx + Math.cos(ang) * t - Math.sin(ang) * off, y = cy + Math.sin(ang) * t + Math.cos(ang) * off;
        if (x < 0 || y < 0 || x > w || y > h) continue;
        const a = (1 - Math.min(1, Math.abs(off) / (h * .3))) * (c.dark ? .32 : .2);
        g.fillStyle = r() < .12 ? rgba(c.accent, a * 1.2) : `rgba(${c.ink},${a})`;
        g.fillRect(x, y, 1, 1);
      }
      for (let i = 0; i < 6; i++) {
        const t = (r() - .5) * len * .8;
        glow(g, cx + Math.cos(ang) * t, cy + Math.sin(ang) * t, h * (.12 + r() * .1), c.accent, c.dark ? .05 : .035);
      }
    },
    galaxy(g, w, h, c) {
      const r = rng(23);
      stars(g, w, h, r, c, 12000, c.dark ? .45 : .28);
      const cx = w * .84, cy = h * .12, R = Math.min(w, h) * .5;
      glow(g, cx, cy, R * .35, c.accent, c.dark ? .26 : .16);
      for (let arm = 0; arm < 2; arm++) {
        for (let i = 0; i < 1400; i++) {
          const t = r() * 4.2, rad = R * .06 * Math.exp(.55 * t), spread = (r() - .5) * (8 + rad * .22);
          const a = t + arm * Math.PI + (r() - .5) * .35;
          const x = cx + Math.cos(a) * rad + spread * .6, y = cy + (Math.sin(a) * rad) * .55 + spread * .35;
          if (x < 0 || y < 0 || x > w || y > h) continue;
          g.fillStyle = r() < .18 ? rgba(c.accent, (c.dark ? .5 : .32) * (1 - t / 4.8)) : `rgba(${c.ink},${(c.dark ? .32 : .2) * (1 - t / 4.8)})`;
          g.fillRect(x, y, r() < .9 ? 1 : 1.6, r() < .9 ? 1 : 1.6);
        }
      }
    },
    andromeda(g, w, h, c) {
      const r = rng(41);
      stars(g, w, h, r, c, 11000, c.dark ? .45 : .28);
      const cx = w * .8, cy = h * .2, R = Math.min(w, h) * .42, tilt = -.55;
      g.save(); g.translate(cx, cy); g.rotate(tilt); g.scale(1, .32);
      for (let i = 5; i > 0; i--) glow(g, 0, 0, R * i / 5, c.accent, (c.dark ? .07 : .05) * (6 - i) / 5);
      g.restore();
      for (let i = 0; i < 2400; i++) {
        const rad = R * Math.sqrt(-Math.log(1 - r() * .98)) * .45, a = r() * Math.PI * 2;
        const ex = Math.cos(a) * rad, ey = Math.sin(a) * rad * .32;
        const x = cx + ex * Math.cos(tilt) - ey * Math.sin(tilt), y = cy + ex * Math.sin(tilt) + ey * Math.cos(tilt);
        if (x < 0 || y < 0 || x > w || y > h) continue;
        g.fillStyle = `rgba(${c.ink},${(c.dark ? .3 : .18) * (1 - Math.min(1, rad / R))})`;
        g.fillRect(x, y, 1, 1);
      }
      glow(g, cx - R * .55, cy + R * .3, R * .1, c.accent, c.dark ? .14 : .1);  // a small companion
    },
    nebula(g, w, h, c) {
      const r = rng(53);
      stars(g, w, h, r, c, 10000, c.dark ? .42 : .26);
      const blobs = [[.82, .18, .3], [.72, .34, .22], [.9, .4, .18], [.12, .78, .24], [.22, .88, .16]];
      blobs.forEach(([x, y, s]) => glow(g, w * x, h * y, Math.min(w, h) * s, c.accent, c.dark ? .07 : .05));
      blobs.forEach(([x, y, s]) => glow(g, w * x + 30, h * y - 20, Math.min(w, h) * s * .5, c.dark ? "#ffffff" : "#334155", c.dark ? .025 : .03));
    },
    solar(g, w, h, c) {
      const r = rng(11);
      stars(g, w, h, r, c, 16000, c.dark ? .4 : .25);
      const cx = w * 1.02, cy = h * 1.05, base = Math.min(w, h);
      glow(g, cx, cy, base * .32, c.accent, c.dark ? .28 : .18);
      [.2, .3, .42, .56, .72, .9, 1.1].forEach((o, i) => {
        const rx = base * o * 1.25, ry = base * o * .9, rot = -.18;
        g.strokeStyle = `rgba(${c.ink},${c.dark ? .06 : .07})`; g.lineWidth = 1;
        g.beginPath(); g.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); g.stroke();
        const a = Math.PI + .25 + r() * 1.2;
        const px = cx + Math.cos(a) * rx * Math.cos(rot) - Math.sin(a) * ry * Math.sin(rot);
        const py = cy + Math.cos(a) * rx * Math.sin(rot) + Math.sin(a) * ry * Math.cos(rot);
        const s = i === 3 ? 4 : i === 5 ? 3.4 : 1.6 + r() * 1.4;
        dot(g, px, py, s, rgba(c.accent, c.dark ? .55 : .38));
        if (i === 5) { g.strokeStyle = rgba(c.accent, .3); g.beginPath(); g.ellipse(px, py, s * 2.4, s * .8, -.4, 0, Math.PI * 2); g.stroke(); }
      });
    },
  };
  const LIST = [["none", "None"], ["stars", "Stars"], ["constellations", "Constellations"], ["zodiac", "Zodiac"],
    ["milkyway", "Milky Way"], ["galaxy", "Galaxy"], ["andromeda", "Andromeda"], ["nebula", "Nebula"], ["solar", "Solar system"]];

  function paint(cv, k, w, h, bg) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const c = colors();
    if (bg) { g.fillStyle = c.page; g.fillRect(0, 0, w, h); }
    if (SKIES[k]) SKIES[k](g, w, h, c);
  }
  function draw() {
    if (!canvas) return;
    canvas.style.width = innerWidth + "px"; canvas.style.height = innerHeight + "px";
    paint(canvas, kind, innerWidth, innerHeight, false);
  }
  /* Settings → Appearance previews: <canvas data-sky-prev="galaxy">, a whole window drawn, then shrunk. */
  function previews(root) {
    (root || document).querySelectorAll("canvas[data-sky-prev]").forEach(cv => {
      const w = cv.clientWidth || 160, h = cv.clientHeight || 80;
      const big = document.createElement("canvas");
      paint(big, cv.dataset.skyPrev, 520, 260, true);  // small enough that 1 px stars survive the shrink
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      const g = cv.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(big, 0, 0, cv.width, cv.height);
    });
  }

  function apply() {
    const want = document.documentElement.dataset.sky || "none";
    previews();
    if (want === kind && (canvas || want === "none")) return draw();
    kind = SKIES[want] ? want : "none";
    if (kind === "none") { if (canvas) { canvas.remove(); canvas = null; } document.body.classList.remove("has-sky"); return; }
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.id = "sky"; canvas.setAttribute("aria-hidden", "true");
      document.body.prepend(canvas);
    }
    canvas.className = "sky-" + kind;
    document.body.classList.add("has-sky");
    draw();
  }
  window.lfgSky = { apply, previews, list: LIST };
  let t = 0;
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 120); });
  try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => setTimeout(apply, 50)); } catch (e) { /* old */ }
  new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(apply); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-sky", "data-mode", "data-theme", "data-accent"] });
  // previews appear when Appearance opens
  new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.querySelector && n.querySelector("canvas[data-sky-prev]")))) previews(); })
    .observe(document.body || document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
})();
