import { env } from '../../lib/env';
import { propertiesNow } from '../../lib/properties';

// Everything a user reads when a code is sent to them. Change wording and looks here;
// nothing else in the sign-in code needs to know.

/**
 * What the code is for: signing in, adding an email / phone number to an account, or a
 * dietitian adding the owner of the email as a client.
 */
export type OtpPurpose = 'login' | 'link' | 'client';

const BRAND = 'GetFit 360';
const GREEN = '#1F7A54';
const INK = '#14201B';
const MUTED = '#5B6B64';

interface OtpMessage {
  code: string;
  purpose: OtpPurpose;
  /** The Android app's signature, when the app sent one (text messages only). */
  appHash?: string;
  /** Sign-in emails: the address the code went to, and the app's own address for its code screen. */
  to?: string;
  appUrl?: string;
  /** Client codes: the name of the dietitian who asked for it. */
  askedBy?: string;
}

interface Copy {
  subject: string;
  heading: string;
  intro: string;
  /** The small print under the code. */
  footer: string[];
}

/** A code only its owner should ever type. */
const KEEP_SECRET = [`Never share this code. ${BRAND} will never ask you for it.`, 'If you did not ask for it, you can ignore this email; nothing will change.'];

const COPY: Record<OtpPurpose, (askedBy: string) => Copy> = {
  login: () => ({
    subject: `is your ${BRAND} sign-in code`,
    heading: 'Your sign-in code',
    intro: `Enter this code in the ${BRAND} app to sign in.`,
    footer: KEEP_SECRET,
  }),
  link: () => ({
    subject: `is your ${BRAND} confirmation code`,
    heading: 'Confirm your email address',
    intro: `Enter this code in the ${BRAND} app to add this email address to your account.`,
    footer: KEEP_SECRET,
  }),
  // The one code that is meant to be told to someone: giving it to the dietitian is the agreement.
  client: askedBy => ({
    subject: `is your ${BRAND} code for your dietitian`,
    heading: 'Your dietitian wants to add you',
    intro: `${askedBy} wants to add you as a client on ${BRAND}. If you agree, tell them this code. They will be able to see your food diary and reports, and send you messages and meal plans.`,
    footer: ['Tell this code only to your dietitian.', 'If you did not expect this, ignore this email; nothing will change.'],
  }),
};

/** A name someone else typed, made safe to put in the email's HTML. */
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * The code leads the subject line, so it can be read (and, on most phones, copied) from the
 * notification without opening the email. Email apps do not run scripts, so the email
 * itself cannot copy anything: the "Copy code" button opens a page on this server that can
 * (templates/copyCodePage.ts), when PUBLIC_URL says where this server is. The whole code is
 * also one block that a single tap or double-click selects.
 */
