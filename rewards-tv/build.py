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
  html, body { margin: 0; padding: 0; background: #0b1c14; color: #ffffff; font-family: Arial, Helvetica, sans-serif; }
  img { border: 0; }
</style>
</head>
<body bgcolor="#0b1c14" text="#ffffff" leftmargin="0" topmargin="0" marginwidth="0" marginheight="0">
<!--
  Shop TV page for the old Samsung browser in the store (about 2012-2015).
  Do not add CSS variables, flex, grid, calc, max, min, env, or ES6.
  The offers below are real HTML, so they show when JavaScript does not run.
  tv.js reloads /rewards/promotions.json when the till feed changes,
  then keeps only the offers staff ticked for the TV.
  If that choice is missing or empty, every current offer stays.
  Rebuild this static copy with: python3 rewards-tv/build.py
-->
<table width="100%" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td bgcolor="#0f4a2e" style="padding:14px 28px 12px 28px;">
      <img src="/rewards/logo.png" width="180" alt="Birkhill Stores" border="0">
      <div style="font-size:48px;line-height:1.05;font-weight:bold;color:#ffffff;margin-top:4px;">Rewards Club</div>
      <div style="font-size:26px;line-height:1.25;color:#d7f3e3;margin-top:4px;">6-8 Fir Road, Eckington. Open 7am to 9pm every day.</div>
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
  Offers come from the till. Staff choose which ones appear here. If none are chosen, every current offer is shown. Move down with the remote. This screen checks again every 2 minutes and reloads every 10 minutes.
</div>

<script src="tv.js"></script>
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
