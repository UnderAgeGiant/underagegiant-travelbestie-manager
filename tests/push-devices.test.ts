jest.mock('../src/lib/redis', () => ({ redis: { incr: jest.fn().mockResolvedValue(1), expire: jest.fn().mockResolvedValue(1) } }));

import request from 'supertest';
import express from 'express';
import { createPushRouter } from '../src/routes/push.routes';
import { StubPushDeviceRepository } from './helpers/stubs';
import { signToken } from '../src/lib/jwt';
import { errorHandler } from '../src/middleware/error.middleware';

const bearer = (userId: string) => ({ Authorization: `Bearer ${signToken({ userId, email: `${userId}@x.com`, name: userId })}` });

function build() {
  const devices = new StubPushDeviceRepository();
  const app = express().use(express.json()).use('/push', createPushRouter(devices)).use(errorHandler);
  return { app, devices };
}

describe('POST /push/devices (§21.2)', () => {
  it('401 without a JWT', async () => {
    const res = await request(build().app).post('/push/devices').send({ token: 't', platform: 'android' });
    expect(res.status).toBe(401);
  });

  it('400 for a bad platform, an empty token or a token over 4096 chars', async () => {
    const { app } = build();
    for (const body of [{ token: 't', platform: 'windows' }, { token: '', platform: 'web' }, { token: 'x'.repeat(4097), platform: 'ios' }]) {
      expect((await request(app).post('/push/devices').set(bearer('a')).send(body)).status).toBe(400);
    }
  });

  it('204 and upserts (token, caller, platform)', async () => {
    const { app, devices } = build();
    const spy = jest.spyOn(devices, 'upsert');
    const res = await request(app).post('/push/devices').set(bearer('a')).send({ token: 'tok-1', platform: 'android' });
    expect(res.status).toBe(204);
    expect(spy).toHaveBeenCalledWith('tok-1', 'a', 'android');
  });

  it('a shared phone: user B registering user A\'s token takes it over', async () => {
    const { app, devices } = build();
    await request(app).post('/push/devices').set(bearer('a')).send({ token: 'phone', platform: 'ios' });
    await request(app).post('/push/devices').set(bearer('b')).send({ token: 'phone', platform: 'ios' });
    expect(await devices.listTokens('a')).toEqual([]);
    expect(await devices.listTokens('b')).toEqual(['phone']);
  });

  it('is rate limited per user under rl:push-devices', async () => {
    const { redis } = jest.requireMock('../src/lib/redis') as { redis: { incr: jest.Mock } };
    await request(build().app).post('/push/devices').set(bearer('a')).send({ token: 't', platform: 'web' });
    expect(redis.incr).toHaveBeenCalledWith('rl:push-devices:a');
  });
});

describe('DELETE /push/devices (§21.3)', () => {
  it('204 and removes only for the caller', async () => {
    const { app, devices } = build();
    await devices.upsert('tok', 'a', 'web');
    const spy = jest.spyOn(devices, 'remove');
    const other = await request(app).delete('/push/devices').set(bearer('b')).send({ token: 'tok' });
    expect(other.status).toBe(204);
    expect(await devices.listTokens('a')).toEqual(['tok']);
    const own = await request(app).delete('/push/devices').set(bearer('a')).send({ token: 'tok' });
    expect(own.status).toBe(204);
    expect(spy).toHaveBeenLastCalledWith('tok', 'a');
    expect(await devices.listTokens('a')).toEqual([]);
  });

  it('401 without a JWT, 400 without a token', async () => {
    const { app } = build();
    expect((await request(app).delete('/push/devices').send({ token: 't' })).status).toBe(401);
    expect((await request(app).delete('/push/devices').set(bearer('a')).send({})).status).toBe(400);
  });
});
