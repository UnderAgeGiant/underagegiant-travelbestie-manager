import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import * as bcrypt from 'bcryptjs';
import { StubUserRepository, StubHighlightRepository, StubAccountRepository, StubNotificationRepository } from './helpers/stubs';
import { UserController } from '../src/controllers/user.controller';
import { createAuthRouter } from '../src/routes/auth.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { signToken } from '../src/lib/jwt';
import { hashDeletedEmail } from '../src/lib/deleted-email';
import { logger } from '../src/lib/logger';
import { User } from '../src/types';
import { seoSharedCacheKey, seoCityPlansCacheKey, SEO_SITEMAP_CACHE_KEY } from '../src/lib/seo';
import { feedFirstPageCacheKey } from '../src/controllers/trip.controller';

jest.mock('../src/middleware/auth/decrypt-payload.middleware', () => ({
  decryptPayloadMiddleware: (_req: any, _res: any, next: any) => next(),
}));

jest.mock('../src/middleware/rate-limit.middleware', () => ({
  rateLimitMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));

// Map-backed Redis so stored codes, attempt counters and session_version behave for real.
jest.mock('../src/lib/redis', () => {
  const store = new Map<string, string>();
  return {
    store,
    redis: {
      get:    jest.fn(async (k: string) => store.get(k) ?? null),
      set:    jest.fn(async (k: string, v: string) => { store.set(k, v); return 'OK'; }),
      del:    jest.fn(async (...ks: string[]) => ks.filter(k => store.delete(k)).length),
      incr:   jest.fn(async (k: string) => { const n = Number(store.get(k) ?? 0) + 1; store.set(k, String(n)); return n; }),
      expire: jest.fn(async () => 1),
      on:     jest.fn(),
    },
  };
});

jest.mock('../src/lib/email', () => ({
  sendOtpEmail:     jest.fn().mockResolvedValue(undefined),
  sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
}));

const store = (jest.requireMock('../src/lib/redis') as { store: Map<string, string> }).store;
const mockSendOtpEmail = (jest.requireMock('../src/lib/email') as { sendOtpEmail: jest.Mock }).sendOtpEmail;

const USER_ID = 'delete-test-user';
const EMAIL = 'ana@mail.com';
const user: User = {
  id: USER_ID, name: 'Ana', email: EMAIL, passwordHash: bcrypt.hashSync('Secret123', 4),
  countryOfResidence: null, homePlace: null, firstPlanUsedAt: null, username: null, createdAt: new Date().toISOString(),
};
const token = signToken({ userId: USER_ID, email: EMAIL, name: 'Ana' });
const auth = { Authorization: `Bearer ${token}` };

function build() {
  const accountRepo = new StubAccountRepository();
  const notificationRepo = new StubNotificationRepository();
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/auth', createAuthRouter(new UserController(new StubUserRepository([user])), new StubHighlightRepository(), undefined, accountRepo, notificationRepo));
  app.use(errorHandler);
  return { app, accountRepo, notificationRepo };
}

const storedCode = () => (JSON.parse(store.get(`otp:delete:${EMAIL}`)!) as { code: string }).code;

beforeEach(() => { store.clear(); jest.clearAllMocks(); });

describe('POST /auth/request-delete-otp', () => {
  it('requires the current password', async () => {
    const res = await request(build().app).post('/auth/request-delete-otp').set(auth).send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Se requiere la contraseña actual para eliminar la cuenta.');
  });

  it('rejects a wrong password without emailing', async () => {
    const res = await request(build().app).post('/auth/request-delete-otp').set(auth).send({ currentPassword: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('La contraseña actual es incorrecta.');
    expect(mockSendOtpEmail).not.toHaveBeenCalled();
  });

  it('emails a code stored under otp:delete:<email>', async () => {
    const res = await request(build().app).post('/auth/request-delete-otp').set(auth).send({ currentPassword: 'Secret123' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Te enviamos un código a tu correo para confirmar la eliminación.' });
    expect(storedCode()).toMatch(/^\d{6}$/);
    expect(mockSendOtpEmail).toHaveBeenCalledWith(EMAIL, storedCode(), 'delete');
  });

  it('answers 401 account_deleted for a JWT whose user is gone', async () => {
    const ghost = signToken({ userId: 'ghost', email: 'g@mail.com', name: 'G' });
    const res = await request(build().app).post('/auth/request-delete-otp')
      .set({ Authorization: `Bearer ${ghost}` }).send({ currentPassword: 'Secret123' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });
});

describe('POST /auth/delete-account', () => {
  const del = (app: express.Express, body: object) => request(app).post('/auth/delete-account').set(auth).send(body);
  const seedCode = (code = '111111') => store.set(`otp:delete:${EMAIL}`, JSON.stringify({ code }));

  it('requires the code', async () => {
    const res = await del(build().app, { currentPassword: 'Secret123' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Se requiere el código de verificación.');
  });

  it('requires the current password', async () => {
    const res = await del(build().app, { otp: '111111' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Se requiere la contraseña actual para eliminar la cuenta.');
  });

  it('rejects when no code was requested', async () => {
    const res = await del(build().app, { currentPassword: 'Secret123', otp: '111111' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Código expirado o no solicitado. Solicita un nuevo código.');
  });

  it('renews the code on a wrong guess; the old one stops working', async () => {
    const { app, accountRepo } = build();
    seedCode('111111');
    const res = await del(app, { currentPassword: 'Secret123', otp: '222222' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Código incorrecto. Se ha enviado un nuevo código a tu correo.');
    const renewed = storedCode();
    expect(mockSendOtpEmail).toHaveBeenCalledWith(EMAIL, renewed, 'delete');

    if (renewed !== '111111') {
      expect((await del(app, { currentPassword: 'Secret123', otp: '111111' })).status).toBe(400);
    }
    expect((await del(app, { currentPassword: 'Secret123', otp: storedCode() })).status).toBe(204);
    expect(accountRepo.calls).toHaveLength(1);
  });

  it('locks after 5 wrong codes', async () => {
    const { app, accountRepo } = build();
    seedCode('111111');
    for (let i = 0; i < 5; i++) expect((await del(app, { currentPassword: 'Secret123', otp: '000000' })).status).toBe(400);
    const res = await del(app, { currentPassword: 'Secret123', otp: '000000' });
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('Demasiados intentos. Solicita un nuevo código más tarde.');
    expect(store.has(`otp:delete:${EMAIL}`)).toBe(false);
    expect(accountRepo.calls).toHaveLength(0);
  });

  it('deletes, logs out everywhere, notifies new owners and logs the CTA without the email', async () => {
    const { app, accountRepo, notificationRepo } = build();
    accountRepo.result = { transferred: [{ tripId: 'trip-1', title: 'Roma', newOwnerId: 'bob' }], tripsDeleted: 2, sharedTrips: [] };
    const info = jest.spyOn(logger, 'info');
    seedCode('123456');

    const res = await del(app, { currentPassword: 'Secret123', otp: '123456' }).set('Cookie', 'tb_refresh_token=abc');

    expect(res.status).toBe(204);
    expect(accountRepo.calls).toEqual([{ userId: USER_ID, emailHmac: hashDeletedEmail(EMAIL) }]);
    expect(store.get(`session_version:${USER_ID}`)).toBe('1');
    expect(String(res.headers['set-cookie'])).toMatch(/tb_refresh_token=;.*Expires=Thu, 01 Jan 1970/);
    expect(notificationRepo.items).toEqual([expect.objectContaining({
      userId: 'bob', type: 'ownership_transferred',
      title: 'Ahora eres dueño de un viaje',
      body: '«Roma» pasó a tu cuenta porque su dueño eliminó su cuenta.',
      url: '/my-trips?tab=trips&focus=trip-1',
    })]);
    const cta = info.mock.calls.map(c => c[0] as Record<string, unknown>).find(e => e.event === 'cta_account_deleted');
    expect(cta).toMatchObject({ tripsTransferred: 1, tripsDeleted: 2 });
    expect(Object.keys(cta!).some(k => /email/i.test(k))).toBe(false);
    info.mockRestore();
  });

  it('revokes the app body refresh token (X-Client: app, F28)', async () => {
    const { app } = build();
    const { hashToken } = await import('../src/lib/tokens');
    const raw = 'd'.repeat(64);
    store.set(`refresh:${hashToken(raw)}`, `${USER_ID}|0|app`);
    seedCode('123456');
    const res = await del(app, { currentPassword: 'Secret123', otp: '123456', refreshToken: raw }).set('X-Client', 'app');
    expect(res.status).toBe(204);
    expect(store.has(`refresh:${hashToken(raw)}`)).toBe(false);
  });

  it('evicts the public caches that still list the deleted user\'s shared trips', async () => {
    const { app, accountRepo } = build();
    accountRepo.result = { transferred: [], tripsDeleted: 1, sharedTrips: [{ shareId: 'sh1', cityIds: ['paris', 'rome'] }] };
    const keys = [seoSharedCacheKey('sh1'), seoCityPlansCacheKey('paris'), seoCityPlansCacheKey('rome'), feedFirstPageCacheKey(), SEO_SITEMAP_CACHE_KEY];
    for (const k of keys) store.set(k, 'cached');
    seedCode('123456');
    expect((await del(app, { currentPassword: 'Secret123', otp: '123456' })).status).toBe(204);
    expect(keys.filter(k => store.has(k))).toEqual([]);
  });

  it('answers 500 and changes nothing else when the transaction fails', async () => {
    const { app, accountRepo, notificationRepo } = build();
    accountRepo.error = new Error('db down');
    accountRepo.result = { transferred: [{ tripId: 'trip-1', title: 'Roma', newOwnerId: 'bob' }], tripsDeleted: 0, sharedTrips: [] };
    seedCode('123456');
    const res = await del(app, { currentPassword: 'Secret123', otp: '123456' });
    expect(res.status).toBe(500);
    expect(store.has(`session_version:${USER_ID}`)).toBe(false);
    expect(notificationRepo.items).toEqual([]);
  });
});
