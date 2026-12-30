/* If a product photo is missing at the GitHub Pages path, try the Grok Build assets path.
   On GitHub Pages the original files exist, so this fallback does not run. */
(function () {
  if (window.__bkGrokImg) return;
  window.__bkGrokImg = true;
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG" || img.getAttribute("data-grok-img") === "1") return;
    var src = img.getAttribute("src") || "";
    var url;
    try { url = new URL(src, location.href); } catch (err) { return; }
    if (url.origin !== location.origin) return;
    var m = /\/count\/img\/([^\/]+\.jpe?g)$/i.exec(url.pathname);
    if (!m) return;
    img.setAttribute("data-grok-img", "1");
    img.src = "/__cursor/assets/count/img/" + m[1];
  }, true);
})();
