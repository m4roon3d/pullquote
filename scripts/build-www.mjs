// Copies the static site into www/ for the Capacitor app (Android now, iOS later).
// The site itself needs no build; this only picks the files the app ships with.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['index.html', 'feed.json', 'favicon.svg', 'manifest.webmanifest', 'assets']) {
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
}
console.log('www/ ready');
