import { randomBytes } from 'node:crypto';
import { normalizeCode } from './referral';

// The page behind a dietitian's referral link (/join/<code>), for a phone where the link did
// not open the app: most likely the app is not installed yet. It says what to do: get the app,
// then enter the code (shown big, with a copy button), or open the app if it is there.
//
// The code is not looked up here, so the page says nothing about who it belongs to and
// cannot be used to find out which codes exist. The app checks it once entered.

/** The app id behind iOS universal links and Android app links (app.json: bundleIdentifier / package). */
export const APP_ID = 'com.getfit360.app';

const GREEN = '#1F7A54';
const INK = '#14201B';
const MUTED = '#5B6B64';

interface Stores {
  appStore?: string;
  playStore?: string;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The page, and the Content-Security-Policy that lets its one script run and nothing else. */
export function joinPage(raw: string, stores: Stores): { html: string; csp: string; found: boolean } {
  const code = normalizeCode(raw);
  const nonce = randomBytes(16).toString('base64');
  const storeButtons = [
    stores.appStore && `<a class="button second" href="${attr(stores.appStore)}">Get it on the App Store</a>`,
    stores.playStore && `<a class="button second" href="${attr(stores.playStore)}">Get it on Google Play</a>`,
  ]
    .filter(Boolean)
    .join('\n      ');

  const body = code
    ? `<h1>Your dietitian invited you to GetFit 360</h1>
      <p class="lead">Install the app, then go to Profile and enter this code to connect with them.</p>
      <div class="code" id="code">${code}</div>
      <button id="copy" type="button">Copy code</button>
      <a class="button" href="getfit360://join/${code}">I have the app: open it</a>
      ${storeButtons}`
    : `<h1>This link is not complete</h1>
      <p class="lead">Ask your dietitian to send their code again.</p>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>Join your dietitian on GetFit 360</title>
<style nonce="${nonce}">
  body { margin: 0; background: #F3F5F2; color: ${INK}; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 420px; margin: 0 auto; padding: 40px 20px; text-align: center; }
  .card { background: #fff; border-radius: 20px; padding: 28px 20px; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  .lead { color: ${MUTED}; font-size: 15px; margin: 0 0 20px; }
  .code { font: 700 32px/40px ui-monospace, SFMono-Regular, Consolas, Menlo, monospace; letter-spacing: 4px; color: ${GREEN}; background: #EEF6F1; border: 1px solid #CFE5D9; border-radius: 14px; padding: 16px 8px; margin: 0 0 16px; user-select: all; -webkit-user-select: all; }
  button, a.button { display: block; box-sizing: border-box; width: 100%; min-height: 54px; border: 0; border-radius: 27px; background: ${GREEN}; color: #fff; font: 600 17px/54px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-decoration: none; cursor: pointer; margin: 0 0 12px; padding: 0; }
  button.done { background: ${INK}; }
  a.button.second { background: #EEF6F1; color: ${GREEN}; }
</style>
</head>
<body>
<main>
  <div class="card">
      ${body}
  </div>
</main>
<script nonce="${nonce}">
(function () {
  var button = document.getElementById('copy');
  if (!button) return;
  var code = document.getElementById('code').textContent;
  function copied() { button.textContent = 'Copied'; button.className = 'done'; }
  function oldCopy() {
    var range = document.createRange();
    range.selectNodeContents(document.getElementById('code'));
    var selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    try { if (document.execCommand('copy')) copied(); } catch (e) {}
  }
  button.addEventListener('click', function () {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(copied, oldCopy);
    else oldCopy();
  });
})();
</script>
</body>
</html>`;
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return { html, csp, found: code !== null };
}

/** apple-app-site-association: /join links open the iOS app. */
export function appleAppSiteAssociation(teamId: string) {
  return { applinks: { details: [{ appIDs: [`${teamId}.${APP_ID}`], components: [{ '/': '/join/*' }] }] } };
}

/** assetlinks.json: /join links open the Android app. */
export function androidAssetLinks(certs: string) {
  const fingerprints = certs
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: fingerprints },
    },
  ];
}
