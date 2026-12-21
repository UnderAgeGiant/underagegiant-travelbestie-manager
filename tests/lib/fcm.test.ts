const send = jest.fn();
jest.mock('firebase-admin/app', () => ({ initializeApp: jest.fn(() => ({})), cert: jest.fn(c => c) }));
jest.mock('firebase-admin/messaging', () => ({ getMessaging: jest.fn(() => ({ sendEachForMulticast: send })) }));

import { initializeApp } from 'firebase-admin/app';
import { sendPush } from '../../src/lib/fcm';

const OLD = { ...process.env };
const msg = { title: 'T', body: 'B', url: '/my-trips' };
afterEach(() => { process.env = { ...OLD }; jest.clearAllMocks(); });

describe('sendPush', () => {
  it('is a no-op without FCM_SERVICE_ACCOUNT_JSON and never initialises firebase-admin', async () => {
    delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    expect(await sendPush(['t'], msg)).toEqual([]);
    expect(initializeApp).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('returns only the tokens FCM reports as dead, and links web pushes to the first origin', async () => {
    process.env.FCM_SERVICE_ACCOUNT_JSON = Buffer.from(JSON.stringify({ project_id: 'p' })).toString('base64');
    process.env.FRONTEND_ORIGIN = 'https://www.tripilove.com,capacitor://localhost';
    send.mockResolvedValue({ responses: [
      { success: true },
      { success: false, error: { code: 'messaging/registration-token-not-registered' } },
      { success: false, error: { code: 'messaging/internal-error' } },
      { success: false, error: { code: 'messaging/invalid-registration-token' } },
    ] });
    expect(await sendPush(['ok', 'gone', 'flaky', 'bad'], msg)).toEqual(['gone', 'bad']);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      tokens: ['ok', 'gone', 'flaky', 'bad'],
      notification: { title: 'T', body: 'B' },
      data: { url: '/my-trips' },
      webpush: { fcmOptions: { link: 'https://www.tripilove.com/my-trips' } },
    }));
    await sendPush(['ok'], msg);
    expect(initializeApp).toHaveBeenCalledTimes(1); // once per instance
  });
});
