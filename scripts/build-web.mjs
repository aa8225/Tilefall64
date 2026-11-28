// Copies the game files into www/, the folder Capacitor packages into the
// Android app. Only what the game needs is copied: no README, CNAME,
// service worker or link-preview image.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "www");
const FILES = [
  "index.html",
  "styles.css",
  "game.js",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "apple-touch-icon.png",
  "logo.png",
  "lib",
  "fonts",
  "privacy.html",
  "licences.html",
  "licences",
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const f of FILES) cpSync(join(root, f), join(out, f), { recursive: true });
// In the app the game is served from inside the APK, so:
//  - the service worker (offline caching for the website) is not needed;
//  - a strict Content Security Policy stops the page loading anything from
//    outside the app. 'unsafe-inline' for scripts is required because
//    Capacitor injects its native bridge as an inline script.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; font-src 'self'; media-src 'self' data: blob:; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
for (const page of ["index.html", "privacy.html", "licences.html"]) {
  const file = join(out, page);
  let html = readFileSync(file, "utf8");
  html = html.replace(/\s*<!-- Offline play[\s\S]*?<\/script>/, "");
  if (html.includes("serviceWorker")) throw new Error(page + ": service worker script not removed");
  html = html.replace(
    '<meta charset="utf-8" />',
    '<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="' + CSP + '" />'
  );
  if (!html.includes("Content-Security-Policy")) throw new Error(page + ": CSP not added");
  writeFileSync(file, html);
}
console.log("Copied game into www/");
