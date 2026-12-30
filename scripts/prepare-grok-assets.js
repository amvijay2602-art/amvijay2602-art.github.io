/* Copy product photos into the Grok Build assets folder.
   GitHub Pages keeps serving count/img from git. The Grok upload cannot
   carry those photos in the main pack, so they ship as app assets. */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const srcDir = path.join(root, "count", "img");
const destDir = path.join(root, "__cursor", "assets", "count", "img");

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    const dest = path.join(to, name);
    const st = fs.statSync(src);
    if (st.isDirectory()) copyDir(src, dest);
    else fs.copyFileSync(src, dest);
  }
}

if (!fs.existsSync(srcDir)) {
  console.error("count/img is missing; product photos cannot be prepared.");
  process.exit(1);
}

fs.rmSync(path.join(root, "__cursor", "assets"), { recursive: true, force: true });
copyDir(srcDir, destDir);
const n = fs.readdirSync(destDir).length;
console.log("Prepared " + n + " product photos for Grok Build assets.");
