jest.mock('../src/lib/redis', () => ({ redis: { incr: jest.fn().mockResolvedValue(1), expire: jest.fn().mockResolvedValue(1) } }));

import request from 'supertest';
import express from 'express';
import { createAppRouter } from '../src/routes/app.routes';
import { logger } from '../src/lib/logger';

const app = express().use('/app', createAppRouter());
const OLD = { ...process.env };
afterEach(() => { process.env = { ...OLD }; jest.restoreAllMocks(); });

describe('GET /app/min-version (F28 §21.1)', () => {
  it('returns the android minimum from env, cacheable for 5 minutes', async () => {
    process.env.APP_MIN_VERSION_ANDROID = '1.2.0';
    const res = await request(app).get('/app/min-version?platform=android');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ minVersion: '1.2.0' });
    expect(res.headers['cache-control']).toBe('public, max-age=300');
  });

  it('defaults to 0.0.0 when the env is unset', async () => {
    delete process.env.APP_MIN_VERSION_IOS;
    const res = await request(app).get('/app/min-version?platform=ios');
    expect(res.body).toEqual({ minVersion: '0.0.0' });
  });

  it('400 invalid_platform for anything else', async () => {
    for (const q of ['?platform=web', '', '?platform=android&platform=ios']) {
      const res = await request(app).get(`/app/min-version${q}`);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_platform' });
    }
  });

  it('a malformed env value reads as 0.0.0 and logs a warning', async () => {
    process.env.APP_MIN_VERSION_ANDROID = '1.2';
    const warn = jest.spyOn(logger, 'warn');
    const res = await request(app).get('/app/min-version?platform=android');
    expect(res.body).toEqual({ minVersion: '0.0.0' });
    expect(warn).toHaveBeenCalled();
  });

  it('is rate limited under rl:app-version', async () => {
    const { redis } = jest.requireMock('../src/lib/redis') as { redis: { incr: jest.Mock } };
    await request(app).get('/app/min-version?platform=android');
    expect(redis.incr).toHaveBeenCalledWith(expect.stringMatching(/^rl:app-version:/));
  });
});
