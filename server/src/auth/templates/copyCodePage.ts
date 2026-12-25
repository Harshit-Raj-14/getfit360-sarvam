import { randomBytes } from 'node:crypto';

// The page behind the "Copy code" button in the sign-in email.
//
// An email cannot run scripts, so it cannot have a button that copies. A web page can. The
// button in the email opens this page with the code after the "#" of the address; that part
// never leaves the browser, so the server does not see or log the code. The page shows the
// code and one button that copies it. Back in the app, a copied code fills itself in.
//
// When the email also says where the app is, the page opens the app on its code screen with
// the code already in, so the user signs in without copying or typing anything.

const GREEN = '#1F7A54';
const INK = '#14201B';
const MUTED = '#5B6B64';

/** The page, and the Content-Security-Policy that lets its one script run and nothing else. */
export function copyCodePage(): { html: string; csp: string } {
  const nonce = randomBytes(16).toString('base64');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>Your GetFit 360 code</title>
<style nonce="${nonce}">
  body { margin: 0; background: #F3F5F2; color: ${INK}; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 420px; margin: 0 auto; padding: 40px 20px; text-align: center; }
  .card { background: #fff; border-radius: 20px; padding: 28px 20px; }
  h1 { font-size: 20px; margin: 0 0 16px; }
  .code { font: 700 38px/46px ui-monospace, SFMono-Regular, Consolas, Menlo, monospace; letter-spacing: 8px; padding-left: 8px; color: ${GREEN}; background: #EEF6F1; border: 1px solid #CFE5D9; border-radius: 14px; padding-top: 16px; padding-bottom: 16px; margin: 0 0 16px; user-select: all; -webkit-user-select: all; }
  button { width: 100%; min-height: 54px; border: 0; border-radius: 27px; background: ${GREEN}; color: #fff; font: 600 17px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; cursor: pointer; }
  button.done { background: #14201B; }
  a.button { display: block; box-sizing: border-box; width: 100%; min-height: 54px; line-height: 54px; border-radius: 27px; background: ${GREEN}; color: #fff; font: 600 17px/54px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-decoration: none; margin: 0 0 12px; }
  button.second { background: #EEF6F1; color: ${GREEN}; }
  p { color: ${MUTED}; font-size: 14px; margin: 14px 0 0; }
  .hidden { display: none; }
</style>
</head>
<body>
<main>
  <div class="card">
    <div id="has" class="hidden">
      <h1>Your sign-in code</h1>
      <div class="code" id="code"></div>
      <a id="open" class="button hidden">Open GetFit 360 and sign in</a>
      <button id="copy" type="button">Copy code</button>
      <p id="next">Then go back to the GetFit 360 app. The code fills itself in, or tap Paste code.</p>
    </div>
    <div id="none">
      <h1>No code here</h1>
      <p>Open this page from the button in your sign-in email.</p>
    </div>
  </div>
  <p>Never share this code. GetFit 360 will never ask you for it.</p>
</main>
<script nonce="${nonce}">
(function () {
  // Either just the code ("#4829"), or the code with where the app is: "#c=4829&to=...&app=...".
  var hash = (location.hash || '').slice(1);
  var parts = {};
  if (hash.indexOf('=') > 0) hash.split('&').forEach(function (pair) {
    var at = pair.indexOf('=');
    try { parts[pair.slice(0, at)] = decodeURIComponent(pair.slice(at + 1)); } catch (e) {}
  });
  var code = (parts.c || hash).replace(/\\D/g, '');
  if (code.length < 4 || code.length > 8) return;
  document.getElementById('none').className = 'hidden';
  document.getElementById('has').className = '';
  document.getElementById('code').textContent = code;
  var button = document.getElementById('copy');
  // Only the app's own kind of address is ever opened (Expo Go's too, used while developing).
  if (parts.app && parts.to && /^(getfit360|exp):\\/\\/[\\w.\\-:\\/]+$/.test(parts.app)) {
    var open = document.getElementById('open');
    open.href = parts.app + '?channel=email&to=' + encodeURIComponent(parts.to) + '&code=' + code;
    open.className = 'button';
    button.className = 'second';
    document.getElementById('next').textContent = 'If the app does not open, copy the code and type it in the app.';
    // Most phones open the app straight away; where they do not, the button above does.
    try { location.href = open.href; } catch (e) {}
  }
  function copied() {
    button.textContent = 'Copied';
    button.className = 'done';
    document.getElementById('next').textContent = 'Copied. Go back to the GetFit 360 app: the code fills itself in, or tap Paste code.';
  }
  // For browsers without the clipboard API: select the code and use the old copy command.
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
  // Opened from the Copy button in the email: try at once. Browsers that insist on a tap leave the button to do it.
  if (!parts.app && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(copied, function () {});
})();
</script>
</body>
</html>`;
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return { html, csp };
}
