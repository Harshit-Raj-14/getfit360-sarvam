import nodemailer, { Transporter } from 'nodemailer';
import { env } from './env';
import { AppError } from './errors';

// Outgoing email. Features call sendMail(); the transport (SMTP today) is an
// implementation detail that can be swapped for an email API later.

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

export function mailConfigured(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

let transport: Transporter | null = null;

export async function sendMail(mail: Mail) {
  if (!mailConfigured()) throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'Email sending is not configured');
  // TODO(remove before launch): test accounts' addresses may be real inboxes of strangers, so
  // nothing (codes, notices, reports) is ever sent to them. See auth/testAccounts.ts.
  if (env.TEST_OTP_EMAILS.includes(mail.to.trim().toLowerCase())) return;

  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });

  await transport.sendMail({ from: env.MAIL_FROM ?? `GetFit 360 <${env.SMTP_USER}>`, ...mail });
}
