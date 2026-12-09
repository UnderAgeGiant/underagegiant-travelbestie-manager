import request from 'supertest';
import express from 'express';

jest.mock('../src/lib/redis', () => ({ redis: {} }));
jest.mock('../src/middleware/rate-limit.middleware', () => ({
  rateLimitMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));
const mockSend = jest.fn();
jest.mock('../src/lib/email', () => ({ sendDataDeletionRequestEmail: (...a: any[]) => mockSend(...a) }));

import { createDataDeletionRouter } from '../src/routes/data-deletion.routes';
import { errorHandler } from '../src/middleware/error.middleware';

function post(body: object) {
  const app = express();
  app.use(express.json());
  app.use('/data-deletion-requests', createDataDeletionRouter());
  app.use(errorHandler);
  return request(app).post('/data-deletion-requests').send(body);
}

describe('POST /data-deletion-requests', () => {
  beforeEach(() => { mockSend.mockReset().mockResolvedValue(undefined); delete process.env.TURNSTILE_SECRET_KEY; });

  it('201 { ok: true } and sends the trimmed, stripped request', async () => {
    const res = await post({ email: ' ana@example.com ', scope: 'account', username: 'ana', instagramUsername: '  ', extra: 'x' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true });
    expect(mockSend).toHaveBeenCalledWith({ email: 'ana@example.com', scope: 'account', username: 'ana' });
  });

  it.each([
    [{ scope: 'account' }],                                         // no email
    [{ email: 'nope', scope: 'account' }],
    [{ email: 'a@b.co\r\nBcc: x@y.z', scope: 'account' }],          // header injection
    [{ email: 'a@b.co', scope: 'everything' }],
    [{ email: 'a@b.co', scope: 'account', username: 'u'.repeat(31) }],
    [{ email: 'a@b.co', scope: 'account', instagramUsername: 'i'.repeat(31) }],
    [{ email: 'a@b.co', scope: 'account', comments: 'c'.repeat(1001) }],
    [{ email: `${'e'.repeat(250)}@b.co`, scope: 'account' }],
  ])('400 and no email for %j', async body => {
    expect((await post(body)).status).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('503 DELETION_UNAVAILABLE when the send throws', async () => {
    mockSend.mockRejectedValueOnce(new Error('DATA_DELETION_INBOX is not set'));
    const res = await post({ email: 'a@b.co', scope: 'account' });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'No pudimos enviar tu solicitud. Inténtalo más tarde.', code: 'DELETION_UNAVAILABLE' });
  });

  it('400 CAPTCHA_REQUIRED when Turnstile is on and no token is sent', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    const res = await post({ email: 'a@b.co', scope: 'account' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('CAPTCHA_REQUIRED');
    expect(mockSend).not.toHaveBeenCalled();
    delete process.env.TURNSTILE_SECRET_KEY;
  });
});
