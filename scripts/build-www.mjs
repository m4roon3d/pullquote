// Copies the static site into www/ for the Capacitor app (Android now, iOS later).
// The site itself needs no build; this only picks the files the app ships with.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['index.html', 'feed.json', 'favicon.svg', 'manifest.webmanifest', 'assets', 'runners']) {
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
}
// Capacitor's plugin bridge (browser build of @capacitor/core), loaded before the app module.
fs.copyFileSync(path.join(root, 'node_modules/@capacitor/core/dist/capacitor.js'), path.join(out, 'assets/js/capacitor.js'));
const indexPath = path.join(out, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');
const tag = '<script type="module" src="assets/js/app.js"></script>';
if (!html.includes(tag)) throw new Error('index.html: app.js script tag not found');
fs.writeFileSync(indexPath, html.replace(tag, `<script src="assets/js/capacitor.js"></script>\n  ${tag}`));
console.log('www/ ready');
