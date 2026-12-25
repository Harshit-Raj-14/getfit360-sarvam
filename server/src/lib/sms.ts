import { env } from './env';
import { AppError } from './errors';
import { logger } from './logger';

// Outgoing text messages. Features call sendSms(); which company carries the message is
// chosen with SMS_PROVIDER. To add one: write a provider below and add it to `providers`
// and to SMS_PROVIDER in env.ts.

export interface Sms {
  to: string; // E.164
  body: string;
}

interface SmsProvider {
  configured(): boolean;
  send(sms: Sms): Promise<void>;
}

const twilio: SmsProvider = {
  configured: () => Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM),
  async send({ to, body }) {
    const from = env.TWILIO_FROM!;
    const form = new URLSearchParams({ To: to, Body: body });
    form.set(from.startsWith('MG') ? 'MessagingServiceSid' : 'From', from);

    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as { code?: number; message?: string } | null;
      throw new Error(`Twilio answered ${res.status}: ${problem?.code ?? ''} ${problem?.message ?? ''}`.trim());
    }
  },
};

const providers: Record<NonNullable<typeof env.SMS_PROVIDER>, SmsProvider> = { twilio };

const provider = env.SMS_PROVIDER ? providers[env.SMS_PROVIDER] : null;

export function smsConfigured(): boolean {
  return provider?.configured() ?? false;
}

export async function sendSms(sms: Sms) {
  if (!provider?.configured()) throw new AppError(503, 'SMS_NOT_CONFIGURED', 'Text messages are not configured');
  try {
    await provider.send(sms);
  } catch (err) {
    logger.error({ err }, 'Text message was not sent');
    throw new AppError(502, 'OTP_DELIVERY_FAILED', 'Could not send the code. Try again later');
  }
}
