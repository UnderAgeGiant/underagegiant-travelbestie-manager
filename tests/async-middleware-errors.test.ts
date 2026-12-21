import request from 'supertest';
import express from 'express';
import { makeFavoriteToggle } from '../src/middleware/favorites/favorite.toggle.middleware';
import { makeFavoriteList } from '../src/middleware/favorites/favorite.list.middleware';
import { makeResolveSharedTrip } from '../src/middleware/shared-comments/resolve-shared-trip.middleware';
import { createReferralsRouter } from '../src/routes/referrals.routes';
import { ReferralController } from '../src/controllers/referral.controller';
import { StubReferralRepository, StubUserRepository } from './helpers/stubs';
import { errorHandler } from '../src/middleware/error.middleware';
import { signToken } from '../src/lib/jwt';
import { IFavoriteRepository } from '../src/repositories/interfaces/favorite.repository.interface';

jest.mock('../src/middleware/rate-limit.middleware', () => ({
  rateLimitMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));

// Express 4 does not catch rejected async handlers: without next(err) the process dies on an unhandled rejection.
const fkError = () => Object.assign(new Error('fk'), { code: '23503', detail: 'Key (user_id)=(gone) is not present in table "users".' });

function appWith(handler: express.RequestHandler) {
  const app = express();
  app.use((req, _res, next) => { req.user = { userId: 'gone', email: 'g@mail.com', name: 'G' }; req.result = { tripId: 't1' }; next(); });
  app.post('/x', handler, (_req, res) => { res.sendStatus(200); });
  app.use(errorHandler);
  return app;
}

describe('async middleware forwards errors to errorHandler (F90 stale JWT)', () => {
  const failing = { toggle: () => Promise.reject(fkError()), list: () => Promise.reject(fkError()) } as unknown as IFavoriteRepository;

  it('favorite toggle → 401 account_deleted, not a crash', async () => {
    const res = await request(appWith(makeFavoriteToggle(failing))).post('/x');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });

  it('favorite list → 401', async () => {
    expect((await request(appWith(makeFavoriteList(failing))).post('/x')).status).toBe(401);
  });

  it('resolve shared trip → 500 via errorHandler on a DB error', async () => {
    const pool = { query: () => Promise.reject(new Error('db down')) } as any;
    const res = await request(appWith(makeResolveSharedTrip(pool))).post('/x');
    expect(res.status).toBe(500);
  });
});

describe('GET /referrals/me from a deleted account', () => {
  it('answers 401 account_deleted', async () => {
    const app = express();
    app.use('/referrals', createReferralsRouter(new ReferralController(new StubReferralRepository()), new StubUserRepository()));
    app.use(errorHandler);
    const token = signToken({ userId: 'gone', email: 'g@mail.com', name: 'G' });
    const res = await request(app).get('/referrals/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });
});
