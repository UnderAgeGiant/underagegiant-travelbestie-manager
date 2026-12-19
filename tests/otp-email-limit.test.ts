// N-5: per-address cap on code emails (rl:otp-email), shared by the three request routes.
// The real rate-limit middleware runs here (NOT mocked), driven by an in-memory Redis
// (counters and stored codes), so whole request → verify sequences can be played.
const mockCounts = new Map<string, number>();
const mockStore  = new Map<string, string>();
const mockRedis = {
  set:    jest.fn(async (key: string, value: string) => { mockStore.set(key, value); return 'OK'; }),
  get:    jest.fn(async (key: string) => mockStore.get(key) ?? null),
  del:    jest.fn(async (key: string) => { mockStore.delete(key); mockCounts.delete(key); return 1; }),
  incr:   jest.fn(async (key: string) => {
    const n = (mockCounts.get(key) ?? 0) + 1;
    mockCounts.set(key, n);
    return n;
  }),
  expire: jest.fn().mockResolvedValue(1),
};
jest.mock('../src/lib/redis', () => ({ redis: mockRedis }));

jest.mock('../src/middleware/auth/decrypt-payload.middleware', () => ({
  decryptPayloadMiddleware: (_req: any, _res: any, next: any) => next(),
}));

jest.mock('../src/lib/refresh-tokens', () => ({
  REFRESH_TTL:            86400,
  issueRefreshToken:      jest.fn().mockResolvedValue('mock-refresh-token'),
  validateAndRotate:      jest.fn(),
  revokeRefreshToken:     jest.fn().mockResolvedValue(undefined),
  invalidateUserSessions: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/lib/analytics', () => ({ capture: jest.fn(), alias: jest.fn() }));

jest.mock('../src/lib/email', () => ({
  sendOtpEmail:               jest.fn().mockResolvedValue(undefined),
  sendWelcomeEmail:           jest.fn().mockResolvedValue(undefined),
  sendKarmaConfirmationEmail: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/middleware/auth/require-auth.middleware', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { userId: 'otp-limit-user', email: 'me@example.com', name: 'Me' };
    next();
  },
}));

import request from 'supertest';
import express from 'express';
import { StubUserRepository, StubHighlightRepository } from './helpers/stubs';
import { UserController } from '../src/controllers/user.controller';
import { createAuthRouter } from '../src/routes/auth.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { User } from '../src/types';
import * as bcrypt from 'bcryptjs';

const { sendOtpEmail: mockSendOtpEmail } = jest.requireMock('../src/lib/email') as { sendOtpEmail: jest.Mock };

const me: User = {
  id: 'otp-limit-user', name: 'Me', email: 'me@example.com', passwordHash: bcrypt.hashSync('OldPass123', 4),
  countryOfResidence: null, homePlace: null, firstPlanUsedAt: null, username: null,
  createdAt: new Date().toISOString(),
};
const known: User = { ...me, id: 'known-user', name: 'Known', email: 'known@example.com' };

function buildApp() {
  const app = express();
  app.set('trust proxy', true); // so each X-Forwarded-For is its own IP for the per-IP limiters
  app.use(express.json());
  app.use('/auth', createAuthRouter(new UserController(new StubUserRepository([me, known])), new StubHighlightRepository()));
  app.use(errorHandler);
  return app;
}

let ipSeq = 0;
const nextIp = () => `10.0.0.${++ipSeq}`;
const otpEmailIncrs = (address: string) =>
  mockRedis.incr.mock.calls.filter(([k]) => k === `rl:otp-email:${address}`).length;

describe('rl:otp-email — code emails per address (N-5)', () => {
  beforeEach(() => { jest.clearAllMocks(); mockCounts.clear(); mockStore.clear(); });

  it('caps sign-up code emails per address, whatever the IP', async () => {
    const app = buildApp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app).post('/auth/request-otp')
        .set('X-Forwarded-For', nextIp()).send({ email: 'Victim@Example.com' });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(mockSendOtpEmail).toHaveBeenCalledTimes(5);
    expect(otpEmailIncrs('victim@example.com')).toBe(6);
  });

  it('shares the cap across request-otp, request-profile-otp and request-password-reset', async () => {
    const app = buildApp();
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/auth/request-otp')
        .set('X-Forwarded-For', nextIp()).send({ email: 'shared@example.com' });
      expect(res.status).toBe(200);
    }
    for (let i = 0; i < 2; i++) {
      const res = await request(app).post('/auth/request-profile-otp')
        .set('X-Forwarded-For', nextIp()).send({ newEmail: 'shared@example.com' });
      expect(res.status).toBe(200);
    }
    const res = await request(app).post('/auth/request-password-reset')
      .set('X-Forwarded-For', nextIp()).send({ email: 'shared@example.com' });
    expect(res.status).toBe(429);
  });

  it('does not count sign-up requests for an already registered address', async () => {
    const app = buildApp();
    for (let i = 0; i < 6; i++) {
      const res = await request(app).post('/auth/request-otp')
        .set('X-Forwarded-For', nextIp()).send({ email: 'known@example.com' });
      expect(res.status).toBe(400);
    }
    expect(otpEmailIncrs('known@example.com')).toBe(0);
  });

  it('answers password reset the same for known and unknown addresses', async () => {
    const app = buildApp();
    for (const email of ['known@example.com', 'nobody@example.com']) {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await request(app).post('/auth/request-password-reset')
          .set('X-Forwarded-For', nextIp()).send({ email });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    }
  });
});