export function otpEmail({ code, purpose, to, appUrl, askedBy }: OtpMessage): { subject: string; text: string; html: string } {
  const copy = COPY[purpose](askedBy?.trim() || 'Your dietitian');
  // A client code is read out to the dietitian, not typed by its owner: no button to tap.
  const withButton = purpose !== 'client';
  const minutes = propertiesNow().OTP_TTL_MIN;
  const subject = `${code} ${copy.subject}`;
  // The code goes after the "#": that part of an address stays in the browser. When the app
  // said where its code screen is, the page behind the button opens the app there with the
  // code already in, so signing in is one tap; otherwise the page copies the code.
  const opensApp = withButton && !!env.PUBLIC_URL && !!appUrl && !!to;
  const fragment = opensApp ? `c=${code}&to=${encodeURIComponent(to!)}&app=${encodeURIComponent(appUrl!)}` : code;
  const copyUrl = withButton && env.PUBLIC_URL ? `${env.PUBLIC_URL}/code#${fragment}` : null;
  const buttonLabel = opensApp ? `Sign in to ${BRAND}` : 'Copy code';
  // The clipboard beside the code only ever copies, even when the button above opens the app.
  const copyOnlyUrl = withButton && env.PUBLIC_URL ? `${env.PUBLIC_URL}/code#${code}` : null;
  // An emoji, not an image: email apps often hide images until asked, but always show emoji.
  const clipboard = copyOnlyUrl
    ? `<td width="60" align="right" valign="middle" style="padding-left:8px;">
            <a href="${copyOnlyUrl}" title="Copy code" aria-label="Copy code" style="display:inline-block;width:56px;height:56px;line-height:56px;text-align:center;background:#FFFFFF;border:1px solid #CFE5D9;border-radius:14px;font-size:30px;text-decoration:none;">&#128203;</a>
          </td>`
    : '';

  const text = [
    `${copy.heading}: ${code}`,
    '',
    copy.intro,
    `The code is valid for ${minutes} minutes and works once.`,
    ...(copyUrl ? ['', `${opensApp ? 'Or sign in with one tap' : 'Copy it with one tap'}: ${copyUrl}`] : []),
    '',
    ...copy.footer,
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:#F3F5F2;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${code} is your code. Valid for ${minutes} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F2;">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#FFFFFF;border-radius:20px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};">
    <tr><td style="background:${GREEN};padding:20px 28px;">
      <span style="font-size:18px;font-weight:700;color:#FFFFFF;letter-spacing:0.2px;">${BRAND}</span>
    </td></tr>
    <tr><td style="padding:28px 28px 8px;">
      <h1 style="margin:0 0 8px;font-size:22px;line-height:28px;font-weight:700;color:${INK};">${copy.heading}</h1>
      <p style="margin:0;font-size:15px;line-height:22px;color:${MUTED};">${escapeHtml(copy.intro)}</p>
    </td></tr>
    <tr><td style="padding:20px 28px 8px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="background:#EEF6F1;border:1px solid #CFE5D9;border-radius:14px;padding:16px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td align="center" valign="middle">
            <span style="display:inline-block;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:36px;line-height:42px;font-weight:700;letter-spacing:${clipboard ? 8 : 10}px;padding-left:${clipboard ? 8 : 10}px;color:${GREEN};-webkit-user-select:all;user-select:all;">${code}</span>
          </td>
          ${clipboard}
          </tr></table>
        </td></tr>
      </table>
      ${
        copyUrl
          ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">
        <tr><td align="center" style="background:${GREEN};border-radius:27px;">
          <a href="${copyUrl}" style="display:block;padding:15px 20px;font-size:16px;line-height:22px;font-weight:600;color:#FFFFFF;text-decoration:none;">${buttonLabel}</a>
        </td></tr>
      </table>
      <p style="margin:10px 0 0;font-size:13px;line-height:18px;color:${MUTED};text-align:center;">${opensApp ? 'One tap opens the app and signs you in. Or tap &#128203; to copy the code.' : 'Or tap &#128203; beside the code to copy it'}</p>`
          : `<p style="margin:10px 0 0;font-size:13px;line-height:18px;color:${MUTED};text-align:center;">Tap and hold the code to copy it</p>`
      }
    </td></tr>
    <tr><td style="padding:16px 28px 4px;">
      <p style="margin:0;font-size:15px;line-height:22px;color:${INK};">Valid for <strong>${minutes} minutes</strong>, and it works once.</p>
    </td></tr>
    <tr><td style="padding:20px 28px 28px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="border-top:1px solid #E6EAE7;padding-top:16px;font-size:13px;line-height:19px;color:${MUTED};">
          ${copy.footer.map(escapeHtml).join('<br>\n          ')}
        </td></tr>
      </table>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}

/**
 * One short line with the code first: phones then offer "Copy code" on the notification
 * and iPhones offer it above the keyboard. SMS_OTP_TEMPLATE replaces the wording, for SMS
 * companies that only send text matching a registered template (DLT in India).
 *
 * When the Android app sent its signature, the message ends with it: that is what lets the
 * app read the code and sign the user in with no typing. Android requires the signature to
 * be the last thing in the message and the whole message to stay under 140 bytes, so keep
 * the wording short. A template may place it itself with {hash}.
 */
export function otpSms({ code, appHash }: OtpMessage): string {
  const { SMS_OTP_TEMPLATE, OTP_TTL_MIN } = propertiesNow();
  const template = SMS_OTP_TEMPLATE ?? `{code} is your ${BRAND} code. Valid for {minutes} minutes. Do not share it.`;
  const body = template.replaceAll('{code}', code).replaceAll('{minutes}', String(OTP_TTL_MIN));
  if (body.includes('{hash}')) return body.replaceAll('{hash}', appHash ?? '').trim();
  return appHash ? `${body}\n${appHash}` : body;
}
