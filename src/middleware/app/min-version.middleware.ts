import { Request, Response, NextFunction } from 'express';
import { respondError } from '../../lib/respond-error';
import { logger } from '../../lib/logger';

const SEMVER = /^\d+\.\d+\.\d+$/;

/** §21.1: the oldest app version still allowed to run, per platform. Read per request so a
 *  Vercel env change takes effect on the next cold start without a code change. */
export function minVersion(req: Request, res: Response, next: NextFunction): void {
  const platform = req.query.platform;
  if (platform !== 'android' && platform !== 'ios') {
    respondError(req, res, 400, { error: 'invalid_platform' });
    return;
  }
  const raw = (platform === 'android' ? process.env.APP_MIN_VERSION_ANDROID : process.env.APP_MIN_VERSION_IOS)?.trim();
  let value = '0.0.0';
  if (raw && SEMVER.test(raw)) value = raw;
  else if (raw) logger.warn({ flowId: req.flowId, msg: 'APP_MIN_VERSION is not x.y.z, serving 0.0.0', platform });
  res.set('Cache-Control', 'public, max-age=300');
  req.result = { minVersion: value };
  next();
}
