import request from 'supertest';
import express from 'express';
import { errorHandler } from '../src/middleware/error.middleware';

function appThatThrows(detail: string) {
  const app = express();
  app.use((req, _res, next) => { req.user = { userId: 'abc', email: 'a@b.cl', name: 'A' }; next(); });
  app.get('/x', (_req, _res, next) => next(Object.assign(new Error('fk'), { code: '23503', detail })));
  app.use(errorHandler);
  return app;
}

describe('errorHandler: FK violation against users (F90 stale JWT)', () => {
  it('answers 401 account_deleted', async () => {
    const res = await request(appThatThrows('Key (owner_id)=(abc) is not present in table "users".')).get('/x');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });

  it('answers 404 when the missing user is someone else (the target of the write)', async () => {
    const res = await request(appThatThrows('Key (followee_id)=(other) is not present in table "users".')).get('/x');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('keeps 500 for an FK violation on another table', async () => {
    const res = await request(appThatThrows('Key (trip_id)=(abc) is not present in table "trips".')).get('/x');
    expect(res.status).toBe(500);
  });
});
