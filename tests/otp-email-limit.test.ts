// N-5: per-address cap on code emails (rl:otp-email), shared by the three request routes.
// The real rate-limit middleware runs here (NOT mocked), driven by a per-key in-memory counter.
const mockCounts = new Map<string, number>();
const mockRedis = {
  set:    jest.fn().mockResolvedValue('OK'),
  get:    jest.fn().mockResolvedValue(null),
  del:    jest.fn().mockResolvedValue(1),
  incr:   jest.fn(async (key: string) => {
    const n = (mockCounts.get(key) ?? 0) + 1;
    mockCounts.set(key, n);
    return n;
  }),
  expire: jest.fn().mockResolvedValue(1),
};
jest.mock('../src/lib/redis', () => ({ redis: mockRedis }));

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

const { sendOtpEmail: mockSendOtpEmail } = jest.requireMock('../src/lib/email') as { sendOtpEmail: jest.Mock };

const me: User = {
  id: 'otp-limit-user', name: 'Me', email: 'me@example.com', passwordHash: 'x',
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
  beforeEach(() => { jest.clearAllMocks(); mockCounts.clear(); });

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
