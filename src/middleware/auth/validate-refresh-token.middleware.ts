import { Request, Response, NextFunction } from 'express';
import { validateAndRotate } from '../../lib/refresh-tokens';
import { respondError } from '../../lib/respond-error';
import { clearRefreshCookie, readRefreshToken } from '../../lib/refresh-cookie';
import { isAppClient } from '../../lib/client-kind';

export async function validateRefreshTokenMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const raw = readRefreshToken(req);
    if (!raw) {
      respondError(req, res, 401, { error: 'INVALID_REFRESH_TOKEN' });
      return;
    }
    const result = await validateAndRotate(raw);
    if (!result) {
      if (!isAppClient(req)) clearRefreshCookie(res); // stale/rotated token — tell the browser to drop it
      respondError(req, res, 401, { error: 'INVALID_REFRESH_TOKEN' });
      return;
    }
    req.tokenUserId        = result.userId;
    req.newRawRefreshToken = result.newRaw;
    next();
  } catch (err) { next(err); }
}