// Review round 1 of PR #112: a locked code must stop working, a new code must reset the lock,
// and renewal emails after a wrong code count against the same 5-per-address cap.
describe('OTP lock and renewals, end to end (N-5)', () => {
  beforeEach(() => { jest.clearAllMocks(); mockCounts.clear(); mockStore.clear(); });

  const lastCode = () => mockSendOtpEmail.mock.calls[mockSendOtpEmail.mock.calls.length - 1][1] as string;
  const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
  const register = (app: express.Express, email: string, otp: string) =>
    request(app).post('/auth/register').set('X-Forwarded-For', nextIp())
      .send({ name: 'N', email, password: 'pass1234', otp });
  const reset = (app: express.Express, otp: string) =>
    request(app).post('/auth/reset-password').set('X-Forwarded-For', nextIp())
      .send({ email: 'known@example.com', otp, newPassword: 'brandnew123' });

  it('register: once locked, even the right code fails until a new code is requested', async () => {
    const app = buildApp();
    await request(app).post('/auth/request-otp').set('X-Forwarded-For', nextIp()).send({ email: 'lock@example.com' });
    mockCounts.delete('rl:otp-email:lock@example.com'); // isolate the lock from the email cap
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await register(app, 'lock@example.com', wrong(lastCode()))).status);
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);

    const stillRight = lastCode();
    expect((await register(app, 'lock@example.com', stillRight)).status).toBe(400);

    mockCounts.delete('rl:otp-email:lock@example.com'); // the renewals used the cap; this test is about the lock
    await request(app).post('/auth/request-otp').set('X-Forwarded-For', nextIp()).send({ email: 'lock@example.com' });
    expect((await register(app, 'lock@example.com', wrong(lastCode()))).status).toBe(400); // fresh budget, not 429
    expect((await register(app, 'lock@example.com', lastCode())).status).toBe(201);
  });

  it('reset: once locked, even the right code fails', async () => {
    const app = buildApp();
    await request(app).post('/auth/request-password-reset').set('X-Forwarded-For', nextIp()).send({ email: 'known@example.com' });
    mockCounts.delete('rl:otp-email:known@example.com');
    for (let i = 0; i < 5; i++) expect((await reset(app, wrong(lastCode()))).status).toBe(400);
    expect((await reset(app, wrong(lastCode()))).status).toBe(429);
    expect((await reset(app, lastCode())).status).toBe(400);
  });

  it('profile: once locked, even the right code fails', async () => {
    const app = buildApp();
    const change = (otp: string) => request(app).put('/auth/profile').set('X-Forwarded-For', nextIp())
      .send({ newEmail: 'moved@example.com', otp, currentPassword: 'OldPass123' });
    await request(app).post('/auth/request-profile-otp').set('X-Forwarded-For', nextIp()).send({ newEmail: 'moved@example.com' });
    mockCounts.delete('rl:otp-email:moved@example.com');
    for (let i = 0; i < 5; i++) expect((await change(wrong(lastCode()))).status).toBe(400);
    expect((await change(wrong(lastCode()))).status).toBe(429);
    expect((await change(lastCode())).status).toBe(400);
  });

  it('renewal emails after a wrong code count against the 5-per-address cap', async () => {
    const app = buildApp();
    await request(app).post('/auth/request-otp').set('X-Forwarded-For', nextIp()).send({ email: 'cap@example.com' });
    for (let i = 0; i < 4; i++) {
      const res = await register(app, 'cap@example.com', wrong(lastCode()));
      expect(res.body.error).toBe('Código incorrecto. Se ha enviado un nuevo código a tu email.');
    }
    expect(mockSendOtpEmail).toHaveBeenCalledTimes(5);

    const codeBefore = lastCode();
    const res = await register(app, 'cap@example.com', wrong(codeBefore));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Código incorrecto. Revisa el último código que te enviamos.');
    expect(mockSendOtpEmail).toHaveBeenCalledTimes(5);              // no 6th email
    expect((await register(app, 'cap@example.com', codeBefore)).status).toBe(201); // last code still works
  });
});
