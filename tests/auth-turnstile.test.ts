import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { StubUserRepository, StubHighlightRepository } from './helpers/stubs';
import { UserController } from '../src/controllers/user.controller';
import { createAuthRouter } from '../src/routes/auth.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { verifyTurnstile, SITEVERIFY_URL } from '../src/middleware/auth/verify-turnstile.middleware';
import { capture } from '../src/lib/analytics';

jest.mock('../src/lib/analytics', () => ({ capture: jest.fn(), alias: jest.fn() }));
jest.mock('../src/middleware/auth/decrypt-payload.middleware', () => ({
  decryptPayloadMiddleware: (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../src/middleware/rate-limit.middleware', () => ({
  rateLimitMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../src/middleware/auth/generate-otp.middleware', () => ({
  generateOtpMiddleware: jest.fn((_req: any, res: any) => res.status(200).json({ message: 'ok' })),
}));
jest.mock('../src/lib/refresh-tokens', () => ({
  REFRESH_TTL:            86400,
  issueRefreshToken:      jest.fn().mockResolvedValue('mock-refresh-token'),
  validateAndRotate:      jest.fn(),
  revokeRefreshToken:     jest.fn().mockResolvedValue(undefined),
  invalidateUserSessions: jest.fn().mockResolvedValue(undefined),
}));

const { generateOtpMiddleware: mockGenerateOtp } =
  jest.requireMock('../src/middleware/auth/generate-otp.middleware') as { generateOtpMiddleware: jest.Mock };

const KEY = 'test-secret';
let fetchSpy: jest.SpyInstance;

const cfAnswer = (body: unknown, status = 200) =>
  fetchSpy.mockResolvedValue(new Response(JSON.stringify(body), { status }));

async function buildApp() {
  const users = new StubUserRepository();
  await users.create({ name: 'Ana', email: 'ana@test.com', passwordHash: await bcrypt.hash('secret123', 4) } as any);
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/auth', createAuthRouter(new UserController(users), new StubHighlightRepository()));
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  jest.clearAllMocks();
  fetchSpy = jest.spyOn(global, 'fetch');
  process.env.TURNSTILE_SECRET_KEY = KEY;
});
afterEach(() => {
  fetchSpy.mockRestore();
  delete process.env.TURNSTILE_SECRET_KEY;
});

const routes = [
  { path: '/auth/request-otp', body: { email: 'new@test.com' } },
  { path: '/auth/login',       body: { email: 'ana@test.com', password: 'secret123' } },
];

describe.each(routes)('$path captcha', ({ path, body }) => {
  it('is a no-op while the key is unset', async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    const res = await request(await buildApp()).post(path).send(body);
    expect(res.status).toBe(200);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('400 CAPTCHA_REQUIRED without a token', async () => {
    const res = await request(await buildApp()).post(path).send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('CAPTCHA_REQUIRED');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockGenerateOtp).not.toHaveBeenCalled();
  });

  it('403 CAPTCHA_FAILED when Cloudflare says no', async () => {
    cfAnswer({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    const res = await request(await buildApp()).post(path).send({ ...body, turnstileToken: 'tok' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CAPTCHA_FAILED');
    expect(mockGenerateOtp).not.toHaveBeenCalled();
  });

  it('503 CAPTCHA_UNAVAILABLE when fetch rejects', async () => {
    fetchSpy.mockRejectedValue(new Error('ECONNRESET'));
    const res = await request(await buildApp()).post(path).send({ ...body, turnstileToken: 'tok' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('CAPTCHA_UNAVAILABLE');
  });

  it('503 CAPTCHA_UNAVAILABLE on a non-2xx answer', async () => {
    cfAnswer({}, 500);
    const res = await request(await buildApp()).post(path).send({ ...body, turnstileToken: 'tok' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('CAPTCHA_UNAVAILABLE');
  });

  it('passes with a valid token, posting secret/response/remoteip form-encoded', async () => {
    cfAnswer({ success: true });
    const res = await request(await buildApp()).post(path).send({ ...body, turnstileToken: 'tok' });
    expect(res.status).toBe(200);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(SITEVERIFY_URL);
    const sent = init.body as URLSearchParams;
    expect(sent).toBeInstanceOf(URLSearchParams);
    expect(sent.get('secret')).toBe(KEY);
    expect(sent.get('response')).toBe('tok');
    expect(sent.has('remoteip')).toBe(true);
  });
});

it('login with a valid token never puts the token in cta_login props', async () => {
  cfAnswer({ success: true });
  const res = await request(await buildApp()).post('/auth/login')
    .send({ email: 'ana@test.com', password: 'secret123', turnstileToken: 'cf-token-xyz' });
  expect(res.status).toBe(200);
  const call = (capture as jest.Mock).mock.calls.find(c => c[1] === 'cta_login');
  expect(JSON.stringify(call)).not.toContain('cf-token-xyz');
});

it('removes turnstileToken from req.body once verified', async () => {
  cfAnswer({ success: true });
  const req: any = { body: { email: 'a@b.c', turnstileToken: 'tok' }, ip: '1.2.3.4' };
  const next = jest.fn();
  await verifyTurnstile(req, {} as any, next);
  expect(next).toHaveBeenCalledWith();
  expect(req.body).toEqual({ email: 'a@b.c' });
  expect((fetchSpy.mock.calls[0][1].body as URLSearchParams).get('remoteip')).toBe('1.2.3.4');
});
