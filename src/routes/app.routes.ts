import { Router } from 'express';
import { rateLimitMiddleware } from '../middleware/rate-limit.middleware';
import { minVersion } from '../middleware/app/min-version.middleware';
import { respond } from '../middleware/respond.middleware';

/** F28 mobile app: public endpoints the Capacitor shell calls before login. */
export function createAppRouter(): Router {
  const router = Router();

  router.get('/min-version',
    rateLimitMiddleware({ keyPrefix: 'rl:app-version', windowSeconds: 60, maxRequests: 60 }),
    minVersion,
    respond(200),
  );

  return router;
}
