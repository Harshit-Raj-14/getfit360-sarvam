import { describe, expect, it } from 'vitest';
import { otpEmail } from '../src/auth/templates/otpMessages';
import { messagePreview, sortThreads, toChatMessage } from '../src/lib/chat';

describe('the code a dietitian asks a client for', () => {
  const mail = otpEmail({ code: '4821', purpose: 'client', to: 'client@example.com', appUrl: 'getfit360://code', askedBy: 'Dr. Asha <Rao>' });

  it('says who is asking and what agreeing means', () => {
    expect(mail.subject).toBe('4821 is your GetFit 360 code for your dietitian');
    expect(mail.text).toContain('Dr. Asha <Rao> wants to add you as a client on GetFit 360. If you agree, tell them this code.');
    expect(mail.text).toContain('They will be able to see your food diary and reports, and send you messages and meal plans.');
    expect(mail.text).toContain('If you did not expect this, ignore this email');
  });

  it('has no sign-in button and does not say to keep the code to yourself', () => {
    expect(mail.html).not.toContain('Sign in to');
    expect(mail.html).not.toContain('<a href');
    expect(mail.text).not.toContain('Never share this code');
    expect(mail.text).not.toContain('one tap');
  });

  it('keeps a name from being read as HTML', () => {
    expect(mail.html).toContain('Dr. Asha &lt;Rao&gt; wants to add you');
    expect(mail.html).not.toContain('<Rao>');
  });

  it('still names someone when the dietitian has no name', () => {
    expect(otpEmail({ code: '4821', purpose: 'client' }).text).toContain('Your dietitian wants to add you as a client');
  });

  it('leaves the other emails as they were', () => {
    const login = otpEmail({ code: '1234', purpose: 'login' });
    expect(login.subject).toBe('1234 is your GetFit 360 sign-in code');
    expect(login.text).toContain('Never share this code. GetFit 360 will never ask you for it.');
    expect(login.html).toContain('Never share this code. GetFit 360 will never ask you for it.<br>');
  });
});

describe('chat messages', () => {
  const row = { id: 'm1', senderId: 'me', body: 'Hi', reaction: null, createdAt: '2026-10-05T10:00:00.123+00:00', deliveredAt: null, readAt: null };

  it('gives times as ISO text, whether they came as dates or as text', () => {
    expect(toChatMessage(row, 'me')).toEqual({
      id: 'm1',
      senderId: 'me',
      isMine: true,
      body: 'Hi',
      reaction: null,
      replyTo: null,
      attachment: null,
      createdAt: '2026-10-05T10:00:00.123Z',
      deliveredAt: null,
      readAt: null,
    });
    const delivered = toChatMessage({ ...row, deliveredAt: new Date('2026-10-05T10:00:05Z') }, 'them');
    expect(delivered).toMatchObject({ isMine: false, deliveredAt: '2026-10-05T10:00:05.000Z', readAt: null });
  });

  it('says whose message is being answered, and carries what was sent along', () => {
    const answer = toChatMessage({ ...row, replyTo: { id: 'm0', senderId: 'them', body: 'Eat more dal' }, attachment: { type: 'plan', planId: 'p1', name: 'Weekdays' } }, 'me');
    expect(answer.replyTo).toEqual({ id: 'm0', isMine: false, body: 'Eat more dal' });
    expect(answer.attachment).toEqual({ type: 'plan', planId: 'p1', name: 'Weekdays' });
    expect(toChatMessage({ ...row, replyTo: { id: 'm0', senderId: 'me', body: 'Hi' } }, 'me').replyTo?.isMine).toBe(true);
  });

  it('never shows a message as read but not delivered', () => {
    const read = toChatMessage({ ...row, readAt: '2026-10-05T10:01:00+00:00' }, 'me');
    expect(read).toMatchObject({ deliveredAt: '2026-10-05T10:01:00.000Z', readAt: '2026-10-05T10:01:00.000Z' });
  });

  it('cuts a long message down to one short line for a notification', () => {
    expect(messagePreview('  Eat\n more   dal ')).toBe('Eat more dal');
    const long = messagePreview('x'.repeat(500));
    expect(long).toHaveLength(120);
    expect(long.endsWith('…')).toBe(true);
  });

  it('lists conversations newest first, the empty ones after, by name', () => {
    const thread = (name: string, at: string | null) => ({ user: { name }, lastMessage: at ? { createdAt: at } : null });
    const sorted = sortThreads([thread('zara', null), thread('old', '2026-10-01T00:00:00.000Z'), thread('Anil', null), thread('new', '2026-10-05T00:00:00.000Z')]);
    expect(sorted.map(t => t.user.name)).toEqual(['new', 'old', 'Anil', 'zara']);
  });
});
