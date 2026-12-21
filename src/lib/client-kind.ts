import { Request } from 'express';

/** 'app' = the Capacitor app (refresh token in the JSON body, 30 days); 'web' = the browser (HttpOnly cookie, 1 day). */
export type SessionKind = 'web' | 'app';

/** `X-Client: app` is the only signal for the app auth path (F28). Anything else is the web. */
export function isAppClient(req: Request): boolean {
  return req.get('x-client')?.toLowerCase() === 'app';
}
