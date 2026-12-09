import { Router } from 'express';
import { rateLimitMiddleware } from '../middleware/rate-limit.middleware';
import { verifyTurnstile } from '../middleware/auth/verify-turnstile.middleware';
import { validateBody } from '../middleware/validate-body.middleware';
import { respond } from '../middleware/respond.middleware';
import { dataDeletionRequestSchema } from '../schemas/data-deletion.schemas';
import { submitDataDeletionRequest } from '../controllers/data-deletion.controller';

/** F89 §20.1: public, nothing stored — one email to the owner per request. */
export function createDataDeletionRouter(): Router {
  const router = Router();

  router.post('/',
    rateLimitMiddleware({ keyPrefix: 'rl:data-deletion', windowSeconds: 3600, maxRequests: 3 }),
    verifyTurnstile,
    validateBody(dataDeletionRequestSchema),
    submitDataDeletionRequest,
    respond(201),
  );

  return router;
}
