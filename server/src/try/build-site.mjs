// Puts the public site together in site-dist/, ready for Vercel: the website, the guest app at
// /app (build it first: npm run build:guest in frontend/) and the "Try it" API as one function.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '../../..');
const out = path.join(root, 'site-dist');
const guest = path.join(root, 'frontend/dist-guest');
if (!existsSync(guest)) throw new Error('Build the app first: npm run build:guest in frontend/');

// The link to the Vercel project (.vercel) is kept.
if (existsSync(out)) for (const name of readdirSync(out)) if (name !== '.vercel') rmSync(path.join(out, name), { recursive: true });
mkdirSync(path.join(out, 'api'), { recursive: true });

for (const name of readdirSync(path.join(root, 'website'))) {
  if (!name.startsWith('.') && !['README.md', 'vercel.json'].includes(name)) cpSync(path.join(root, 'website', name), path.join(out, name), { recursive: true });
}
cpSync(guest, path.join(out, 'app'), { recursive: true });

// Shown while the app's code is on its way, instead of a white page. The app replaces it.
const page = path.join(out, 'app/index.html');
const html = readFileSync(page, 'utf8');
const ROOT = '<div id="root"></div>';
if (!html.includes(ROOT)) throw new Error('The app page has changed: there is nowhere to put the loading screen');
const loading =
  '<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#f4f6fd;color:#14213d;font:600 17px system-ui,sans-serif">' +
  '<img src="/assets/icon.png" alt="" width="72" height="72" style="border-radius:18px">Opening GetFit 360…</div>';
writeFileSync(page, html.replace(ROOT, `<div id="root">${loading}</div>`));

await build({
  entryPoints: [path.join(root, 'server/src/try/tryApp.ts')],
  outfile: path.join(out, 'api/index.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  logLevel: 'warning',
  // Vercel takes module.exports as the handler.
  footer: { js: 'module.exports = module.exports.default;' },
});

writeFileSync(
  path.join(out, 'vercel.json'),
  JSON.stringify(
    {
      cleanUrls: true,
      functions: { 'api/index.js': { maxDuration: 60 } },
      // Files with a fingerprint in their name never change, so a browser may keep them.
      headers: [
        { source: '/app/(_expo|assets)/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      ],
      rewrites: [
        { source: '/api/:path*', destination: '/api' },
        { source: '/app/:path*', destination: '/app' },
      ],
    },
    null,
    2,
  ),
);
console.log('site-dist/ is ready');
