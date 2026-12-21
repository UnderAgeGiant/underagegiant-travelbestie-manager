import type { Messaging } from 'firebase-admin/messaging';

/** FCM error codes that mean the token will never work again; the caller deletes those tokens. */
const DEAD_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

let messaging: Promise<Messaging> | null = null;

/** firebase-admin is loaded and initialised on the first push, once per instance (cold starts don't pay for it). */
function getMessaging(json: string): Promise<Messaging> {
  messaging ??= (async () => {
    const { initializeApp, cert } = await import('firebase-admin/app');
    const { getMessaging: get } = await import('firebase-admin/messaging');
    const app = initializeApp({ credential: cert(JSON.parse(Buffer.from(json, 'base64').toString('utf8'))) }, 'push');
    return get(app);
  })();
  messaging.catch(() => { messaging = null; }); // a bad credential retries on the next push instead of sticking
  return messaging;
}

/** Push one notification to FCM tokens (android, ios, web). Returns the tokens FCM rejected as
 *  unregistered/invalid. No-op ([]) when FCM_SERVICE_ACCOUNT_JSON (base64 service-account JSON) is unset. */
export async function sendPush(tokens: string[], msg: { title: string; body: string; url: string }): Promise<string[]> {
  const json = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (!json || tokens.length === 0) return [];
  const origin = (process.env.FRONTEND_ORIGIN ?? 'http://localhost:4200').split(',')[0].trim();
  // ponytail: one multicast call, FCM caps it at 500 tokens; a user has a handful of devices.
  const res = await (await getMessaging(json)).sendEachForMulticast({
    tokens: tokens.slice(0, 500),
    notification: { title: msg.title, body: msg.body },
    data: { url: msg.url },
    // Web only: the click opens the page. Android/iOS read data.url in the app.
    webpush: msg.url.startsWith('/') ? { fcmOptions: { link: `${origin}${msg.url}` } } : undefined,
  });
  return res.responses.flatMap((r, i) => (r.error && DEAD_TOKEN_CODES.has(r.error.code) ? [tokens[i]] : []));
}
