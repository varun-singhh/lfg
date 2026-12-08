/* A small, dependency-free line/area chart for LFG: smooth (monotone) curves, a hover crosshair with one tooltip
   for every series, a legend that toggles series, keyboard support, and redraw on resize. Used by Usage and
   Memory & Power. Colours come from the theme's --series-* variables, so every theme and accent applies. */
(function () {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CHARTS = new WeakMap();

  // Monotone cubic interpolation (Fritsch–Carlson): smooth, never overshoots the data.
  function smoothPath(pts) {
    if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : "";
    const n = pts.length, dx = [], m = [], t = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1); }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b;
      if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const c = dx[i] / 3;
      d += ` C${(pts[i][0] + c).toFixed(1)},${(pts[i][1] + c * t[i]).toFixed(1)} ${(pts[i + 1][0] - c).toFixed(1)},${(pts[i + 1][1] - c * t[i + 1]).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
    }
    return d;
  }

  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }

  /* opts: { labels: [x labels], series: [{ name, values, color?, dashed?, area? }], yfmt(v), xfmt(label),
     tip(i) -> extra html for the tooltip, onPick(i), height, max } */
  function render(el, opts) {
    const prev = CHARTS.get(el);
    const hidden = prev ? prev.hidden : new Set(opts.hidden || []);
    const state = { opts, hidden, hover: -1 };
    CHARTS.set(el, state);
    draw(el, state);
    if (!prev && typeof ResizeObserver === "function") {
      let w = el.clientWidth;
      new ResizeObserver(() => { if (Math.abs(el.clientWidth - w) > 4) { w = el.clientWidth; draw(el, CHARTS.get(el)); } }).observe(el);
    }
  }

  function draw(el, st) {
    const o = st.opts, labels = o.labels || [], n = labels.length;
    const W = Math.max(280, el.clientWidth || 640), H = o.height || 220;
    const padL = 52, padR = 14, padT = 14, padB = 28;
    const iw = W - padL - padR, ih = H - padT - padB;
    const yfmt = o.yfmt || (v => String(Math.round(v))), xfmt = o.xfmt || (l => l);
    const series = o.series.map((s, k) => Object.assign({ color: `var(--series-${(k % 3) + 1})` }, s));
    const shown = series.filter(s => !st.hidden.has(s.name));
    const peak = Math.max(0, ...shown.flatMap(s => s.values.map(v => +v || 0)));
    const ymax = o.max || niceMax(peak * 1.08);
    const x = i => padL + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = v => padT + ih - (Math.max(0, +v || 0) / ymax) * ih;
    const grid = [0, .25, .5, .75, 1].map(f => {
      const gy = padT + ih - f * ih;
      return `<line class="lc-grid" x1="${padL}" x2="${W - padR}" y1="${gy}" y2="${gy}"/><text class="lc-y" x="${padL - 8}" y="${gy + 4}">${esc(yfmt(ymax * f))}</text>`;
    }).join("");
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 72))));
    const xs = labels.map((l, i) => (i % every === 0 || i === n - 1) && !(i !== n - 1 && n - 1 - i < every / 2)
      ? `<text class="lc-x" x="${x(i)}" y="${H - 8}">${esc(xfmt(l))}</text>` : "").join("");
    const paths = shown.map((s, k) => {
      const pts = s.values.map((v, i) => [x(i), y(v)]);
      const line = smoothPath(pts);
      const gid = `lc-g-${Math.random().toString(36).slice(2, 8)}-${k}`;
      const area = s.area !== false && !s.dashed && pts.length > 1
        ? `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".22"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>
           <path d="${line} L${pts[pts.length - 1][0].toFixed(1)},${padT + ih} L${pts[0][0].toFixed(1)},${padT + ih} Z" fill="url(#${gid})"/>` : "";
      return `${area}<path class="lc-line${s.dashed ? " dashed" : ""}" d="${line}" stroke="${s.color}"/>`;
    }).join("");
    const legend = series.length > 1 ? `<div class="lc-legend">${series.map(s => `<button type="button" class="lc-key${st.hidden.has(s.name) ? " off" : ""}" data-lc-key="${esc(s.name)}"><i style="background:${s.color}"${s.dashed ? ' class="dashed"' : ""}></i>${esc(s.name)}</button>`).join("")}</div>` : "";
    el.innerHTML = `${legend}<div class="lc-wrap" tabindex="0" role="img" aria-label="${esc(o.label || "Chart")}">
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none">${grid}${xs}${paths}
        <line class="lc-cross" y1="${padT}" y2="${padT + ih}" x1="-10" x2="-10"/><g class="lc-dots"></g></svg>
      <div class="lc-tip" hidden></div></div>`;
    const wrap = el.querySelector(".lc-wrap"), svg = el.querySelector("svg"), tip = el.querySelector(".lc-tip");
    const cross = el.querySelector(".lc-cross"), dots = el.querySelector(".lc-dots");
    const show = i => {
      st.hover = i;
      if (i < 0 || i >= n) { tip.hidden = true; cross.setAttribute("x1", -10); cross.setAttribute("x2", -10); dots.innerHTML = ""; return; }
      const cx = x(i);
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx);
      dots.innerHTML = shown.map(s => `<circle cx="${cx}" cy="${y(s.values[i])}" r="4" fill="var(--surface)" stroke="${s.color}" stroke-width="2"/>`).join("");
      tip.innerHTML = `<b>${esc(o.tipTitle ? o.tipTitle(i) : labels[i])}</b>${shown.map(s => `<div class="lc-row"><i style="background:${s.color}"></i><span>${esc(s.name)}</span><b>${esc((s.fmt || yfmt)(s.values[i] || 0))}</b></div>`).join("")}${o.tip ? o.tip(i) || "" : ""}`;
      tip.hidden = false;
      const left = (cx / W) * wrap.clientWidth;
      tip.style.left = Math.min(wrap.clientWidth - tip.offsetWidth - 4, Math.max(4, left + 12 + tip.offsetWidth > wrap.clientWidth ? left - tip.offsetWidth - 12 : left + 12)) + "px";
    };
    const at = ev => {
      const r = svg.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * W;
      return n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - padL) / iw) * (n - 1))));
    };
    svg.addEventListener("mousemove", ev => show(at(ev)));
    wrap.addEventListener("mouseleave", () => show(-1));
    if (o.onPick) svg.addEventListener("click", ev => o.onPick(at(ev)));
    wrap.addEventListener("keydown", ev => {
      if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { ev.preventDefault(); show(Math.max(0, Math.min(n - 1, (st.hover < 0 ? n - 1 : st.hover) + (ev.key === "ArrowRight" ? 1 : -1)))); }
      if (ev.key === "Enter" && o.onPick && st.hover >= 0) o.onPick(st.hover);
      if (ev.key === "Escape") show(-1);
    });
    el.querySelectorAll("[data-lc-key]").forEach(b => b.onclick = () => {
      const k = b.dataset.lcKey;
      if (st.hidden.has(k)) st.hidden.delete(k); else if (st.hidden.size < series.length - 1) st.hidden.add(k);
      draw(el, st);
    });
  }

  window.lfgChart = { render };
})();
