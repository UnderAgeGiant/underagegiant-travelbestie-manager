import { Request, Response, CookieOptions } from 'express';
import { REFRESH_TTL } from './refresh-tokens';
import { isAppClient } from './client-kind';

export const REFRESH_COOKIE = 'tb_refresh_token';

function baseOptions(): CookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,   // Secure cannot be set over http://localhost in dev
    // api.tripilove.com and www.tripilove.com share a registrable domain, so the
    // refresh cookie is first-party in prod too — Lax avoids SameSite=None being
    // dropped by third-party-cookie blocking (Safari ITP, Firefox ETP, Chrome).
    sameSite: 'lax',
    path: '/auth',    // only /auth/refresh and /auth/logout need it
  };
}

/** Persist the raw refresh token as an HttpOnly cookie the browser JS cannot read. */
export function setRefreshCookie(res: Response, rawToken: string): void {
  res.cookie(REFRESH_COOKIE, rawToken, {
    ...baseOptions(),
    maxAge: REFRESH_TTL * 1000,           // match the Redis TTL (1 day)
  });
}

/** Hand a freshly issued/rotated refresh token to the client: the JSON body for the app
 *  (`X-Client: app`, no cookie jar in a bundled WebView), the HttpOnly cookie for the web. */
export function deliverRefreshToken(req: Request, res: Response, rawToken: string): void {
  if (isAppClient(req)) req.result = { ...(req.result as object), refreshToken: rawToken };
  else setRefreshCookie(res, rawToken);
}

/** The refresh token this request presents: the body for the app, the cookie for the web.
 *  The cookie is never read for app clients, so script on the web can't trade it for a body token. */
export function readRefreshToken(req: Request): string | undefined {
  const raw = isAppClient(req) ? req.body?.refreshToken : req.cookies?.[REFRESH_COOKIE];
  return typeof raw === 'string' && raw.length > 0 && raw.length <= 256 ? raw : undefined;
}

/** Expire the refresh cookie (logout / invalid token). Options must match for the browser to clear it. */
export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions());
}
