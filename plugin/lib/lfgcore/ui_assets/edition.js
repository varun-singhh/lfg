/* Which edition of the LFG dashboard to show. Runs in <head>, after the stylesheets.
   - /?embed=luxe: Lite's pages inside LFG Luxe, without Lite's own frame and in Luxe's finish.
   - /luxe: Luxe's finish (gold, silver, copper, graphite, green or blue).
   - Lite's root: someone who chose Luxe goes there, unless they asked for Lite (?lite), are opening a page
     link (#…), or are one of Luxe's own frames (?embed=luxe). The desktop shell sets localStorage first, so
     the app opens in the edition they picked.
   - Luxe is only offered once it exists in this LFG (2.0+): older pages never redirect to a 404. */
(function () {
  "use strict";
  var q = location.search;
  var root = location.pathname === "/" || location.pathname === "/index.html";
  if (location.pathname === "/luxe") {  // Luxe's finish: gold, silver, copper, graphite, green or blue
    try { document.documentElement.dataset.accent = localStorage.getItem("lfg.luxe.accent") || "gold"; } catch (e) { /* private window */ }
    return;
  }
  if (/[?&]embed=luxe\b/.test(q)) {
    document.documentElement.classList.add("luxe-embed");
    if (/[?&]term=1\b/.test(q)) document.documentElement.classList.add("luxe-term");  // Luxe's one terminal
    document.write('<link rel="stylesheet" href="/assets/luxe-skin.css">');
    return;
  }
  if (!root || /[?&]lite\b/.test(q) || location.hash || window.top !== window) return;
  try {
    if (localStorage.getItem("lfg.edition") === "luxe" && localStorage.getItem("lfg.luxe.available") === "yes") {
      location.replace("/luxe" + q);
    }
  } catch (e) { /* private window */ }
})();