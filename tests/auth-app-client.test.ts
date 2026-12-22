// F28 B1: app clients (X-Client: app) get a 30-day refresh token in the JSON body, never a cookie.
// Runs the real refresh-tokens lib over an in-memory Redis so TTLs, kinds and rotation are real.
// Every op yields a macrotask first, so two concurrent requests really interleave (as with a
// networked Redis) instead of running one after the other. set() honours a trailing 'NX'.
const store = new Map<string, string>();
const tick = () => new Promise(r => setImmediate(r));
jest.mock('../src/lib/redis', () => ({
  redis: {
    get:  jest.fn(async (k: string) => { await tick(); return store.get(k) ?? null; }),
    set:  jest.fn(async (k: string, v: string, ...opts: unknown[]) => {
      await tick();
      if (opts.includes('NX') && store.has(k)) return null;
      store.set(k, v); return 'OK';
    }),
    del:  jest.fn(async (k: string) => { await tick(); return store.delete(k) ? 1 : 0; }),
    incr: jest.fn(async (k: string) => { await tick(); const n = Number(store.get(k) ?? 0) + 1; store.set(k, String(n)); return n; }),
  },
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

import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { StubUserRepository, StubHighlightRepository } from './helpers/stubs';
import { UserController } from '../src/controllers/user.controller';
import { createAuthRouter } from '../src/routes/auth.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { hashToken } from '../src/lib/tokens';
import { redis } from '../src/lib/redis';

const r = redis as unknown as { set: jest.Mock; del: jest.Mock };

function buildApp() {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/auth', createAuthRouter(new UserController(new StubUserRepository()), new StubHighlightRepository()));
  app.use(errorHandler);
  return app;
}

async function registerAndLogin(app: express.Express, client?: 'app') {
  await request(app).post('/auth/register').send({ name: 'Ana', email: 'ana@test.com', password: 'secret123', otp: '123456' });
  r.set.mockClear();
  const req = request(app).post('/auth/login');
  if (client) req.set('X-Client', client);
  return req.send({ email: 'ana@test.com', password: 'secret123' });
}

beforeEach(() => { store.clear(); jest.clearAllMocks(); });

describe('login, app vs web', () => {
  it('app: refresh token in the body, no cookie, 30-day TTL, kind app', async () => {
    const res = await registerAndLogin(buildApp(), 'app');
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toMatch(/^[0-9a-f]{64}$/);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(r.set).toHaveBeenCalledWith(`refresh:${hashToken(res.body.refreshToken)}`, expect.stringMatching(/\|app$/), 'EX', 2592000);
  });

  it('the header is case-insensitive', async () => {
    const res = await registerAndLogin(buildApp(), 'APP' as 'app');
    expect(res.body.refreshToken).toMatch(/^[0-9a-f]{64}$/);
  });

  it('web: no body token, cookie set, 1-day TTL', async () => {
    const res = await registerAndLogin(buildApp());
    expect(res.body.refreshToken).toBeUndefined();
    expect(res.headers['set-cookie'][0]).toContain('tb_refresh_token=');
    expect(r.set).toHaveBeenCalledWith(expect.stringMatching(/^refresh:/), expect.stringMatching(/\|web$/), 'EX', 86400);
  });

  it('app register returns the body token too', async () => {
    const res = await request(buildApp()).post('/auth/register').set('X-Client', 'app')
      .send({ name: 'Bo', email: 'bo@test.com', password: 'secret123', otp: '123456' });
    expect(res.status).toBe(201);
    expect(res.body.refreshToken).toMatch(/^[0-9a-f]{64}$/);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('POST /auth/refresh (app)', () => {
  it('rotates the body token; the new one stays an app token with a 30-day TTL', async () => {
    const app = buildApp();
    const login = await registerAndLogin(app, 'app');
    r.set.mockClear();
    const res = await request(app).post('/auth/refresh').set('X-Client', 'app').send({ refreshToken: login.body.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.refreshToken).toMatch(/^[0-9a-f]{64}$/);
    expect(res.body.refreshToken).not.toBe(login.body.refreshToken);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(r.set).toHaveBeenCalledWith(`refresh:${hashToken(res.body.refreshToken)}`, expect.stringMatching(/\|app$/), 'EX', 2592000);
  });

  it('401 without a body token', async () => {
    const res = await request(buildApp()).post('/auth/refresh').set('X-Client', 'app').send({});
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_REFRESH_TOKEN');
  });

  it('401 with a non-string body token', async () => {
    const res = await request(buildApp()).post('/auth/refresh').set('X-Client', 'app').send({ refreshToken: { a: 1 } });
    expect(res.status).toBe(401);
  });

  it('a cookie alone is ignored for app clients (401)', async () => {
    const app = buildApp();
    const web = await registerAndLogin(app);
    const cookie = web.headers['set-cookie'][0].split(';')[0];
    const res = await request(app).post('/auth/refresh').set('X-Client', 'app').set('Cookie', cookie).send({});
    expect(res.status).toBe(401);
  });

  it('two parallel refreshes with the same token both succeed with the same new token', async () => {
    const app = buildApp();
    const login = await registerAndLogin(app, 'app');
    const send = () => request(app).post('/auth/refresh').set('X-Client', 'app').send({ refreshToken: login.body.refreshToken });
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.refreshToken).toBe(b.body.refreshToken);
    expect(store.get(`refresh:${hashToken(a.body.refreshToken)}`)).toMatch(/\|app$/);
    // No orphan: exactly one live app refresh key, the shared new one (register's web token aside).
    const appKeys = [...store].filter(([k, v]) => k.startsWith('refresh:') && v.endsWith('|app')).map(([k]) => k);
    expect(appKeys).toEqual([`refresh:${hashToken(a.body.refreshToken)}`]);
  });
});

describe('POST /auth/logout (app)', () => {
  it('revokes the body token and returns 204', async () => {
    const app = buildApp();
    const login = await registerAndLogin(app, 'app');
    const res = await request(app).post('/auth/logout').set('X-Client', 'app')
      .set('Authorization', `Bearer ${login.body.token}`).send({ refreshToken: login.body.refreshToken });
    expect(res.status).toBe(204);
    expect(r.del).toHaveBeenCalledWith(`refresh:${hashToken(login.body.refreshToken)}`);
    expect(store.has(`refresh:${hashToken(login.body.refreshToken)}`)).toBe(false);
  });
});
