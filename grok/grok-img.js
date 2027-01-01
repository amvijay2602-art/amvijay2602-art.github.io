/* Product photos stay on GitHub Pages. The Grok Build copy asks Pages for a photo
   when the local /count/img file is not in the Grok upload. */
(function () {
  if (window.__bkGrokImg) return;
  window.__bkGrokImg = true;
  var PAGES = "https://amvijay2602-art.github.io";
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
    img.src = PAGES + "/count/img/" + m[1];
  }, true);
})();
