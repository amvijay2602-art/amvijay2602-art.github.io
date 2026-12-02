/* Birkhill Rewards Club, shop TV.
   ES5 only. Loaded by rewards-tv/index.html.
   Reads the same till feed as the phone page: /rewards/promotions.json
   Then loads the staff TV choice with a script tag (no fetch, no CORS).
   If this file fails to parse, or either request fails, or nothing is ticked,
   the offers already printed in index.html stay on screen. */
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

  function offerHtml(p) {
    var deal = esc(p.deal || "");
    var name = esc(p.headline || p.title || "Offer");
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

  /* null means show every current offer. A chosen list with no ids is the same. */
  function chosenMap(picks) {
    var map = {};
    var ids;
    var i;
    var id;
    var n = 0;
    if (!picks || picks.mode !== "chosen") return null;
    ids = picks.ids;
    if (!ids || !ids.length) return null;
    for (i = 0; i < ids.length; i++) {
      id = String(ids[i] || "");
      if (!id || map[id]) continue;
      map[id] = 1;
      n++;
    }
    return n ? map : null;
  }

  function render(data, nowMs) {
    var promos = (data && data.promotions) || [];
    var now = (nowMs || nowMs === 0) ? nowMs : new Date().getTime();
    var picked = chosenMap(data && data.tv_picks);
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
      if (picked && !picked[String(p.id || "")]) continue;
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
      ha = String(a.headline || a.title || "").toLowerCase();
      hb = String(b.headline || b.title || "").toLowerCase();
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
      html = picked
        ? '<div style="padding:28px 36px;font-size:36px;line-height:1.3;color:#ffffff;">The offers chosen for the TV are not on sale just now. Tick current offers in the Rewards staff app, or clear the ticks to show every offer.</div>'
        : '<div style="padding:28px 36px;font-size:36px;line-height:1.3;color:#ffffff;">No current promotions just now.</div>';
    }

    when = data && data.updated ? String(data.updated) : "";
    if (picked) {
      msg = list.length + (list.length === 1 ? " offer chosen for the TV." : " offers chosen for the TV.");
      if (when) msg += " Updated " + when + ", from the till.";
    } else {
      msg = when ? ("Updated " + when + ", from the till. " + list.length + " offers.") : (list.length + " offers.");
    }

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

  var PICKS_URL = "https://rewards-club-staging-production.up.railway.app/api/club/tv-picks.js";
  var picksState = null;
  var picksKnown = false;
  var feedState = null;

  function tryShow() {
    var copy;
    if (!feedState || !picksKnown) return;
    copy = {
      promotions: feedState.promotions,
      updated: feedState.updated,
      updated_iso: feedState.updated_iso,
      tv_picks: picksState
    };
    apply(render(copy));
  }

  function acceptPicks(data) {
    if (!data || (data.mode !== "chosen" && data.mode !== "all")) {
      if (!picksKnown) {
        picksKnown = true;
        tryShow();
      }
      return;
    }
    picksState = data;
    picksKnown = true;
    tryShow();
  }

  function loadFeed() {
    var xhr;
    var url;
    try {
      xhr = new XMLHttpRequest();
    } catch (e) {
      return;
    }
    url = "/rewards/promotions.json?t=" + new Date().getTime();
    try {
      xhr.open("GET", url, true);
    } catch (e2) {
      return;
    }
    try {
      xhr.overrideMimeType("application/json;charset=UTF-8");
    } catch (e3) {}
    xhr.onreadystatechange = function () {
      var data;
      if (xhr.readyState !== 4) return;
      if (xhr.status !== 200) return;
      try {
        data = JSON.parse(xhr.responseText);
      } catch (err) {
        return;
      }
      feedState = data;
      tryShow();
    };
    try {
      xhr.send(null);
    } catch (e4) {}
  }

  /* Script tag, not fetch. Old Samsung browsers load cross-origin scripts and do not speak CORS. */
  function loadPicks() {
    var s;
    var head;
    var old;
    function unblock() {
      if (picksKnown) return;
      picksKnown = true;
      tryShow();
    }
    if (typeof document === "undefined" || !document.createElement) return;
    head = document.getElementsByTagName("head")[0];
    if (!head) return;
    old = document.getElementById("tv-picks-script");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    s = document.createElement("script");
    s.id = "tv-picks-script";
    try { s.async = false; } catch (e) {}
    s.onload = function () { setTimeout(unblock, 300); };
    s.onerror = function () { unblock(); };
    s.onreadystatechange = function () {
      if (s.readyState === "loaded" || s.readyState === "complete") setTimeout(unblock, 300);
    };
    s.src = PICKS_URL + "?t=" + new Date().getTime();
    head.appendChild(s);
    setTimeout(unblock, 8000);
  }

  function boot() {
    loadFeed();
    loadPicks();
    setInterval(function () {
      loadFeed();
      loadPicks();
    }, 120000);
  }

  return { render: render, apply: apply, boot: boot, acceptPicks: acceptPicks, esc: esc };
})();

function BirkhillTvPicks(data) {
  if (typeof BirkhillTv !== "undefined" && BirkhillTv && BirkhillTv.acceptPicks) {
    BirkhillTv.acceptPicks(data);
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
