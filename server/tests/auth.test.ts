import { SignJWT } from 'jose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getAccountState = vi.hoisted(() => vi.fn());

vi.mock('../src/auth/services/accountService', () => ({
  getAccountState,
  isSessionLive: vi.fn(async () => true),
  sessionAndAccountState: vi.fn(async (_sessionId: string, userId: string) => ({ live: true, state: await getAccountState(userId) })),
  forgetSession: vi.fn(),
  revokeAllSessions: vi.fn(),
  invalidateAccountState: vi.fn(),
  suspendAccount: vi.fn(),
  reactivateAccount: vi.fn(async () => ({ status: 'active', suspendedBy: null, onboardingCompleted: false })),
}));

import app from '../index';

const secret = new TextEncoder().encode(process.env.AUTH_JWT_SECRET);

function token(expiresIn: string | number = '1h') {
  return new SignJWT({ email: 'a@b.com', sid: 's1' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer('getfit360')
    .setAudience('getfit360-app')
    .setExpirationTime(expiresIn)
    .sign(secret);
}

beforeEach(() => {
  getAccountState.mockReset();
});

describe('health', () => {
  it('responds ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });

  it('returns the error shape for unknown routes', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBeTruthy();
  });
});

describe('OTP validation', () => {
  it('rejects a bad email', async () => {
    const res = await request(app).post('/api/v1/auth/otp/send').send({ channel: 'email', email: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('email');
  });

  it('rejects a phone number that is not E.164', async () => {
    const res = await request(app).post('/api/v1/auth/otp/send').send({ channel: 'phone', phone: '9876543210' });
    expect(res.status).toBe(400);
  });

  it('rejects an unknown channel', async () => {
    const res = await request(app).post('/api/v1/auth/otp/send').send({ channel: 'password', email: 'a@b.com' });
    expect(res.status).toBe(400);
  });

  it('rejects a non-numeric code', async () => {
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ channel: 'email', email: 'a@b.com', token: 'abcdef' });
    expect(res.status).toBe(400);
  });

  it('rejects malformed JSON', async () => {
    const res = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Content-Type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('requireAuth', () => {
  it('rejects a missing token', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a garbage token', async () => {
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer not-a-jwt');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a token signed with the wrong secret', async () => {
    const forged = await new SignJWT({ sid: 's1' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('x')
      .setIssuer('getfit360')
      .setAudience('getfit360-app')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('some-other-secret-some-other-secret'));
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('reports an expired token distinctly', async () => {
    const expired = await token(Math.floor(Date.now() / 1000) - 60);
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('blocks a suspended account', async () => {
    getAccountState.mockResolvedValue({ status: 'suspended', suspendedBy: 'user', onboardingCompleted: true });
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${await token()}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect(res.body.error.details.canReactivate).toBe(true);
  });

  it('lets a suspended account reach reactivate', async () => {
    getAccountState.mockResolvedValue({ status: 'suspended', suspendedBy: 'user', onboardingCompleted: true });
    const res = await request(app)
      .post('/api/v1/auth/account/reactivate')
      .set('Authorization', `Bearer ${await token()}`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active');
  });
});
