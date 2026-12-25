// Messages that warn an account's owner about a change to how the account is signed in to.
// Wording and looks live here, like the code messages in otpMessages.ts.

const BRAND = 'GetFit 360';
const GREEN = '#1F7A54';
const INK = '#14201B';
const MUTED = '#5B6B64';

interface SignInDetailsChange {
  channel: 'email' | 'phone';
  /** The email address or phone number now on the account. */
  added: string;
  /** What it replaced, if the account already had one. */
  replaced: string | null;
}

/** Shows enough of an address to recognise it without spelling it out in full. */
function mask(value: string): string {
  if (value.includes('@')) {
    const [name, domain] = value.split('@');
    return `${name.slice(0, 2)}${'*'.repeat(Math.max(2, name.length - 2))}@${domain}`;
  }
  return `${value.slice(0, 3)}${'*'.repeat(Math.max(2, value.length - 6))}${value.slice(-3)}`;
}

export function signInDetailsChanged({ channel, added, replaced }: SignInDetailsChange): {
  subject: string;
  text: string;
  html: string;
  sms: string;
} {
  const noun = channel === 'email' ? 'email address' : 'phone number';
  const what = replaced
    ? `The ${noun} on your ${BRAND} account was changed from ${mask(replaced)} to ${mask(added)}.`
    : `${channel === 'email' ? 'An' : 'A'} ${noun} (${mask(added)}) was added to your ${BRAND} account.`;
  const meaning = `Anyone who can receive codes at that ${noun} can now sign in to your account.`;
  const ifYou = 'If this was you, there is nothing to do.';
  const ifNot = `If this was not you, open ${BRAND} → More → Devices and sign out of all other devices, then change the ${noun} back in Profile.`;

  const subject = `Your ${BRAND} ${noun} was ${replaced ? 'changed' : 'added'}`;
  const text = [what, meaning, '', ifYou, ifNot].join('\n');
  const sms = `${BRAND}: ${noun} ${replaced ? 'changed' : 'added'} on your account (${mask(added)}). Not you? Open the app > More > Devices and sign out other devices.`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:#F3F5F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F2;">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#FFFFFF;border-radius:20px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};">
    <tr><td style="background:${GREEN};padding:20px 28px;">
      <span style="font-size:18px;font-weight:700;color:#FFFFFF;letter-spacing:0.2px;">${BRAND}</span>
    </td></tr>
    <tr><td style="padding:28px 28px 8px;">
      <h1 style="margin:0 0 12px;font-size:22px;line-height:28px;font-weight:700;color:${INK};">Your sign-in details changed</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:22px;color:${INK};">${what}</p>
      <p style="margin:0;font-size:15px;line-height:22px;color:${MUTED};">${meaning}</p>
    </td></tr>
    <tr><td style="padding:16px 28px 28px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="background:#FFF6E5;border:1px solid #F1DDB0;border-radius:14px;padding:16px;font-size:14px;line-height:21px;color:${INK};">
          <strong>Was this not you?</strong><br>
          Open ${BRAND} → More → Devices and sign out of all other devices. Then change the ${noun} back in Profile.
        </td></tr>
        <tr><td style="padding-top:16px;font-size:13px;line-height:19px;color:${MUTED};">${ifYou}</td></tr>
      </table>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html, sms };
}
