import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { StubUserRepository, StubHighlightRepository, StubReferralRepository, StubAccountRepository } from './helpers/stubs';
import { UserController } from '../src/controllers/user.controller';
import { createAuthRouter } from '../src/routes/auth.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { hashDeletedEmail } from '../src/lib/deleted-email';
import { logger } from '../src/lib/logger';
import { sendWelcomeEmail } from '../src/lib/email';

jest.mock('../src/lib/refresh-tokens', () => ({
  REFRESH_TTL:            86400,
  issueRefreshToken:      jest.fn().mockResolvedValue('mock-refresh-token'),
  validateAndRotate:      jest.fn(),
  revokeRefreshToken:     jest.fn().mockResolvedValue(undefined),
  invalidateUserSessions: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/middleware/auth/decrypt-payload.middleware', () => ({
  decryptPayloadMiddleware: (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../src/middleware/auth/verify-otp.middleware', () => ({
  verifyOtpMiddleware: (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../src/middleware/rate-limit.middleware', () => ({
  rateLimitMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../src/lib/analytics', () => ({ capture: jest.fn(), alias: jest.fn() }));
jest.mock('../src/lib/email', () => ({ sendOtpEmail: jest.fn(), sendWelcomeEmail: jest.fn().mockResolvedValue(undefined) }));

let users: StubUserRepository;
let referrals: StubReferralRepository;
let accounts: StubAccountRepository;
let app: express.Express;

beforeEach(() => {
  (sendWelcomeEmail as jest.Mock).mockClear();
  users = new StubUserRepository();
  referrals = new StubReferralRepository(users);
  accounts = new StubAccountRepository();
  accounts.hmacs.add(hashDeletedEmail('ana@mail.com'));
  app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/auth', createAuthRouter(new UserController(users), new StubHighlightRepository(), referrals, accounts));
  app.use(errorHandler);
});

const register = (email: string, extra: Record<string, unknown> = {}) =>
  request(app).post('/auth/register').send({ name: 'Ana', email, password: 'secret123', otp: '123456', ...extra });

describe('POST /auth/register — returning user (F90)', () => {
  it('recognises a deleted email despite casing and spaces: no welcome, no referral', async () => {
    const referrer = await users.create({ name: 'Bob', email: 'bob@mail.com', passwordHash: 'x' });
    const code = await referrals.getOrCreateCode(referrer.id);
    const create = jest.spyOn(users, 'create');

    const res = await register(' Ana@Mail.com ', { referralCode: code });

    expect(res.status).toBe(201);
    expect(res.body.returningUser).toBe(true);
    expect(res.body.user.firstPlanAvailable).toBe(false);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ returning: true }));
    expect(referrals.rows.size).toBe(0);
    expect(sendWelcomeEmail).not.toHaveBeenCalled();   // its copy promises the welcome Token
  });

  it('a fresh email gets the normal welcome', async () => {
    const res = await register('new@mail.com');
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('returningUser');
    expect(res.body.user.firstPlanAvailable).toBe(true);
    expect(sendWelcomeEmail).toHaveBeenCalledWith('new@mail.com', 'Ana');
  });

  it('fails open when the lookup throws', async () => {
    jest.spyOn(accounts, 'isDeletedEmail').mockRejectedValue(new Error('db down'));
    const warn = jest.spyOn(logger, 'warn');
    const res = await register('ana@mail.com');
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('returningUser');
    expect(res.body.user.firstPlanAvailable).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
