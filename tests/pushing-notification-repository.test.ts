const pending: Promise<unknown>[] = [];
jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn((p: Promise<unknown>) => { pending.push(p); }) }));
jest.mock('../src/lib/fcm', () => ({ sendPush: jest.fn() }));

import { PushingNotificationRepository } from '../src/repositories/pushing-notification.repository';
import { StubNotificationRepository, StubPushDeviceRepository } from './helpers/stubs';
import { sendPush } from '../src/lib/fcm';
import { logger } from '../src/lib/logger';

const mockSend = sendPush as jest.MockedFunction<typeof sendPush>;
const n = { userId: 'u1', type: 'new_follower' as const, title: 'Hola', body: 'Te siguen', url: '/u/ana' };
const flush = async () => { await Promise.all(pending.splice(0)); };

function build() {
  const inner = new StubNotificationRepository();
  const devices = new StubPushDeviceRepository();
  return { inner, devices, repo: new PushingNotificationRepository(inner, devices) };
}

beforeEach(() => { jest.clearAllMocks(); pending.length = 0; mockSend.mockResolvedValue([]); });

describe('PushingNotificationRepository', () => {
  it('stores, then pushes to every device of a non-muted user', async () => {
    const { inner, devices, repo } = build();
    await devices.upsert('t1', 'u1', 'android');
    await devices.upsert('t2', 'u1', 'web');
    await devices.upsert('other', 'u2', 'ios');
    await repo.add(n);
    await flush();
    expect(inner.items).toHaveLength(1);
    expect(mockSend).toHaveBeenCalledWith(['t1', 't2'], { title: 'Hola', body: 'Te siguen', url: '/u/ana' });
  });

  it('does not push to a muted user', async () => {
    const { inner, devices, repo } = build();
    await devices.upsert('t1', 'u1', 'android');
    await inner.setMuted('u1', true);
    await repo.add(n);
    await flush();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('deletes the tokens FCM rejected', async () => {
    const { devices, repo } = build();
    await devices.upsert('t1', 'u1', 'android');
    await devices.upsert('t2', 'u1', 'ios');
    mockSend.mockResolvedValue(['t1']);
    await repo.add(n);
    await flush();
    expect(await devices.listTokens('u1')).toEqual(['t2']);
  });

  it('a push failure never fails add(); it logs a warning', async () => {
    const { inner, devices, repo } = build();
    await devices.upsert('t1', 'u1', 'android');
    mockSend.mockRejectedValue(new Error('fcm down'));
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    await expect(repo.add(n)).resolves.toBeUndefined();
    await flush();
    expect(inner.items).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('no devices → sendPush is not called', async () => {
    const { repo } = build();
    await repo.add(n);
    await flush();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('delegates every other method to the inner repository', async () => {
    const { inner, repo } = build();
    await repo.add(n);
    expect(await repo.countUnread('u1')).toBe(1);
    expect(await repo.listByUser('u1')).toHaveLength(1);
    await repo.markAllRead('u1');
    expect(await repo.getStatus('u1')).toEqual({ count: 0, muted: false });
    await repo.setMuted('u1', true);
    expect(await inner.isMuted('u1')).toBe(true);
    expect(await repo.isMuted('u1')).toBe(true);
  });
});
