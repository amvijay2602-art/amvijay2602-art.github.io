#!/usr/bin/env python3
"""Refresh the no-JavaScript copy of the shop TV page from rewards/promotions.json.

The TV page already reloads that file in the browser. This script only updates
the offers written into index.html, which are what show if JavaScript fails.
Run from the repo root or from this folder:

    python3 rewards-tv/build.py
"""
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FEED = ROOT / "rewards" / "promotions.json"
TV_JS = HERE / "tv.js"
OUT = HERE / "index.html"

PAGE = """<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<meta http-equiv="Pragma" content="no-cache">
<meta http-equiv="Expires" content="0">
<meta http-equiv="refresh" content="600;url=/rewards-tv/">
<meta name="viewport" content="width=device-width">
<title>Birkhill Rewards Club</title>
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0b1c14; color: #ffffff; font-family: Arial, Helvetica, sans-serif; }
  html { overflow: hidden; }
  body { overflow: auto; }
  body.tv-posters, body.tv-fs { overflow: hidden; }
  html, body, * { scrollbar-width: none; -ms-overflow-style: none; }
  html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar { width: 0; height: 0; display: none; }
  img, video { border: 0; outline: 0; }
  *:focus { outline: 0; }
  #keepawake { position:absolute; left:0; top:0; width:100%; height:100%; z-index:0; opacity:1; object-fit:cover; background:#0b1c14; }
  #tvcontent { position:relative; z-index:1; padding-right:34%; }
  #advertbox { position:absolute; right:16px; bottom:16px; width:32%; z-index:3; background:#0f4a2e; border:4px solid #ffd21f; padding:4px; border-radius:10px; -webkit-border-radius:10px; }
  #advert { width:100%; height:auto; display:block; border:0; background:#000000; }
  #soundhint { background:#ffd21f; color:#0b1c14; font-size:28px; font-weight:bold; text-align:center; padding:10px 8px; line-height:1.2; margin:0 0 4px 0; border-radius:6px; -webkit-border-radius:6px; }
  body.advertbig #tvcontent { padding-right:52%; }
  body.advertbig #advertbox { width:48%; }
  #slides { overflow:hidden; padding-bottom:12px; -webkit-box-sizing:border-box; box-sizing:border-box; }
  /* Highlights poster: keep the whole card on screen. Tall product photos must shrink. */
  #slides > div, .tvposter-slide { height:100%; }
  .tvposter-img { max-width:100%; max-height:400px; width:auto; height:auto; object-fit:contain; display:block; margin-left:auto; margin-right:auto; }
  .tvposter-logo { width:150px; height:85px; }
  @media screen and (max-height: 900px) {
    .tvposter-img { max-height:320px; }
    .tvposter-logo { width:120px; height:68px; }
    .tvposter-head { padding:8px 10px 6px 10px !important; }
    .tvposter-photo { padding:6px !important; }
    .tvposter-stage-cell { padding:8px 10px 12px 10px !important; }
    .tvposter-price { padding:10px 14px 12px 14px !important; }
    .tvposter-price div:first-child { font-size:22px !important; }
    .tvposter-price div:nth-child(2) { font-size:44px !important; }
    .tvposter-foot { padding:8px 12px !important; font-size:16px !important; }
  }
  @media screen and (max-height: 780px) {
    .tvposter-img { max-height:280px; }
    .tvposter-logo { width:108px; height:61px; }
  }
  @media screen and (max-height: 740px) {
    .tvposter-img { max-height:260px; }
    .tvposter-nopic { padding:24px !important; }
  }
  /* TV Full Screen: large remote/touch target. Hidden with the cursor after idle in fullscreen. */
  #fsbtn { display:block; position:absolute; right:18px; top:42px; z-index:40; background:#ffd21f; color:#0b1c14; font-size:26px; font-weight:bold; padding:12px 22px; border:3px solid #ffffff; border-radius:10px; -webkit-border-radius:10px; cursor:pointer; }
  body.tv-fs-idle, body.tv-fs-idle * { cursor:none !important; }
  body.tv-fs-idle #fsbtn { display:none; }
  /* Promotion voice readings: "Tap / Press OK for Sound" pill, shown only while the TV blocks sound. */
  #voicepill { display:none; position:absolute; left:18px; bottom:18px; z-index:30; background:#ffd21f; color:#0b1c14; font-size:26px; font-weight:bold; padding:12px 26px; border:3px solid #ffffff; border-radius:30px; -webkit-border-radius:30px; }
  /* Christmas theme: switched on by tv.js adding class christmas-mode to the body (CHRISTMAS_THEME = true in tv.js). */
  body.christmas-mode { background:#3a0608; background:-webkit-linear-gradient(top left, #5a0a0f 0%, #0b3d24 55%, #3a0608 100%); background:linear-gradient(135deg, #5a0a0f 0%, #0b3d24 55%, #3a0608 100%); }
  body.christmas-mode #slides { background:transparent !important; padding-top:62px; padding-bottom:12px; -webkit-box-sizing:border-box; box-sizing:border-box; }
  /* Gold frame belongs on the poster card, not the full-size layout table (that drew a line on the TV edges). */
  body.christmas-mode #slides > div > table { border:0; }
  body.christmas-mode .tvposter-card { border:5px solid #f2c14e; border-radius:16px; -webkit-border-radius:16px; -webkit-box-shadow:0 0 22px 6px rgba(242,193,78,0.75), 0 0 44px 12px rgba(215,38,30,0.45); box-shadow:0 0 22px 6px rgba(242,193,78,0.75), 0 0 44px 12px rgba(215,38,30,0.45); }
  body.christmas-mode #advertbox { border:5px solid #f2c14e; -webkit-box-shadow:0 0 20px 5px rgba(242,193,78,0.8), 0 0 40px 10px rgba(15,122,58,0.6); box-shadow:0 0 20px 5px rgba(242,193,78,0.8), 0 0 40px 10px rgba(15,122,58,0.6); }
  body.christmas-mode #tvcontent { padding-top:62px; }
  #xmaslights { position:absolute; left:0; top:0; width:100%; height:30px; z-index:20; pointer-events:none; text-align:center; overflow:hidden; background:#1d0506; border:0; white-space:nowrap; }
  #xmaslights .xl { display:inline-block; width:15px; height:21px; margin:5px 1.4% 0 1.4%; border-radius:50% 50% 45% 45%; -webkit-border-radius:50% 50% 45% 45%; -webkit-animation:xltwinkle 1.6s ease-in-out infinite alternate; animation:xltwinkle 1.6s ease-in-out infinite alternate; }
  #xmaslights .xl-d1 { -webkit-animation-delay:0.5s; animation-delay:0.5s; }
  #xmaslights .xl-d2 { -webkit-animation-delay:1s; animation-delay:1s; }
  #xmaslights .xl-r { background:#ff3b30; -webkit-box-shadow:0 0 10px 4px rgba(255,59,48,0.9); box-shadow:0 0 10px 4px rgba(255,59,48,0.9); }
  #xmaslights .xl-g { background:#2ecc40; -webkit-box-shadow:0 0 10px 4px rgba(46,204,64,0.9); box-shadow:0 0 10px 4px rgba(46,204,64,0.9); }
  #xmaslights .xl-y { background:#ffd21f; -webkit-box-shadow:0 0 10px 4px rgba(255,210,31,0.9); box-shadow:0 0 10px 4px rgba(255,210,31,0.9); }
  #xmaslights .xl-b { background:#3fa9f5; -webkit-box-shadow:0 0 10px 4px rgba(63,169,245,0.9); box-shadow:0 0 10px 4px rgba(63,169,245,0.9); }
  @-webkit-keyframes xltwinkle { from { opacity:1; } to { opacity:0.35; } }
  @keyframes xltwinkle { from { opacity:1; } to { opacity:0.35; } }
  #xmasbanner { position:absolute; left:0; top:33px; width:66%; z-index:19; pointer-events:none; text-align:center; font-size:22px; line-height:26px; font-weight:bold; color:#ffe08a; letter-spacing:1px; text-shadow:0 0 6px rgba(255,210,31,0.8), 1px 1px 0 #5a0a0f; }
  body.advertbig #xmasbanner { width:48%; }
  #xmassnow { position:absolute; left:0; top:0; width:100%; height:100%; z-index:18; pointer-events:none; overflow:hidden; }
  #xmassnow .sf { position:absolute; top:-30px; color:#ffffff; line-height:1; -webkit-animation-name:xsfall; animation-name:xsfall; -webkit-animation-timing-function:linear; animation-timing-function:linear; -webkit-animation-iteration-count:infinite; animation-iteration-count:infinite; }
  @-webkit-keyframes xsfall { 0% { -webkit-transform:translate(0, -30px); } 50% { -webkit-transform:translate(18px, 540px); } 100% { -webkit-transform:translate(-12px, 1140px); } }
  @keyframes xsfall { 0% { transform:translate(0, -30px); } 50% { transform:translate(18px, 540px); } 100% { transform:translate(-12px, 1140px); } }
</style>
</head>
<body bgcolor="#0b1c14" text="#ffffff" leftmargin="0" topmargin="0" marginwidth="0" marginheight="0">
<div id="fsbtn" tabindex="0" role="button">Full Screen</div>
<!--
  Shop TV page for the old Samsung browser in the store (about 2012-2015).
  Do not add CSS variables, flex, grid, calc, max, min, env, or ES6.
  The offers below are real HTML, so they show when JavaScript does not run.
  tv.js plays the Highlights posters from the Rewards staff app, one at a time.
  If those posters cannot be loaded, the till offers below stay on screen.
  A full-screen looping video (#keepawake) stays behind the posters so the Fire Stick does not go to sleep.
  The shop advert plays in a box in the bottom-right corner (#advertbox). It plays one of the 10 Birkhill Deals Snow Slideshow videos (promo01.mp4 to promo10.mp4) for a whole hour, then the next, chosen from the TV's local wall-clock hour so a reload keeps the same clip. A clip marked big grows the box to about half the screen and the posters shrink to the left; the slideshows stay in the usual corner box. Highlights posters use the left side of the screen. A "Press OK for sound" hint stays on the box until a remote button unmutes the video.
  Rebuild this static copy with: python3 rewards-tv/build.py
-->
<!-- Full-screen looping video so the Fire Stick treats this page as playback and stays awake. It starts muted so autoplay works, then a remote button unmutes a very quiet audio track. Do not use display:none on #keepawake; that can stop playback. -->
<video id="keepawake" src="keepawake.mp4" width="640" height="360" autoplay="autoplay" loop="loop" muted="muted" playsinline="playsinline" webkit-playsinline="true" preload="auto" style="position:absolute;left:0;top:0;width:100%;height:100%;z-index:0;opacity:1;object-fit:cover;border:0;outline:0;"></video>

<!-- Corner advert. Plays one clip for a whole hour, then the next (promo01.mp4 to promo10.mp4, the Birkhill Deals Snow Slideshows). A clip marked big uses a larger about-half-screen box (body.advertbig); the slideshows stay at 32%. tv.js picks the clip from the local hours-since-epoch, replays it when ended fires, and checks once a minute so it changes close to the hour. A duration timer, error, and stalled fallback retry the current clip and only skip if it keeps failing. Starts muted; a remote button unmutes it. The "Press OK for sound" hint hides after that first press. Do not use display:none on #advertbox. The loop attribute is a no-JavaScript fallback for the first clip only; tv.js turns it off so rotation can run. -->
<div id="advertbox">
<div id="soundhint">Press OK for sound</div>
<video id="advert" src="promo01.mp4?v=20261224addr2" width="720" height="900" autoplay="autoplay" loop="loop" muted="muted" playsinline="playsinline" webkit-playsinline="true" preload="auto" style="width:100%;height:auto;display:block;border:0;background:#000000;"></video>
</div>

<div id="tvcontent">
<table width="100%" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td bgcolor="#0f4a2e" style="padding:14px 28px 12px 28px;">
      <img src="/rewards/logo.png" width="180" alt="Birkhill Stores" border="0">
      <div style="font-size:48px;line-height:1.05;font-weight:bold;color:#ffffff;margin-top:4px;">Rewards Club</div>
      <div style="font-size:26px;line-height:1.25;color:#d7f3e3;margin-top:4px;">4-8 Fir Road, Eckington, Sheffield S21 4BY.<br>Open 07:00-21:00. 25 Dec 09:00-17:00. 1 Jan 09:00-21:00.</div>
      <div style="font-size:22px;line-height:1.3;color:#ffe7a3;margin-top:6px;">Don't have a card yet? Ask at the till. Show your card when you pay.</div>
      <div style="font-size:22px;line-height:1.3;color:#ffffff;margin-top:2px;">Alcohol promotions are for people aged 18 or over.</div>
    </td>
  </tr>
</table>

<div style="padding:12px 28px 0 28px;font-size:36px;line-height:1.1;font-weight:bold;color:#ffffff;">Current promotions</div>
<div id="status" style="padding:4px 28px 8px 28px;font-size:22px;line-height:1.3;color:#d7f3e3;">___STATUS___</div>

<div id="offers" data-updated="___STAMP___" data-ids="___IDS___">
___OFFERS___
</div>

<div style="padding:8px 36px 48px 36px;font-size:26px;line-height:1.4;color:#d7f3e3;">
  The shop television shows the Highlights posters. If those cannot be loaded, these till offers stay on screen. Move down with the remote. This screen reloads every 10 minutes.
</div>
</div>

<script src="tv.js?v=20261226fit"></script>
</body>
</html>
"""


def esc(s):
    return (
        str(s)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def main():
    if not FEED.is_file():
        print("Missing till feed: %s" % FEED, file=sys.stderr)
        return 1
    raw = FEED.read_text(encoding="utf-8")
    # Make sure the feed is JSON before asking the page script to render it.
    json.loads(raw)
    proc = subprocess.run(
        ["node", str(TV_JS), "--render"],
        input=raw,
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr or "tv.js --render failed\n")
        return proc.returncode or 1
    built = json.loads(proc.stdout)
    page = PAGE
    page = page.replace("___STATUS___", esc(built["status"]))
    page = page.replace("___STAMP___", esc(built["stamp"]))
    page = page.replace("___IDS___", esc(built["ids"]))
    page = page.replace("___OFFERS___", built["html"])
    if "___" in page:
        print("Page template placeholder left unfilled", file=sys.stderr)
        return 1
    OUT.write_text(page, encoding="utf-8")
    print("Wrote %s (%s)" % (OUT.name, built["status"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
