/* Birkhill Rewards Club, shop TV.
   ES5 only. Loaded by rewards-tv/index.html.
   Plays the same Highlights posters the customer app shows, one at a time.
   The poster list is loaded with a script tag (no fetch, no CORS).
   If that list cannot be loaded, the till offers already printed in index.html stay on screen. */
var BirkhillTv = (function () {
  "use strict";

  var DEPTS = ["Grocery", "Bakery", "Chilled and frozen", "Snacks", "Soft drinks", "Household"];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function trim(s) {
    return String(s || "").replace(/^\s+|\s+$/g, "");
  }

  /* Old WebKit does not parse ISO-8601 with Date.parse. Read the clock as UTC. */
  function parseIso(s) {
    var m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
    if (!m) return NaN;
    return Date.UTC(
      parseInt(m[1], 10),
      parseInt(m[2], 10) - 1,
      parseInt(m[3], 10),
      parseInt(m[4], 10),
      parseInt(m[5], 10),
      parseInt(m[6], 10)
    );
  }

  function isCurrent(p, now) {
    var s;
    var e;
    if (!p) return false;
    s = parseIso(p.start_iso);
    if (s === s && s > now) return false;
    e = parseIso(p.end_iso);
    if (e === e && e < now) return false;
    return true;
  }

  function picUrl(p) {
    var pic = String((p && p.picture) || "");
    if (!pic || pic.indexOf("..") >= 0) return "";
    if (pic.indexOf("pimg/") === 0 || pic.indexOf("img/") === 0) return "/rewards/" + pic;
    return "";
  }

  function namesOf(p) {
    var lines = (p && p.lines) || [];
    var out = [];
    var seen = {};
    var i;
    var n;
    var key;
    for (i = 0; i < lines.length; i++) {
      n = lines[i] && lines[i].name ? trim(lines[i].name) : "";
      key = n.toLowerCase();
      if (!n || seen[key]) continue;
      seen[key] = 1;
      out.push(n);
    }
    return out;
  }

  function deptRank(name) {
    var i;
    if (name === "Alcohol") return 1000;
    for (i = 0; i < DEPTS.length; i++) {
      if (DEPTS[i] === name) return i;
    }
    return DEPTS.length;
  }

  function displayHead(p) {
    if (p && p.id === "till-15247") return "Smirnoff flavours 70CL";
    if (p && p.id === "till-15246") return "Smirnoff Red and Vodka 70CL";
    return (p && (p.headline || p.title)) || "Offer";
  }

  function offerHtml(p) {
    var deal = esc(p.deal || "");
    var name = esc(displayHead(p));
    var usual = trim(p.normal || "");
    var note = trim(p.note || "");
    var end = trim(p.end || "");
    var pic = picUrl(p);
    var names = namesOf(p);
    var shown = [];
    var extra = "";
    var more = 0;
    var j;
    var html = "";

    html += '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>\n';
    html += '<td width="14" bgcolor="#ffd21f">&nbsp;</td>\n';
    html += '<td bgcolor="#0f4a2e" style="padding:18px 18px 20px 18px;">\n';
    html += '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>\n';
    if (pic) {
      html += '<td width="170" valign="middle" style="padding-right:16px;">\n';
      html += '<img src="' + esc(pic) + '" width="160" alt="" border="0">\n';
      html += "</td>\n";
    }
    html += '<td valign="middle">\n';
    html += '<div style="font-size:44px;line-height:1.05;font-weight:bold;color:#ffd21f;">' + deal + "</div>\n";
    html += '<div style="font-size:32px;line-height:1.2;font-weight:bold;color:#ffffff;margin-top:6px;">' + name + "</div>\n";
    if (usual) {
      html += '<div style="font-size:24px;line-height:1.25;color:#d7f3e3;margin-top:6px;text-decoration:line-through;">Usual price: ' + esc(usual) + "</div>\n";
    }
    if (names.length > 1) {
      for (j = 0; j < names.length && j < 6; j++) shown.push(esc(names[j]));
      more = names.length - shown.length;
      extra = shown.join(", ");
      if (more > 0) extra += " and " + more + " more";
      html += '<div style="font-size:22px;line-height:1.3;color:#d7f3e3;margin-top:6px;">' + extra + "</div>\n";
    }
    if (note) {
      html += '<div style="font-size:22px;line-height:1.3;color:#ffd0a8;margin-top:6px;">' + esc(note) + "</div>\n";
    }
    if (end) {
      html += '<div style="font-size:22px;line-height:1.3;color:#d7f3e3;margin-top:6px;">Ends ' + esc(end) + "</div>\n";
    }
    html += "</td></tr></table>\n</td></tr></table>\n";
    return html;
  }

  function ageBanner() {
    return '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>\n' +
      '<td bgcolor="#8a3d12" style="padding:16px 36px;font-size:32px;line-height:1.25;font-weight:bold;color:#ffffff;">' +
      "Alcohol promotions are for people aged 18 or over." +
      "</td></tr></table>\n";
  }

  function deptHead(name, count) {
    return '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>\n' +
      '<td bgcolor="#ffd21f" height="10" style="font-size:1px;line-height:10px;">&nbsp;</td>\n' +
      "</tr></table>\n" +
      '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>\n' +
      '<td bgcolor="#102117" style="padding:10px 28px;font-size:36px;line-height:1.1;font-weight:bold;color:#ffd21f;">' +
      esc(name) +
      ' <span style="font-size:24px;font-weight:normal;color:#d7f3e3;">(' + count + ")</span>" +
      "</td></tr></table>\n";
  }

  function render(data, nowMs) {
    var promos = (data && data.promotions) || [];
    var now = (nowMs || nowMs === 0) ? nowMs : new Date().getTime();
    var list = [];
    var groups = [];
    var i;
    var p;
    var dept;
    var html = "";
    var chunk;
    var g;
    var ids = [];
    var when;
    var msg;

    for (i = 0; i < promos.length; i++) {
      p = promos[i];
      if (!isCurrent(p, now)) continue;
      list.push(p);
    }

    list.sort(function (a, b) {
      var da = a.department || "Other";
      var db = b.department || "Other";
      var ia = deptRank(da);
      var ib = deptRank(db);
      var ha;
      var hb;
      if (ia !== ib) return ia - ib;
      if (da < db) return -1;
      if (da > db) return 1;
      ha = String(displayHead(a) || "").toLowerCase();
      hb = String(displayHead(b) || "").toLowerCase();
      if (ha < hb) return -1;
      if (ha > hb) return 1;
      if (String(a.id || "") < String(b.id || "")) return -1;
      if (String(a.id || "") > String(b.id || "")) return 1;
      return 0;
    });

    for (i = 0; i < list.length; i++) {
      dept = list[i].department || "Other";
      if (!groups.length || groups[groups.length - 1].name !== dept) {
        groups.push({ name: dept, items: [] });
      }
      groups[groups.length - 1].items.push(list[i]);
      ids.push(String(list[i].id || ""));
    }

    for (g = 0; g < groups.length; g++) {
      if (groups[g].name === "Alcohol") html += ageBanner();
      html += deptHead(groups[g].name, groups[g].items.length);
      html += '<table width="100%" cellpadding="12" cellspacing="0" border="0" bgcolor="#0b1c14">\n';
      chunk = groups[g].items;
      for (i = 0; i < chunk.length; i += 2) {
        html += "<tr>\n";
        html += '<td width="50%" valign="top">\n' + offerHtml(chunk[i]) + "</td>\n";
        if (chunk[i + 1]) {
          html += '<td width="50%" valign="top">\n' + offerHtml(chunk[i + 1]) + "</td>\n";
        } else {
          html += '<td width="50%" valign="top" bgcolor="#0b1c14">&nbsp;</td>\n';
        }
        html += "</tr>\n";
      }
      html += "</table>\n";
    }

    if (!list.length) {
      html = '<div style="padding:28px 36px;font-size:36px;line-height:1.3;color:#ffffff;">No current promotions just now.</div>';
    }

    when = data && data.updated ? String(data.updated) : "";
    msg = when ? ("Updated " + when + ", from the till. " + list.length + " offers.") : (list.length + " offers.");

    return {
      html: html,
      status: msg,
      stamp: String((data && data.updated_iso) || ""),
      ids: ids.join(",")
    };
  }

  function apply(built) {
    var box;
    var status;
    var sameStamp;
    var sameIds;
    if (!built || typeof document === "undefined") return;
    box = document.getElementById("offers");
    if (!box) return;
    sameStamp = (box.getAttribute("data-updated") || "") === (built.stamp || "");
    sameIds = (box.getAttribute("data-ids") || "") === (built.ids || "");
    if (built.stamp && sameStamp && sameIds) return;
    box.innerHTML = built.html;
    if (built.stamp) box.setAttribute("data-updated", built.stamp);
    box.setAttribute("data-ids", built.ids || "");
    status = document.getElementById("status");
    if (status) status.innerHTML = esc(built.status);
  }

  var HIGHLIGHTS_URL = "https://rewards-club-staging-production.up.railway.app/api/club/highlights.js";
  var SLIDE_MS = 8000;
  var slideIndex = 0;
  var slideCount = 0;
  var slideKey = "";
  var slideTimer = null;
  var slidesOn = false;

  function safeImg(url) {
    var s = String(url || "");
    if (/^https:\/\/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+$/.test(s) && s.indexOf("..") < 0) return s;
    if (s.indexOf("/rewards/") === 0 && s.indexOf("..") < 0 && s.indexOf("//") < 0) return s;
    return "";
  }

  /* One Highlights card, drawn with tables so an old television can show it. */
  function posterCard(p, index, visible) {
    var title = esc(p.title || "Offer");
    var sub = trim(p.subtitle || "");
    var price = esc(p.promoPrice || "");
    var save = trim(p.savingText || "");
    var showSave = save && save !== "Special offer";
    var normal = trim(p.normalText || "");
    var ends = esc(p.expiryText || "While stocks last");
    var img = safeImg(p.image);
    var upload = p.kind === "upload";
    var html = "";
    html += '<div id="tvposter' + index + '" class="tvposter-slide" style="display:' + (visible ? "block" : "none") + ';height:100%;">\n';
    html += '<table class="tvposter-stage" width="100%" height="100%" cellpadding="0" cellspacing="0" border="0"><tr>\n';
    html += '<td class="tvposter-stage-cell" align="center" valign="middle" bgcolor="#0b1c14" style="padding:12px 12px 16px 12px;">\n';
    html += '<table class="tvposter-card" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:640px;">\n';
    if (!upload) {
      html += '<tr><td class="tvposter-head" align="center" bgcolor="#ffffff" style="padding:12px 12px 10px 12px;border-bottom:4px solid #f07f12;">\n';
      html += '<img class="tvposter-logo" src="/rewards/logo.png" width="150" height="85" alt="Birkhill Stores" border="0">\n';
      html += "</td></tr>\n";
    }
    html += '<tr><td class="tvposter-photo" align="center" valign="middle" bgcolor="#ffffff" style="position:relative;padding:10px;">\n';
    if (img) html += '<img class="tvposter-img" src="' + esc(img) + '" alt="" border="0" style="max-width:100%;max-height:400px;width:auto;height:auto;object-fit:contain;display:block;margin-left:auto;margin-right:auto;">\n';
    else html += '<div class="tvposter-nopic" style="font-size:28px;color:#5c564c;padding:48px;">No picture</div>\n';
    if (upload && p.addLogo) {
      html += '<div style="position:absolute;left:16px;top:16px;background:#ffffff;padding:4px;">\n';
      html += '<img src="/rewards/logo.png" width="110" height="63" alt="Birkhill Stores" border="0"></div>\n';
    }
    if (showSave) {
      html += '<div style="position:absolute;right:18px;top:18px;width:118px;height:118px;background:#f07f12;border:4px solid #ffffff;border-radius:59px;-webkit-border-radius:59px;overflow:hidden;">\n';
      html += '<table width="118" height="118" cellpadding="8" cellspacing="0" border="0"><tr><td align="center" valign="middle" style="color:#ffffff;font-size:20px;line-height:1.15;font-weight:bold;">' + esc(save) + "</td></tr></table>\n";
      html += "</div>\n";
    }
    html += "</td></tr>\n";
    html += '<tr><td class="tvposter-price" align="center" bgcolor="#d7261e" style="padding:14px 18px 16px 18px;">\n';
    html += '<div style="font-size:26px;line-height:1.2;font-weight:bold;color:#ffffff;">' + title;
    if (sub) html += ' <span style="font-weight:normal;">· ' + esc(sub) + "</span>";
    html += "</div>\n";
    html += '<div style="font-size:54px;line-height:1.05;font-weight:bold;color:#ffd21f;margin-top:4px;">' + price + "</div>\n";
    html += '<div style="margin-top:8px;font-size:20px;line-height:1.3;color:#ffffff;">';
    if (normal) html += '<span style="text-decoration:line-through;">' + esc(normal) + "</span> ";
    html += '<span style="background:#ffffff;color:#0f4a2e;font-weight:bold;padding:3px 10px;">' + ends + "</span>";
    html += "</div>\n</td></tr>\n";
    html += '<tr><td class="tvposter-foot" align="center" bgcolor="#0f4a2e" style="padding:10px 14px;font-size:18px;line-height:1.35;color:#ffffff;">';
    html += "4-8 Fir Road, Eckington, Sheffield, S21 4BY<br>Open 07:00-21:00. 25 Dec 09:00-17:00. 1 Jan 09:00-21:00";
    html += "</td></tr>\n</table>\n</td></tr></table>\n</div>\n";
    return html;
  }

  /* Keep the whole Highlights card, including the green shop footer, inside the TV.
     Tall product photos used to ignore height="400" because height:auto won, so the
     price band and footer dropped below #slides. ES5 only. */
  var posterFitHooked = false;
  var posterFitTimer = null;

  function viewportHeight() {
    var h = 0;
    try {
      h = window.innerHeight || 0;
    } catch (e0) {
      h = 0;
    }
    if (!h) {
      try { h = document.documentElement && document.documentElement.clientHeight; } catch (e1) { h = 0; }
    }
    if (!h) {
      try { h = document.body && document.body.clientHeight; } catch (e2) { h = 0; }
    }
    return h || 0;
  }

  function posterImageCap(vh) {
    /* Start from the designed 400px photo, then shrink only if the card would clip. */
    if (!vh) return 400;
    return 400;
  }

  function applyPosterImageSize(img, maxH) {
    if (!img || !img.style) return;
    img.style.maxWidth = "100%";
    img.style.width = "auto";
    img.style.height = "auto";
    img.style.maxHeight = Math.floor(maxH) + "px";
  }

  function fitPoster() {
    var slide;
    var card;
    var img;
    var vh;
    var cap;
    var room;
    var minTop;
    var rect;
    var imgH;
    var overflow;
    var nextH;
    var guard;
    var pill;
    var pillTop;
    if (typeof document === "undefined" || !slidesOn) return;
    slide = document.getElementById("tvposter" + slideIndex);
    if (!slide) return;
    card = null;
    img = null;
    try { card = slide.getElementsByClassName("tvposter-card")[0]; } catch (e0) { card = null; }
    try { img = slide.getElementsByClassName("tvposter-img")[0]; } catch (e1) { img = null; }
    if (!card) return;
    vh = viewportHeight();
    if (!vh) return;
    cap = posterImageCap(vh);
    room = 22;
    minTop = 8;
    try {
      pill = document.getElementById("voicepill");
      if (pill && pill.offsetHeight && pill.style && pill.style.display !== "none") {
        pillTop = pill.getBoundingClientRect().top;
        if (pillTop && pillTop < vh) room = Math.max(room, vh - pillTop + 10);
      }
    } catch (ePill) {}
    try {
      if (document.body && (" " + (document.body.className || "") + " ").indexOf(" christmas-mode ") >= 0) minTop = 62;
    } catch (e2) {}
    if (img) applyPosterImageSize(img, cap);
    guard = 0;
    while (guard < 6) {
      guard++;
      try { rect = card.getBoundingClientRect(); } catch (e3) { return; }
      overflow = 0;
      if (rect.bottom > vh - room) overflow = rect.bottom - (vh - room);
      if (rect.top < minTop) overflow += minTop - rect.top;
      if (overflow <= 1) break;
      if (!img) break;
      try { imgH = img.getBoundingClientRect().height; } catch (e4) { imgH = 0; }
      nextH = imgH - overflow - 2;
      if (nextH > cap) nextH = cap;
      if (nextH < 72) nextH = 72;
      applyPosterImageSize(img, nextH);
      if (nextH <= 72) break;
    }
  }

  function schedulePosterFit() {
    if (posterFitTimer) clearTimeout(posterFitTimer);
    posterFitTimer = setTimeout(function () {
      posterFitTimer = null;
      fitPoster();
    }, 40);
  }

  function hookPosterFit() {
    var slide;
    var imgs;
    var i;
    var img;
    if (typeof document === "undefined") return;
    slide = document.getElementById("tvposter" + slideIndex);
    if (slide) {
      try { imgs = slide.getElementsByTagName("img"); } catch (e0) { imgs = []; }
      for (i = 0; i < imgs.length; i++) {
        img = imgs[i];
        if (!img) continue;
        img.onload = function () { fitPoster(); };
        try {
          if (img.complete) fitPoster();
        } catch (e1) {}
      }
    }
    if (posterFitHooked) return;
    if (typeof window === "undefined" || !window.addEventListener) {
      posterFitHooked = true;
      return;
    }
    posterFitHooked = true;
    window.addEventListener("resize", schedulePosterFit, false);
    window.addEventListener("orientationchange", schedulePosterFit, false);
  }

  function posterKey(posters) {
    var i;
    var parts = [];
    for (i = 0; i < posters.length; i++) {
      parts.push(String(posters[i].id || i) + "|" + String(posters[i].promoPrice || "") + "|" + String(posters[i].image || ""));
    }
    return parts.join("\n");
  }

  function showPoster(i, chime) {
    var k;
    var el;
    var next;
    var prev;
    if (!slideCount) return;
    prev = slideIndex;
    next = i % slideCount;
    if (next < 0) next = next + slideCount;
    slideIndex = next;
    for (k = 0; k < slideCount; k++) {
      el = document.getElementById("tvposter" + k);
      if (el) el.style.display = k === slideIndex ? "block" : "none";
    }
    /* Chime only when the visible poster actually changes, not on first paint. */
    if (chime && next !== prev) playChime();
    if (VOICE_READINGS) speakPoster(!!(chime && next !== prev));
    fitPoster();
    hookPosterFit();
  }

  function armSlides() {
    if (VOICE_READINGS) return; /* speakPoster plans the next poster instead */
    if (slideTimer) clearInterval(slideTimer);
    slideTimer = null;
    if (slideCount < 2) return;
    slideTimer = setInterval(function () { showPoster(slideIndex + 1, true); }, SLIDE_MS);
  }

  function isTvExtra(node) {
    var id = node && node.id;
    return id === "promovoice" || id === "voicepill" || id === "xmaslights" || id === "xmasbanner" || id === "xmassnow" || id === "fsbtn";
  }

  function hideSlides() {
    var stage;
    var nodes;
    var i;
    var node;
    slidesOn = false;
    setBodyClass("tv-posters", false);
    if (VOICE_READINGS) stopVoice();
    if (slideTimer) { clearInterval(slideTimer); clearTimeout(slideTimer); }
    slideTimer = null;
    slideCount = 0;
    slideKey = "";
    stage = document.getElementById("slides");
    if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
    if (typeof document === "undefined" || !document.body) return;
    nodes = document.body.childNodes;
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (node && node.style && node.id !== "slides" && node.id !== "keepawake" && node.id !== "slidechime" && node.id !== "advertbox" && node.id !== "soundhint" && !isTvExtra(node)) node.style.display = "";
    }
  }

  function showSlides(posters) {
    var stage;
    var html;
    var i;
    var nodes;
    var node;
    var key = posterKey(posters);
    if (slidesOn && key === slideKey) return;
    if (typeof document === "undefined" || !document.body) return;
    html = "";
    for (i = 0; i < posters.length; i++) html += posterCard(posters[i], i, i === 0);
    stage = document.getElementById("slides");
    if (!stage) {
      stage = document.createElement("div");
      stage.id = "slides";
      document.body.insertBefore(stage, document.body.firstChild);
    }
    stage.style.cssText = "position:absolute;left:0;top:0;width:" + (advertClipIsBig(advertIndex) ? "48%" : "66%") + ";height:100%;background:#0b1c14;z-index:2;overflow:hidden;";
    stage.innerHTML = html;
    nodes = document.body.childNodes;
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (node && node.style && node !== stage && node.id !== "keepawake" && node.id !== "slidechime" && node.id !== "advertbox" && node.id !== "soundhint" && !isTvExtra(node)) node.style.display = "none";
    }
    slideCount = posters.length;
    slidePosters = posters;
    slideKey = key;
    slideIndex = 0;
    slidesOn = true;
    setBodyClass("tv-posters", true);
    showPoster(0);
    armSlides();
    applyAdvertSize(advertIndex);
    fitPoster();
    hookPosterFit();
  }

  function acceptHighlights(data) {
    var posters = data && data.posters;
    if (!posters || !posters.length) {
      if (typeof document !== "undefined") hideSlides();
      return;
    }
    showSlides(posters);
  }

  function loadFeed() {
    var xhr;
    try {
      xhr = new XMLHttpRequest();
    } catch (e) {
      return;
    }
    try {
      xhr.open("GET", "/rewards/promotions.json?t=" + new Date().getTime(), true);
    } catch (e2) {
      return;
    }
    try {
      xhr.overrideMimeType("application/json;charset=UTF-8");
    } catch (e3) {}
    xhr.onreadystatechange = function () {
      var data;
      if (xhr.readyState !== 4 || xhr.status !== 200) return;
      try {
        data = JSON.parse(xhr.responseText);
      } catch (err) {
        return;
      }
      apply(render(data));
    };
    try {
      xhr.send(null);
    } catch (e4) {}
  }

  /* Script tag, not fetch. Old Samsung browsers load cross-origin scripts and do not speak CORS. */
  function loadHighlights() {
    var s;
    var head;
    var old;
    if (typeof document === "undefined" || !document.createElement) return;
    head = document.getElementsByTagName("head")[0];
    if (!head) return;
    old = document.getElementById("tv-highlights-script");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    s = document.createElement("script");
    s.id = "tv-highlights-script";
    try { s.async = false; } catch (e) {}
    s.src = HIGHLIGHTS_URL + "?t=" + new Date().getTime();
    head.appendChild(s);
  }


  /* Promotion voice readings (21 Dec 2026).
     Each Highlights poster is read aloud from the Rewards backend, which makes and caches a UK neural voice MP3:
     GET /api/tv/tts/promo/<poster id>. The corner slideshow stays muted so it never talks over the reading.
     The next poster waits until the reading has finished plus VOICE_PAUSE_MS. If the reading errors, is blocked
     by autoplay, or is not finished within VOICE_MAX_MS, the slideshow moves on as normal and never stalls. */
  var VOICE_READINGS = true;
  var VOICE_URL = "https://rewards-club-staging-production.up.railway.app/api/tv/tts/promo/";
  var VOICE_PAUSE_MS = 2000;
  var VOICE_MAX_MS = 22000;
  var VOICE_AFTER_CHIME_MS = 900;
  var VOICE_START_WAIT_MS = 6000;
  var slidePosters = [];
  var voiceEl = null;
  var voiceUnlocked = false;
  var voiceBlocked = false;
  var voiceSeq = 0;
  var voiceTimers = [];
  var voiceDelayTimer = null;

  function clearVoiceTimers() {
    var i;
    for (i = 0; i < voiceTimers.length; i++) clearTimeout(voiceTimers[i]);
    voiceTimers = [];
    if (voiceDelayTimer) clearTimeout(voiceDelayTimer);
    voiceDelayTimer = null;
  }

  function ensureVoice() {
    var a;
    if (voiceEl) return voiceEl;
    if (typeof document === "undefined" || !document.createElement) return null;
    try {
      a = document.createElement("audio");
      a.id = "promovoice";
      try { a.preload = "auto"; } catch (e0) {}
      if (document.body) document.body.appendChild(a);
      voiceEl = a;
    } catch (e) { voiceEl = null; }
    return voiceEl;
  }

  function stopVoice() {
    voiceSeq++;
    clearVoiceTimers();
    try { if (voiceEl && typeof voiceEl.pause === "function") voiceEl.pause(); } catch (e) {}
  }

  function showVoicePill(show) {
    var el;
    try {
      el = document.getElementById("voicepill");
      if (el && el.style) el.style.display = show ? "block" : "none";
      schedulePosterFit();
    } catch (e) {}
  }

  function ensureVoicePill() {
    var el;
    if (typeof document === "undefined" || !document.createElement || !document.body) return;
    if (document.getElementById("voicepill")) return;
    try {
      el = document.createElement("div");
      el.id = "voicepill";
      el.innerHTML = "Tap / Press OK for Sound";
      el.style.display = "none";
      el.onclick = function () { unlockMedia(); };
      document.body.appendChild(el);
    } catch (e) {}
  }

  /* Plan when to move on from the poster now showing. */
  function scheduleAdvance(ms) {
    if (slideTimer) { clearTimeout(slideTimer); clearInterval(slideTimer); }
    slideTimer = null;
    if (slideCount < 2) return;
    slideTimer = setTimeout(function () { showPoster(slideIndex + 1, true); }, ms);
  }

  function speakPoster(afterChime) {
    var p;
    var a;
    var id;
    var seq;
    var started = false;
    var done = false;
    if (!VOICE_READINGS || !slidesOn || !slideCount) return;
    p = slidePosters[slideIndex];
    id = p && p.id ? String(p.id) : "";
    stopVoice();
    seq = voiceSeq;
    if (!id || typeof encodeURIComponent !== "function") { scheduleAdvance(SLIDE_MS); return; }
    a = ensureVoice();
    if (!a) { scheduleAdvance(SLIDE_MS); return; }

    function finish(extraMs) {
      if (done || seq !== voiceSeq) return;
      done = true;
      clearVoiceTimers();
      scheduleAdvance(extraMs);
    }
    function blocked() {
      if (seq !== voiceSeq) return;
      voiceBlocked = true;
      if (!voiceUnlocked) showVoicePill(true);
      finish(SLIDE_MS);
    }
    function playing() {
      if (started || seq !== voiceSeq) return;
      started = true;
      voiceBlocked = false;
      voiceUnlocked = true;
      showVoicePill(false);
    }

    function start() {
      var pr;
      if (seq !== voiceSeq) return;
      try {
        a.onended = function () { finish(VOICE_PAUSE_MS); };
        a.onerror = function () { finish(SLIDE_MS); };
        a.onplaying = function () { playing(); };
        a.src = VOICE_URL + encodeURIComponent(id);
        try { a.muted = false; } catch (e0) {}
        try { a.volume = 1; } catch (e1) {}
      } catch (e2) { finish(SLIDE_MS); return; }
      /* Never stall: hard limit for the whole reading. */
      voiceTimers.push(setTimeout(function () { finish(VOICE_PAUSE_MS); }, VOICE_MAX_MS));
      /* If playback has not started soon, treat it as blocked or failed. */
      voiceTimers.push(setTimeout(function () {
        if (!started && seq === voiceSeq && !done) {
          if (a.paused === false && a.currentTime > 0) { playing(); return; }
          blocked();
        }
      }, VOICE_START_WAIT_MS));
      try {
        if (typeof a.play !== "function") { finish(SLIDE_MS); return; }
        pr = a.play();
        if (pr && typeof pr.then === "function") {
          pr.then(function () { playing(); }, function () { blocked(); });
        }
      } catch (e3) { blocked(); }
    }

    if (afterChime) voiceDelayTimer = setTimeout(start, VOICE_AFTER_CHIME_MS);
    else start();
  }

  /* Called after sound is unlocked by a remote button, click or the pill. */
  function keepAdvertMuted() {
    try { applyAdvertAudio(document.getElementById("advert")); } catch (e) {}
  }

  function unlockVoice() {
    voiceUnlocked = true;
    showVoicePill(false);
    if (voiceBlocked && slidesOn) speakPoster(false);
  }

  /* Full Christmas theme (approved by Vijay, 21 Dec 2026).
     One switch: set CHRISTMAS_THEME = false (here) to turn it all off, e.g. in January.
     Everything is drawn with plain elements and CSS classes (no canvas), pointer-events none, and a small
     number of snowflakes so the Fire TV Stick Silk browser stays smooth. Styles live in index.html / build.py. */
  var CHRISTMAS_THEME = true;
  var XMAS_SNOWFLAKES = 26;
  var XMAS_LIGHTS = 30;

  function xmasAddClass(el, name) {
    if (!el) return;
    if ((" " + (el.className || "") + " ").indexOf(" " + name + " ") < 0) el.className = (el.className ? el.className + " " : "") + name;
  }

  function setupChristmas() {
    var body, lights, banner, snow, i, el, colors, size;
    if (typeof document === "undefined" || !document.body || !document.createElement) return;
    body = document.body;
    if (!CHRISTMAS_THEME) return;
    xmasAddClass(body, "christmas-mode");
    try {
      if (!document.getElementById("xmaslights")) {
        lights = document.createElement("div");
        lights.id = "xmaslights";
        colors = ["xl-r", "xl-g", "xl-y", "xl-b"];
        for (i = 0; i < XMAS_LIGHTS; i++) {
          el = document.createElement("span");
          el.className = "xl " + colors[i % colors.length] + (i % 3 === 1 ? " xl-d1" : (i % 3 === 2 ? " xl-d2" : ""));
          lights.appendChild(el);
        }
        body.appendChild(lights);
      }
      if (!document.getElementById("xmasbanner")) {
        banner = document.createElement("div");
        banner.id = "xmasbanner";
        banner.innerHTML = "&#10052; Merry Christmas from Birkhill Stores &#10052;";
        body.appendChild(banner);
      }
      if (!document.getElementById("xmassnow")) {
        snow = document.createElement("div");
        snow.id = "xmassnow";
        for (i = 0; i < XMAS_SNOWFLAKES; i++) {
          el = document.createElement("span");
          size = 8 + ((i * 7) % 12);
          el.className = "sf" + (i % 4 === 0 ? " sf-big" : "");
          el.innerHTML = i % 3 === 0 ? "&#10052;" : "&#8226;";
          el.style.left = ((i * 37 + 5) % 100) + "%";
          el.style.fontSize = size + "px";
          el.style.opacity = String(0.45 + ((i * 13) % 50) / 100);
          el.style.webkitAnimationDuration = (9 + ((i * 5) % 9)) + "s";
          el.style.animationDuration = (9 + ((i * 5) % 9)) + "s";
          el.style.webkitAnimationDelay = "-" + ((i * 3) % 14) + "s";
          el.style.animationDelay = "-" + ((i * 3) % 14) + "s";
          snow.appendChild(el);
        }
        body.appendChild(snow);
      }
    } catch (e) {}
  }

  /* Soft chime when the Highlights poster changes.
     The till-offer fallback is a static list, so it does not chime.
     Silk may block sound until a remote button is pressed; we unlock then. */
  var chimeEl = null;
  var chimeUnlocked = false;

  function ensureChime() {
    var a;
    var s;
    if (chimeEl) return chimeEl;
    if (typeof document === "undefined" || !document.createElement) return null;
    a = document.createElement("audio");
    a.id = "slidechime";
    try { a.preload = "auto"; } catch (e0) {}
    try { a.volume = 0.65; } catch (e1) {}
    try {
      s = document.createElement("source");
      s.src = "chime.mp3";
      s.type = "audio/mpeg";
      a.appendChild(s);
      s = document.createElement("source");
      s.src = "chime.m4a";
      s.type = "audio/mp4";
      a.appendChild(s);
    } catch (e2) {
      try { a.src = "chime.mp3"; } catch (e3) {}
    }
    if (document.body) document.body.appendChild(a);
    chimeEl = a;
    return a;
  }

  var ADVERT_VOL = 0.5;
  var ADVERT_CLIPS = [
    { src: "promo01.mp4?v=20261224addr2", big: false },
    { src: "promo02.mp4?v=20261224addr2", big: false },
    { src: "promo03.mp4?v=20261224addr2", big: false },
    { src: "promo04.mp4?v=20261224addr2", big: false },
    { src: "promo05.mp4?v=20261224addr2", big: false },
    { src: "promo06.mp4?v=20261224addr2", big: false },
    { src: "promo07.mp4?v=20261224addr2", big: false },
    { src: "promo08.mp4?v=20261224addr2", big: false },
    { src: "promo09.mp4?v=20261224addr2", big: false },
    { src: "promo10.mp4?v=20261224addr2", big: false }
  ];
  var advertIndex = 0;
  var advertEndedHooked = false;
  var mediaUnlocked = false;
  var advertWatchdog = null;
  var advertStallTimer = null;
  var advertAdvanceAt = 0;
  var advertFailCount = 0;
  var advertFailedHour = -1;
  var advertHourTimerHooked = false;

  function duckAdvertForChime() {
    var v;
    try {
      v = document.getElementById("advert");
      if (!v || v.muted) return;
      try { v.volume = 0.15; } catch (e0) {}
      setTimeout(function () {
        try { if (v && !v.muted) v.volume = ADVERT_VOL; } catch (e1) {}
      }, 850);
    } catch (e) {}
  }

  function applyAdvertAudio(v) {
    if (!v) return;
    if (VOICE_READINGS) {
      /* Corner slideshow stays muted so it never talks over the promotion voice reading. */
      try { v.muted = true; } catch (eV) {}
      return;
    }
    if (mediaUnlocked || chimeUnlocked) {
      try { v.muted = false; } catch (e0) {}
      try { v.volume = ADVERT_VOL; } catch (e1) {}
    } else {
      try { v.muted = true; } catch (e2) {}
    }
  }

  function hideSoundHint() {
    var el;
    try {
      el = document.getElementById("soundhint");
      if (el && el.style) el.style.display = "none";
    } catch (e) {}
  }

  function clearAdvertWatchdog() {
    if (advertWatchdog) {
      clearTimeout(advertWatchdog);
      advertWatchdog = null;
    }
  }

  function clearAdvertStallTimer() {
    if (advertStallTimer) {
      clearTimeout(advertStallTimer);
      advertStallTimer = null;
    }
  }

  function advertWatchdogMs(v) {
    var ms = 0;
    try {
      if (v && v.duration && isFinite(v.duration) && v.duration > 0) {
        ms = Math.round((v.duration + 3) * 1000);
      }
    } catch (e) {}
    if (!ms) ms = 60000;
    return ms;
  }

  function armAdvertWatchdog(v) {
    clearAdvertWatchdog();
    advertWatchdog = setTimeout(function () {
      advertWatchdog = null;
      onAdvertFailed();
    }, advertWatchdogMs(v));
  }

  function ensureAdvertWatchdog(v) {
    if (advertWatchdog) return;
    armAdvertWatchdog(v);
  }

  function onAdvertStalled() {
    if (advertStallTimer) return;
    advertStallTimer = setTimeout(function () {
      advertStallTimer = null;
      onAdvertFailed();
    }, 8000);
  }

  /* One clip for the whole wall-clock hour, then the next, cycling.
     Index is hours-since-epoch in the TV's local time, so a reload keeps
     the same clip until the hour changes.
     Each entry may be a filename string or { src: "file.mp4", big: true }.
     big:true grows the corner box to about half the screen. */
  function advertClipSrc(i) {
    var c;
    var n = ADVERT_CLIPS.length;
    if (!n) return "";
    i = ((i % n) + n) % n;
    c = ADVERT_CLIPS[i];
    if (typeof c === "string") return c;
    return (c && c.src) ? c.src : "";
  }

  function advertClipIsBig(i) {
    var c;
    var n = ADVERT_CLIPS.length;
    if (!n) return false;
    i = ((i % n) + n) % n;
    c = ADVERT_CLIPS[i];
    if (!c || typeof c === "string") return false;
    return !!c.big;
  }

  function setBodyClass(name, on) {
    var body;
    var cn;
    var has;
    var parts;
    var i;
    var out;
    if (typeof document === "undefined" || !document.body) return;
    body = document.body;
    cn = body.className ? String(body.className) : "";
    has = (" " + cn + " ").indexOf(" " + name + " ") !== -1;
    if (on && !has) {
      body.className = cn ? (cn + " " + name) : name;
    } else if (!on && has) {
      parts = cn.split(/\s+/);
      out = [];
      for (i = 0; i < parts.length; i++) {
        if (parts[i] && parts[i] !== name) out.push(parts[i]);
      }
      body.className = out.join(" ");
    }
  }

  function applyAdvertSize(i) {
    var big = advertClipIsBig(i);
    var stage;
    var content;
    setBodyClass("advertbig", big);
    try {
      stage = document.getElementById("slides");
      if (stage && stage.style) stage.style.width = big ? "48%" : "66%";
    } catch (e0) {}
    try {
      content = document.getElementById("tvcontent");
      if (content && content.style) content.style.paddingRight = big ? "52%" : "34%";
    } catch (e1) {}
  }

  function advertHourIndex() {
    var d;
    var ms;
    var hour;
    var n = ADVERT_CLIPS.length;
    if (!n) return 0;
    try { d = new Date(); } catch (e0) { return 0; }
    try {
      ms = d.getTime() - (d.getTimezoneOffset() * 60000);
    } catch (e1) {
      try { ms = d.getTime(); } catch (e2) { return 0; }
    }
    hour = Math.floor(ms / 3600000);
    if (!isFinite(hour)) hour = 0;
    return ((hour % n) + n) % n;
  }

  function loadAdvertClip(i, shouldPlay) {
    var v;
    var p;
    if (typeof document === "undefined") return;
    v = document.getElementById("advert");
    if (!v) return;
    advertIndex = ((i % ADVERT_CLIPS.length) + ADVERT_CLIPS.length) % ADVERT_CLIPS.length;
    try { v.loop = false; } catch (e0) {}
    try { if (v.removeAttribute) v.removeAttribute("loop"); } catch (e1) {}
    try { v.src = advertClipSrc(advertIndex); } catch (e2) {}
    try { if (typeof v.load === "function") v.load(); } catch (e3) {}
    applyAdvertSize(advertIndex);
    applyAdvertAudio(v);
    armAdvertWatchdog(v);
    if (shouldPlay && typeof v.play === "function") {
      p = v.play();
      if (p && typeof p.then === "function") {
        p.then(function () { applyAdvertAudio(v); }, function () {});
      }
    }
  }

  function replayAdvertClip() {
    var v;
    var p;
    var restarted = false;
    if (typeof document === "undefined") return;
    v = document.getElementById("advert");
    if (!v) return;
    try { v.loop = false; } catch (e0) {}
    try { if (v.removeAttribute) v.removeAttribute("loop"); } catch (e1) {}
    try { v.pause(); } catch (e2) {}
    try {
      v.currentTime = 0;
      restarted = true;
    } catch (e3) {}
    if (!restarted) {
      loadAdvertClip(advertIndex, true);
      return;
    }
    applyAdvertAudio(v);
    armAdvertWatchdog(v);
    if (typeof v.play === "function") {
      p = v.play();
      if (p && typeof p.then === "function") {
        p.then(function () { applyAdvertAudio(v); }, function () { loadAdvertClip(advertIndex, true); });
      }
    }
  }

  function advertDebounced() {
    var now;
    try { now = new Date().getTime(); } catch (e) { now = 0; }
    if (advertAdvanceAt && now && now - advertAdvanceAt < 1500) return true;
    if (now) advertAdvanceAt = now;
    return false;
  }

  function onAdvertEnded() {
    var wanted;
    if (advertDebounced()) return;
    clearAdvertWatchdog();
    clearAdvertStallTimer();
    advertFailCount = 0;
    wanted = advertHourIndex();
    if (wanted === advertIndex) {
      replayAdvertClip();
    } else {
      advertFailedHour = -1;
      loadAdvertClip(wanted, true);
    }
  }

  function onAdvertFailed() {
    var wanted;
    if (advertDebounced()) return;
    clearAdvertWatchdog();
    clearAdvertStallTimer();
    advertFailCount += 1;
    if (advertFailCount < 2) {
      replayAdvertClip();
      return;
    }
    advertFailCount = 0;
    wanted = advertHourIndex();
    advertFailedHour = wanted;
    loadAdvertClip(advertIndex + 1, true);
  }

  function syncAdvertToHour() {
    var wanted;
    wanted = advertHourIndex();
    if (wanted === advertFailedHour) return;
    if (wanted !== advertIndex) {
      advertFailCount = 0;
      advertFailedHour = -1;
      loadAdvertClip(wanted, true);
    }
  }

  function watchAdvertHour() {
    if (advertHourTimerHooked) return;
    if (typeof setInterval !== "function") return;
    advertHourTimerHooked = true;
    setInterval(function () { syncAdvertToHour(); }, 60000);
  }

  function hookAdvertEnded() {
    var v;
    if (advertEndedHooked) return;
    if (typeof document === "undefined") return;
    v = document.getElementById("advert");
    if (!v || !v.addEventListener) return;
    v.addEventListener("ended", function () { onAdvertEnded(); }, false);
    v.addEventListener("error", function () { onAdvertFailed(); }, false);
    v.addEventListener("stalled", function () { onAdvertStalled(); }, false);
    v.addEventListener("playing", function () { clearAdvertStallTimer(); }, false);
    v.addEventListener("loadedmetadata", function () {
      try {
        if (v.currentTime && v.currentTime > 1) return;
      } catch (e0) {}
      armAdvertWatchdog(v);
    }, false);
    advertEndedHooked = true;
  }

  function playChime() {
    var a;
    var p;
    try {
      a = ensureChime();
      if (!a) return;
      duckAdvertForChime();
      try { a.pause(); } catch (e0) {}
      try { a.currentTime = 0; } catch (e1) {}
      if (typeof a.play === "function") {
        p = a.play();
        if (p && typeof p.then === "function") {
          p.then(function () {}, function () {});
        }
      }
    } catch (e) {}
  }

  /* Keep the hidden keep-awake layer muted once the visible advert has sound,
     so a quiet hum does not play under the shop advert. */
  function unlockKeepAwake() {
    var v;
    var p;
    try {
      v = document.getElementById("keepawake");
      if (!v) return;
      try { v.muted = true; } catch (e0) {}
      try { v.loop = true; } catch (e2) {}
      if (typeof v.play === "function") {
        p = v.play();
        if (p && typeof p.then === "function") {
          p.then(function () {}, function () {});
        }
      }
    } catch (e) {}
  }

  function playAdvert() {
    var v;
    var p;
    try {
      v = document.getElementById("advert");
      if (!v) return;
      hookAdvertEnded();
      watchAdvertHour();
      syncAdvertToHour();
      applyAdvertSize(advertIndex);
      try { v.loop = false; } catch (e0) {}
      try { if (v.removeAttribute) v.removeAttribute("loop"); } catch (e1) {}
      applyAdvertAudio(v);
      ensureAdvertWatchdog(v);
      if (typeof v.play === "function") {
        p = v.play();
        if (p && typeof p.then === "function") {
          p.then(function () {}, function () {});
        }
      }
    } catch (e) {}
  }

  function unlockAdvert() {
    var v;
    var p;
    try {
      v = document.getElementById("advert");
      if (!v) return;
      hookAdvertEnded();
      try { v.loop = false; } catch (e0) {}
      try { if (v.removeAttribute) v.removeAttribute("loop"); } catch (e1) {}
      applyAdvertAudio(v);
      if (typeof v.play === "function") {
        p = v.play();
        if (p && typeof p.then === "function") {
          p.then(function () { applyAdvertAudio(v); }, function () {});
        }
      }
    } catch (e) {}
  }

  function unlockChime() {
    var a;
    var p;
    if (chimeUnlocked) return;
    a = ensureChime();
    if (!a) return;
    try {
      if (typeof a.play === "function") {
        p = a.play();
        if (p && typeof p.then === "function") {
          p.then(function () {
            try { a.pause(); } catch (e0) {}
            try { a.currentTime = 0; } catch (e1) {}
            chimeUnlocked = true;
          }, function () {});
        } else {
          try { a.pause(); } catch (e2) {}
          try { a.currentTime = 0; } catch (e3) {}
          chimeUnlocked = true;
        }
      }
    } catch (e) {}
  }

  function unlockMedia() {
    mediaUnlocked = true;
    hideSoundHint();
    unlockChime();
    unlockAdvert();
    unlockKeepAwake();
    unlockVoice();
  }

  function watchUnlock() {
    if (typeof document === "undefined" || !document.addEventListener) return;
    document.addEventListener("keydown", function () { unlockMedia(); }, false);
    document.addEventListener("click", function () { unlockMedia(); }, false);
  }

  /* Fire Stick screensaver starts after a few minutes unless it thinks media is playing.
     The visible advert playlist is the main keep-awake signal after a remote button unmutes it.
     A muted full-screen keep-awake video stays behind the posters as a backup.
     ES5 only; every new API is feature-detected and wrapped in try/catch. */
  function playKeepAwake() {
    var v;
    var p;
    try {
      v = document.getElementById("keepawake");
      if (!v) return;
      try { v.loop = true; } catch (e2) {}
      try { v.muted = true; } catch (e1) {}
      if (typeof v.play === "function") {
        p = v.play();
        if (p && typeof p.then === "function") {
          p.then(function () {}, function () {});
        }
      }
    } catch (e3) {}
  }

  function requestWakeLock() {
    var p;
    try {
      if (typeof navigator === "undefined" || !navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
      p = navigator.wakeLock.request("screen");
      if (p && typeof p.then === "function") {
        p.then(function () {}, function () {});
      }
    } catch (e) {}
  }

  function keepAwake() {
    playKeepAwake();
    playAdvert();
    requestWakeLock();
  }

  function watchVisibility() {
    if (typeof document === "undefined" || !document.addEventListener) return;
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) keepAwake();
    }, false);
    document.addEventListener("webkitvisibilitychange", function () {
      if (!document.webkitHidden) keepAwake();
    }, false);
  }

  /* TV Full Screen. True fullscreen needs a remote/click gesture.
     Silk, Chrome, Edge and Safari each expose a prefixed API, so every call is feature-detected.
     After idle, the button and mouse cursor hide so the shop TV stays clean. */
  var FS_IDLE_MS = 3000;
  var fsIdleTimer = null;
  var fsHooked = false;

  function fsCurrent() {
    try {
      return document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement || document.mozFullScreenElement || document.msFullscreenElement || null;
    } catch (e) {
      return null;
    }
  }

  function fsIsOn() {
    if (fsCurrent()) return true;
    try {
      if (document.webkitIsFullScreen) return true;
    } catch (e) {}
    return false;
  }

  function fsRequest(el) {
    var req;
    if (!el) return false;
    req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen || el.mozRequestFullScreen || el.msRequestFullscreen;
    if (typeof req !== "function") return false;
    try {
      req.call(el);
      return true;
    } catch (e) {
      return false;
    }
  }

  function fsExit() {
    var ex;
    try {
      ex = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen || document.mozCancelFullScreen || document.msExitFullscreen;
    } catch (e0) {
      ex = null;
    }
    if (typeof ex !== "function") return;
    try { ex.call(document); } catch (e1) {}
  }

  function fsButton() {
    if (typeof document === "undefined" || !document.getElementById) return null;
    return document.getElementById("fsbtn");
  }

  function fsSetLabel() {
    var btn = fsButton();
    if (!btn) return;
    btn.innerHTML = fsIsOn() ? "Exit Full Screen" : "Full Screen";
  }

  function fsShowChrome() {
    var btn;
    setBodyClass("tv-fs-idle", false);
    btn = fsButton();
    if (btn && btn.style) btn.style.display = "block";
    fsSetLabel();
  }

  function fsHideChrome() {
    var btn;
    if (!fsIsOn()) return;
    setBodyClass("tv-fs-idle", true);
    btn = fsButton();
    if (btn && btn.style) btn.style.display = "none";
  }

  function fsArmIdle() {
    if (fsIdleTimer) clearTimeout(fsIdleTimer);
    fsIdleTimer = null;
    if (!fsIsOn()) {
      fsShowChrome();
      return;
    }
    fsIdleTimer = setTimeout(function () {
      fsIdleTimer = null;
      fsHideChrome();
    }, FS_IDLE_MS);
  }

  function fsReveal() {
    fsShowChrome();
    fsArmIdle();
  }

  function fsEnter() {
    var root;
    var body;
    if (typeof document === "undefined") return;
    root = document.documentElement;
    body = document.body;
    if (fsRequest(root)) return;
    fsRequest(body);
  }

  function fsToggle() {
    if (fsIsOn()) fsExit();
    else fsEnter();
  }

  function fsOnChange() {
    if (fsIsOn()) {
      setBodyClass("tv-fs", true);
      fsReveal();
    } else {
      setBodyClass("tv-fs", false);
      setBodyClass("tv-fs-idle", false);
      if (fsIdleTimer) clearTimeout(fsIdleTimer);
      fsIdleTimer = null;
      fsShowChrome();
    }
    schedulePosterFit();
  }

  function fsOnActivity() {
    if (fsIsOn()) fsReveal();
  }

  function setupFullscreen() {
    var btn;
    if (typeof document === "undefined" || !document.body) return;
    btn = fsButton();
    if (btn) {
      btn.onclick = function () {
        unlockMedia();
        fsToggle();
      };
      btn.onkeydown = function (ev) {
        var k = ev && (ev.keyCode || ev.which);
        if (k === 13 || k === 32) {
          if (ev.preventDefault) ev.preventDefault();
          unlockMedia();
          fsToggle();
        }
      };
    }
    fsSetLabel();
    if (fsHooked || !document.addEventListener) return;
    fsHooked = true;
    document.addEventListener("fullscreenchange", fsOnChange, false);
    document.addEventListener("webkitfullscreenchange", fsOnChange, false);
    document.addEventListener("mozfullscreenchange", fsOnChange, false);
    document.addEventListener("MSFullscreenChange", fsOnChange, false);
    document.addEventListener("mousemove", fsOnActivity, false);
    document.addEventListener("mousedown", fsOnActivity, false);
    document.addEventListener("touchstart", fsOnActivity, false);
    document.addEventListener("keydown", fsOnActivity, false);
  }

  function boot() {
    keepAwake();
    watchVisibility();
    ensureChime();
    watchUnlock();
    setupFullscreen();
    setupChristmas();
    if (VOICE_READINGS) { ensureVoice(); ensureVoicePill(); hideSoundHint(); keepAdvertMuted(); }
    loadFeed();
    loadHighlights();
    setInterval(function () {
      keepAwake();
      loadFeed();
      loadHighlights();
    }, 120000);
    setInterval(function () {
      playKeepAwake();
      playAdvert();
    }, 30000);
  }

  return {
    render: render,
    apply: apply,
    boot: boot,
    acceptHighlights: acceptHighlights,
    posterCard: posterCard,
    fitPoster: fitPoster,
    safeImg: safeImg,
    esc: esc
  };
})();

function BirkhillTvHighlights(data) {
  if (typeof BirkhillTv !== "undefined" && BirkhillTv && BirkhillTv.acceptHighlights) {
    BirkhillTv.acceptHighlights(data);
  }
}

if (typeof document !== "undefined" && document.getElementById) {
  BirkhillTv.boot();
}

/* Used only by rewards-tv/build.py. The shop TV never enters this branch. */
if (typeof process !== "undefined" && process.argv && process.argv[2] === "--render") {
  var tvInput = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", function (chunk) { tvInput += chunk; });
  process.stdin.on("end", function () {
    var tvData = JSON.parse(tvInput);
    process.stdout.write(JSON.stringify(BirkhillTv.render(tvData)));
  });
}
