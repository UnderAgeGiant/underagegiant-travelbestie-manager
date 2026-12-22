import { Request, Response, NextFunction } from 'express';
import { revokeRefreshToken } from '../../lib/refresh-tokens';
import { logger } from '../../lib/logger';
import { clearRefreshCookie, readRefreshToken } from '../../lib/refresh-cookie';

export async function revokeRefreshTokenMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const raw = readRefreshToken(req); // the body token for the app, the cookie for the web
  if (raw) {
    try {
      await revokeRefreshToken(raw);
    } catch (err) {
      logger.warn({ flowId: req.flowId, msg: 'revokeRefreshToken failed', err: String(err) });
    }
  }
  clearRefreshCookie(res); // always expire the cookie on logout, even if Redis DEL failed
  next();
}
