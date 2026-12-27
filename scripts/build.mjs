/**
 * scripts/build.mjs — build an installable zip.
 *
 *   node scripts/build.mjs            -> dist/quicksearch-chrome.zip  (manifest.json)
 *   node scripts/build.mjs --firefox  -> dist/quicksearch-firefox.zip (manifest.firefox.json as manifest.json)
 *
 * Zero dependencies: uses PowerShell's Compress-Archive on Windows and the
 * `zip` CLI elsewhere.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const firefox = process.argv.includes("--firefox");

const FILES = [
  "background.js",
  "engines.js",
  "content.js",
  "popup/popup.html",
  "popup/popup.css",
  "popup/popup.js",
  "popup/fonts/archivo-latin.woff2",
  "popup/fonts/plexmono-500.woff2",
  "popup/fonts/plexmono-600.woff2",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-96.png",
  "icons/icon-128.png",
];

const stage = fs.mkdtempSync(path.join(os.tmpdir(), "quicksearch-build-"));
const distDir = path.join(root, "dist");
fs.mkdirSync(distDir, { recursive: true });

function copy(relPath) {
  const src = path.join(root, relPath);
  const dest = path.join(stage, relPath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

for (const file of FILES) copy(file);
fs.copyFileSync(
  path.join(root, firefox ? "manifest.firefox.json" : "manifest.json"),
  path.join(stage, "manifest.json")
);

const out = path.join(distDir, firefox ? "quicksearch-firefox.zip" : "quicksearch-chrome.zip");
if (fs.existsSync(out)) fs.rmSync(out);

if (process.platform === "win32") {
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${stage}\\*' -DestinationPath '${out}' -Force`,
    ],
    { stdio: "inherit" }
  );
} else {
  execFileSync("zip", ["-r", "-q", out, "."], { cwd: stage, stdio: "inherit" });
}

fs.rmSync(stage, { recursive: true, force: true });
console.log(`Built ${path.relative(root, out)} (${firefox ? "Firefox" : "Chrome/Edge"})`);
